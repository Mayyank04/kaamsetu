import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/auth/server";
import { handleApiError } from "@/lib/error/handler";
import { consentDecisionSchema } from "@/schemas/privacy.schema";
import { PrivacyService } from "@/server/services/privacy.service";
import { extractClientIp } from "@/server/auth/cookie";

export async function GET() {
  try {
    const user = await requireAuthenticatedUser();
    const overview = await PrivacyService.getPrivacyOverview(user);
    return NextResponse.json(
      { success: true, data: overview },
      { status: 200, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser();
    const body = await request.json().catch(() => ({}));
    const parsed = consentDecisionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          code: "VALIDATION_ERROR",
          message: parsed.error.issues[0]?.message || "Invalid consent decision payload.",
        },
        { status: 400 }
      );
    }

    const clientIp = extractClientIp(request);
    const result = await PrivacyService.recordConsentDecision(user, parsed.data, clientIp);

    return NextResponse.json(
      {
        success: true,
        data: result,
        message:
          parsed.data.action === "withdrawn"
            ? result.sideEffects.directoryVisibilityChanged
              ? "Consent withdrawn and your public listing has been switched to private mode immediately."
              : "Consent withdrawal recorded in your append-only privacy ledger."
            : "Consent preference recorded.",
      },
      { status: 200, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
