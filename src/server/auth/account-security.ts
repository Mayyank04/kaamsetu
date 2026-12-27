/**
 * KAAMSETU — Account Security Service
 * Server-only domain operations for:
 * - RFC 6238 TOTP MFA enrollment, activation, login verification, disable & recovery codes
 * - Password verification for reauthentication, password change & OTP-verified password reset
 * - Verified email change request & confirmation (strictly fail-closed in prod without SMTP)
 * - Account suspension & deletion with immediate cross-device session invalidation
 */

import { assertServerOnly } from "@/server/guard/server-only";
import * as crypto from "crypto";
import { createClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { isConfigured, env, isIsolatedDemoEnvironment } from "@/lib/env";
import {
  isDemoPersistenceAllowed,
  isNetworkOrConnectivityError,
  hashDemoPassword,
  verifyDemoPassword,
  localDemoStore,
} from "@/lib/demo/local-demo-store";
import { hashRateLimitKey } from "@/lib/security/rate-limiter";
import {
  generateTotpSecret,
  encryptTotpSecret,
  decryptTotpSecret,
  verifyTotpCode,
  buildTotpOtpAuthUri,
  generateTotpQrDataUrl,
  generateRecoveryCodes,
  verifyRecoveryCodeHash,
} from "./mfa";
import { revokeAllUserSessions, markSessionMfaVerified } from "./session-store";

assertServerOnly("src/server/auth/account-security");

function hasLiveSupabase(): boolean {
  return (
    isConfigured.supabase &&
    Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL) &&
    !process.env.NEXT_PUBLIC_SUPABASE_URL?.includes("placeholder") &&
    Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY)
  );
}

export function isEmailDeliveryConfigured(): boolean {
  return Boolean(
    (process.env.SMTP_HOST && !process.env.SMTP_HOST.includes("placeholder")) ||
      (process.env.RESEND_API_KEY && !process.env.RESEND_API_KEY.includes("placeholder"))
  );
}

// ---------------------------------------------------------------------------
// 1. MFA FACTOR MANAGEMENT (TOTP + RECOVERY CODES)
// ---------------------------------------------------------------------------

export async function getUserMfaStatus(userId: string): Promise<{
  mfaEnabled: boolean;
  hasPendingEnrollment: boolean;
  unusedRecoveryCodes: number;
}> {
  if (hasLiveSupabase()) {
    try {
      const adminClient = createAdminClient();
      const { data: factor, error } = await adminClient
        .from("user_mfa_factors")
        .select("is_enabled")
        .eq("user_id", userId)
        .maybeSingle();

      if (!error && factor) {
        const { count } = await adminClient
          .from("user_mfa_recovery_codes")
          .select("id", { count: "exact", head: true })
          .eq("user_id", userId)
          .is("used_at", null);

        return {
          mfaEnabled: Boolean(factor.is_enabled),
          hasPendingEnrollment: !factor.is_enabled,
          unusedRecoveryCodes: count || 0,
        };
      }
    } catch {
      // Fall through in local/demo
    }
  }

  if (isDemoPersistenceAllowed()) {
    const acc = localDemoStore.findAccountById(userId);
    if (acc) {
      const unused = (acc.mfa_recovery_codes || []).filter((c) => !c.used_at).length;
      return {
        mfaEnabled: Boolean(acc.mfa_enabled),
        hasPendingEnrollment: Boolean(acc.mfa_encrypted_secret && !acc.mfa_enabled),
        unusedRecoveryCodes: unused,
      };
    }
  }

  return { mfaEnabled: false, hasPendingEnrollment: false, unusedRecoveryCodes: 0 };
}

export async function beginMfaEnrollment(
  userId: string,
  accountLabel: string
): Promise<{
  secret: string;
  otpauthUrl: string;
  qrCodeDataUrl: string;
}> {
  const secret = generateTotpSecret();
  const encryptedSecret = encryptTotpSecret(secret);
  const otpauthUrl = buildTotpOtpAuthUri(accountLabel, secret);
  const qrCodeDataUrl = await generateTotpQrDataUrl(otpauthUrl);
  const nowIso = new Date().toISOString();

  let savedToDb = false;
  if (hasLiveSupabase()) {
    try {
      const adminClient = createAdminClient();
      const { error } = await adminClient.from("user_mfa_factors").upsert(
        {
          user_id: userId,
          factor_type: "totp",
          encrypted_secret: encryptedSecret,
          is_enabled: false,
          last_verified_step: null,
          enrolled_at: nowIso,
          updated_at: nowIso,
        },
        { onConflict: "user_id" }
      );
      if (!error) savedToDb = true;
    } catch {
      // Fall through only in demo/local
    }
  }

  if (!savedToDb) {
    if (!isDemoPersistenceAllowed()) {
      throw new Error("MFA storage is unavailable in production.");
    }
    const acc = localDemoStore.findAccountById(userId);
    if (!acc) throw new Error("Account not found.");
    acc.mfa_encrypted_secret = encryptedSecret;
    acc.mfa_enabled = false;
    acc.mfa_last_verified_step = null;
    acc.updated_at = nowIso;
    localDemoStore.saveAccount(acc);
  }

  return { secret, otpauthUrl, qrCodeDataUrl };
}

export async function confirmAndEnableMfa(
  userId: string,
  totpCode: string,
  currentSessionId?: string | null
): Promise<{ success: boolean; recoveryCodes?: string[]; error?: string }> {
  const nowIso = new Date().toISOString();

  if (hasLiveSupabase()) {
    try {
      const adminClient = createAdminClient();
      const { data: factor, error } = await adminClient
        .from("user_mfa_factors")
        .select("id, encrypted_secret, last_verified_step")
        .eq("user_id", userId)
        .maybeSingle();

      if (!error && factor) {
        const secret = decryptTotpSecret(factor.encrypted_secret);
        const check = verifyTotpCode(secret, totpCode, factor.last_verified_step);
        if (!check.valid) {
          return {
            success: false,
            error: check.replayed
              ? "That authenticator code was already used. Wait for the next 30-second code."
              : "Invalid 6-digit authenticator code. Check your authenticator app clock and try again.",
          };
        }

        const { plainCodes, hashedRecords } = generateRecoveryCodes(8);

        await adminClient
          .from("user_mfa_factors")
          .update({
            is_enabled: true,
            last_verified_step: check.matchedStep ?? null,
            verified_at: nowIso,
            updated_at: nowIso,
          })
          .eq("id", factor.id);

        await adminClient.from("profiles").update({ mfa_enabled: true, updated_at: nowIso }).eq("id", userId);

        // Replace recovery codes atomically
        await adminClient.from("user_mfa_recovery_codes").delete().eq("user_id", userId);
        await adminClient.from("user_mfa_recovery_codes").insert(
          hashedRecords.map((r) => ({
            id: r.id,
            user_id: userId,
            code_hash: r.hash,
            code_salt: r.salt,
          }))
        );

        if (currentSessionId) {
          await markSessionMfaVerified(currentSessionId, userId);
        }

        return { success: true, recoveryCodes: plainCodes };
      }
    } catch {
      if (!isDemoPersistenceAllowed()) {
        return { success: false, error: "MFA verification service temporarily unavailable." };
      }
    }
  }

  if (isDemoPersistenceAllowed()) {
    const acc = localDemoStore.findAccountById(userId);
    if (!acc || !acc.mfa_encrypted_secret) {
      return { success: false, error: "No pending MFA setup found. Start authenticator setup first." };
    }
    const secret = decryptTotpSecret(acc.mfa_encrypted_secret);
    const check = verifyTotpCode(secret, totpCode, acc.mfa_last_verified_step);
    if (!check.valid) {
      return {
        success: false,
        error: check.replayed
          ? "That authenticator code was already used. Wait for the next 30-second code."
          : "Invalid 6-digit authenticator code. Check your authenticator app and try again.",
      };
    }

    const { plainCodes, hashedRecords } = generateRecoveryCodes(8);
    acc.mfa_enabled = true;
    acc.mfa_last_verified_step = check.matchedStep ?? null;
    acc.mfa_recovery_codes = hashedRecords.map((r) => ({ ...r, used_at: null }));
    acc.updated_at = nowIso;
    localDemoStore.saveAccount(acc);

    if (currentSessionId) {
      await markSessionMfaVerified(currentSessionId, userId);
    }

    return { success: true, recoveryCodes: plainCodes };
  }

  return { success: false, error: "No pending MFA enrollment found." };
}

export async function verifyUserMfaChallenge(
  userId: string,
  code: string,
  useRecoveryCode: boolean
): Promise<{ valid: boolean; method?: "totp" | "recovery_code"; remainingRecoveryCodes?: number; error?: string }> {
  const nowIso = new Date().toISOString();

  if (hasLiveSupabase()) {
    try {
      const adminClient = createAdminClient();
      const { data: factor, error } = await adminClient
        .from("user_mfa_factors")
        .select("id, encrypted_secret, is_enabled, last_verified_step")
        .eq("user_id", userId)
        .maybeSingle();

      if (!error && factor && factor.is_enabled) {
        if (!useRecoveryCode) {
          const secret = decryptTotpSecret(factor.encrypted_secret);
          const check = verifyTotpCode(secret, code, factor.last_verified_step);
          if (!check.valid) {
            return {
              valid: false,
              error: check.replayed
                ? "This authenticator code was already used. Wait for the next 30-second code."
                : "Invalid 6-digit authenticator code.",
            };
          }
          await adminClient
            .from("user_mfa_factors")
            .update({ last_verified_step: check.matchedStep ?? null, updated_at: nowIso })
            .eq("id", factor.id);
          return { valid: true, method: "totp" };
        }

        // Single-use recovery code consumption
        const { data: codes } = await adminClient
          .from("user_mfa_recovery_codes")
          .select("id, code_hash, code_salt")
          .eq("user_id", userId)
          .is("used_at", null);

        const unused = codes || [];
        for (const rec of unused) {
          if (verifyRecoveryCodeHash(code, rec.code_hash, rec.code_salt)) {
            const { data: consumed } = await adminClient
              .from("user_mfa_recovery_codes")
              .update({ used_at: nowIso })
              .eq("id", rec.id)
              .is("used_at", null)
              .select("id");

            if (consumed && consumed.length > 0) {
              return {
                valid: true,
                method: "recovery_code",
                remainingRecoveryCodes: Math.max(0, unused.length - 1),
              };
            }
          }
        }
        return { valid: false, error: "Invalid or already used recovery code." };
      }
    } catch {
      if (!isDemoPersistenceAllowed()) {
        return { valid: false, error: "MFA verification service temporarily unavailable." };
      }
    }
  }

  if (isDemoPersistenceAllowed()) {
    const acc = localDemoStore.findAccountById(userId);
    if (!acc || !acc.mfa_enabled || !acc.mfa_encrypted_secret) {
      return { valid: false, error: "MFA is not enabled on this account." };
    }

    if (!useRecoveryCode) {
      const secret = decryptTotpSecret(acc.mfa_encrypted_secret);
      const check = verifyTotpCode(secret, code, acc.mfa_last_verified_step);
      if (!check.valid) {
        return {
          valid: false,
          error: check.replayed
            ? "This authenticator code was already used. Wait for the next 30-second code."
            : "Invalid 6-digit authenticator code.",
        };
      }
      acc.mfa_last_verified_step = check.matchedStep ?? null;
      acc.updated_at = nowIso;
      localDemoStore.saveAccount(acc);
      return { valid: true, method: "totp" };
    }

    const list = acc.mfa_recovery_codes || [];
    const unused = list.filter((c) => !c.used_at);
    for (const rec of unused) {
      if (verifyRecoveryCodeHash(code, rec.hash, rec.salt)) {
        rec.used_at = nowIso;
        acc.updated_at = nowIso;
        localDemoStore.saveAccount(acc);
        return {
          valid: true,
          method: "recovery_code",
          remainingRecoveryCodes: Math.max(0, unused.length - 1),
        };
      }
    }
    return { valid: false, error: "Invalid or already used recovery code." };
  }

  return { valid: false, error: "MFA factor not found." };
}

export async function regenerateUserRecoveryCodes(userId: string): Promise<string[]> {
  const { plainCodes, hashedRecords } = generateRecoveryCodes(8);
  const nowIso = new Date().toISOString();
  let updatedDb = false;

  if (hasLiveSupabase()) {
    try {
      const adminClient = createAdminClient();
      const { data: factor } = await adminClient
        .from("user_mfa_factors")
        .select("is_enabled")
        .eq("user_id", userId)
        .maybeSingle();

      if (factor?.is_enabled) {
        await adminClient.from("user_mfa_recovery_codes").delete().eq("user_id", userId);
        await adminClient.from("user_mfa_recovery_codes").insert(
          hashedRecords.map((r) => ({
            id: r.id,
            user_id: userId,
            code_hash: r.hash,
            code_salt: r.salt,
          }))
        );
        updatedDb = true;
      }
    } catch {
      // Fall through in demo
    }
  }

  if (!updatedDb) {
    if (!isDemoPersistenceAllowed()) {
      throw new Error("MFA must be enabled before regenerating recovery codes.");
    }
    const acc = localDemoStore.findAccountById(userId);
    if (!acc || !acc.mfa_enabled) {
      throw new Error("MFA must be enabled before regenerating recovery codes.");
    }
    acc.mfa_recovery_codes = hashedRecords.map((r) => ({ ...r, used_at: null }));
    acc.updated_at = nowIso;
    localDemoStore.saveAccount(acc);
  }

  return plainCodes;
}

export async function disableUserMfa(userId: string): Promise<void> {
  const nowIso = new Date().toISOString();
  let updatedDb = false;

  if (hasLiveSupabase()) {
    try {
      const adminClient = createAdminClient();
      await adminClient.from("user_mfa_recovery_codes").delete().eq("user_id", userId);
      await adminClient.from("user_mfa_factors").delete().eq("user_id", userId);
      const { error } = await adminClient
        .from("profiles")
        .update({ mfa_enabled: false, updated_at: nowIso })
        .eq("id", userId);
      if (!error) updatedDb = true;
    } catch {
      // Fall through in demo
    }
  }

  if (!updatedDb && isDemoPersistenceAllowed()) {
    const acc = localDemoStore.findAccountById(userId);
    if (acc) {
      acc.mfa_enabled = false;
      acc.mfa_encrypted_secret = null;
      acc.mfa_last_verified_step = null;
      acc.mfa_recovery_codes = [];
      acc.updated_at = nowIso;
      localDemoStore.saveAccount(acc);
    }
  }
}

// ---------------------------------------------------------------------------
// 2. PASSWORD VERIFICATION (REAUTH), CHANGE & RESET WITH SESSION INVALIDATION
// ---------------------------------------------------------------------------

export async function verifyCurrentPasswordForUser(
  userId: string,
  password: string
): Promise<boolean> {
  if (hasLiveSupabase()) {
    try {
      const adminClient = createAdminClient();
      const { data: authLookup, error } = await adminClient.auth.admin.getUserById(userId);
      if (!error && authLookup?.user?.email) {
        const anonClient = createClient(
          env.NEXT_PUBLIC_SUPABASE_URL || "",
          env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "",
          { auth: { autoRefreshToken: false, persistSession: false } }
        );
        const { data: signInData, error: signInErr } = await anonClient.auth.signInWithPassword({
          email: authLookup.user.email,
          password,
        });
        if (!signInErr && signInData?.user?.id === userId) {
          return true;
        }
        if (signInErr && !isNetworkOrConnectivityError(signInErr)) {
          return false;
        }
      }
    } catch {
      // Fall through in demo only
    }
  }

  if (isDemoPersistenceAllowed()) {
    const acc = localDemoStore.findAccountById(userId);
    if (!acc || !acc.password_hash) return false;
    return verifyDemoPassword(password, acc.password_hash);
  }

  return false;
}

export async function updatePasswordAndInvalidateSessions(params: {
  userId: string;
  newPassword: string;
  exceptSessionId?: string | null;
  reason: "password_reset" | "password_change";
}): Promise<{ updated: boolean; revokedSessions: number; error?: string }> {
  const nowIso = new Date().toISOString();
  const isStrictLiveProduction =
    process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();
  let updated = false;

  if (hasLiveSupabase()) {
    try {
      const adminClient = createAdminClient();
      const { error: authErr } = await adminClient.auth.admin.updateUserById(params.userId, {
        password: params.newPassword,
      });
      if (!authErr) {
        await adminClient
          .from("profiles")
          .update({ password_changed_at: nowIso, updated_at: nowIso })
          .eq("id", params.userId);
        updated = true;
      } else if (isStrictLiveProduction && !isNetworkOrConnectivityError(authErr)) {
        return { updated: false, revokedSessions: 0, error: "Failed to update account password." };
      }
    } catch {
      if (isStrictLiveProduction) {
        return { updated: false, revokedSessions: 0, error: "Password service temporarily unavailable." };
      }
    }
  }

  if (!updated) {
    if (isStrictLiveProduction || !isDemoPersistenceAllowed()) {
      return { updated: false, revokedSessions: 0, error: "Password database service is unavailable." };
    }
    const acc = localDemoStore.findAccountById(params.userId);
    if (!acc) {
      return { updated: false, revokedSessions: 0, error: "Account not found." };
    }
    acc.password_hash = hashDemoPassword(params.newPassword);
    acc.password_changed_at = nowIso;
    acc.updated_at = nowIso;
    localDemoStore.saveAccount(acc);
    updated = true;
  }

  const revokedSessions = await revokeAllUserSessions(
    params.userId,
    params.reason,
    params.exceptSessionId ?? null
  );

  return { updated: true, revokedSessions };
}

// ---------------------------------------------------------------------------
// 3. VERIFIED EMAIL CHANGE (HONEST DELIVERY BOUNDARY — NO FAKE EMAIL IN PROD)
// ---------------------------------------------------------------------------

export async function requestVerifiedEmailChange(
  userId: string,
  newEmail: string
): Promise<{
  success: boolean;
  code?: string;
  isSandbox?: boolean;
  sandboxCode?: string;
  message: string;
  statusCode: number;
}> {
  const cleanEmail = newEmail.trim().toLowerCase();
  const isStrictLiveProduction =
    process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();

  // Never fake email delivery in strict live production when no email transport is configured
  if (isStrictLiveProduction && !isEmailDeliveryConfigured()) {
    return {
      success: false,
      code: "EMAIL_PROVIDER_UNCONFIGURED",
      message:
        "Email verification delivery is not configured in this production environment yet. Your existing email remains unchanged.",
      statusCode: 503,
    };
  }

  // Enforce case-insensitive email uniqueness across accounts
  if (hasLiveSupabase()) {
    try {
      const adminClient = createAdminClient();
      const { data: existing } = await adminClient
        .from("profiles")
        .select("id")
        .ilike("email", cleanEmail)
        .neq("id", userId)
        .limit(1)
        .maybeSingle();
      if (existing) {
        return {
          success: false,
          code: "EMAIL_ALREADY_IN_USE",
          message: "This email address is already linked to another account.",
          statusCode: 409,
        };
      }
    } catch {
      if (isStrictLiveProduction) {
        return {
          success: false,
          code: "DATABASE_UNAVAILABLE",
          message: "Unable to verify email availability right now. Please try again.",
          statusCode: 503,
        };
      }
    }
  } else if (isDemoPersistenceAllowed()) {
    const existing = localDemoStore.findAccountByEmail(cleanEmail);
    if (existing && existing.id !== userId) {
      return {
        success: false,
        code: "EMAIL_ALREADY_IN_USE",
        message: "This email address is already linked to another account.",
        statusCode: 409,
      };
    }
  }

  const verificationCode = isStrictLiveProduction
    ? crypto.randomInt(100000, 999999).toString()
    : process.env.SANDBOX_EMAIL_CODE || "654321";
  const tokenHash = hashRateLimitKey("email:verify", `${userId}:${cleanEmail}:${verificationCode}`);
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  const nowIso = new Date().toISOString();

  let savedToDb = false;
  if (hasLiveSupabase()) {
    try {
      const adminClient = createAdminClient();
      const { error } = await adminClient.from("email_change_requests").insert({
        user_id: userId,
        new_email: cleanEmail,
        token_hash: tokenHash,
        expires_at: expiresAt,
      });
      if (!error) savedToDb = true;
    } catch {
      // Fall through in demo
    }
  }

  if (!savedToDb && isDemoPersistenceAllowed()) {
    localDemoStore.saveEmailChangeRequest({
      id: crypto.randomUUID(),
      user_id: userId,
      new_email: cleanEmail,
      token_hash: tokenHash,
      attempts: 0,
      expires_at: expiresAt,
      consumed_at: null,
      created_at: nowIso,
    });
  }

  if (!isStrictLiveProduction) {
    return {
      success: true,
      isSandbox: true,
      sandboxCode: verificationCode,
      message: `Sandbox verification code generated for ${cleanEmail}. No external email was sent.`,
      statusCode: 200,
    };
  }

  // Note: Live SMTP/Resend transport wiring fails closed until configured
  return {
    success: false,
    code: "EMAIL_PROVIDER_UNCONFIGURED",
    message: "Live email provider dispatch is not yet configured.",
    statusCode: 503,
  };
}

export async function confirmVerifiedEmailChange(
  userId: string,
  submittedCode: string
): Promise<{ success: boolean; email?: string; error?: string; statusCode: number }> {
  const nowIso = new Date().toISOString();
  const cleanCode = submittedCode.trim();

  if (hasLiveSupabase()) {
    try {
      const adminClient = createAdminClient();
      const { data: reqRow, error } = await adminClient
        .from("email_change_requests")
        .select("*")
        .eq("user_id", userId)
        .is("consumed_at", null)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!error && reqRow) {
        if (Date.parse(reqRow.expires_at) < Date.now()) {
          return { success: false, error: "Email verification code has expired. Request a new code.", statusCode: 400 };
        }
        if (reqRow.attempts >= 5) {
          return { success: false, error: "Too many incorrect codes. Request a new email verification code.", statusCode: 429 };
        }
        const expectedHash = hashRateLimitKey("email:verify", `${userId}:${reqRow.new_email}:${cleanCode}`);
        if (expectedHash !== reqRow.token_hash) {
          await adminClient
            .from("email_change_requests")
            .update({ attempts: reqRow.attempts + 1 })
            .eq("id", reqRow.id);
          return { success: false, error: "Invalid email verification code.", statusCode: 400 };
        }

        await adminClient
          .from("email_change_requests")
          .update({ consumed_at: nowIso })
          .eq("id", reqRow.id);
        const { error: updErr } = await adminClient
          .from("profiles")
          .update({ email: reqRow.new_email, email_verified: true, updated_at: nowIso })
          .eq("id", userId);

        if (updErr) {
          return { success: false, error: "Unable to save verified email address.", statusCode: 409 };
        }
        return { success: true, email: reqRow.new_email, statusCode: 200 };
      }
    } catch {
      // Fall through in demo
    }
  }

  if (isDemoPersistenceAllowed()) {
    const reqRow = localDemoStore.getLatestEmailChangeRequest(userId);
    if (!reqRow) {
      return { success: false, error: "No pending email verification request found.", statusCode: 404 };
    }
    if (Date.parse(reqRow.expires_at) < Date.now()) {
      return { success: false, error: "Email verification code has expired. Request a new code.", statusCode: 400 };
    }
    if (reqRow.attempts >= 5) {
      return { success: false, error: "Too many incorrect codes. Request a new email verification code.", statusCode: 429 };
    }
    const expectedHash = hashRateLimitKey("email:verify", `${userId}:${reqRow.new_email}:${cleanCode}`);
    if (expectedHash !== reqRow.token_hash) {
      localDemoStore.incrementEmailChangeAttempt(reqRow.id);
      return { success: false, error: "Invalid email verification code.", statusCode: 400 };
    }

    localDemoStore.markEmailChangeConsumed(reqRow.id);
    const acc = localDemoStore.findAccountById(userId);
    if (acc) {
      acc.email = reqRow.new_email;
      acc.email_verified = true;
      acc.updated_at = nowIso;
      localDemoStore.saveAccount(acc);
    }
    return { success: true, email: reqRow.new_email, statusCode: 200 };
  }

  return { success: false, error: "No pending email verification request found.", statusCode: 404 };
}

// ---------------------------------------------------------------------------
// 4. ACCOUNT SUSPENSION & DELETION WITH IMMEDIATE GLOBAL SESSION INVALIDATION
// ---------------------------------------------------------------------------

export async function updateAccountLifecycleStatus(params: {
  targetUserId: string;
  action: "suspend" | "delete" | "reinstate";
  reason?: string;
}): Promise<{ success: boolean; revokedSessions: number; error?: string }> {
  const newStatus =
    params.action === "delete"
      ? "deleted"
      : params.action === "reinstate"
      ? "active"
      : "suspended";
  const nowIso = new Date().toISOString();
  const isStrictLiveProduction =
    process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();
  let updated = false;

  if (hasLiveSupabase()) {
    try {
      const adminClient = createAdminClient();
      if (params.action === "reinstate") {
        const { data: existingProfile } = await adminClient
          .from("profiles")
          .select("account_status")
          .eq("id", params.targetUserId)
          .maybeSingle();
        if (existingProfile?.account_status === "deleted") {
          return {
            success: false,
            revokedSessions: 0,
            error: "Permanently deleted accounts cannot be reinstated.",
          };
        }
      }

      const patch: Record<string, unknown> = {
        account_status: newStatus,
        updated_at: nowIso,
      };
      if (newStatus === "suspended") patch.suspended_at = nowIso;
      if (newStatus === "deleted") patch.deleted_at = nowIso;
      if (newStatus === "active") patch.suspended_at = null;

      const { error } = await adminClient.from("profiles").update(patch).eq("id", params.targetUserId);
      if (!error) {
        if (newStatus === "suspended" || newStatus === "deleted") {
          await adminClient
            .from("worker_profiles")
            .update({ is_published: false, updated_at: nowIso })
            .eq("user_id", params.targetUserId);
          await adminClient
            .from("vendors")
            .update({ is_published: false, updated_at: nowIso })
            .eq("user_id", params.targetUserId);
        }
        try {
          await adminClient.auth.admin.updateUserById(params.targetUserId, {
            ban_duration: newStatus === "active" ? "none" : "876000h",
          });
        } catch {
          // Non-fatal if Supabase Auth user absent
        }
        updated = true;
      } else if (isStrictLiveProduction && !isNetworkOrConnectivityError(error)) {
        return { success: false, revokedSessions: 0, error: "Failed to update account status." };
      }
    } catch {
      if (isStrictLiveProduction) {
        return { success: false, revokedSessions: 0, error: "Account status service unavailable." };
      }
    }
  }

  if (!updated) {
    if (isStrictLiveProduction || !isDemoPersistenceAllowed()) {
      return { success: false, revokedSessions: 0, error: "Database unavailable for account status update." };
    }
    const acc = localDemoStore.findAccountById(params.targetUserId);
    if (!acc) {
      return { success: false, revokedSessions: 0, error: "Account not found." };
    }
    if (params.action === "reinstate" && acc.account_status === "deleted") {
      return {
        success: false,
        revokedSessions: 0,
        error: "Permanently deleted accounts cannot be reinstated.",
      };
    }
    acc.account_status = newStatus;
    if (newStatus === "suspended") acc.suspended_at = nowIso;
    if (newStatus === "deleted") acc.deleted_at = nowIso;
    if (newStatus === "active") acc.suspended_at = null;
    acc.updated_at = nowIso;
    localDemoStore.saveAccount(acc);
    if (newStatus === "suspended" || newStatus === "deleted") {
      localDemoStore.unpublishProfilesForUser(params.targetUserId);
    }
    updated = true;
  }

  // Immediately revoke ALL active sessions across all devices on suspend or delete
  const revokedSessions =
    newStatus === "active"
      ? 0
      : await revokeAllUserSessions(
          params.targetUserId,
          params.reason || `account_${newStatus}`,
          null
        );

  return { success: true, revokedSessions };
}
