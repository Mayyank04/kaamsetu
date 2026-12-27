import { NextRequest, NextResponse } from "next/server";
import { onboardingExtractionRequestSchema } from "@/schemas/onboarding.schema";
import { extractOnboardingProfile } from "@/lib/gemini/onboarding-extractor";
import { handleApiError, createSuccessResponse } from "@/lib/error/handler";
import { parseJsonBody } from "@/server/http/api-handler";
import { validatePublicUtilityRateLimit } from "@/lib/security/rate-limiter";
import { extractClientIp } from "@/server/auth/cookie";

export async function POST(request: NextRequest) {
  try {
    const clientIp = extractClientIp(request);
    const rate = await validatePublicUtilityRateLimit("api:ai:extract", clientIp, 15, 60);
    if (!rate.allowed) {
      return NextResponse.json(
        { success: false, error: rate.reason || "Too many onboarding extraction requests." },
        {
          status: rate.statusCode || 429,
          headers: rate.remainingSeconds ? { "Retry-After": String(rate.remainingSeconds) } : undefined,
        }
      );
    }

    const validatedInput = await parseJsonBody(request, onboardingExtractionRequestSchema, {
      maxBytes: 32 * 1024,
    });

    const extraction = await extractOnboardingProfile(validatedInput);

    return createSuccessResponse(extraction, {
      language: validatedInput.language,
      inputMode: validatedInput.inputMode,
      charCount: validatedInput.transcript.length,
      processedAt: new Date().toISOString(),
    });
  } catch (error) {
    return handleApiError(error);
  }
}
