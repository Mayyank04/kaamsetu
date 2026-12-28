import { NextRequest, NextResponse } from "next/server";
import { passwordResetSchema } from "@/schemas/auth.schema";
import { validatePasswordStrength } from "@/lib/auth/password";
import { consumePhoneVerificationProofAsync } from "@/lib/auth/otp-service";
import { createAdminClient } from "@/lib/supabase/admin";
import { isConfigured, isIsolatedDemoEnvironment } from "@/lib/env";
import { isDemoPersistenceAllowed, localDemoStore } from "@/lib/demo/local-demo-store";
import { validateIndianMobile } from "@/lib/utilities/phone";
import { updatePasswordAndInvalidateSessions } from "@/server/auth/account-security";
import { clearSessionCookie, extractClientIp } from "@/server/auth/cookie";
import { checkPersistentLoginRateLimit } from "@/lib/security/auth-rate-limiter";

export async function POST(request: NextRequest) {
  try {
    const clientIp = extractClientIp(request);

    let json: unknown;
    try {
      json = await request.json();
    } catch {
      return NextResponse.json({ success: false, code: "INVALID_PAYLOAD", message: "Invalid request payload." }, { status: 400 });
    }

    const parsed = passwordResetSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, code: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message || "Invalid password reset details." },
        { status: 400 }
      );
    }

    const { phone, verificationProof, newPassword } = parsed.data;

    const rateCheck = await checkPersistentLoginRateLimit(`pwreset:${phone}`, clientIp);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          success: false,
          code: "TOO_MANY_ATTEMPTS",
          message: rateCheck.reason || "Too many password reset attempts. Try again later.",
          retryAfterSeconds: rateCheck.retryAfterSeconds,
        },
        { status: 429, headers: { "Retry-After": String(rateCheck.retryAfterSeconds || 900) } }
      );
    }

    const strength = validatePasswordStrength(newPassword);
    if (!strength.valid) {
      return NextResponse.json(
        { success: false, code: "WEAK_PASSWORD", message: strength.errors[0] || "Password is too weak.", errors: strength.errors },
        { status: 400 }
      );
    }

    // Proof MUST be bound specifically to `intent: "password_reset"` and this exact normalized E.164 phone
    const proofRes = await consumePhoneVerificationProofAsync(verificationProof, phone, {
      expectedIntent: "password_reset",
    });
    if (!proofRes.valid) {
      return NextResponse.json(
        { success: false, code: "PHONE_VERIFICATION_REQUIRED", message: proofRes.error || "Verify your mobile number to reset your password." },
        { status: 401 }
      );
    }

    // Resolve target active account by normalized E.164 phone
    let targetUserId: string | null = null;
    const indian = validateIndianMobile(phone);
    const phoneCandidates = Array.from(new Set([phone, indian.valid ? indian.clean10 : ""].filter(Boolean)));
    const isStrictLiveProduction =
      process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();

    if (isConfigured.supabase) {
      try {
        const adminClient = createAdminClient();
        let { data: profile } = await adminClient
          .from("profiles")
          .select("id, account_status")
          .in("phone_e164", phoneCandidates)
          .limit(1)
          .maybeSingle();

        if (!profile) {
          const legacy = await adminClient
            .from("profiles")
            .select("id, account_status")
            .in("phone", phoneCandidates)
            .limit(1)
            .maybeSingle();
          profile = legacy.data;
        }

        if (profile) {
          if (profile.account_status && profile.account_status !== "active") {
            return NextResponse.json(
              { success: false, code: "ACCOUNT_INACTIVE", message: "This account is suspended or closed and cannot be reset." },
              { status: 403 }
            );
          }
          targetUserId = profile.id;
        }
      } catch {
        if (isStrictLiveProduction) {
          return NextResponse.json(
            { success: false, code: "DATABASE_UNAVAILABLE", message: "Password recovery service temporarily unavailable." },
            { status: 503 }
          );
        }
      }
    }

    if (!targetUserId && isDemoPersistenceAllowed()) {
      const demoAcc = localDemoStore.findAccountByPhone(phone);
      if (demoAcc) {
        if (demoAcc.account_status && demoAcc.account_status !== "active") {
          return NextResponse.json(
            { success: false, code: "ACCOUNT_INACTIVE", message: "This account is suspended or closed and cannot be reset." },
            { status: 403 }
          );
        }
        targetUserId = demoAcc.id;
      }
    }

    if (!targetUserId) {
      return NextResponse.json(
        { success: false, code: "ACCOUNT_NOT_FOUND", message: "No active account found for this mobile number." },
        { status: 404 }
      );
    }

    const updateRes = await updatePasswordAndInvalidateSessions({
      userId: targetUserId,
      newPassword,
      exceptSessionId: null, // Invalidate ALL sessions across EVERY device on password reset
      reason: "password_reset",
    });

    if (!updateRes.updated) {
      return NextResponse.json(
        { success: false, code: "PASSWORD_RESET_FAILED", message: updateRes.error || "Unable to update password." },
        { status: 503 }
      );
    }

    const response = NextResponse.json({
      success: true,
      message: "Password updated. All active sessions across your devices have been signed out. Please sign in with your new password.",
      revokedSessions: updateRes.revokedSessions,
      redirectUrl: "/login",
    });

    clearSessionCookie(response, request);
    return response;
  } catch {
    return NextResponse.json(
      { success: false, code: "INTERNAL_SERVER_ERROR", message: "Unable to complete password reset." },
      { status: 500 }
    );
  }
}
