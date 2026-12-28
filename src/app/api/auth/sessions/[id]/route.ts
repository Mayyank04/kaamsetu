import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser, AuthError } from "@/lib/auth/server";
import { revokeSessionById } from "@/server/auth/session-store";
import { clearSessionCookie } from "@/server/auth/cookie";

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthenticatedUser();
    const { id: targetSessionId } = await context.params;

    if (!targetSessionId || targetSessionId.length < 8) {
      return NextResponse.json({ success: false, code: "INVALID_SESSION_ID", message: "Invalid session ID." }, { status: 400 });
    }

    // Strict IDOR protection: revokeSessionById enforces user_id === user.id
    const revoked = await revokeSessionById(targetSessionId, user.id, "device_revoked");
    if (!revoked) {
      return NextResponse.json(
        { success: false, code: "SESSION_NOT_FOUND", message: "Active session not found for your account." },
        { status: 404 }
      );
    }

    const revokedCurrent = Boolean(user.sessionId && user.sessionId === targetSessionId);
    const response = NextResponse.json({
      success: true,
      revokedSessionId: targetSessionId,
      revokedCurrent,
      message: revokedCurrent ? "Current session signed out." : "Device session signed out.",
    });

    if (revokedCurrent) {
      clearSessionCookie(response, request);
    }

    return response;
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, code: err.code, message: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ success: false, message: "Unable to revoke session." }, { status: 500 });
  }
}
