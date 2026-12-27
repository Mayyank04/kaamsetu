import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser, AuthError } from "@/lib/auth/server";
import { reauthProtectedActionSchema } from "@/schemas/auth.schema";
import { verifyReauthProof } from "@/server/auth/mfa";
import { regenerateUserRecoveryCodes } from "@/server/auth/account-security";

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser();

    let json: unknown;
    try {
      json = await request.json();
    } catch {
      return NextResponse.json({ success: false, code: "INVALID_PAYLOAD", message: "Invalid JSON body." }, { status: 400 });
    }

    const parsed = reauthProtectedActionSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, code: "REAUTH_REQUIRED", message: "Recent reauthentication is required to regenerate recovery codes." },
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
        { success: false, code: "REAUTH_REQUIRED", message: reauthCheck.error },
        { status: 403 }
      );
    }

    const recoveryCodes = await regenerateUserRecoveryCodes(user.id);
    return NextResponse.json({
      success: true,
      message: "New recovery codes generated. Previous unused recovery codes are no longer valid.",
      recoveryCodes,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, code: err.code, message: err.message }, { status: err.statusCode });
    }
    return NextResponse.json(
      { success: false, message: err instanceof Error ? err.message : "Unable to regenerate recovery codes." },
      { status: 400 }
    );
  }
}
