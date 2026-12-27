import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { translationService } from "@/lib/translation/service";
import { languageDetectRequestSchema } from "@/schemas/translation.schema";
import { validatePublicUtilityRateLimit } from "@/lib/security/rate-limiter";
import { extractClientIp } from "@/server/auth/cookie";
import { logger } from "@/lib/security/privacy-logger";
import { buildQuotaHeaders, checkAiUsageQuota } from "@/server/domain/ai-guardrails";
import { parseJsonBody } from "@/server/http/api-handler";
import { ValidationError } from "@/lib/errors";

const MAX_DETECT_BODY_BYTES = 16 * 1024;

export async function POST(req: NextRequest) {
  try {
    const clientIp = extractClientIp(req);
    const rate = await validatePublicUtilityRateLimit("api:translate:detect", clientIp, 60, 60);
    if (!rate.allowed) {
      return NextResponse.json(
        { success: false, error: rate.reason || "Too many detection requests." },
        {
          status: rate.statusCode || 429,
          headers: {
            "Cache-Control": "no-store",
            ...(rate.remainingSeconds ? { "Retry-After": String(rate.remainingSeconds) } : {}),
          },
        }
      );
    }

    const input = await parseJsonBody(req, languageDetectRequestSchema, {
      maxBytes: MAX_DETECT_BODY_BYTES,
    });

    const quota = checkAiUsageQuota("ai:detect", clientIp, input.text.length);
    if (!quota.allowed) {
      return NextResponse.json(
        { success: false, error: quota.reason || "Detection quota exceeded." },
        {
          status: 429,
          headers: {
            "Cache-Control": "no-store",
            ...buildQuotaHeaders(quota),
          },
        }
      );
    }

    const detection = await translationService.detectLanguage(input.text);

    return NextResponse.json(
      {
        success: true,
        data: detection,
      },
      {
        headers: {
          "Cache-Control": "no-store",
          ...buildQuotaHeaders(quota),
        },
      }
    );
  } catch (error: unknown) {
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
      return NextResponse.json(
        { success: false, error: error.errors[0]?.message || "Text string is required for language detection." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }
    logger.error("[API /api/translate/detect] Error", error);
    return NextResponse.json(
      { success: false, error: "Language detection failed." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
