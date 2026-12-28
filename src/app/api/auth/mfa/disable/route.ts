import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser, AuthError } from "@/lib/auth/server";
import { reauthProtectedActionSchema } from "@/schemas/auth.schema";
import { verifyReauthProof, isMandatoryMfaRole } from "@/server/auth/mfa";
import { disableUserMfa } from "@/server/auth/account-security";

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser();

    if (isMandatoryMfaRole(user.role)) {
      return NextResponse.json(
        {
          success: false,
          code: "MFA_MANDATORY_FOR_ROLE",
          message: "Two-factor authentication is mandatory for administrative accounts and cannot be disabled.",
        },
        { status: 403 }
      );
    }

    let json: unknown;
    try {
      json = await request.json();
    } catch {
      return NextResponse.json({ success: false, code: "INVALID_PAYLOAD", message: "Invalid JSON body." }, { status: 400 });
    }

    const parsed = reauthProtectedActionSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, code: "REAUTH_REQUIRED", message: parsed.error.issues[0]?.message || "Reauthentication required." },
        { status: 403 }
      );
    }

    const reauthCheck = verifyReauthProof(parsed.data.reauthProof, {
      userId: user.id,
      sid: user.sessionId,
      purpose: "mfa_manage",
    });
    if (!reauthCheck.valid) {
      return NextResponse.json(
        { success: false, code: "REAUTH_REQUIRED", message: reauthCheck.error || "Please reauthenticate before disabling MFA." },
        { status: 403 }
      );
    }

    await disableUserMfa(user.id);
    return NextResponse.json({
      success: true,
      mfaEnabled: false,
      message: "Two-factor authentication has been disabled on your account.",
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, code: err.code, message: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ success: false, message: "Unable to disable MFA." }, { status: 500 });
  }
}
