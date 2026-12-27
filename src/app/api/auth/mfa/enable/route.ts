import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser, AuthError } from "@/lib/auth/server";
import { mfaEnableSchema } from "@/schemas/auth.schema";
import { confirmAndEnableMfa } from "@/server/auth/account-security";
import { createTrackedSession } from "@/server/auth/session-store";
import { setSessionCookie } from "@/server/auth/cookie";

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser();

    let json: unknown;
    try {
      json = await request.json();
    } catch {
      return NextResponse.json({ success: false, code: "INVALID_PAYLOAD", message: "Invalid JSON body." }, { status: 400 });
    }

    const parsed = mfaEnableSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, code: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message || "Invalid 6-digit code." },
        { status: 400 }
      );
    }

    const result = await confirmAndEnableMfa(user.id, parsed.data.code, user.sessionId);
    if (!result.success) {
      return NextResponse.json(
        { success: false, code: "MFA_INVALID_CODE", message: result.error || "Invalid authenticator code." },
        { status: 400 }
      );
    }

    // Rotate session cookie so current session carries mfaVerified = true immediately
    const { sessionId, sessionToken } = await createTrackedSession({
      userId: user.id,
      role: user.role,
      phone: user.phone,
      email: user.email ?? null,
      fullName: user.fullName,
      phoneVerified: user.phoneVerificationStatus === "sms_verified",
      phoneVerificationStatus: user.phoneVerificationStatus || "sandbox_verified",
      mfaVerified: true,
      request,
    });

    const response = NextResponse.json({
      success: true,
      message: "Two-factor authentication is now enabled. Save these single-use recovery codes in a safe place.",
      mfaEnabled: true,
      sessionId,
      recoveryCodes: result.recoveryCodes || [],
    });

    setSessionCookie(response, sessionToken, request, user.role);
    return response;
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, code: err.code, message: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ success: false, message: "Failed to enable MFA." }, { status: 500 });
  }
}
