import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { translationService } from "@/lib/translation/service";
import { TranslationRequest } from "@/lib/translation/types";
import { translationRequestSchema } from "@/schemas/translation.schema";
import { validatePublicUtilityRateLimit } from "@/lib/security/rate-limiter";
import { extractClientIp } from "@/server/auth/cookie";
import { logger } from "@/lib/security/privacy-logger";
import { buildQuotaHeaders, checkAiUsageQuota } from "@/server/domain/ai-guardrails";
import { parseJsonBody } from "@/server/http/api-handler";
import { ValidationError } from "@/lib/errors";

const MAX_TRANSLATE_BODY_BYTES = 32 * 1024;

export async function POST(req: NextRequest) {
  try {
    const clientIp = extractClientIp(req);
    const rate = await validatePublicUtilityRateLimit("api:translate", clientIp, 30, 60);
    if (!rate.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: rate.reason || "Too many translation requests. Please slow down.",
          retryAfterSeconds: rate.remainingSeconds,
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

    const input = await parseJsonBody(req, translationRequestSchema, {
      maxBytes: MAX_TRANSLATE_BODY_BYTES,
    });

    const quota = checkAiUsageQuota("ai:translate", clientIp, input.text.length);
    if (!quota.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: quota.reason || "Translation usage quota reached. Please try again later.",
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

    const translationRequest: TranslationRequest = {
      text: input.text,
      sourceLanguage: (input.sourceLanguage || "auto") as TranslationRequest["sourceLanguage"],
      targetLanguage: input.targetLanguage as TranslationRequest["targetLanguage"],
      provider: input.provider,
      contentType: (input.contentType || "general") as TranslationRequest["contentType"],
      isPrivate: Boolean(input.isPrivate),
      includeTransliteration: input.includeTransliteration,
      includeEnglishMeaning: input.includeEnglishMeaning,
      signal: req.signal,
    };

    const result = await translationService.translate(translationRequest);

    const headers: Record<string, string> = {
      ...buildQuotaHeaders(quota),
      "Cache-Control": input.isPrivate ? "no-store, private" : "no-store",
    };

    return NextResponse.json(
      {
        success: true,
        degraded: Boolean(result.isFallback || result.isUntranslated),
        untranslated: Boolean(result.isUntranslated),
        isPrivate: Boolean(input.isPrivate),
        data: result,
      },
      { headers }
    );
  } catch (error: unknown) {
    if ((error as { name?: string })?.name === "AbortError") {
      return NextResponse.json(
        { success: false, error: "Translation request was cancelled." },
        { status: 499, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (error instanceof ValidationError) {
      const isTooLarge =
        error.statusCode === 413 || error.message.toLowerCase().includes("exceeds maximum allowed size");
      const status = isTooLarge ? 413 : 400;
      return NextResponse.json(
        { success: false, error: error.message },
        { status, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (error instanceof ZodError) {
      const firstMsg = error.errors[0]?.message || "Invalid translation request payload.";
      return NextResponse.json(
        { success: false, error: firstMsg },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (error instanceof Error && (error.message.includes("not registered") || error.message.includes("not supported"))) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    logger.error("[API /api/translate] Translation error", error);
    return NextResponse.json(
      {
        success: false,
        error: "Translation service could not complete this request.",
      },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
