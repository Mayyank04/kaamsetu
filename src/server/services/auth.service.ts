/**
 * KAAMSETU — Canonical Authentication Domain Service
 * Single server-only domain boundary orchestrating OTP, tracked sessions,
 * RFC 6238 TOTP MFA, recovery codes, reauthentication, email verification,
 * password resets, and account lifecycle controls.
 */

import { assertServerOnly } from "@/server/guard/server-only";
import {
  sendOtp,
  verifyOtp,
  signSessionToken,
  verifySessionToken,
  signPhoneVerificationProof,
  consumePhoneVerificationProofAsync,
  SendOtpRequest,
  VerifyOtpRequest,
} from "@/lib/auth/otp-service";
import {
  getCurrentUser,
  requireAuth,
  requireUserRole,
} from "@/server/auth/session";
import {
  createTrackedSession,
  validateTrackedSession,
  listActiveUserSessions,
  revokeSessionById,
  revokeAllUserSessions,
  revokeIncomingCookieSession,
} from "@/server/auth/session-store";
import {
  isPrivilegedMfaRole,
  isMandatoryMfaRole,
  signMfaChallengeToken,
  verifyMfaChallengeToken,
  signReauthProof,
  verifyReauthProof,
} from "@/server/auth/mfa";
import {
  getUserMfaStatus,
  beginMfaEnrollment,
  confirmAndEnableMfa,
  verifyUserMfaChallenge,
  regenerateUserRecoveryCodes,
  disableUserMfa,
  verifyCurrentPasswordForUser,
  updatePasswordAndInvalidateSessions,
  requestVerifiedEmailChange,
  confirmVerifiedEmailChange,
  updateAccountLifecycleStatus,
  isEmailDeliveryConfigured,
} from "@/server/auth/account-security";
import { setSessionCookie, clearSessionCookie, extractClientIp } from "@/server/auth/cookie";

assertServerOnly("src/server/services/auth.service");

export class AuthService {
  // Core session & authorization
  public static getCurrentUser = getCurrentUser;
  public static requireAuth = requireAuth;
  public static requireUserRole = requireUserRole;
  public static signSessionToken = signSessionToken;
  public static verifySessionToken = verifySessionToken;
  public static setSessionCookie = setSessionCookie;
  public static clearSessionCookie = clearSessionCookie;
  public static extractClientIp = extractClientIp;

  // Tracked multi-device sessions & revocation
  public static createTrackedSession = createTrackedSession;
  public static validateTrackedSession = validateTrackedSession;
  public static listActiveUserSessions = listActiveUserSessions;
  public static revokeSessionById = revokeSessionById;
  public static revokeAllUserSessions = revokeAllUserSessions;
  public static revokeIncomingCookieSession = revokeIncomingCookieSession;

  // OTP & proof tokens
  public static signPhoneProof = signPhoneVerificationProof;
  public static consumePhoneProof = consumePhoneVerificationProofAsync;
  public static async dispatchOtp(req: SendOtpRequest) {
    return sendOtp(req);
  }
  public static async verifyOtpChallenge(req: VerifyOtpRequest) {
    return verifyOtp(req);
  }

  // MFA, recovery codes & reauthentication
  public static isPrivilegedMfaRole = isPrivilegedMfaRole;
  public static isMandatoryMfaRole = isMandatoryMfaRole;
  public static signMfaChallengeToken = signMfaChallengeToken;
  public static verifyMfaChallengeToken = verifyMfaChallengeToken;
  public static signReauthProof = signReauthProof;
  public static verifyReauthProof = verifyReauthProof;
  public static getUserMfaStatus = getUserMfaStatus;
  public static beginMfaEnrollment = beginMfaEnrollment;
  public static confirmAndEnableMfa = confirmAndEnableMfa;
  public static verifyUserMfaChallenge = verifyUserMfaChallenge;
  public static regenerateUserRecoveryCodes = regenerateUserRecoveryCodes;
  public static disableUserMfa = disableUserMfa;

  // Password, email change & account lifecycle
  public static verifyCurrentPasswordForUser = verifyCurrentPasswordForUser;
  public static updatePasswordAndInvalidateSessions = updatePasswordAndInvalidateSessions;
  public static requestVerifiedEmailChange = requestVerifiedEmailChange;
  public static confirmVerifiedEmailChange = confirmVerifiedEmailChange;
  public static updateAccountLifecycleStatus = updateAccountLifecycleStatus;
  public static isEmailDeliveryConfigured = isEmailDeliveryConfigured;
}
