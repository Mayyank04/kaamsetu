import { NextRequest, NextResponse } from "next/server";
import { otpVerificationSchema } from "@/schemas/auth.schema";
import { verifyOtp, DEMO_OTP_CHALLENGE_COOKIE } from "@/lib/auth/otp-service";
import { INVALID_PHONE_MESSAGE } from "@/lib/utilities/phone";
import { isSandboxOtpAllowed } from "@/lib/env";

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

    const challengeToken = isSandboxOtpAllowed()
      ? request.cookies.get(DEMO_OTP_CHALLENGE_COOKIE)?.value
      : undefined;

    const result = await verifyOtp({
      phone: data.phone,
      otp: data.otp,
      role: data.role,
      fullName: data.fullName,
      intent: data.intent,
      deferAccountCreation: data.deferAccountCreation,
      challengeToken,
      termsAccepted: data.termsAccepted,
      privacyAccepted: data.privacyAccepted,
      termsVersion: data.termsVersion,
      privacyVersion: data.privacyVersion,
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
        verificationMethod: result.verificationMethod,
        isSandbox: result.isSandbox,
        retryAfterSeconds: result.retryAfterSeconds,
      },
      {
        status: result.statusCode || (result.success ? 200 : 400),
      }
    );

    const isSecureOrigin =
      process.env.NODE_ENV === "production" &&
      (request.headers.get("x-forwarded-proto") === "https" || request.nextUrl.protocol === "https:");

    // Rotate or clear stateless serverless sandbox challenge cookie
    if (isSandboxOtpAllowed()) {
      if (result.clearChallengeToken || result.success) {
        response.cookies.set(DEMO_OTP_CHALLENGE_COOKIE, "", {
          httpOnly: true,
          secure: isSecureOrigin,
          sameSite: "lax",
          maxAge: 0,
          path: "/",
        });
      } else if (result.updatedChallengeToken) {
        response.cookies.set(DEMO_OTP_CHALLENGE_COOKIE, result.updatedChallengeToken, {
          httpOnly: true,
          secure: isSecureOrigin,
          sameSite: "lax",
          maxAge: 300,
          path: "/",
        });
      }
    }

    // Set secure HTTP-only session cookie if verified
    if (result.success && result.sessionToken && !data.deferAccountCreation) {
      response.cookies.set("kaamsetu_session", result.sessionToken, {
        httpOnly: true,
        secure: isSecureOrigin,
        sameSite: "lax",
        maxAge: 60 * 60 * 24 * 14, // 14 days
        path: "/",
      });
    }

    return response;
  } catch (err: unknown) {
    console.error("[OTP_VERIFY_ROUTE_ERROR]", err);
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
