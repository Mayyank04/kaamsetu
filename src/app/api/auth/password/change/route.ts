import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser, AuthError } from "@/lib/auth/server";
import { passwordChangeSchema } from "@/schemas/auth.schema";
import { validatePasswordStrength } from "@/lib/auth/password";
import { verifyReauthProof } from "@/server/auth/mfa";
import { updatePasswordAndInvalidateSessions } from "@/server/auth/account-security";

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser();

    let json: unknown;
    try {
      json = await request.json();
    } catch {
      return NextResponse.json({ success: false, code: "INVALID_PAYLOAD", message: "Invalid JSON body." }, { status: 400 });
    }

    const parsed = passwordChangeSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, code: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message || "Invalid password change request." },
        { status: 400 }
      );
    }

    const reauthCheck = verifyReauthProof(parsed.data.reauthProof, {
      userId: user.id,
      sid: user.sessionId,
      purpose: "password_change",
    });
    if (!reauthCheck.valid) {
      return NextResponse.json(
        { success: false, code: "REAUTH_REQUIRED", message: reauthCheck.error },
        { status: 403 }
      );
    }

    const strength = validatePasswordStrength(parsed.data.newPassword);
    if (!strength.valid) {
      return NextResponse.json(
        { success: false, code: "WEAK_PASSWORD", message: strength.errors[0] || "Password is too weak.", errors: strength.errors },
        { status: 400 }
      );
    }

    const updateRes = await updatePasswordAndInvalidateSessions({
      userId: user.id,
      newPassword: parsed.data.newPassword,
      exceptSessionId: parsed.data.signOutOtherDevices ? user.sessionId || null : user.sessionId || null,
      reason: "password_change",
    });

    if (!updateRes.updated) {
      return NextResponse.json(
        { success: false, code: "PASSWORD_CHANGE_FAILED", message: updateRes.error || "Unable to update password." },
        { status: 503 }
      );
    }

    return NextResponse.json({
      success: true,
      message: "Password updated successfully. Other active sessions have been signed out.",
      revokedSessions: updateRes.revokedSessions,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, code: err.code, message: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ success: false, message: "Unable to change password." }, { status: 500 });
  }
}
