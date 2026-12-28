/**
 * KAAMSETU — Truthful AI, Voice & Multilingual Capabilities Endpoint
 * Endpoint: GET /api/ai/capabilities
 *
 * Exposes ONLY non-secret server-side readiness booleans, active model IDs,
 * bundled local script coverage, and per-language speech/font metadata.
 * Never exposes API keys, tokens, or fabricated support claims.
 */

import { NextResponse } from "next/server";
import { isConfigured } from "@/lib/env";
import { SITE_CONFIG } from "@/lib/config/site";
import { ALL_TRANSLATION_CAPABILITIES } from "@/lib/translation/registry";
import { SPEECH_BCP47_MAP } from "@/lib/translation/speech";
import { TTSProviderService } from "@/lib/voice/tts-provider";
import { AI_QUOTA_POLICIES } from "@/server/domain/ai-guardrails";
import { getGeminiModelCandidates } from "@/lib/gemini/onboarding-extractor";

const BUNDLED_FONT_SCRIPTS = new Set([
  "Latin",
  "Devanagari",
  "Bengali-Assamese",
  "Bengali",
  "Tamil",
  "Telugu",
]);

const FULL_LOCALE_FILES = new Set([
  "en",
  "as",
  "bn",
  "brx",
  "gu",
  "hi",
  "kn",
  "ks",
  "ml",
  "mni",
  "mr",
  "ne",
  "or",
  "pa",
  "sa",
  "ta",
  "te",
  "ur",
]);

export async function GET() {
  const geminiConfigured = isConfigured.gemini;
  const ttsProviders = TTSProviderService.getProvidersStatus();

  const languages = Object.values(ALL_TRANSLATION_CAPABILITIES).map((cap) => {
    const bcp47 = SPEECH_BCP47_MAP[cap.code] || null;
    return {
      code: cap.code,
      name: cap.name,
      nativeName: cap.nativeName,
      script: cap.script,
      direction: cap.direction,
      bundledLocalFont: BUNDLED_FONT_SCRIPTS.has(cap.script),
      uiLocaleTier: FULL_LOCALE_FILES.has(cap.code) ? "full_file" : "partial_with_fallback",
      liveTextTranslation: geminiConfigured,
      offlineCorpusFallback: ["en", "as", "hi", "bn", "ta", "te", "mr", "gu", "pa"].includes(cap.code),
      browserSpeechBcp47: bcp47,
      serverWavTtsAvailable: geminiConfigured,
      manualInputFallbackAlwaysAvailable: true,
    };
  });

  return NextResponse.json(
    {
      success: true,
      timestamp: new Date().toISOString(),
      providers: {
        geminiText: {
          configured: geminiConfigured,
          status: geminiConfigured ? "CONFIGURED" : "NOT_CONFIGURED",
          primaryModel: getGeminiModelCandidates()[0] || SITE_CONFIG.defaultGeminiModel,
          fallbackModels: getGeminiModelCandidates().slice(1),
        },
        geminiAudioTts: {
          configured: geminiConfigured,
          status: geminiConfigured ? "CONFIGURED" : "NOT_CONFIGURED",
          model: SITE_CONFIG.defaultGeminiTtsModel,
          format: "audio/wav",
        },
        cloudTts: ttsProviders,
        offlineDeterministicCorpus: {
          configured: true,
          status: "OPERATIONAL",
        },
      },
      bundledLocalFontScripts: Array.from(BUNDLED_FONT_SCRIPTS),
      quotas: AI_QUOTA_POLICIES,
      summary: {
        totalListedLanguages: languages.length,
        fullLocaleFilesCount: languages.filter((l) => l.uiLocaleTier === "full_file").length,
        bundledLocalFontLanguagesCount: languages.filter((l) => l.bundledLocalFont).length,
        browserSpeechMappedCount: languages.filter((l) => Boolean(l.browserSpeechBcp47)).length,
      },
      languages,
    },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    }
  );
}
