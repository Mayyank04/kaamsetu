import { NextRequest, NextResponse } from "next/server";
import { translationService } from "@/lib/translation/service";
import { validatePublicUtilityRateLimit } from "@/lib/security/rate-limiter";
import { extractClientIp } from "@/server/auth/cookie";
import { logger } from "@/lib/security/privacy-logger";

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
          headers: rate.remainingSeconds ? { "Retry-After": String(rate.remainingSeconds) } : undefined,
        }
      );
    }

    const rawText = await req.text();
    if (Buffer.byteLength(rawText, "utf8") > MAX_DETECT_BODY_BYTES) {
      return NextResponse.json(
        { success: false, error: "Request payload exceeds 16KB limit." },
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
        { success: false, error: "Text string is required for language detection." },
        { status: 400 }
      );
    }

    if (body.text.length > 5000) {
      return NextResponse.json(
        { success: false, error: "Text exceeds maximum 5,000-character limit." },
        { status: 400 }
      );
    }

    const detection = await translationService.detectLanguage(body.text);

    return NextResponse.json({
      success: true,
      data: detection,
    });
  } catch (error: unknown) {
    logger.error("[API /api/translate/detect] Error", error);
    return NextResponse.json(
      { success: false, error: "Language detection failed." },
      { status: 500 }
    );
  }
}
