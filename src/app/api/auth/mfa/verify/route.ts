import { NextRequest, NextResponse } from "next/server";
import { mfaVerifyLoginSchema } from "@/schemas/auth.schema";
import { verifyMfaChallengeToken } from "@/server/auth/mfa";
import { verifyUserMfaChallenge } from "@/server/auth/account-security";
import { createTrackedSession } from "@/server/auth/session-store";
import { setSessionCookie, extractClientIp } from "@/server/auth/cookie";
import {
  checkPersistentLoginRateLimit,
  recordFailedLoginAttempt,
  clearLoginAttempts,
} from "@/lib/security/auth-rate-limiter";
import { sanitizeRedirectUrl } from "@/lib/security/redirect";

export async function POST(request: NextRequest) {
  try {
    const clientIp = extractClientIp(request);

    let json: unknown;
    try {
      json = await request.json();
    } catch {
      return NextResponse.json({ success: false, code: "INVALID_PAYLOAD", message: "Invalid request payload." }, { status: 400 });
    }

    const parsed = mfaVerifyLoginSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, code: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message || "Invalid MFA input." },
        { status: 400 }
      );
    }

    // Validate signature & expiry before checking code (do not consume yet so typo can retry within rate limit)
    const challengeCheck = verifyMfaChallengeToken(parsed.data.mfaChallengeToken, { consume: false });
    if (!challengeCheck.valid || !challengeCheck.payload) {
      return NextResponse.json(
        { success: false, code: "MFA_CHALLENGE_INVALID", message: challengeCheck.error || "MFA session expired. Please sign in again." },
        { status: 401 }
      );
    }

    const challenge = challengeCheck.payload;
    const rateKey = `mfa:${challenge.userId}`;
    const rateCheck = await checkPersistentLoginRateLimit(rateKey, clientIp);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          success: false,
          code: "TOO_MANY_ATTEMPTS",
          message: rateCheck.reason || "Too many failed verification attempts. Try again later.",
          retryAfterSeconds: rateCheck.retryAfterSeconds,
        },
        {
          status: 429,
          headers: { "Retry-After": String(rateCheck.retryAfterSeconds || 900) },
        }
      );
    }

    const mfaRes = await verifyUserMfaChallenge(
      challenge.userId,
      parsed.data.code,
      parsed.data.useRecoveryCode
    );

    if (!mfaRes.valid) {
      recordFailedLoginAttempt(rateKey, clientIp);
      return NextResponse.json(
        { success: false, code: "MFA_INVALID_CODE", message: mfaRes.error || "Invalid verification code." },
        { status: 401 }
      );
    }

    // Consume challenge token atomically so it cannot be replayed
    const consumeRes = verifyMfaChallengeToken(parsed.data.mfaChallengeToken, { consume: true });
    if (!consumeRes.valid) {
      return NextResponse.json(
        { success: false, code: "MFA_CHALLENGE_REPLAYED", message: "This MFA challenge has already been completed." },
        { status: 401 }
      );
    }

    clearLoginAttempts(rateKey, clientIp);

    // Mint brand-new MFA-verified tracked session (anti-session-fixation)
    const { sessionId, sessionToken } = await createTrackedSession({
      userId: challenge.userId,
      role: challenge.role,
      phone: challenge.phone,
      email: challenge.email,
      fullName: challenge.fullName,
      phoneVerified: challenge.phoneVerified,
      phoneVerificationStatus: challenge.phoneVerificationStatus,
      verificationMethod: "none",
      mfaVerified: true,
      request,
    });

    const redirectUrl = sanitizeRedirectUrl(challenge.redirectUrl, "/dashboard");
    const response = NextResponse.json({
      success: true,
      message: "Multi-factor verification succeeded.",
      method: mfaRes.method,
      remainingRecoveryCodes: mfaRes.remainingRecoveryCodes,
      user: {
        id: challenge.userId,
        sessionId,
        email: challenge.email,
        fullName: challenge.fullName,
        role: challenge.role,
        phone: challenge.phone,
        phoneVerified: challenge.phoneVerified,
        phoneVerificationStatus: challenge.phoneVerificationStatus,
        mfaEnabled: true,
        mfaVerified: true,
      },
      redirectUrl,
    });

    setSessionCookie(response, sessionToken, request, challenge.role);
    return response;
  } catch {
    return NextResponse.json(
      { success: false, code: "INTERNAL_SERVER_ERROR", message: "Unable to complete MFA verification." },
      { status: 500 }
    );
  }
}
