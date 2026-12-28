/**
 * KAAMSETU — Voice Engine TTS API Route
 * Endpoint: /api/voice/tts
 */

import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { createZeroArgApiHandler, parseJsonBody } from "@/server/http/api-handler";
import { TranslationDomainService } from "@/server/services/translation.service";
import { ttsSynthesisRequestSchema } from "@/schemas/translation.schema";
import { TTSRequest, PlaybackSpeed } from "@/lib/voice/types";
import { ValidationError } from "@/lib/errors";
import { validatePublicUtilityRateLimit } from "@/lib/security/rate-limiter";
import { extractClientIp } from "@/server/auth/cookie";
import { buildQuotaHeaders, checkAiUsageQuota } from "@/server/domain/ai-guardrails";
import { logger } from "@/lib/security/privacy-logger";

export const GET = createZeroArgApiHandler(
  async () => {
    const providers = TranslationDomainService.getTtsProviderStatus();
    return NextResponse.json(
      {
        success: true,
        timestamp: new Date().toISOString(),
        providers,
        data: {
          providers,
        },
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  },
  { route: "/api/voice/tts" }
);

export async function POST(req: NextRequest) {
  try {
    const clientIp = extractClientIp(req);
    const rate = await validatePublicUtilityRateLimit("api:voice:tts", clientIp, 20, 60);
    if (!rate.allowed) {
      return NextResponse.json(
        {
          success: false,
          audioGenerated: false,
          error: rate.reason || "Too many speech synthesis requests. Please try again shortly.",
          fallbackToBrowser: true,
        },
        {
          status: rate.statusCode || 429,
          headers: {
            "Cache-Control": "no-store",
            ...(rate.remainingSeconds ? { "Retry-After": String(rate.remainingSeconds) } : {}),
          },
        }
      );
    }

    const input = await parseJsonBody(req, ttsSynthesisRequestSchema, { maxBytes: 16 * 1024 });

    const quota = checkAiUsageQuota("ai:tts", clientIp, input.text.length);
    if (!quota.allowed) {
      return NextResponse.json(
        {
          success: false,
          audioGenerated: false,
          error: quota.reason || "Speech synthesis usage quota reached. Please try browser playback.",
          fallbackToBrowser: true,
          retryAfterSeconds: quota.retryAfterSeconds,
        },
        {
          status: 429,
          headers: {
            "Cache-Control": "no-store",
            ...buildQuotaHeaders(quota),
          },
        }
      );
    }

    const requestedProvider = input.provider;
    const speedVal = (input.speed ?? input.speakingRate ?? 1.0) as PlaybackSpeed;
    const ttsRequest: TTSRequest = {
      text: input.text,
      language: input.language || input.languageCode || "auto",
      speed: speedVal,
      channel: input.channel,
      provider: requestedProvider,
      signal: req.signal,
    };

    const result = await TranslationDomainService.synthesizeSpeech(ttsRequest);
    const responseHeaders = {
      "Cache-Control": "no-store",
      ...buildQuotaHeaders(quota),
    };

    // Truthfulness invariant: If caller explicitly demanded a specific server provider (e.g. 'gemini')
    // and synthesis failed to generate verified decodable bytes, NEVER claim success: true!
    const isExplicitProviderFailure =
      Boolean(requestedProvider && requestedProvider !== "auto") && !result.audioGenerated;

    if (isExplicitProviderFailure) {
      return NextResponse.json(
        {
          timestamp: new Date().toISOString(),
          ...result,
          success: false,
          status: "provider_unavailable",
          fallbackReason: result.error,
        },
        { status: 503, headers: responseHeaders }
      );
    }

    return NextResponse.json(
      {
        timestamp: new Date().toISOString(),
        ...result,
        success: true,
        status: result.audioGenerated ? "synthesized" : "browser_fallback_required",
        fallbackReason: result.error,
      },
      { headers: responseHeaders }
    );
  } catch (error: unknown) {
    if ((error as { name?: string })?.name === "AbortError") {
      return NextResponse.json(
        {
          success: false,
          audioGenerated: false,
          error: "Speech synthesis cancelled.",
          fallbackToBrowser: true,
        },
        { status: 499, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (
      error instanceof ValidationError &&
      (error.statusCode === 413 || error.message.toLowerCase().includes("exceeds maximum allowed size"))
    ) {
      return NextResponse.json(
        {
          success: false,
          audioGenerated: false,
          error: error.message,
          fallbackToBrowser: false,
        },
        { status: 413, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (error instanceof ZodError || error instanceof ValidationError) {
      return NextResponse.json(
        {
          success: false,
          audioGenerated: false,
          error: "Text is required. Text parameter is required for speech synthesis.",
        },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    logger.error("[API /api/voice/tts] Synthesis failure", error);
    return NextResponse.json(
      {
        success: false,
        audioGenerated: false,
        error: "Speech synthesis failed",
        fallbackToBrowser: true,
      },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
