import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isConfigured } from "@/lib/env";
import { verifySessionToken } from "@/lib/auth/otp-service";
import { logoutRequestSchema } from "@/schemas/auth.schema";
import { clearSessionCookie, SESSION_COOKIE_NAME } from "@/server/auth/cookie";
import { revokeAllUserSessions, revokeSessionById } from "@/server/auth/session-store";

export async function POST(request: NextRequest) {
  try {
    let allDevices = false;
    if (request) {
      try {
        const text = await request.text();
        if (text.trim()) {
          const parsed = logoutRequestSchema.safeParse(JSON.parse(text));
          if (parsed.success) allDevices = parsed.data.allDevices;
        }
      } catch {
        // Optional body — treat empty or malformed body as single-device logout
      }
    }

    // Revoke server-side tracked session(s) immediately so stolen cookies stop working
    let revokedSessions = 0;
    const rawCookie = request?.cookies.get(SESSION_COOKIE_NAME)?.value;
    if (rawCookie) {
      const verified = verifySessionToken(rawCookie);
      if (verified?.userId) {
        if (allDevices) {
          revokedSessions = await revokeAllUserSessions(verified.userId, "logout_all_devices", null);
        } else if (verified.sid) {
          const ok = await revokeSessionById(verified.sid, verified.userId, "user_logout");
          revokedSessions = ok ? 1 : 0;
        }
      }
    }

    if (isConfigured.supabase) {
      try {
        const supabase = await createServerSupabaseClient();
        await supabase.auth.signOut({ scope: allDevices ? "global" : "local" });
      } catch (err) {
        console.warn("Supabase sign out error:", err);
      }
    }

    const response = NextResponse.json({
      success: true,
      message: allDevices ? "Signed out of all devices successfully." : "Signed out successfully.",
      allDevices,
      revokedSessions,
      redirectUrl: "/",
    });

    clearSessionCookie(response, request);
    return response;
  } catch {
    return NextResponse.json(
      { success: false, message: "Error during sign out" },
      { status: 500 }
    );
  }
}
