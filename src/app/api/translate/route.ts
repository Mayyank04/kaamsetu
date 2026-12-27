import { NextRequest, NextResponse } from "next/server";
import { translationService } from "@/lib/translation/service";
import { TranslationRequest } from "@/lib/translation/types";
import { validatePublicUtilityRateLimit } from "@/lib/security/rate-limiter";
import { extractClientIp } from "@/server/auth/cookie";
import { logger } from "@/lib/security/privacy-logger";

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
          headers: rate.remainingSeconds ? { "Retry-After": String(rate.remainingSeconds) } : undefined,
        }
      );
    }

    const rawText = await req.text();
    if (Buffer.byteLength(rawText, "utf8") > MAX_TRANSLATE_BODY_BYTES) {
      return NextResponse.json(
        { success: false, error: "Request payload exceeds 32KB limit." },
        { status: 413 }
      );
    }

    let body: Record<string, unknown>;
    try {
      body = JSON.parse(rawText);
    } catch {
      return NextResponse.json(
        { success: false, error: "Malformed JSON body." },
        { status: 400 }
      );
    }

    if (!body.text || typeof body.text !== "string") {
      return NextResponse.json(
        { success: false, error: "Text string is required for translation." },
        { status: 400 }
      );
    }

    if (!body.targetLanguage || typeof body.targetLanguage !== "string") {
      return NextResponse.json(
        { success: false, error: "Target language code is required." },
        { status: 400 }
      );
    }

    if (body.text.length > 5000) {
      return NextResponse.json(
        { success: false, error: "Text exceeds maximum 5,000-character limit." },
        { status: 400 }
      );
    }

    const translationRequest: TranslationRequest = {
      text: body.text,
      sourceLanguage: (typeof body.sourceLanguage === "string" ? body.sourceLanguage : "auto") as TranslationRequest["sourceLanguage"],
      targetLanguage: body.targetLanguage as TranslationRequest["targetLanguage"],
      provider: typeof body.provider === "string" ? (body.provider as TranslationRequest["provider"]) : undefined,
      contentType: (typeof body.contentType === "string" ? body.contentType : "general") as TranslationRequest["contentType"],
      isPrivate: Boolean(body.isPrivate),
      includeTransliteration: body.includeTransliteration !== undefined ? Boolean(body.includeTransliteration) : true,
      includeEnglishMeaning: body.includeEnglishMeaning !== undefined ? Boolean(body.includeEnglishMeaning) : true,
    };

    const result = await translationService.translate(translationRequest);

    return NextResponse.json({
      success: true,
      data: result,
    });
  } catch (error: unknown) {
    logger.error("[API /api/translate] Translation error", error);
    return NextResponse.json(
      {
        success: false,
        error: "Translation service could not complete this request.",
      },
      { status: 500 }
    );
  }
}
