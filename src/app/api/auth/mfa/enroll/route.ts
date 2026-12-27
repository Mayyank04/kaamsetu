import { NextResponse } from "next/server";
import { requireAuthenticatedUser, AuthError } from "@/lib/auth/server";
import { getUserMfaStatus, beginMfaEnrollment } from "@/server/auth/account-security";
import { isMandatoryMfaRole, isPrivilegedMfaRole } from "@/server/auth/mfa";

export async function GET() {
  try {
    const user = await requireAuthenticatedUser();
    const status = await getUserMfaStatus(user.id);
    return NextResponse.json({
      success: true,
      ...status,
      recommendedForRole: isPrivilegedMfaRole(user.role),
      mandatoryForRole: isMandatoryMfaRole(user.role),
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, code: err.code, message: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ success: false, message: "Unable to read MFA status." }, { status: 500 });
  }
}

export async function POST() {
  try {
    const user = await requireAuthenticatedUser();
    const label = user.phone || user.email || user.fullName || user.id.slice(0, 8);
    const enrollment = await beginMfaEnrollment(user.id, label);
    return NextResponse.json({
      success: true,
      message: "Scan the QR code in your authenticator app and enter the 6-digit code to activate MFA.",
      secret: enrollment.secret,
      otpauthUrl: enrollment.otpauthUrl,
      qrCodeDataUrl: enrollment.qrCodeDataUrl,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, code: err.code, message: err.message }, { status: err.statusCode });
    }
    return NextResponse.json(
      { success: false, message: "Unable to initialize MFA setup right now." },
      { status: 500 }
    );
  }
}
