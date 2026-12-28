/**
 * KAAMSETU 2.0 — Pure Administrative & Operational Governance Domain Rules (Phase 18)
 *
 * Strictly pure TypeScript domain logic (zero DB, HTTP, or presentation imports).
 * Implements:
 * 1. Mandatory reason validation for sensitive administrative actions (>= 10 chars).
 * 2. Dual-approval policy classification & distinct-approver anti-self-approval guard.
 * 3. Tamper-evident SHA-256 hash-chained audit digests & full chain verification.
 * 4. Redacted administrative data export formatting (PII/secret masking + CSV formula-injection defense).
 * 5. Account suspension/reinstatement/deletion & abuse report state transition rules.
 */

import crypto from "crypto";

export const MIN_ADMIN_REASON_LENGTH = 10 as const;

export type DualApprovalOperationType =
  | "regional_activation"
  | "regional_suspension"
  | "regional_expansion"
  | "feature_flag_critical_change"
  | "account_permanent_deletion"
  | "bulk_credential_revocation"
  | "live_payment_policy_change";

export const DUAL_APPROVAL_REQUIRED_OPERATIONS: ReadonlySet<DualApprovalOperationType> = new Set([
  "regional_activation",
  "regional_suspension",
  "regional_expansion",
  "feature_flag_critical_change",
  "account_permanent_deletion",
  "bulk_credential_revocation",
  "live_payment_policy_change",
]);

export const HIGH_IMPACT_FEATURE_FLAGS: ReadonlySet<string> = new Set([
  "live_payment_gateway_activation",
  "regional_expansion_beyond_pilot",
  "emergency_registration_freeze",
]);

export type AdminExportDataset =
  | "audit_logs"
  | "users"
  | "abuse_reports"
  | "disputes"
  | "incidents"
  | "financial_exceptions";

export const ALLOWED_ADMIN_EXPORT_DATASETS: ReadonlySet<AdminExportDataset> = new Set([
  "audit_logs",
  "users",
  "abuse_reports",
  "disputes",
  "incidents",
  "financial_exceptions",
]);

/**
 * Enforces mandatory non-trivial justification for every sensitive administrative action.
 */
export function assertMandatoryAdminReason(
  reason: string | null | undefined,
  actionLabel = "administrative action"
): string {
  const clean = typeof reason === "string" ? reason.trim() : "";
  if (clean.length < MIN_ADMIN_REASON_LENGTH) {
    throw new Error(
      `MANDATORY_REASON_REQUIRED: A clear written reason (at least ${MIN_ADMIN_REASON_LENGTH} characters) is required for ${actionLabel}.`
    );
  }
  return clean;
}

/**
 * Enforces independent secondary authorization (anti-self-approval invariant).
 */
export function assertDistinctAdminApprovers(
  primaryAdminId: string,
  secondaryAdminId: string
): void {
  if (!primaryAdminId || !secondaryAdminId) {
    throw new Error("APPROVER_IDENTITY_REQUIRED: Both primary and secondary administrator IDs are required.");
  }
  if (primaryAdminId.trim() === secondaryAdminId.trim()) {
    throw new Error(
      "DUAL_APPROVAL_SELF_APPROVAL_BLOCKED: Secondary approver must be a distinct administrator from the primary initiator."
    );
  }
}

/**
 * Determines whether an operation requires dual-administrator sign-off before execution.
 */
export function requiresDualApproval(params: {
  operationType?: DualApprovalOperationType;
  flagKey?: string;
  flagRequiresDualApproval?: boolean;
}): boolean {
  if (params.operationType && DUAL_APPROVAL_REQUIRED_OPERATIONS.has(params.operationType)) {
    return true;
  }
  if (params.flagRequiresDualApproval) {
    return true;
  }
  if (params.flagKey && HIGH_IMPACT_FEATURE_FLAGS.has(params.flagKey)) {
    return true;
  }
  return false;
}

/**
 * Validates account status transitions performed by administrators.
 * Prevents self-suspension/self-deletion and blocks reinstating permanently deleted accounts.
 */
export function validateAdminAccountAction(params: {
  actorAdminId: string;
  targetUserId: string;
  currentStatus: "active" | "suspended" | "deleted";
  action: "suspend" | "reinstate" | "request_deletion";
}): { allowed: boolean; requiresDualApproval: boolean; error?: string } {
  if (params.actorAdminId === params.targetUserId) {
    return {
      allowed: false,
      requiresDualApproval: false,
      error: "Administrators cannot suspend, reinstate, or delete their own account through the admin console.",
    };
  }

  if (params.action === "reinstate") {
    if (params.currentStatus === "deleted") {
      return {
        allowed: false,
        requiresDualApproval: false,
        error: "Permanently deleted accounts cannot be reinstated.",
      };
    }
    if (params.currentStatus === "active") {
      return {
        allowed: false,
        requiresDualApproval: false,
        error: "Account is already active.",
      };
    }
    return { allowed: true, requiresDualApproval: false };
  }

  if (params.action === "suspend") {
    if (params.currentStatus === "deleted") {
      return {
        allowed: false,
        requiresDualApproval: false,
        error: "Cannot suspend an account that is already permanently deleted.",
      };
    }
    return { allowed: true, requiresDualApproval: false };
  }

  // Permanent deletion always requires dual administrator approval
  if (params.currentStatus === "deleted") {
    return {
      allowed: false,
      requiresDualApproval: true,
      error: "Account is already permanently deleted.",
    };
  }
  return { allowed: true, requiresDualApproval: true };
}

export interface AuditChainInput {
  actorUserId: string;
  actorRole: string;
  mfaVerified: boolean;
  action: string;
  targetType: string;
  targetId: string;
  reason: string;
  createdAt: string;
  prevEntryDigest: string | null;
}

/**
 * Computes deterministic SHA-256 tamper-evident digest chained to the previous audit entry.
 */
export function computeAdminAuditDigest(input: AuditChainInput): string {
  const canonical = JSON.stringify({
    prev: input.prevEntryDigest || "GENESIS",
    actorUserId: input.actorUserId,
    actorRole: input.actorRole,
    mfaVerified: Boolean(input.mfaVerified),
    action: input.action,
    targetType: input.targetType,
    targetId: input.targetId,
    reason: input.reason.trim(),
    createdAt: input.createdAt,
  });
  return crypto.createHash("sha256").update(canonical).digest("hex");
}

/**
 * Verifies an ordered (oldest -> newest) chain of admin audit log entries for tampering.
 */
export function verifyAdminAuditChain(
  entriesOldestFirst: Array<
    AuditChainInput & { id: string; entryDigest: string }
  >
): { valid: boolean; checkedCount: number; brokenAtId: string | null } {
  let expectedPrev: string | null = null;

  for (const entry of entriesOldestFirst) {
    if ((entry.prevEntryDigest || null) !== expectedPrev) {
      return { valid: false, checkedCount: entriesOldestFirst.length, brokenAtId: entry.id };
    }
    const recomputed = computeAdminAuditDigest({
      actorUserId: entry.actorUserId,
      actorRole: entry.actorRole,
      mfaVerified: entry.mfaVerified,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId,
      reason: entry.reason,
      createdAt: entry.createdAt,
      prevEntryDigest: entry.prevEntryDigest,
    });
    if (recomputed !== entry.entryDigest) {
      return { valid: false, checkedCount: entriesOldestFirst.length, brokenAtId: entry.id };
    }
    expectedPrev = entry.entryDigest;
  }

  return { valid: true, checkedCount: entriesOldestFirst.length, brokenAtId: null };
}

/**
 * Masks sensitive personal identifiers for redacted administrative exports.
 */
export function maskPhoneForAdminExport(phone: string | null | undefined): string {
  if (!phone) return "";
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 4) return "REDACTED";
  const last4 = digits.slice(-4);
  return `+••-••••••${last4}`;
}

export function maskEmailForAdminExport(email: string | null | undefined): string {
  if (!email) return "";
  const parts = email.trim().split("@");
  if (parts.length !== 2) return "REDACTED";
  const [local, domain] = parts;
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}***@${domain}`;
}

const SENSITIVE_EXPORT_KEYS = new Set([
  "password",
  "password_hash",
  "mfa_encrypted_secret",
  "mfa_recovery_codes",
  "encrypted_secret",
  "aadhaar_hash",
  "aadhaar_number",
  "gateway_signature",
  "session_token",
  "token_hash",
  "secret",
  "raw_ip",
]);

/**
 * Produces a strictly redacted export object with zero credentials, secrets, raw phones, or raw emails.
 */
export function redactAdminExportRecord(
  record: Record<string, unknown>
): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};

  for (const [key, value] of Object.entries(record)) {
    const lower = key.toLowerCase();
    if (SENSITIVE_EXPORT_KEYS.has(lower) || lower.includes("secret") || lower.includes("password") || lower.includes("token")) {
      continue;
    }

    if (value === null || value === undefined) {
      out[key] = null;
      continue;
    }

    if (lower.includes("phone") || lower.includes("mobile")) {
      out[key] = maskPhoneForAdminExport(String(value));
      continue;
    }

    if (lower.includes("email")) {
      out[key] = maskEmailForAdminExport(String(value));
      continue;
    }

    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      out[key] = value;
    } else {
      out[key] = JSON.stringify(value);
    }
  }

  return out;
}

/**
 * Neutralizes CSV formula injection (=, +, -, @, tab, CR) and performs RFC-4180 escaping.
 */
export function escapeSafeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Serializes an array of redacted objects to CSV safely.
 */
export function serializeRedactedCsv(
  rows: Array<Record<string, string | number | boolean | null>>
): string {
  if (rows.length === 0) return "";
  const headers = Array.from(
    rows.reduce((set, row) => {
      for (const k of Object.keys(row)) set.add(k);
      return set;
    }, new Set<string>())
  );
  const lines = [headers.map(escapeSafeCsvCell).join(",")];
  for (const row of rows) {
    lines.push(headers.map((h) => escapeSafeCsvCell(row[h] ?? "")).join(","));
  }
  return lines.join("\n");
}
