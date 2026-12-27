import { NextRequest, NextResponse } from "next/server";
import { voiceClaimSubmissionSchema } from "@/schemas/voice.schema";
import { extractSkillsFromTranscript } from "@/lib/gemini/client";
import { handleApiError, createSuccessResponse } from "@/lib/error/handler";
import { parseJsonBody } from "@/server/http/api-handler";
import { validatePublicUtilityRateLimit } from "@/lib/security/rate-limiter";
import { extractClientIp } from "@/server/auth/cookie";
import { buildQuotaHeaders, checkAiUsageQuota } from "@/server/domain/ai-guardrails";

export async function POST(request: NextRequest) {
  try {
    const clientIp = extractClientIp(request);
    const rate = await validatePublicUtilityRateLimit("api:ai:extract", clientIp, 15, 60);
    if (!rate.allowed) {
      return NextResponse.json(
        { success: false, error: rate.reason || "Too many AI extraction requests." },
        {
          status: rate.statusCode || 429,
          headers: {
            "Cache-Control": "no-store",
            ...(rate.remainingSeconds ? { "Retry-After": String(rate.remainingSeconds) } : {}),
          },
        }
      );
    }

    const validated = await parseJsonBody(request, voiceClaimSubmissionSchema, { maxBytes: 32 * 1024 });

    const quota = checkAiUsageQuota("ai:extract", clientIp, validated.transcript.length);
    if (!quota.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "AI_QUOTA_EXCEEDED",
            message: quota.reason || "AI extraction usage quota reached. Please try again later.",
          },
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

    const extraction = await extractSkillsFromTranscript(validated.transcript, {
      signal: request.signal,
    });

    const response = createSuccessResponse(extraction, {
      language: validated.language,
      charactersProcessed: validated.transcript.length,
      requiresUserConfirmation: true,
      quotaRemainingCharsDay: quota.remainingCharsDay,
    });

    response.headers.set("Cache-Control", "no-store");
    for (const [k, v] of Object.entries(buildQuotaHeaders(quota))) {
      response.headers.set(k, v);
    }
    return response;
  } catch (error) {
    if ((error as { name?: string })?.name === "AbortError") {
      return NextResponse.json(
        { success: false, error: { code: "REQUEST_ABORTED", message: "Extraction request was cancelled." } },
        { status: 499, headers: { "Cache-Control": "no-store" } }
      );
    }
    if (error instanceof Error && error.message.toLowerCase().includes("exceeds maximum allowed size")) {
      return NextResponse.json(
        { success: false, error: { code: "PAYLOAD_TOO_LARGE", message: error.message } },
        { status: 413, headers: { "Cache-Control": "no-store" } }
      );
    }
    return handleApiError(error);
  }
}
