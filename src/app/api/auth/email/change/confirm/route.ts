import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser, AuthError } from "@/lib/auth/server";
import { emailChangeConfirmSchema } from "@/schemas/auth.schema";
import { confirmVerifiedEmailChange } from "@/server/auth/account-security";

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser();

    let json: unknown;
    try {
      json = await request.json();
    } catch {
      return NextResponse.json({ success: false, code: "INVALID_PAYLOAD", message: "Invalid JSON body." }, { status: 400 });
    }

    const parsed = emailChangeConfirmSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, code: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message || "Enter the 6-digit verification code." },
        { status: 400 }
      );
    }

    const result = await confirmVerifiedEmailChange(user.id, parsed.data.code);
    if (!result.success) {
      return NextResponse.json(
        { success: false, code: "EMAIL_VERIFY_FAILED", message: result.error },
        { status: result.statusCode }
      );
    }

    return NextResponse.json({
      success: true,
      email: result.email,
      emailVerified: true,
      message: "Email address verified and saved to your account.",
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, code: err.code, message: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ success: false, message: "Unable to confirm email change." }, { status: 500 });
  }
}
