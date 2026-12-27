import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/auth/server";
import { handleApiError } from "@/lib/error/handler";
import { selfServiceDeletionSchema } from "@/schemas/privacy.schema";
import { verifyReauthProof } from "@/server/auth/mfa";
import { clearSessionCookie, extractClientIp } from "@/server/auth/cookie";
import { PrivacyService } from "@/server/services/privacy.service";

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser();
    const body = await request.json().catch(() => ({}));
    const parsed = selfServiceDeletionSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          code: "VALIDATION_ERROR",
          message: parsed.error.issues[0]?.message || "Invalid deletion request.",
        },
        { status: 400 }
      );
    }

    const reauthCheck = verifyReauthProof(parsed.data.reauthProof, {
      userId: user.id,
      sid: user.sessionId,
      purpose: "account_status",
    });

    if (!reauthCheck.valid) {
      return NextResponse.json(
        {
          success: false,
          code: "REAUTH_REQUIRED",
          message: reauthCheck.error || "Confirm your current password before deleting your account.",
        },
        { status: 403 }
      );
    }

    const clientIp = extractClientIp(request);
    const result = await PrivacyService.executeSelfServiceAccountDeletion(
      user,
      parsed.data,
      clientIp
    );

    const response = NextResponse.json(
      {
        success: true,
        data: result,
        message:
          "Your account has been permanently closed, public listings unpublished, personal fields scrubbed, and all active sessions signed out.",
      },
      { status: 200, headers: { "Cache-Control": "no-store, max-age=0" } }
    );

    clearSessionCookie(response, request);
    return response;
  } catch (err) {
    return handleApiError(err);
  }
}
