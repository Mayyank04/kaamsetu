/**
 * KAAMSETU — Authentication Domain Service
 * Server-only domain boundary orchestrating session resolution and OTP verification workflows.
 */

import { assertServerOnly } from "@/server/guard/server-only";
import {
  sendOtp,
  verifyOtp,
  signSessionToken,
  verifySessionToken,
  consumePhoneVerificationProofAsync,
  SendOtpRequest,
  VerifyOtpRequest,
} from "@/lib/auth/otp-service";
import {
  getCurrentUser,
  requireAuth,
  requireUserRole,
} from "@/server/auth/session";

assertServerOnly("src/server/services/auth.service");

export class AuthService {
  public static getCurrentUser = getCurrentUser;
  public static requireAuth = requireAuth;
  public static requireUserRole = requireUserRole;
  public static signSessionToken = signSessionToken;
  public static verifySessionToken = verifySessionToken;
  public static consumePhoneProof = consumePhoneVerificationProofAsync;

  public static async dispatchOtp(req: SendOtpRequest) {
    return sendOtp(req);
  }

  public static async verifyOtpChallenge(req: VerifyOtpRequest) {
    return verifyOtp(req);
  }
}
