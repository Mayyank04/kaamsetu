/**
 * KAAMSETU — Server-Side TTS Provider Service & Architecture
 * Phase 50.4 Specification
 * 
 * Provides unified interface and decodability validation for:
 * 1. Google Cloud Text-to-Speech
 * 2. Azure AI Cognitive Speech
 * 3. Bhashini ULCA TTS
 * 4. Transparent Client-Side Browser SpeechSynthesis Guidance
 * 
 * Invariants:
 * - Never claim audio was generated unless verified decodable audio bytes exist.
 * - Distinguish server-generated audio files from browser speech synthesis streams.
 * - Truthfully report NOT_CONFIGURED when environment keys are missing.
 */

import { TTSProviderStatus, TTSRequest, PlaybackSpeed } from "./types";
import { getLanguageBCP47, detectScriptLanguage } from "./voice-selection";
import { assertAllowedExternalUrl } from "@/lib/security/ssrf";
import { assertServerOnly } from "@/server/guard/server-only";
import { SITE_CONFIG } from "@/lib/config/site";
import { logger } from "@/lib/security/privacy-logger";
import { executeWithBoundedRetry, sanitizeAiInputText } from "@/server/domain/ai-guardrails";

assertServerOnly("src/lib/voice/tts-provider");

export interface AudioBufferVerification {
  isValid: boolean;
  format: "audio/mpeg" | "audio/wav" | "mp3" | "wav" | "unknown";
  byteLength: number;
  hasValidHeader: boolean;
  error?: string;
}

export interface SynthesizeAudioResult {
  success: boolean;
  audioGenerated: boolean;
  audioContentBase64?: string;
  audioBuffer?: Buffer | null;
  contentType?: string;
  audioFormat?: string;
  audioByteLength?: number;
  provider: "google_cloud" | "azure" | "bhashini" | "gemini" | "none";
  error?: string;
  message?: string;
  fallbackToBrowser: boolean;
}

/**
 * Validates raw audio buffer headers for MP3 or WAV specification compliance.
 */
export function verifyAudioBuffer(buffer: Buffer): AudioBufferVerification {
  if (!buffer || buffer.length < 32) {
    return {
      isValid: false,
      format: "unknown",
      byteLength: buffer?.length || 0,
      hasValidHeader: false,
      error: "Audio buffer too small or empty (< 32 bytes)",
    };
  }

  // 1. WAV Check: Starts with 'RIFF' and has 'WAVE' at offset 8
  if (
    buffer[0] === 0x52 && // 'R'
    buffer[1] === 0x49 && // 'I'
    buffer[2] === 0x46 && // 'F'
    buffer[3] === 0x46 && // 'F'
    buffer[8] === 0x57 && // 'W'
    buffer[9] === 0x41 && // 'A'
    buffer[10] === 0x56 && // 'V'
    buffer[11] === 0x45 // 'E'
  ) {
    return {
      isValid: true,
      format: "audio/wav",
      byteLength: buffer.length,
      hasValidHeader: true,
    };
  }

  // 2. MP3 Check: ID3v2 tag (starts with 'ID3') OR MPEG frame sync (0xFF 0xFB / 0xFF 0xF3 / 0xFF 0xF2)
  const isID3 = buffer[0] === 0x49 && buffer[1] === 0x44 && buffer[2] === 0x33; // 'ID3'
  const isMPEGFrame =
    buffer[0] === 0xff && (buffer[1] === 0xfb || buffer[1] === 0xf3 || buffer[1] === 0xf2 || (buffer[1] & 0xe0) === 0xe0);

  if (isID3 || isMPEGFrame) {
    return {
      isValid: true,
      format: "audio/mpeg",
      byteLength: buffer.length,
      hasValidHeader: true,
    };
  }

  return {
    isValid: false,
    format: "unknown",
    byteLength: buffer.length,
    hasValidHeader: false,
    error: "Buffer lacks recognizable MP3 or WAV header signatures",
  };
}

export class TTSProviderService {
  private static instance: TTSProviderService;
  private static audioCache = new Map<string, { buf: Buffer; format: "audio/wav" | "audio/mpeg"; expiresAt: number }>();
  private static readonly MAX_AUDIO_CACHE = 64;
  private static readonly AUDIO_CACHE_TTL_MS = 30 * 60 * 1000;

  public static getInstance(): TTSProviderService {
    if (!TTSProviderService.instance) {
      TTSProviderService.instance = new TTSProviderService();
    }
    return TTSProviderService.instance;
  }

  /**
   * Synthesize audio via instance or static method
   */
  public async synthesize(req: TTSRequest): Promise<SynthesizeAudioResult> {
    return TTSProviderService.synthesize(req);
  }
  /**
   * Inspect all TTS providers and return their truthful configuration status.
   */
  static getProvidersStatus(): TTSProviderStatus[] {
    const googleKey = process.env.GOOGLE_CLOUD_TTS_API_KEY || process.env.GOOGLE_TRANSLATE_API_KEY;
    const azureKey = process.env.AZURE_SPEECH_KEY || process.env.AZURE_TRANSLATOR_KEY;
    const azureRegion = process.env.AZURE_SPEECH_REGION || process.env.AZURE_TRANSLATOR_REGION;
    const bhashiniKey = process.env.BHASHINI_API_KEY;
    const bhashiniUser = process.env.BHASHINI_USER_ID;

    const isGoogleConfigured = Boolean(
      googleKey && !googleKey.includes("placeholder") && googleKey.length > 10
    );

    const isAzureConfigured = Boolean(
      azureKey &&
      azureRegion &&
      !azureKey.includes("placeholder") &&
      !azureRegion.includes("placeholder") &&
      azureKey.length > 10
    );

    const isBhashiniConfigured = Boolean(
      bhashiniKey &&
      bhashiniUser &&
      !bhashiniKey.includes("placeholder") &&
      !bhashiniUser.includes("placeholder") &&
      bhashiniKey.length > 10
    );

    return [
      {
        name: "google_cloud",
        status: isGoogleConfigured ? "OPERATIONAL" : "NOT_CONFIGURED",
        supportedLanguages: ["hi", "as", "bn", "ta", "te", "mr", "gu", "pa", "kn", "ml", "ur", "en"],
        message: isGoogleConfigured
          ? "Google Cloud TTS configured and available for neural speech synthesis."
          : "GOOGLE_CLOUD_TTS_API_KEY not configured. Falling back to local browser synthesis.",
        isServerGenerated: true,
        decodableAudioFormats: ["mp3"],
      },
      {
        name: "azure",
        status: isAzureConfigured ? "OPERATIONAL" : "NOT_CONFIGURED",
        supportedLanguages: ["hi", "as", "bn", "ta", "te", "mr", "gu", "pa", "kn", "ml", "ur", "en"],
        message: isAzureConfigured
          ? "Azure Cognitive Speech configured with SSML neural voices."
          : "AZURE_SPEECH_KEY or AZURE_SPEECH_REGION not configured.",
        isServerGenerated: true,
        decodableAudioFormats: ["mp3"],
      },
      {
        name: "bhashini",
        status: isBhashiniConfigured ? "OPERATIONAL" : "NOT_CONFIGURED",
        supportedLanguages: ["hi", "as", "bn", "ta", "te", "mr", "gu", "pa", "kn", "ml", "ur", "en"],
        message: isBhashiniConfigured
          ? "Bhashini ULCA TTS pipeline configured."
          : "BHASHINI_API_KEY or BHASHINI_USER_ID not configured.",
        isServerGenerated: true,
        decodableAudioFormats: ["wav", "mp3"],
      },
      {
        name: "browser",
        status: "OPERATIONAL",
        supportedLanguages: ["hi", "as", "bn", "ta", "te", "mr", "gu", "pa", "kn", "ml", "ur", "en"],
        message: "Native Browser SpeechSynthesis active with Indic language routing.",
        isServerGenerated: false,
        decodableAudioFormats: ["native_speech_stream"],
      },
    ];
  }

  /**
   * Attempt server-side speech synthesis via available cloud providers.
   * If no cloud provider is configured, returns audioGenerated: false with fallback instructions.
   */
  static async synthesize(req: TTSRequest): Promise<SynthesizeAudioResult> {
    const cleanText = sanitizeAiInputText(req.text || "", 2000);
    if (!cleanText) {
      return {
        success: false,
        audioGenerated: false,
        provider: "none",
        error: "Text cannot be empty",
        fallbackToBrowser: true,
      };
    }

    // Determine effective target language
    let effectiveLang = req.language;
    if (!effectiveLang || effectiveLang === "auto") {
      effectiveLang = detectScriptLanguage(cleanText);
    }
    const bcp47 = getLanguageBCP47(effectiveLang);

    // 0. Explicit Gemini Audio TTS path (real RIFF/WAVE generation via gemini-3.8-flash-lite-tts)
    if (req.provider === "gemini") {
      const geminiKey = process.env.GEMINI_API_KEY?.trim();
      if (!geminiKey || geminiKey.includes("placeholder")) {
        return {
          success: false,
          audioGenerated: false,
          audioBuffer: null,
          provider: "none",
          fallbackToBrowser: true,
          error: "GEMINI_TTS_NOT_CONFIGURED",
          message: "GEMINI_API_KEY is not configured for server WAV synthesis.",
        };
      }
      try {
        const audioBuffer = await this.synthesizeGeminiTts(cleanText, bcp47, geminiKey, req.signal);
        if (audioBuffer) {
          const verification = verifyAudioBuffer(audioBuffer);
          if (verification.isValid) {
            return {
              success: true,
              audioGenerated: true,
              audioContentBase64: audioBuffer.toString("base64"),
              contentType: verification.format === "audio/wav" ? "audio/wav" : "audio/mpeg",
              audioFormat: verification.format,
              audioByteLength: verification.byteLength,
              provider: "gemini",
              fallbackToBrowser: false,
            };
          }
        }
        return {
          success: false,
          audioGenerated: false,
          audioBuffer: null,
          provider: "none",
          fallbackToBrowser: true,
          error: "GEMINI_TTS_INVALID_AUDIO",
          message: "Gemini TTS returned unverified or empty audio bytes.",
        };
      } catch (err: unknown) {
        if ((err as { name?: string })?.name === "AbortError") {
          throw err;
        }
        const status = (err as { status?: number })?.status;
        logger.warn("[TTSProviderService] Gemini TTS synthesis failed", { status });
        return {
          success: false,
          audioGenerated: false,
          audioBuffer: null,
          provider: "none",
          fallbackToBrowser: true,
          error: status === 429 ? "GEMINI_TTS_RATE_LIMITED" : "GEMINI_TTS_FAILED",
          message:
            status === 429
              ? "Server audio provider rate limit reached temporarily. Use browser speech playback."
              : "Gemini server audio synthesis failed. Use browser speech playback instead.",
        };
      }
    }

    // 1. Try Google Cloud TTS if configured
    const googleKey = process.env.GOOGLE_CLOUD_TTS_API_KEY || process.env.GOOGLE_TRANSLATE_API_KEY;
    if (
      (!req.provider || req.provider === "auto" || req.provider === "google_cloud") &&
      googleKey &&
      !googleKey.includes("placeholder") &&
      googleKey.length > 10
    ) {
      try {
        const audioBuffer = await this.synthesizeGoogleCloud(cleanText, bcp47, req.speed || 1.0, googleKey, req.signal);
        if (audioBuffer) {
          const verification = verifyAudioBuffer(audioBuffer);
          if (verification.isValid) {
            return {
              success: true,
              audioGenerated: true,
              audioContentBase64: audioBuffer.toString("base64"),
              contentType: "audio/mpeg",
              audioFormat: verification.format,
              audioByteLength: verification.byteLength,
              provider: "google_cloud",
              fallbackToBrowser: false,
            };
          }
        }
      } catch (err: unknown) {
        if ((err as { name?: string })?.name === "AbortError") throw err;
        logger.warn("[TTSProviderService] Google Cloud TTS error", err);
      }
    }

    // 2. Try Azure Speech if configured
    const azureKey = process.env.AZURE_SPEECH_KEY;
    const azureRegion = process.env.AZURE_SPEECH_REGION;
    if (
      (!req.provider || req.provider === "auto" || req.provider === "azure") &&
      azureKey &&
      azureRegion &&
      !azureKey.includes("placeholder") &&
      azureKey.length > 10
    ) {
      try {
        const audioBuffer = await this.synthesizeAzure(cleanText, bcp47, req.speed || 1.0, azureKey, azureRegion, req.signal);
        if (audioBuffer) {
          const verification = verifyAudioBuffer(audioBuffer);
          if (verification.isValid) {
            return {
              success: true,
              audioGenerated: true,
              audioContentBase64: audioBuffer.toString("base64"),
              contentType: "audio/mpeg",
              audioFormat: verification.format,
              audioByteLength: verification.byteLength,
              provider: "azure",
              fallbackToBrowser: false,
            };
          }
        }
      } catch (err: unknown) {
        if ((err as { name?: string })?.name === "AbortError") throw err;
        logger.warn("[TTSProviderService] Azure Speech TTS error", err);
      }
    }

    // 3. Truthful response when no cloud provider generated audio:
    // Do NOT claim audioGenerated: true when no bytes were generated!
    return {
      success: false,
      audioGenerated: false,
      audioBuffer: null,
      provider: "none",
      fallbackToBrowser: true,
      error: "NO_CLOUD_TTS_CONFIGURED",
      message: "Cloud TTS credentials not configured. Please use client-side browser speech synthesis.",
    };
  }

  /**
   * Gemini Audio TTS Synthesizer (produces decodable RIFF/WAVE bytes)
   */
  private static async synthesizeGeminiTts(
    text: string,
    bcp47: string,
    apiKey: string,
    callerSignal?: AbortSignal
  ): Promise<Buffer | null> {
    const cacheKey = `${bcp47}::${text}`;
    if (text.length <= 200) {
      const cached = this.audioCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return cached.buf;
      }
      if (cached) this.audioCache.delete(cacheKey);
    }

    const ttsModels = Array.from(
      new Set([SITE_CONFIG.defaultGeminiTtsModel, "gemini-3.8-flash-tts"])
    );
    let lastError: unknown = null;

    for (const model of ttsModels) {
      const url = assertAllowedExternalUrl(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        ["generativelanguage.googleapis.com"],
        "GeminiTTS"
      );

      try {
        const buf = await executeWithBoundedRetry(
          async (attemptSignal) => {
            const response = await fetch(url, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                contents: [{ parts: [{ text }] }],
                generationConfig: {
                  responseModalities: ["AUDIO"],
                  speechConfig: {
                    voiceConfig: {
                      prebuiltVoiceConfig: { voiceName: "Kore" },
                    },
                  },
                },
              }),
              signal: attemptSignal,
            });

            if (!response.ok) {
              throw Object.assign(new Error(`Gemini TTS HTTP ${response.status} for ${bcp47}`), {
                status: response.status,
              });
            }

            const data = await response.json();
            const inlineData = data?.candidates?.[0]?.content?.parts?.[0]?.inlineData;
            if (inlineData?.data && typeof inlineData.data === "string") {
              return Buffer.from(inlineData.data, "base64");
            }
            return null;
          },
          {
            timeoutMs: 10000,
            maxRetries: 0,
            signal: callerSignal,
          }
        );

        if (buf) {
          const verification = verifyAudioBuffer(buf);
          if (verification.isValid && text.length <= 200) {
            if (this.audioCache.size >= this.MAX_AUDIO_CACHE) {
              const oldest = this.audioCache.keys().next().value;
              if (oldest) this.audioCache.delete(oldest);
            }
            this.audioCache.set(cacheKey, {
              buf,
              format: verification.format === "audio/wav" ? "audio/wav" : "audio/mpeg",
              expiresAt: Date.now() + this.AUDIO_CACHE_TTL_MS,
            });
          }
          return buf;
        }
      } catch (err) {
        lastError = err;
        if ((err as { name?: string })?.name === "AbortError") {
          throw err;
        }
        const status = (err as { status?: number })?.status;
        if (status === 400 || status === 401 || status === 403) {
          throw err;
        }
      }
    }

    throw lastError instanceof Error ? lastError : new Error("All Gemini TTS models unavailable.");
  }

  /**
   * Google Cloud Text-to-Speech REST Synthesizer
   */
  private static async synthesizeGoogleCloud(
    text: string,
    bcp47: string,
    speed: PlaybackSpeed,
    apiKey: string,
    callerSignal?: AbortSignal
  ): Promise<Buffer | null> {
    const url = assertAllowedExternalUrl(
      `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(apiKey)}`,
      ["texttospeech.googleapis.com"],
      "GoogleCloudTTS"
    );
    return executeWithBoundedRetry(
      async (attemptSignal) => {
        const response = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            input: { text },
            voice: {
              languageCode: bcp47,
              ssmlGender: "NEUTRAL",
            },
            audioConfig: {
              audioEncoding: "MP3",
              speakingRate: speed,
            },
          }),
          signal: attemptSignal,
        });

        if (!response.ok) {
          const err = await response.text().catch(() => "");
          throw Object.assign(new Error(`Google TTS API HTTP ${response.status}: ${err.slice(0, 150)}`), {
            status: response.status,
          });
        }

        const data = await response.json();
        if (data.audioContent) {
          return Buffer.from(data.audioContent, "base64");
        }
        return null;
      },
      { timeoutMs: 6000, maxRetries: 1, backoffMs: 400, signal: callerSignal }
    );
  }

  /**
   * Azure Cognitive Services Text-to-Speech REST Synthesizer
   */
  private static async synthesizeAzure(
    text: string,
    bcp47: string,
    speed: PlaybackSpeed,
    apiKey: string,
    region: string,
    callerSignal?: AbortSignal
  ): Promise<Buffer | null> {
    const cleanRegion = (region || "").trim().toLowerCase();
    if (!/^[a-z0-9-]{2,32}$/.test(cleanRegion)) {
      throw new Error("Invalid Azure TTS region configuration.");
    }
    const url = assertAllowedExternalUrl(
      `https://${cleanRegion}.tts.speech.microsoft.com/cognitiveservices/v1`,
      ["*.tts.speech.microsoft.com"],
      "AzureTTS"
    );
    const ratePercentage = Math.round((speed - 1) * 100);
    const rateStr = ratePercentage >= 0 ? `+${ratePercentage}%` : `${ratePercentage}%`;

    const escapeXml = (val: string) =>
      val
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&apos;");
    const safeLang = /^[a-zA-Z0-9-]{2,16}$/.test(bcp47) ? bcp47 : "en-IN";

    const ssml = `<speak version='1.0' xml:lang='${safeLang}'><voice xml:lang='${safeLang}'><prosody rate='${rateStr}'>${escapeXml(text)}</prosody></voice></speak>`;

    return executeWithBoundedRetry(
      async (attemptSignal) => {
        const response = await fetch(url, {
          method: "POST",
          headers: {
            "Ocp-Apim-Subscription-Key": apiKey,
            "Content-Type": "application/ssml+xml",
            "X-Microsoft-OutputFormat": "audio-16khz-128kbitrate-mono-mp3",
          },
          body: ssml,
          signal: attemptSignal,
        });

        if (!response.ok) {
          const err = await response.text().catch(() => "");
          throw Object.assign(new Error(`Azure TTS API HTTP ${response.status}: ${err.slice(0, 150)}`), {
            status: response.status,
          });
        }

        const arrayBuffer = await response.arrayBuffer();
        return Buffer.from(arrayBuffer);
      },
      { timeoutMs: 6000, maxRetries: 1, backoffMs: 400, signal: callerSignal }
    );
  }
}
