/**
 * KAAMSETU — RFC 6238 TOTP MFA, Encrypted Secret Storage, Single-Use Recovery Codes,
 * Login Step-Up Challenge Tokens & Recent Reauthentication Proofs
 *
 * Pure Node.js `crypto` implementation (zero extra dependencies):
 * - RFC 4648 Base32 encoding/decoding
 * - RFC 6238 TOTP (HMAC-SHA1, 6 digits, 30s period, ±1 step clock skew, replay-step guard)
 * - AES-256-GCM secret encryption at rest derived from server secret
 * - 8 single-use 10-char recovery codes stored strictly as salted SHA-256 hashes
 * - Single-use HMAC MFA login challenge tokens (5-min expiry)
 * - Session-bound HMAC reauthentication proofs (10-min expiry)
 */

import { assertServerOnly } from "@/server/guard/server-only";
import * as crypto from "crypto";
import QRCode from "qrcode";
import { getRateLimitHmacSecret } from "@/lib/security/rate-limiter";
import { AppRole } from "@/types/database.types";

assertServerOnly("src/server/auth/mfa");

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const TOTP_STEP_SECONDS = 30;
const TOTP_DIGITS = 6;
const RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // Ambiguity-free charset

export type ReauthPurpose =
  | "password_change"
  | "email_change"
  | "mfa_manage"
  | "account_status"
  | "any_sensitive";

const consumedMfaChallengeJtis = new Map<string, number>();

export function isPrivilegedMfaRole(role: AppRole): boolean {
  return role === "admin" || role === "institution" || role === "contractor";
}

export function isMandatoryMfaRole(role: AppRole): boolean {
  return role === "admin";
}

// ---------------------------------------------------------------------------
// 1. RFC 4648 BASE32 & RFC 6238 TOTP
// ---------------------------------------------------------------------------

export function base32Encode(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = "";

  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (const char of clean) {
    const idx = BASE32_ALPHABET.indexOf(char);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret(): string {
  return base32Encode(crypto.randomBytes(20)); // 160-bit secret per RFC 4226
}

export function computeTotpCode(secretBase32: string, timestampMs: number = Date.now()): string {
  const step = Math.floor(timestampMs / 1000 / TOTP_STEP_SECONDS);
  return computeTotpForStep(secretBase32, step);
}

export function computeTotpForStep(secretBase32: string, step: number): string {
  const key = base32Decode(secretBase32);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(step));

  const hmac = crypto.createHmac("sha1", key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  return String(binary % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, "0");
}

/**
 * Verifies a 6-digit TOTP code with ±1 window (90s total tolerance) and
 * rejects replay of any timestep <= `lastVerifiedStep`.
 */
export function verifyTotpCode(
  secretBase32: string,
  submittedCode: string,
  lastVerifiedStep?: number | null,
  timestampMs: number = Date.now()
): { valid: boolean; matchedStep?: number; replayed?: boolean } {
  const cleanCode = submittedCode.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(cleanCode)) {
    return { valid: false };
  }

  const currentStep = Math.floor(timestampMs / 1000 / TOTP_STEP_SECONDS);
  const submittedBuf = Buffer.from(cleanCode, "utf8");

  for (const offset of [-1, 0, 1]) {
    const candidateStep = currentStep + offset;
    const expected = computeTotpForStep(secretBase32, candidateStep);
    const expectedBuf = Buffer.from(expected, "utf8");

    if (
      submittedBuf.length === expectedBuf.length &&
      crypto.timingSafeEqual(submittedBuf, expectedBuf)
    ) {
      if (typeof lastVerifiedStep === "number" && candidateStep <= lastVerifiedStep) {
        return { valid: false, replayed: true };
      }
      return { valid: true, matchedStep: candidateStep };
    }
  }

  return { valid: false };
}

export function buildTotpOtpAuthUri(accountLabel: string, secretBase32: string): string {
  const issuer = "KAAMSETU";
  const label = encodeURIComponent(`${issuer}:${accountLabel}`);
  return `otpauth://totp/${label}?secret=${encodeURIComponent(secretBase32)}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

export async function generateTotpQrDataUrl(otpauthUri: string): Promise<string> {
  return QRCode.toDataURL(otpauthUri, {
    width: 220,
    margin: 2,
    color: { dark: "#153E35", light: "#FFFFFF" },
  });
}

// ---------------------------------------------------------------------------
// 2. AES-256-GCM SECRET ENCRYPTION AT REST
// ---------------------------------------------------------------------------

function deriveMfaEncryptionKey(): Buffer {
  const baseSecret = getRateLimitHmacSecret();
  return crypto.createHash("sha256").update(`kaamsetu:mfa-aes256:${baseSecret}`).digest();
}

export function encryptTotpSecret(plaintextSecret: string): string {
  const key = deriveMfaEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintextSecret, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString("base64url")}:${authTag.toString("base64url")}:${encrypted.toString("base64url")}`;
}

export function decryptTotpSecret(encryptedPayload: string): string {
  const parts = encryptedPayload.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new Error("Invalid encrypted MFA secret format.");
  }
  const [, ivB64, tagB64, dataB64] = parts;
  const key = deriveMfaEncryptionKey();
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64, "base64url"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, "base64url")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

// ---------------------------------------------------------------------------
// 3. SINGLE-USE RECOVERY CODES (SALTED SHA-256 HASHES)
// ---------------------------------------------------------------------------

export function generateRecoveryCodes(count: number = 8): {
  plainCodes: string[];
  hashedRecords: Array<{ id: string; hash: string; salt: string }>;
} {
  const plainCodes: string[] = [];
  const hashedRecords: Array<{ id: string; hash: string; salt: string }> = [];

  for (let i = 0; i < count; i++) {
    let raw = "";
    const rand = crypto.randomBytes(10);
    for (let j = 0; j < 10; j++) {
      raw += RECOVERY_ALPHABET[rand[j] % RECOVERY_ALPHABET.length];
    }
    const formatted = `${raw.slice(0, 5)}-${raw.slice(5)}`;
    const salt = crypto.randomBytes(16).toString("hex");
    const hash = hashRecoveryCode(formatted, salt);

    plainCodes.push(formatted);
    hashedRecords.push({
      id: crypto.randomUUID(),
      hash,
      salt,
    });
  }

  return { plainCodes, hashedRecords };
}

export function normalizeRecoveryCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function hashRecoveryCode(code: string, salt: string): string {
  const normalized = normalizeRecoveryCode(code);
  return crypto.createHmac("sha256", salt).update(`kaamsetu:recovery:${normalized}`).digest("hex");
}

export function verifyRecoveryCodeHash(code: string, storedHash: string, storedSalt: string): boolean {
  try {
    const computed = hashRecoveryCode(code, storedSalt);
    const a = Buffer.from(computed, "hex");
    const b = Buffer.from(storedHash, "hex");
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// 4. SINGLE-USE MFA LOGIN CHALLENGE TOKEN (5-MINUTE EXPIRY)
// ---------------------------------------------------------------------------

export interface MfaChallengePayload {
  jti: string;
  purpose: "mfa_login";
  userId: string;
  role: AppRole;
  email: string | null;
  phone: string | null;
  fullName: string;
  phoneVerified: boolean;
  phoneVerificationStatus: string;
  redirectUrl: string;
  exp: number;
}

export function signMfaChallengeToken(
  params: Omit<MfaChallengePayload, "jti" | "purpose" | "exp">
): string {
  const secret = getRateLimitHmacSecret();
  const payload: MfaChallengePayload = {
    ...params,
    jti: crypto.randomUUID(),
    purpose: "mfa_login",
    exp: Math.floor(Date.now() / 1000) + 5 * 60, // 5 minutes
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", secret)
    .update(`mfa-challenge:${encoded}`)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifyMfaChallengeToken(
  token: string,
  options: { consume?: boolean } = {}
): { valid: boolean; payload?: MfaChallengePayload; error?: string } {
  try {
    const parts = token.split(".");
    if (parts.length !== 2) return { valid: false, error: "Malformed MFA challenge token." };
    const [encoded, sig] = parts;
    const secret = getRateLimitHmacSecret();
    const expected = crypto
      .createHmac("sha256", secret)
      .update(`mfa-challenge:${encoded}`)
      .digest("base64url");

    const sigBuf = Buffer.from(sig, "utf8");
    const expBuf = Buffer.from(expected, "utf8");
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return { valid: false, error: "Invalid MFA challenge signature." };
    }

    const decoded = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as MfaChallengePayload;
    const nowSec = Math.floor(Date.now() / 1000);
    if (decoded.purpose !== "mfa_login" || !decoded.userId || !decoded.jti) {
      return { valid: false, error: "Invalid MFA challenge payload." };
    }
    if (!decoded.exp || decoded.exp < nowSec) {
      return { valid: false, error: "MFA challenge has expired. Please sign in again." };
    }

    for (const [k, exp] of consumedMfaChallengeJtis.entries()) {
      if (exp < nowSec) consumedMfaChallengeJtis.delete(k);
    }
    if (consumedMfaChallengeJtis.has(decoded.jti)) {
      return { valid: false, error: "This MFA challenge has already been completed." };
    }
    if (options.consume) {
      consumedMfaChallengeJtis.set(decoded.jti, decoded.exp);
    }

    return { valid: true, payload: decoded };
  } catch {
    return { valid: false, error: "Invalid MFA challenge token." };
  }
}

// ---------------------------------------------------------------------------
// 5. SESSION-BOUND RECENT REAUTHENTICATION PROOF (10-MINUTE EXPIRY)
// ---------------------------------------------------------------------------

export interface ReauthProofPayload {
  jti: string;
  userId: string;
  sid: string | null;
  purpose: ReauthPurpose;
  method: "password" | "otp";
  exp: number;
}

export function signReauthProof(params: {
  userId: string;
  sid: string | null;
  purpose: ReauthPurpose;
  method: "password" | "otp";
}): string {
  const secret = getRateLimitHmacSecret();
  const payload: ReauthProofPayload = {
    jti: crypto.randomUUID(),
    userId: params.userId,
    sid: params.sid,
    purpose: params.purpose,
    method: params.method,
    exp: Math.floor(Date.now() / 1000) + 10 * 60, // 10 minutes
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", secret)
    .update(`reauth-proof:${encoded}`)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifyReauthProof(
  token: string,
  expected: { userId: string; sid?: string | null; purpose: ReauthPurpose }
): { valid: boolean; error?: string } {
  try {
    if (!token || typeof token !== "string") {
      return { valid: false, error: "Recent reauthentication is required for this security action." };
    }
    const parts = token.split(".");
    if (parts.length !== 2) return { valid: false, error: "Malformed reauthentication proof." };
    const [encoded, sig] = parts;
    const secret = getRateLimitHmacSecret();
    const expectedSig = crypto
      .createHmac("sha256", secret)
      .update(`reauth-proof:${encoded}`)
      .digest("base64url");

    const sigBuf = Buffer.from(sig, "utf8");
    const expBuf = Buffer.from(expectedSig, "utf8");
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return { valid: false, error: "Invalid reauthentication signature." };
    }

    const decoded = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as ReauthProofPayload;
    const nowSec = Math.floor(Date.now() / 1000);
    if (!decoded.exp || decoded.exp < nowSec) {
      return { valid: false, error: "Reauthentication expired. Please confirm your password again." };
    }
    if (decoded.userId !== expected.userId) {
      return { valid: false, error: "Reauthentication proof does not match the signed-in account." };
    }
    if (expected.sid && decoded.sid && decoded.sid !== expected.sid) {
      return { valid: false, error: "Reauthentication proof does not match the current session." };
    }
    if (decoded.purpose !== "any_sensitive" && decoded.purpose !== expected.purpose) {
      return { valid: false, error: "Reauthentication proof is not authorized for this action." };
    }

    return { valid: true };
  } catch {
    return { valid: false, error: "Invalid reauthentication proof." };
  }
}
