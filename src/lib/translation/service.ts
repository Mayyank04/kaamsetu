/**
 * KAAMSETU — Universal Translation Service
 * Central facade orchestrating language detection, entity protection,
 * multi-provider routing (Gemini / Bhashini / Google / Deterministic),
 * cryptographic caching, and user privacy isolation.
 */

import {
  TranslationRequest,
  TranslationResult,
  LanguageDetectionResult,
  TranslationProviderType,
  TranslationFeedback,
} from "./types";
import {
  isPairSupported,
  isLanguageSupported,
  getLanguageCapability,
} from "./registry";
import {
  TranslationProvider,
  GeminiTranslationProvider,
  DeterministicTranslationProvider,
  BhashiniTranslationProvider,
  GoogleCloudTranslationProvider,
  AzureTranslationProvider,
} from "./provider";
import { detectLanguage } from "./detection";
import {
  generateCacheKey,
  getCachedTranslation,
  setCachedTranslation,
} from "./cache";
import { transliterateToLatin } from "./transliteration";
import { resolveEnglishMeaning } from "./meaning";
import { sanitizeAiInputText } from "@/server/domain/ai-guardrails";
import { logger } from "@/lib/security/privacy-logger";

export class TranslationService {
  private static instance: TranslationService;

  private providers: Map<TranslationProviderType, TranslationProvider> = new Map();
  private defaultProviderType: TranslationProviderType = "gemini";

  private constructor() {
    this.providers.set("gemini", new GeminiTranslationProvider());
    this.providers.set("deterministic", new DeterministicTranslationProvider());
    this.providers.set("bhashini", new BhashiniTranslationProvider());
    this.providers.set("google_cloud", new GoogleCloudTranslationProvider());
    this.providers.set("azure", new AzureTranslationProvider());
  }

  public static getInstance(): TranslationService {
    if (!TranslationService.instance) {
      TranslationService.instance = new TranslationService();
    }
    return TranslationService.instance;
  }

  /**
   * Translates content between any supported source and target languages.
   */
  public async translate(req: TranslationRequest): Promise<TranslationResult> {
    const cleanText = sanitizeAiInputText(req.text, 5000);
    if (!cleanText || cleanText.length === 0) {
      throw new Error("Cannot translate empty or whitespace text.");
    }

    if (req.text.length > 5000) {
      throw new Error("Text exceeds maximum permissible translation limit of 5,000 characters.");
    }

    const normalizedReq: TranslationRequest = {
      ...req,
      text: cleanText,
    };

    if (!isLanguageSupported(normalizedReq.targetLanguage)) {
      throw new Error(`Target language '${normalizedReq.targetLanguage}' is not registered in KAAMSETU.`);
    }

    // 1. Detect Source Language if auto or not provided
    let source = normalizedReq.sourceLanguage;
    if (!source || source === "auto") {
      const detection = await this.detectLanguage(normalizedReq.text);
      source = detection.detectedLanguage;
    }

    if (!isLanguageSupported(source)) {
      throw new Error(`Source language '${source}' is not registered in KAAMSETU.`);
    }

    // 2. Identity / Same-Language Shortcut
    if (source === normalizedReq.targetLanguage) {
      const transliteration = transliterateToLatin(normalizedReq.text, normalizedReq.targetLanguage);
      const meaningResult = resolveEnglishMeaning(
        normalizedReq.text,
        normalizedReq.targetLanguage,
        source,
        normalizedReq.text
      );
      return {
        translatedText: normalizedReq.text,
        detectedSourceLanguage: source,
        targetLanguage: normalizedReq.targetLanguage,
        provider: "deterministic",
        cached: false,
        status: "same_language",
        confidence: 1.0,
        characterCount: normalizedReq.text.length,
        preservedEntitiesCount: 0,
        transliteration,
        englishMeaning: meaningResult.englishMeaning,
        transliterationAvailable: Boolean(
          transliteration && (transliteration !== normalizedReq.text || normalizedReq.targetLanguage === "en")
        ),
        englishMeaningAvailable: meaningResult.isAvailable,
        disclaimer: "Original and target language are identical.",
      };
    }

    // 3. Verify language pair support
    if (!isPairSupported(source, normalizedReq.targetLanguage)) {
      throw new Error(
        `Translation pair '${source}' → '${normalizedReq.targetLanguage}' is currently not supported.`
      );
    }

    // 4. Check Cache (Private requests strictly bypass cache)
    const providerToUse = normalizedReq.provider || this.defaultProviderType;
    const cacheKey = generateCacheKey(normalizedReq.text, source, normalizedReq.targetLanguage, providerToUse);
    const cached = await getCachedTranslation(cacheKey, normalizedReq.isPrivate);
    if (cached) {
      if (!cached.transliteration) {
        cached.transliteration = transliterateToLatin(cached.translatedText, normalizedReq.targetLanguage);
        cached.transliterationAvailable = Boolean(
          cached.transliteration &&
            (cached.transliteration !== cached.translatedText || normalizedReq.targetLanguage === "en")
        );
      }
      if (!cached.englishMeaning) {
        const meaning = resolveEnglishMeaning(
          cached.translatedText,
          normalizedReq.targetLanguage,
          source,
          normalizedReq.text
        );
        cached.englishMeaning = meaning.englishMeaning;
        cached.englishMeaningAvailable = meaning.isAvailable;
      }
      return cached;
    }

    // 5. Execute Translation with Cost-Controlled Verified Corpus Fast-Path & Fallback Cascade
    let result: TranslationResult | null = null;

    // For default routing (no explicit paid provider forced), serve exact human-verified corpus matches
    // instantaneously at zero LLM cost before invoking live Gemini inference.
    if (!normalizedReq.provider) {
      const deterministicProvider = this.providers.get("deterministic")!;
      const corpusCandidate = await deterministicProvider.translate({
        ...normalizedReq,
        sourceLanguage: source,
      });
      if (
        corpusCandidate.status === "translated" &&
        !corpusCandidate.isFallback &&
        !corpusCandidate.isPartial &&
        (corpusCandidate.confidence ?? 0) >= 0.95
      ) {
        result = corpusCandidate;
      }
    }

    const provider = this.providers.get(providerToUse);

    if (!result && provider && (await provider.isHealthy())) {
      try {
        result = await provider.translate({
          ...normalizedReq,
          sourceLanguage: source,
        });
      } catch (err: unknown) {
        if ((err as { name?: string })?.name === "AbortError") {
          throw err;
        }
        logger.warn("[TranslationService] Primary provider failed; evaluating fallback", {
          provider: providerToUse,
          pair: `${source}->${normalizedReq.targetLanguage}`,
          isPrivate: Boolean(normalizedReq.isPrivate),
        });
      }
    }

    // Fallback to Deterministic Corpus Provider if primary failed or was unhealthy
    if (!result) {
      const fallbackProvider = this.providers.get("deterministic")!;
      result = await fallbackProvider.translate({
        ...normalizedReq,
        sourceLanguage: source,
      });
      if (providerToUse !== "deterministic") {
        result.isFallback = true;
        result.fallbackReason =
          result.fallbackReason ||
          `Primary provider '${providerToUse}' was unavailable or timed out; served from verified offline lexicon.`;
      }
    }

    // Enrich with Roman transliteration and English meaning
    if (result) {
      if (!result.transliteration) {
        result.transliteration = transliterateToLatin(result.translatedText, normalizedReq.targetLanguage);
        result.transliterationAvailable = Boolean(
          result.transliteration &&
            (result.transliteration !== result.translatedText || normalizedReq.targetLanguage === "en")
        );
      }
      if (!result.englishMeaning) {
        const meaning = resolveEnglishMeaning(
          result.translatedText,
          normalizedReq.targetLanguage,
          source,
          normalizedReq.text
        );
        result.englishMeaning = meaning.englishMeaning;
        result.englishMeaningAvailable = meaning.isAvailable;
      }
    }

    // 6. Cache ONLY non-private, genuinely translated outputs (never cache untranslated failures!)
    if (!normalizedReq.isPrivate && result && !result.isUntranslated && result.status !== "fallback_limited") {
      await setCachedTranslation(cacheKey, result, normalizedReq.isPrivate);
    }

    return result;
  }

  /**
   * Fast, reliable language detection.
   */
  public async detectLanguage(text: string): Promise<LanguageDetectionResult> {
    return detectLanguage(text);
  }

  /**
   * Logs translation quality feedback.
   */
  public async submitFeedback(feedback: TranslationFeedback): Promise<{ success: boolean; id: string }> {
    const feedbackId = `tf-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    // Redacted structured log — never emits raw user text or PII
    logger.info("[TranslationFeedback] Recorded translation feedback", {
      feedbackId,
      pair: `${feedback.sourceLanguage} -> ${feedback.targetLanguage}`,
      rating: feedback.rating,
      hasCorrection: Boolean(feedback.suggestedCorrection),
    });
    return { success: true, id: feedbackId };
  }
}

export const translationService = TranslationService.getInstance();
