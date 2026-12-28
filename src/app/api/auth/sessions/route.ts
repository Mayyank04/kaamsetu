import { NextResponse } from "next/server";
import { requireAuthenticatedUser, AuthError } from "@/lib/auth/server";
import { listActiveUserSessions } from "@/server/auth/session-store";

export async function GET() {
  try {
    const user = await requireAuthenticatedUser();
    const sessions = await listActiveUserSessions(user.id, user.sessionId);
    return NextResponse.json({
      success: true,
      currentSessionId: user.sessionId || null,
      sessions,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, code: err.code, message: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ success: false, message: "Unable to load active sessions." }, { status: 500 });
  }
}
