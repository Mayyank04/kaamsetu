import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser, AuthError } from "@/lib/auth/server";
import { reauthRequestSchema } from "@/schemas/auth.schema";
import { verifyCurrentPasswordForUser } from "@/server/auth/account-security";
import { signReauthProof } from "@/server/auth/mfa";
import { consumePhoneVerificationProofAsync } from "@/lib/auth/otp-service";
import { normalizePhoneNumber } from "@/lib/utilities/phone";
import { extractClientIp } from "@/server/auth/cookie";
import {
  checkPersistentLoginRateLimit,
  recordFailedLoginAttempt,
  clearLoginAttempts,
} from "@/lib/security/auth-rate-limiter";

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser();
    const clientIp = extractClientIp(request);

    let json: unknown;
    try {
      json = await request.json();
    } catch {
      return NextResponse.json({ success: false, code: "INVALID_PAYLOAD", message: "Invalid request payload." }, { status: 400 });
    }

    const parsed = reauthRequestSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, code: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message || "Reauthentication input required." },
        { status: 400 }
      );
    }

    const rateKey = `reauth:${user.id}`;
    const rateCheck = await checkPersistentLoginRateLimit(rateKey, clientIp);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          success: false,
          code: "TOO_MANY_ATTEMPTS",
          message: rateCheck.reason || "Too many reauthentication attempts. Try again later.",
          retryAfterSeconds: rateCheck.retryAfterSeconds,
        },
        { status: 429, headers: { "Retry-After": String(rateCheck.retryAfterSeconds || 900) } }
      );
    }

    let method: "password" | "otp" = "password";

    if (parsed.data.password) {
      const ok = await verifyCurrentPasswordForUser(user.id, parsed.data.password);
      if (!ok) {
        recordFailedLoginAttempt(rateKey, clientIp);
        return NextResponse.json(
          { success: false, code: "INVALID_CREDENTIALS", message: "Current password is incorrect." },
          { status: 401 }
        );
      }
      method = "password";
    } else if (parsed.data.phone && parsed.data.verificationProof) {
      const normSubmitted = normalizePhoneNumber(parsed.data.phone);
      const normAccount = user.phone ? normalizePhoneNumber(user.phone) : { valid: false, e164: "" };
      if (!normSubmitted.valid || !normAccount.valid || normSubmitted.e164 !== normAccount.e164) {
        return NextResponse.json(
          { success: false, code: "PHONE_MISMATCH", message: "Phone number does not match this account." },
          { status: 403 }
        );
      }
      const proofRes = await consumePhoneVerificationProofAsync(
        parsed.data.verificationProof,
        normSubmitted.e164,
        { expectedIntent: "reauth" }
      );
      if (!proofRes.valid) {
        recordFailedLoginAttempt(rateKey, clientIp);
        return NextResponse.json(
          { success: false, code: "INVALID_PROOF", message: proofRes.error || "Invalid reauthentication code." },
          { status: 401 }
        );
      }
      method = "otp";
    }

    clearLoginAttempts(rateKey, clientIp);

    const reauthProof = signReauthProof({
      userId: user.id,
      sid: user.sessionId || null,
      purpose: parsed.data.purpose,
      method,
    });

    return NextResponse.json({
      success: true,
      message: "Identity confirmed for sensitive account changes.",
      reauthProof,
      expiresInSeconds: 600,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, code: err.code, message: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ success: false, message: "Reauthentication failed." }, { status: 500 });
  }
}
