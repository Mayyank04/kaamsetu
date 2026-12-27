import crypto from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { isConfigured, isIsolatedDemoEnvironment } from "@/lib/env";
import {
  DemoInstitutionalCredentialRecord,
  isDemoPersistenceAllowed,
  isNetworkOrConnectivityError,
  localDemoStore,
} from "@/lib/demo/local-demo-store";
import {
  getSigningKeyForVersion,
  getActiveKeyVersion,
  DEFAULT_KEY_VERSION,
} from "@/lib/crypto/credential-signer";
import { EvidenceOrigin, InstitutionalCredentialView } from "@/types/institution";
import { AppError } from "@/lib/errors/app-error";

export type CredentialStatus = "issued" | "active" | "verified" | "suspended" | "revoked" | "expired";

export interface IssueCredentialInput {
  institutionId: string;
  cohortId?: string | null;
  participantId?: string | null;
  assessmentId?: string | null;
  workerProfileId: string;
  tradeTitle: string;
  nsqfLevel: number;
  assessmentReference: string;
  authorizedIssuerName: string;
  authorizedIssuerRole: string;
  issuedByUserId?: string | null;
  approvedByUserId?: string | null;
  learnerConsentObtained?: boolean;
  expiresAt?: string | null;
  isSimulated?: boolean;
  evidenceOrigin?: EvidenceOrigin;
}

export interface VerificationResult {
  isValid: boolean;
  status: CredentialStatus | "tampered" | "private" | "not_found";
  credentialIdentifier: string;
  tradeTitle: string;
  nsqfLevel: number;
  authorizedIssuerName: string;
  authorizedIssuerRole: string;
  issuedAt: string;
  expiresAt?: string | null;
  verifiedAt?: string | null;
  revokedAt?: string | null;
  revocationReason?: string | null;
  signatureVerified: boolean;
  tamperEvident: boolean;
  isSimulated: boolean;
  evidenceOrigin: EvidenceOrigin;
  workerDisclosureEnabled: boolean;
  institutionName?: string;
  workerName?: string;
  keyVersion?: string;
  canonicalHash?: string;
  reason?: string;
}

function isStrictLiveProduction(): boolean {
  return process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();
}

/**
 * Computes deterministic canonical SHA-256 hash for institutional credential integrity.
 * Schema v2.1 binds expiresAt, isSimulated, evidenceOrigin, and keyVersion alongside core identity fields.
 */
export function computeCanonicalCredentialHash(data: {
  credentialIdentifier: string;
  workerProfileId: string;
  institutionId: string;
  cohortId: string | null;
  tradeTitle: string;
  nsqfLevel: number;
  assessmentReference: string;
  issuedAt: string;
  schemaVersion: string;
  expiresAt?: string | null;
  isSimulated?: boolean;
  evidenceOrigin?: EvidenceOrigin;
  keyVersion?: string;
}): string {
  const payload =
    data.schemaVersion === "2.0"
      ? {
          assessmentReference: data.assessmentReference,
          cohortId: data.cohortId,
          credentialIdentifier: data.credentialIdentifier,
          institutionId: data.institutionId,
          issuedAt: data.issuedAt,
          nsqfLevel: data.nsqfLevel,
          schemaVersion: data.schemaVersion,
          tradeTitle: data.tradeTitle,
          workerProfileId: data.workerProfileId,
        }
      : {
          assessmentReference: data.assessmentReference,
          cohortId: data.cohortId,
          credentialIdentifier: data.credentialIdentifier,
          evidenceOrigin: data.evidenceOrigin || "real",
          expiresAt: data.expiresAt ?? null,
          institutionId: data.institutionId,
          isSimulated: Boolean(data.isSimulated),
          issuedAt: data.issuedAt,
          keyVersion: data.keyVersion || DEFAULT_KEY_VERSION,
          nsqfLevel: data.nsqfLevel,
          schemaVersion: data.schemaVersion,
          tradeTitle: data.tradeTitle,
          workerProfileId: data.workerProfileId,
        };

  return crypto.createHash("sha256").update(JSON.stringify(payload), "utf8").digest("hex");
}

function resolveSigningSecret(keyVersion: string): { key: string | null; isRevoked: boolean } {
  const resolution = getSigningKeyForVersion(keyVersion);
  if (resolution.isRevoked) return { key: null, isRevoked: true };
  if (resolution.key) return { key: resolution.key, isRevoked: false };
  if (process.env.CREDENTIAL_SIGNING_KEY) {
    return { key: process.env.CREDENTIAL_SIGNING_KEY, isRevoked: false };
  }
  if (isStrictLiveProduction()) {
    throw new AppError(
      "FATAL SECURITY CONFIGURATION: CREDENTIAL_SIGNING_KEY is required in production.",
      500,
      "CONFIGURATION_ERROR"
    );
  }
  return { key: "kaamsetu-default-test-signing-key-32-chars-long", isRevoked: false };
}

/**
 * Issues an auditable, cryptographically signed institutional credential atomically.
 * Enforces explicit worker consent, updates linked assessment & participant state,
 * and records an immutable verification history event.
 */
export async function issueInstitutionalCredential(
  input: IssueCredentialInput
): Promise<InstitutionalCredentialView> {
  if (input.learnerConsentObtained === false) {
    throw new AppError(
      "Explicit worker consent is required to issue and anchor institutional credentials.",
      403,
      "WORKER_CONSENT_REQUIRED"
    );
  }

  const evidenceOrigin: EvidenceOrigin =
    input.evidenceOrigin ||
    (input.isSimulated ? "simulated_sandbox" : isIsolatedDemoEnvironment() ? "simulated_sandbox" : "real");
  const isSimulated = Boolean(input.isSimulated || evidenceOrigin === "simulated_sandbox");

  if (isStrictLiveProduction() && isSimulated) {
    throw new AppError(
      "Simulated sandbox credentials cannot be issued in strict live production.",
      403,
      "SIMULATED_EVIDENCE_BLOCKED_IN_LIVE"
    );
  }

  const rawRandom = crypto.randomBytes(6).toString("hex").toUpperCase();
  const credentialIdentifier = `KST-INST-${input.nsqfLevel}-${rawRandom}`;
  const issuedAt = new Date().toISOString();
  const expiresAt =
    input.expiresAt !== undefined
      ? input.expiresAt
      : new Date(Date.now() + 365 * 24 * 3600 * 1000).toISOString();
  const schemaVersion = "2.1";
  const keyVersion = getActiveKeyVersion();

  const secretRes = resolveSigningSecret(keyVersion);
  if (secretRes.isRevoked || !secretRes.key) {
    throw new AppError(`Signing key version '${keyVersion}' is revoked or unavailable.`, 500, "SIGNING_KEY_UNAVAILABLE");
  }

  const canonicalHash = computeCanonicalCredentialHash({
    credentialIdentifier,
    workerProfileId: input.workerProfileId,
    institutionId: input.institutionId,
    cohortId: input.cohortId ?? null,
    tradeTitle: input.tradeTitle.trim(),
    nsqfLevel: input.nsqfLevel,
    assessmentReference: input.assessmentReference.trim(),
    issuedAt,
    schemaVersion,
    expiresAt,
    isSimulated,
    evidenceOrigin,
    keyVersion,
  });

  const integritySignature = crypto
    .createHmac("sha256", secretRes.key)
    .update(canonicalHash, "utf8")
    .digest("hex");

  const persistLocal = (): InstitutionalCredentialView => {
    const inst = localDemoStore.findInstitutionById(input.institutionId);
    const wp = localDemoStore.findWorkerProfileBySlugOrId(input.workerProfileId);

    const record: DemoInstitutionalCredentialRecord = {
      id: `icred-${crypto.randomUUID().slice(0, 12)}`,
      institution_id: input.institutionId,
      cohort_id: input.cohortId ?? null,
      participant_id: input.participantId ?? null,
      assessment_id: input.assessmentId ?? null,
      worker_profile_id: input.workerProfileId,
      credential_identifier: credentialIdentifier,
      trade_title: input.tradeTitle.trim(),
      nsqf_level: input.nsqfLevel,
      assessment_reference: input.assessmentReference.trim(),
      authorized_issuer_name: input.authorizedIssuerName,
      authorized_issuer_role: input.authorizedIssuerRole,
      issued_by_user_id: input.issuedByUserId ?? null,
      approved_by_user_id: input.approvedByUserId ?? null,
      learner_consent_obtained: input.learnerConsentObtained ?? true,
      worker_disclosure_enabled: true,
      status: "issued",
      issued_at: issuedAt,
      expires_at: expiresAt,
      verified_at: null,
      revoked_at: null,
      revocation_reason: null,
      is_simulated: isSimulated,
      evidence_origin: evidenceOrigin,
      schema_version: schemaVersion,
      key_version: keyVersion,
      canonical_payload_hash: canonicalHash,
      signing_algorithm: "HMAC-SHA256",
      integrity_signature: integritySignature,
      created_at: issuedAt,
      updated_at: issuedAt,
    };

    const saved = localDemoStore.saveInstitutionalCredential(record);

    if (input.assessmentId) {
      const assess = localDemoStore.getInstitutionalAssessmentById(input.assessmentId);
      if (assess) {
        localDemoStore.saveInstitutionalAssessment({
          ...assess,
          status: "credential_issued",
          updated_at: issuedAt,
        });
      }
    }

    if (input.cohortId) {
      const part = localDemoStore
        .listCohortParticipants(input.cohortId)
        .find((p) => p.worker_profile_id === input.workerProfileId);
      if (part) {
        localDemoStore.saveCohortParticipant({
          ...part,
          credential_issued: true,
          training_completed: true,
          lifecycle_stage: "credential_issued",
        });
      }
    }

    localDemoStore.saveCredentialAuditEvent({
      id: `audit-${crypto.randomUUID().slice(0, 12)}`,
      institution_id: input.institutionId,
      credential_id: saved.id,
      assessment_id: input.assessmentId ?? null,
      event_type: "credential_issued",
      actor_user_id: input.issuedByUserId ?? null,
      actor_role: input.authorizedIssuerRole,
      actor_name: input.authorizedIssuerName,
      is_simulated: isSimulated,
      details: {
        credentialIdentifier,
        nsqfLevel: input.nsqfLevel,
        evidenceOrigin,
        expiresAt,
      },
      created_at: issuedAt,
    });

    if (wp?.user_id) {
      localDemoStore.createNotification({
        user_id: wp.user_id,
        type: "system_notice",
        title: `Institutional credential issued: ${input.tradeTitle}`,
        body: `${inst?.name || "Partner Institution"} issued ${credentialIdentifier}${isSimulated ? " (Sandbox / Simulated)" : ""}. You can control public disclosure from your dashboard.`,
        action_url: "/dashboard",
      });
    }

    return {
      ...saved,
      institutionName: inst?.name,
      workerName: wp?.full_name || "Certified Craftsperson",
      workerSlug: wp?.slug,
    };
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findInstitutionById(input.institutionId)) {
    return persistLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Credential registry database unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return persistLocal();
  }

  try {
    const admin = createAdminClient();
    const { data: rpcRow, error: rpcErr } = await admin.rpc("issue_institutional_credential_atomic", {
      p_institution_id: input.institutionId,
      p_cohort_id: input.cohortId ?? null,
      p_participant_id: input.participantId ?? null,
      p_assessment_id: input.assessmentId ?? null,
      p_worker_profile_id: input.workerProfileId,
      p_credential_identifier: credentialIdentifier,
      p_trade_title: input.tradeTitle.trim(),
      p_nsqf_level: input.nsqfLevel,
      p_assessment_reference: input.assessmentReference.trim(),
      p_actor_user_id: input.issuedByUserId ?? null,
      p_actor_name: input.authorizedIssuerName,
      p_actor_role: input.authorizedIssuerRole,
      p_approved_by_user_id: input.approvedByUserId ?? null,
      p_learner_consent_obtained: input.learnerConsentObtained ?? true,
      p_is_simulated: isSimulated,
      p_evidence_origin: evidenceOrigin,
      p_expires_at: expiresAt,
      p_canonical_payload_hash: canonicalHash,
      p_integrity_signature: integritySignature,
      p_key_version: keyVersion,
      p_signing_algorithm: "HMAC-SHA256",
    });

    if (rpcErr || !rpcRow) {
      throw rpcErr || new AppError("Atomic credential issuance failed.", 500);
    }

    const row = rpcRow as any;
    return {
      ...row,
      workerName: "Certified Craftsperson",
      worker_disclosure_enabled: row.worker_disclosure_enabled ?? true,
      is_simulated: Boolean(row.is_simulated),
      evidence_origin: (row.evidence_origin as EvidenceOrigin) || evidenceOrigin,
      key_version: row.key_version || keyVersion,
      signing_algorithm: row.signing_algorithm || "HMAC-SHA256",
    };
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return persistLocal();
    }
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("DUAL_APPROVAL_REQUIRED") || msg.includes("ASSESSMENT_NOT_APPROVED")) {
      throw new AppError(msg, 409, "CONFLICT");
    }
    if (msg.includes("WORKER_CONSENT_REQUIRED")) {
      throw new AppError(msg, 403, "WORKER_CONSENT_REQUIRED");
    }
    throw new AppError(`Failed to issue institutional credential: ${msg}`, 503, "DATABASE_UNAVAILABLE");
  }
}

/**
 * Evaluates signature integrity, key revocation, expiration, suspension/revocation,
 * worker disclosure consent, and simulated vs real classification.
 */
function evaluateCredentialRecord(data: {
  credential_identifier: string;
  worker_profile_id: string;
  institution_id: string;
  cohort_id: string | null;
  trade_title: string;
  nsqf_level: number;
  assessment_reference: string;
  authorized_issuer_name: string;
  authorized_issuer_role: string;
  issued_at: string;
  expires_at?: string | null;
  verified_at?: string | null;
  revoked_at?: string | null;
  revocation_reason?: string | null;
  status: string;
  schema_version: string;
  key_version?: string;
  canonical_payload_hash?: string | null;
  integrity_signature: string;
  learner_consent_obtained: boolean;
  worker_disclosure_enabled?: boolean;
  is_simulated?: boolean;
  evidence_origin?: EvidenceOrigin;
  institutionName?: string;
  workerName?: string;
}): VerificationResult {
  const keyVersion = data.key_version || DEFAULT_KEY_VERSION;
  const isSimulated = Boolean(data.is_simulated || data.evidence_origin === "simulated_sandbox");
  const evidenceOrigin: EvidenceOrigin =
    data.evidence_origin || (isSimulated ? "simulated_sandbox" : "real");
  const workerDisclosureEnabled =
    Boolean(data.learner_consent_obtained) && (data.worker_disclosure_enabled ?? true);

  // Worker self-sovereign disclosure guard: never leak worker name if disclosure is disabled
  if (!workerDisclosureEnabled) {
    return {
      isValid: false,
      status: "private",
      credentialIdentifier: data.credential_identifier,
      tradeTitle: data.trade_title,
      nsqfLevel: data.nsqf_level,
      authorizedIssuerName: data.authorized_issuer_name,
      authorizedIssuerRole: data.authorized_issuer_role,
      issuedAt: data.issued_at,
      expiresAt: data.expires_at ?? null,
      signatureVerified: false,
      tamperEvident: false,
      isSimulated,
      evidenceOrigin,
      workerDisclosureEnabled: false,
      institutionName: data.institutionName,
      workerName: undefined,
      keyVersion,
      reason: "Worker has disabled public disclosure for this institutional credential.",
    };
  }

  const canonicalHash = computeCanonicalCredentialHash({
    credentialIdentifier: data.credential_identifier,
    workerProfileId: data.worker_profile_id,
    institutionId: data.institution_id,
    cohortId: data.cohort_id ?? null,
    tradeTitle: data.trade_title,
    nsqfLevel: data.nsqf_level,
    assessmentReference: data.assessment_reference,
    issuedAt: data.issued_at,
    schemaVersion: data.schema_version || "2.0",
    expiresAt: data.expires_at ?? null,
    isSimulated,
    evidenceOrigin,
    keyVersion,
  });

  const secretRes = resolveSigningSecret(keyVersion);
  if (secretRes.isRevoked || !secretRes.key) {
    return {
      isValid: false,
      status: "revoked",
      credentialIdentifier: data.credential_identifier,
      tradeTitle: data.trade_title,
      nsqfLevel: data.nsqf_level,
      authorizedIssuerName: data.authorized_issuer_name,
      authorizedIssuerRole: data.authorized_issuer_role,
      issuedAt: data.issued_at,
      expiresAt: data.expires_at ?? null,
      signatureVerified: false,
      tamperEvident: false,
      isSimulated,
      evidenceOrigin,
      workerDisclosureEnabled: true,
      institutionName: data.institutionName,
      workerName: data.workerName,
      keyVersion,
      canonicalHash,
      reason: `Cryptographic signing key version '${keyVersion}' has been revoked or is unavailable.`,
    };
  }

  const expectedSignature = crypto
    .createHmac("sha256", secretRes.key)
    .update(canonicalHash, "utf8")
    .digest("hex");

  let signatureMatches = false;
  try {
    const sigBuf = Buffer.from(data.integrity_signature || "", "hex");
    const expBuf = Buffer.from(expectedSignature, "hex");
    signatureMatches =
      sigBuf.length === expBuf.length &&
      sigBuf.length > 0 &&
      crypto.timingSafeEqual(sigBuf, expBuf);
  } catch {
    signatureMatches = false;
  }

  const storedHashMatches =
    !data.canonical_payload_hash || data.canonical_payload_hash === canonicalHash;

  if (!signatureMatches || !storedHashMatches) {
    return {
      isValid: false,
      status: "tampered",
      credentialIdentifier: data.credential_identifier,
      tradeTitle: data.trade_title,
      nsqfLevel: data.nsqf_level,
      authorizedIssuerName: data.authorized_issuer_name,
      authorizedIssuerRole: data.authorized_issuer_role,
      issuedAt: data.issued_at,
      expiresAt: data.expires_at ?? null,
      signatureVerified: false,
      tamperEvident: true,
      isSimulated,
      evidenceOrigin,
      workerDisclosureEnabled: true,
      institutionName: data.institutionName,
      workerName: data.workerName,
      keyVersion,
      canonicalHash,
      reason: "Cryptographic signature mismatch — credential integrity compromised or tampered.",
    };
  }

  if (data.status === "revoked") {
    return {
      isValid: false,
      status: "revoked",
      credentialIdentifier: data.credential_identifier,
      tradeTitle: data.trade_title,
      nsqfLevel: data.nsqf_level,
      authorizedIssuerName: data.authorized_issuer_name,
      authorizedIssuerRole: data.authorized_issuer_role,
      issuedAt: data.issued_at,
      expiresAt: data.expires_at ?? null,
      revokedAt: data.revoked_at ?? null,
      revocationReason: data.revocation_reason ?? null,
      signatureVerified: true,
      tamperEvident: false,
      isSimulated,
      evidenceOrigin,
      workerDisclosureEnabled: true,
      institutionName: data.institutionName,
      workerName: data.workerName,
      keyVersion,
      canonicalHash,
      reason: `Credential formally revoked: ${data.revocation_reason || "Revoked by issuing institution"}`,
    };
  }

  if (data.status === "suspended") {
    return {
      isValid: false,
      status: "suspended",
      credentialIdentifier: data.credential_identifier,
      tradeTitle: data.trade_title,
      nsqfLevel: data.nsqf_level,
      authorizedIssuerName: data.authorized_issuer_name,
      authorizedIssuerRole: data.authorized_issuer_role,
      issuedAt: data.issued_at,
      expiresAt: data.expires_at ?? null,
      revocationReason: data.revocation_reason ?? null,
      signatureVerified: true,
      tamperEvident: false,
      isSimulated,
      evidenceOrigin,
      workerDisclosureEnabled: true,
      institutionName: data.institutionName,
      workerName: data.workerName,
      keyVersion,
      canonicalHash,
      reason: `Credential currently suspended: ${data.revocation_reason || "Pending institutional review"}`,
    };
  }

  const isExpired =
    data.status === "expired" ||
    Boolean(data.expires_at && !Number.isNaN(Date.parse(data.expires_at)) && Date.parse(data.expires_at) < Date.now());

  if (isExpired) {
    return {
      isValid: false,
      status: "expired",
      credentialIdentifier: data.credential_identifier,
      tradeTitle: data.trade_title,
      nsqfLevel: data.nsqf_level,
      authorizedIssuerName: data.authorized_issuer_name,
      authorizedIssuerRole: data.authorized_issuer_role,
      issuedAt: data.issued_at,
      expiresAt: data.expires_at ?? null,
      signatureVerified: true,
      tamperEvident: false,
      isSimulated,
      evidenceOrigin,
      workerDisclosureEnabled: true,
      institutionName: data.institutionName,
      workerName: data.workerName,
      keyVersion,
      canonicalHash,
      reason: `Credential expired on ${data.expires_at ? new Date(data.expires_at).toLocaleDateString("en-IN") : "past expiry date"}.`,
    };
  }

  return {
    isValid: true,
    status: (data.status as CredentialStatus) || "issued",
    credentialIdentifier: data.credential_identifier,
    tradeTitle: data.trade_title,
    nsqfLevel: data.nsqf_level,
    authorizedIssuerName: data.authorized_issuer_name,
    authorizedIssuerRole: data.authorized_issuer_role,
    issuedAt: data.issued_at,
    expiresAt: data.expires_at ?? null,
    verifiedAt: data.verified_at ?? null,
    signatureVerified: true,
    tamperEvident: false,
    isSimulated,
    evidenceOrigin,
    workerDisclosureEnabled: true,
    institutionName: data.institutionName,
    workerName: data.workerName,
    keyVersion,
    canonicalHash,
    reason: isSimulated
      ? "Cryptographically signed in sandbox/simulated mode. Not a live government or production institutional certification."
      : "Cryptographic signature verified against issuing institution record.",
  };
}

/**
 * Verifies an institutional credential by its public identifier (`KST-INST-...`).
 */
export async function verifyInstitutionalCredentialByIdentifier(
  credentialIdentifier: string
): Promise<VerificationResult> {
  const normId = (credentialIdentifier || "").trim().toUpperCase();

  const notFoundResult: VerificationResult = {
    isValid: false,
    status: "not_found",
    credentialIdentifier: normId,
    tradeTitle: "",
    nsqfLevel: 0,
    authorizedIssuerName: "",
    authorizedIssuerRole: "",
    issuedAt: "",
    signatureVerified: false,
    tamperEvident: false,
    isSimulated: false,
    evidenceOrigin: "real",
    workerDisclosureEnabled: false,
    reason: "Institutional credential not found in registry.",
  };

  if (!normId) return notFoundResult;

  if (isDemoPersistenceAllowed()) {
    const localCred = localDemoStore.findInstitutionalCredentialByIdentifier(normId);
    if (localCred) {
      const inst = localDemoStore.findInstitutionById(localCred.institution_id);
      const wp = localDemoStore.findWorkerProfileBySlugOrId(localCred.worker_profile_id);
      return evaluateCredentialRecord({
        ...localCred,
        institutionName: inst?.name,
        workerName: wp?.full_name || "Certified Craftsperson",
      });
    }
  }

  if (!isConfigured.supabase) {
    return notFoundResult;
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("institutional_credentials")
      .select(`
        *,
        institutions:institution_id (name),
        worker_profiles:worker_profile_id (profiles:user_id(full_name))
      `)
      .eq("credential_identifier", normId)
      .maybeSingle();

    if (error) throw error;
    if (!data) return notFoundResult;

    return evaluateCredentialRecord({
      ...(data as any),
      institutionName: (data as any).institutions?.name,
      workerName: (data as any).worker_profiles?.profiles?.full_name || "Certified Craftsperson",
    });
  } catch (err) {
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return notFoundResult;
    }
    throw new AppError("Institutional verification registry unavailable.", 503, "DATABASE_UNAVAILABLE");
  }
}

/**
 * Transitions an institutional credential status atomically (`suspend`, `revoke`, `reactivate`).
 * Rejects mutating terminal `revoked` or `expired` credentials with HTTP 409.
 */
export async function transitionInstitutionalCredential(params: {
  credentialId: string;
  targetStatus: "active" | "suspended" | "revoked";
  reason: string;
  expectedInstitutionId?: string | null;
  actorUserId: string;
  actorName: string;
  actorRole: string;
}): Promise<InstitutionalCredentialView | null> {
  const runLocal = (): InstitutionalCredentialView | null => {
    const existing = localDemoStore.getInstitutionalCredentialById(params.credentialId);
    if (!existing) return null;
    if (params.expectedInstitutionId && existing.institution_id !== params.expectedInstitutionId) {
      throw new AppError("Forbidden: You cannot modify another institution's credential.", 403, "FORBIDDEN");
    }
    if (existing.status === "revoked" || existing.status === "expired") {
      throw new AppError(
        `Credential is in terminal '${existing.status}' state and cannot be modified.`,
        409,
        "TERMINAL_CREDENTIAL_STATE"
      );
    }

    const nowIso = new Date().toISOString();
    const updated = localDemoStore.saveInstitutionalCredential({
      ...existing,
      status: params.targetStatus,
      revoked_at: params.targetStatus === "revoked" ? nowIso : existing.revoked_at,
      revocation_reason: params.targetStatus === "active" ? null : params.reason,
      updated_at: nowIso,
    });

    const eventType =
      params.targetStatus === "revoked"
        ? "credential_revoked"
        : params.targetStatus === "suspended"
          ? "credential_suspended"
          : "credential_reactivated";

    localDemoStore.saveCredentialAuditEvent({
      id: `audit-${crypto.randomUUID().slice(0, 12)}`,
      institution_id: existing.institution_id,
      credential_id: existing.id,
      assessment_id: existing.assessment_id,
      event_type: eventType,
      actor_user_id: params.actorUserId,
      actor_role: params.actorRole,
      actor_name: params.actorName,
      is_simulated: existing.is_simulated,
      details: { reason: params.reason, targetStatus: params.targetStatus },
      created_at: nowIso,
    });

    const inst = localDemoStore.findInstitutionById(updated.institution_id);
    const wp = localDemoStore.findWorkerProfileBySlugOrId(updated.worker_profile_id);
    return {
      ...updated,
      institutionName: inst?.name,
      workerName: wp?.full_name || "Certified Craftsperson",
      workerSlug: wp?.slug,
    };
  };

  if (isDemoPersistenceAllowed() && localDemoStore.getInstitutionalCredentialById(params.credentialId)) {
    return runLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Credential registry database unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return runLocal();
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await admin.rpc("transition_institutional_credential_atomic", {
      p_credential_id: params.credentialId,
      p_institution_id: params.expectedInstitutionId ?? null,
      p_target_status: params.targetStatus,
      p_reason: params.reason,
      p_actor_user_id: params.actorUserId,
      p_actor_name: params.actorName,
      p_actor_role: params.actorRole,
    });

    if (error) {
      const msg = error.message || "";
      if (msg.includes("CREDENTIAL_NOT_FOUND")) return null;
      if (msg.includes("TERMINAL_CREDENTIAL_STATE")) {
        throw new AppError(msg, 409, "TERMINAL_CREDENTIAL_STATE");
      }
      throw error;
    }

    return (data as unknown as InstitutionalCredentialView) || null;
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return runLocal();
    }
    throw new AppError("Failed to transition institutional credential.", 503, "DATABASE_UNAVAILABLE");
  }
}

/**
 * Worker self-sovereign disclosure toggle on an institutional credential issued to them.
 */
export async function toggleWorkerCredentialDisclosure(params: {
  credentialId: string;
  workerProfileId: string;
  workerUserId: string;
  workerName: string;
  disclosureEnabled: boolean;
}): Promise<InstitutionalCredentialView> {
  const runLocal = (): InstitutionalCredentialView => {
    const existing = localDemoStore.getInstitutionalCredentialById(params.credentialId);
    if (!existing) throw new AppError("Credential not found.", 404, "NOT_FOUND");
    if (existing.worker_profile_id !== params.workerProfileId) {
      throw new AppError("Forbidden: You can only control disclosure on your own credentials.", 403, "FORBIDDEN");
    }
    const nowIso = new Date().toISOString();
    const updated = localDemoStore.saveInstitutionalCredential({
      ...existing,
      worker_disclosure_enabled: params.disclosureEnabled,
      updated_at: nowIso,
    });
    localDemoStore.saveCredentialAuditEvent({
      id: `audit-${crypto.randomUUID().slice(0, 12)}`,
      institution_id: existing.institution_id,
      credential_id: existing.id,
      assessment_id: existing.assessment_id,
      event_type: "disclosure_toggled",
      actor_user_id: params.workerUserId,
      actor_role: "worker",
      actor_name: params.workerName,
      is_simulated: existing.is_simulated,
      details: { workerDisclosureEnabled: params.disclosureEnabled },
      created_at: nowIso,
    });
    const inst = localDemoStore.findInstitutionById(updated.institution_id);
    return {
      ...updated,
      institutionName: inst?.name,
      workerName: params.workerName,
    };
  };

  if (isDemoPersistenceAllowed() && localDemoStore.getInstitutionalCredentialById(params.credentialId)) {
    return runLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Credential registry database unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return runLocal();
  }

  try {
    const admin = createAdminClient();
    const { data: existing, error: fErr } = await admin
      .from("institutional_credentials")
      .select("*")
      .eq("id", params.credentialId)
      .maybeSingle();
    if (fErr) throw fErr;
    if (!existing) throw new AppError("Credential not found.", 404, "NOT_FOUND");
    if (existing.worker_profile_id !== params.workerProfileId) {
      throw new AppError("Forbidden: You can only control disclosure on your own credentials.", 403, "FORBIDDEN");
    }
    const { data: updated, error } = await admin
      .from("institutional_credentials")
      .update({
        worker_disclosure_enabled: params.disclosureEnabled,
        updated_at: new Date().toISOString(),
      })
      .eq("id", existing.id)
      .select("*")
      .single();
    if (error || !updated) throw error || new AppError("Failed to update credential disclosure.", 500);

    await admin.from("credential_verification_history").insert({
      institution_id: existing.institution_id,
      credential_id: existing.id,
      assessment_id: existing.assessment_id ?? null,
      event_type: "disclosure_toggled",
      actor_user_id: params.workerUserId,
      actor_role: "worker",
      actor_name: params.workerName,
      is_simulated: Boolean(existing.is_simulated),
      details: { workerDisclosureEnabled: params.disclosureEnabled },
    });

    return { ...(updated as any), workerName: params.workerName };
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return runLocal();
    }
    throw new AppError("Could not update credential disclosure.", 503, "DATABASE_UNAVAILABLE");
  }
}

// Backward-compatible wrappers used by legacy routes & tests
export async function suspendInstitutionalCredential(
  credentialId: string,
  reason: string,
  expectedInstitutionId?: string | null,
  actor?: { id: string; name: string; role: string }
) {
  return transitionInstitutionalCredential({
    credentialId,
    targetStatus: "suspended",
    reason,
    expectedInstitutionId,
    actorUserId: actor?.id || "system",
    actorName: actor?.name || "Institution Verifier",
    actorRole: actor?.role || "owner",
  });
}

export async function revokeInstitutionalCredential(
  credentialId: string,
  reason: string,
  expectedInstitutionId?: string | null,
  actor?: { id: string; name: string; role: string }
) {
  return transitionInstitutionalCredential({
    credentialId,
    targetStatus: "revoked",
    reason,
    expectedInstitutionId,
    actorUserId: actor?.id || "system",
    actorName: actor?.name || "Institution Verifier",
    actorRole: actor?.role || "owner",
  });
}

/**
 * Generates an institutional partner API key with SHA-256 hash storage.
 */
export async function generatePartnerApiKey(options: {
  institutionId: string;
  keyName: string;
  isSandbox?: boolean;
  rateLimitPerMinute?: number;
}) {
  const supabase = createAdminClient();
  if (!supabase) throw new AppError("Database client unavailable", 503, "DATABASE_UNAVAILABLE");

  const isSandbox = options.isSandbox ?? true;
  const prefix = isSandbox ? "kst_test" : "kst_live";
  const rawToken = crypto.randomBytes(24).toString("hex");
  const fullApiKey = `${prefix}_${rawToken}`;
  const keyHash = crypto.createHash("sha256").update(fullApiKey).digest("hex");

  const { data, error } = await supabase
    .from("institutional_partner_api_keys")
    .insert({
      institution_id: options.institutionId,
      key_name: options.keyName,
      key_prefix: `${prefix}_${rawToken.substring(0, 4)}...`,
      api_key_hash: keyHash,
      is_sandbox: isSandbox,
      rate_limit_per_minute: options.rateLimitPerMinute || 60,
      status: "active",
    })
    .select()
    .single();

  if (error || !data) {
    throw new AppError(`Failed to generate partner API key: ${error?.message || "Unknown"}`, 500);
  }

  return {
    keyRecord: data,
    rawApiKey: fullApiKey,
  };
}

/**
 * Validates a raw partner API key from incoming Authorization header.
 */
export async function validatePartnerApiKey(rawApiKey: string) {
  if (!rawApiKey || typeof rawApiKey !== "string") {
    return { isValid: false, reason: "Missing API key" };
  }
  if (!isConfigured.supabase) {
    return { isValid: false, reason: "Partner API key store unavailable" };
  }

  const supabase = createAdminClient();
  const keyHash = crypto.createHash("sha256").update(rawApiKey.trim()).digest("hex");

  const { data, error } = await supabase
    .from("institutional_partner_api_keys")
    .select(`
      *,
      institutions:institution_id (*)
    `)
    .eq("api_key_hash", keyHash)
    .maybeSingle();

  if (error || !data) {
    return { isValid: false, reason: "Invalid partner API key" };
  }

  if (data.status !== "active") {
    return { isValid: false, reason: `API key is ${data.status}` };
  }

  if (data.expires_at && new Date(data.expires_at) < new Date()) {
    return { isValid: false, reason: "API key has expired" };
  }

  return {
    isValid: true,
    keyRecord: data,
    institution: (data as any).institutions,
  };
}
