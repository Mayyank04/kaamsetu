import { NextRequest, NextResponse } from "next/server";
import { otpVerificationSchema } from "@/schemas/auth.schema";
import { verifyOtp } from "@/lib/auth/otp-service";
import { INVALID_PHONE_MESSAGE } from "@/lib/utilities/phone";
import { createTrackedSession } from "@/server/auth/session-store";
import { setSessionCookie } from "@/server/auth/cookie";
import { getUserMfaStatus } from "@/server/auth/account-security";
import { signMfaChallengeToken } from "@/server/auth/mfa";
import { logger } from "@/lib/security/privacy-logger";

export async function POST(request: NextRequest) {
  try {
    let json: unknown;
    try {
      json = await request.json();
    } catch {
      return NextResponse.json(
        {
          success: false,
          code: "OTP_INVALID",
          message: "Invalid request payload. Please check your verification code.",
        },
        { status: 400 }
      );
    }

    const parseResult = otpVerificationSchema.safeParse(json);
    if (!parseResult.success) {
      const issue = parseResult.error.issues[0];
      const isPhoneIssue = issue?.path?.includes("phone");
      return NextResponse.json(
        {
          success: false,
          code: isPhoneIssue ? "INVALID_PHONE" : "OTP_INVALID",
          message: issue?.message || (isPhoneIssue ? INVALID_PHONE_MESSAGE : "Invalid verification code."),
        },
        { status: 400 }
      );
    }

    const data = parseResult.data;

    const result = await verifyOtp({
      phone: data.phone,
      otp: data.otp,
      role: data.role,
      fullName: data.fullName,
      intent: data.intent,
      deferAccountCreation: data.deferAccountCreation,
      termsAccepted: data.termsAccepted,
      privacyAccepted: data.privacyAccepted,
      termsVersion: data.termsVersion,
      privacyVersion: data.privacyVersion,
    });

    const isProofOnlyIntent =
      Boolean(data.deferAccountCreation) ||
      data.intent === "password_reset" ||
      data.intent === "reauth";

    // If OTP login succeeds on an account with TOTP MFA enabled, require MFA step-up before issuing cookie
    if (result.success && result.user && !isProofOnlyIntent) {
      const mfaStatus = await getUserMfaStatus(result.user.id);
      if (mfaStatus.mfaEnabled) {
        const mfaChallengeToken = signMfaChallengeToken({
          userId: result.user.id,
          role: result.user.role,
          email: null,
          phone: result.user.phone,
          fullName: result.user.fullName,
          phoneVerified: Boolean(result.phoneVerified),
          phoneVerificationStatus: result.user.phoneVerificationStatus || "sandbox_verified",
          redirectUrl: result.redirectUrl || "/dashboard",
        });
        return NextResponse.json(
          {
            success: true,
            mfaRequired: true,
            mfaChallengeToken,
            message: "Enter your 6-digit authenticator code or a recovery code to finish signing in.",
          },
          { status: 200 }
        );
      }

      // Issue a fresh server-tracked session cookie (prevents session fixation & supports device revocation)
      const { sessionToken } = await createTrackedSession({
        userId: result.user.id,
        role: result.user.role,
        phone: result.user.phone,
        email: null,
        fullName: result.user.fullName,
        verificationMethod: result.verificationMethod || "sandbox",
        phoneVerified: Boolean(result.phoneVerified),
        phoneVerificationStatus: result.user.phoneVerificationStatus || "sandbox_verified",
        mfaVerified: false,
        request,
      });

      const response = NextResponse.json(
        {
          success: result.success,
          code: result.code,
          message: result.message,
          user: result.user,
          redirectUrl: result.redirectUrl,
          verificationProof: result.verificationProof,
          phoneVerified: result.phoneVerified,
          phoneVerificationStatus: result.phoneVerificationStatus,
          verificationMethod: result.verificationMethod,
          isSandbox: result.isSandbox,
          retryAfterSeconds: result.retryAfterSeconds,
        },
        { status: result.statusCode || 200 }
      );

      setSessionCookie(response, sessionToken, request, result.user.role);
      return response;
    }

    return NextResponse.json(
      {
        success: result.success,
        code: result.code,
        message: result.message,
        user: result.user,
        redirectUrl: result.redirectUrl,
        verificationProof: result.verificationProof,
        phoneVerified: result.phoneVerified,
        phoneVerificationStatus: result.phoneVerificationStatus,
        verificationMethod: result.verificationMethod,
        isSandbox: result.isSandbox,
        retryAfterSeconds: result.retryAfterSeconds,
      },
      {
        status: result.statusCode || (result.success ? 200 : 400),
      }
    );
  } catch (err: unknown) {
    logger.error("[OTP_VERIFY_ROUTE_ERROR]", err);
    return NextResponse.json(
      {
        success: false,
        code: "INTERNAL_SERVER_ERROR",
        message: "Verification failed. Please check your verification code and try again.",
      },
      { status: 400 }
    );
  }
}
