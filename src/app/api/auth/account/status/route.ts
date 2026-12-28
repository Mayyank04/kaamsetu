import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser, requireAdmin, AuthError } from "@/lib/auth/server";
import { accountStatusChangeSchema } from "@/schemas/auth.schema";
import { verifyReauthProof } from "@/server/auth/mfa";
import { updateAccountLifecycleStatus } from "@/server/auth/account-security";
import { clearSessionCookie } from "@/server/auth/cookie";

export async function POST(request: NextRequest) {
  try {
    let json: unknown;
    try {
      json = await request.json();
    } catch {
      return NextResponse.json({ success: false, code: "INVALID_PAYLOAD", message: "Invalid JSON body." }, { status: 400 });
    }

    const parsed = accountStatusChangeSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, code: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message || "Invalid account action." },
        { status: 400 }
      );
    }

    const caller = await requireAuthenticatedUser();
    const isTargetingOther = Boolean(parsed.data.targetUserId && parsed.data.targetUserId !== caller.id);
    let targetUserId = caller.id;

    if (isTargetingOther) {
      // Only MFA-verified administrators may suspend or close another user's account
      await requireAdmin();
      targetUserId = parsed.data.targetUserId!;
    } else {
      // Self-service suspension or deletion requires recent reauthentication
      if (!parsed.data.reauthProof) {
        return NextResponse.json(
          { success: false, code: "REAUTH_REQUIRED", message: "Confirm your identity before suspending or deleting your account." },
          { status: 403 }
        );
      }
      const reauthCheck = verifyReauthProof(parsed.data.reauthProof, {
        userId: caller.id,
        sid: caller.sessionId,
        purpose: "account_status",
      });
      if (!reauthCheck.valid) {
        return NextResponse.json(
          { success: false, code: "REAUTH_REQUIRED", message: reauthCheck.error },
          { status: 403 }
        );
      }
    }

    const result = await updateAccountLifecycleStatus({
      targetUserId,
      action: parsed.data.action,
      reason: parsed.data.reason,
    });

    if (!result.success) {
      return NextResponse.json(
        { success: false, code: "ACCOUNT_STATUS_UPDATE_FAILED", message: result.error || "Unable to update account status." },
        { status: 503 }
      );
    }

    const response = NextResponse.json({
      success: true,
      targetUserId,
      accountStatus: parsed.data.action === "delete" ? "deleted" : "suspended",
      revokedSessions: result.revokedSessions,
      message:
        parsed.data.action === "delete"
          ? "Account closed and all active sessions signed out."
          : "Account suspended and all active sessions signed out.",
    });

    if (!isTargetingOther) {
      clearSessionCookie(response, request);
    }

    return response;
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, code: err.code, message: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ success: false, message: "Unable to process account status change." }, { status: 500 });
  }
}
