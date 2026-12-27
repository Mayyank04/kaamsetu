import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser, AuthError } from "@/lib/auth/server";
import { emailChangeRequestSchema } from "@/schemas/auth.schema";
import { verifyReauthProof } from "@/server/auth/mfa";
import { requestVerifiedEmailChange } from "@/server/auth/account-security";

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser();

    let json: unknown;
    try {
      json = await request.json();
    } catch {
      return NextResponse.json({ success: false, code: "INVALID_PAYLOAD", message: "Invalid request payload." }, { status: 400 });
    }

    const parsed = emailChangeRequestSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, code: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message || "Enter a valid email address." },
        { status: 400 }
      );
    }

    const reauthCheck = verifyReauthProof(parsed.data.reauthProof, {
      userId: user.id,
      sid: user.sessionId,
      purpose: "email_change",
    });
    if (!reauthCheck.valid) {
      return NextResponse.json(
        { success: false, code: "REAUTH_REQUIRED", message: reauthCheck.error },
        { status: 403 }
      );
    }

    const res = await requestVerifiedEmailChange(user.id, parsed.data.newEmail);
    return NextResponse.json(
      {
        success: res.success,
        code: res.code,
        message: res.message,
        isSandbox: res.isSandbox,
        sandboxCode: res.sandboxCode,
      },
      { status: res.statusCode }
    );
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, code: err.code, message: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ success: false, message: "Unable to initiate email verification." }, { status: 500 });
  }
}
