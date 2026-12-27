import { NextRequest, NextResponse } from "next/server";
import { voiceClaimSubmissionSchema } from "@/schemas/voice.schema";
import { extractSkillsFromTranscript } from "@/lib/gemini/client";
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
        { success: false, error: rate.reason || "Too many AI extraction requests." },
        {
          status: rate.statusCode || 429,
          headers: rate.remainingSeconds ? { "Retry-After": String(rate.remainingSeconds) } : undefined,
        }
      );
    }

    const validated = await parseJsonBody(request, voiceClaimSubmissionSchema, { maxBytes: 32 * 1024 });

    const extraction = await extractSkillsFromTranscript(validated.transcript);

    return createSuccessResponse(extraction, {
      language: validated.language,
      charactersProcessed: validated.transcript.length,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
