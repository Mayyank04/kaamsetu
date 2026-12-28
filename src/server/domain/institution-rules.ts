/**
 * KAAMSETU — Pure Institutional Verification & Credential Governance Domain Rules
 *
 * Framework-agnostic, repository-agnostic business invariants:
 * 1. Authorized verifier role permission matrix (`owner`, `lead_verifier`, `assessor`, `auditor`)
 * 2. Multi-party (two-person) approval rules for sensitive/high-NSQF attestations
 * 3. Conflicting approval & self-approval defense (`primary_reviewer_id !== secondary_approver_id`)
 * 4. Separation of simulated sandbox evidence vs real verified institutional credentials
 * 5. Institution-scoped real analytics computation
 */

import type {
  AssessmentEvidenceItemView,
  AssessmentStatus,
  CohortWithMetrics,
  EvidenceOrigin,
  Institution,
  InstitutionalAssessmentView,
  InstitutionalCredentialView,
  InstitutionMemberRole,
  InstitutionMemberView,
  InstitutionScopedAnalytics,
  InstitutionSignatoryView,
} from "@/types/institution";

export type InstitutionPermission =
  | "inst:read"
  | "inst:update"
  | "members:read"
  | "members:manage"
  | "signatories:read"
  | "signatories:manage"
  | "cohorts:read"
  | "cohorts:write"
  | "assessments:read"
  | "assessments:write"
  | "assessments:primary_review"
  | "assessments:secondary_approve"
  | "evidence:read"
  | "evidence:submit"
  | "credentials:read"
  | "credentials:issue"
  | "credentials:transition"
  | "audit:read";

const ROLE_PERMISSIONS: Record<InstitutionMemberRole, ReadonlySet<InstitutionPermission>> = {
  owner: new Set<InstitutionPermission>([
    "inst:read",
    "inst:update",
    "members:read",
    "members:manage",
    "signatories:read",
    "signatories:manage",
    "cohorts:read",
    "cohorts:write",
    "assessments:read",
    "assessments:write",
    "assessments:primary_review",
    "assessments:secondary_approve",
    "evidence:read",
    "evidence:submit",
    "credentials:read",
    "credentials:issue",
    "credentials:transition",
    "audit:read",
  ]),
  lead_verifier: new Set<InstitutionPermission>([
    "inst:read",
    "members:read",
    "signatories:read",
    "cohorts:read",
    "cohorts:write",
    "assessments:read",
    "assessments:write",
    "assessments:primary_review",
    "assessments:secondary_approve",
    "evidence:read",
    "evidence:submit",
    "credentials:read",
    "credentials:issue",
    "credentials:transition",
    "audit:read",
  ]),
  assessor: new Set<InstitutionPermission>([
    "inst:read",
    "members:read",
    "signatories:read",
    "cohorts:read",
    "cohorts:write",
    "assessments:read",
    "assessments:write",
    "assessments:primary_review",
    "evidence:read",
    "evidence:submit",
    "credentials:read",
    "audit:read",
  ]),
  auditor: new Set<InstitutionPermission>([
    "inst:read",
    "members:read",
    "signatories:read",
    "cohorts:read",
    "assessments:read",
    "evidence:read",
    "credentials:read",
    "audit:read",
  ]),
};

export function normalizeInstitutionRole(role?: string | null): InstitutionMemberRole {
  if (role === "owner" || role === "lead_verifier" || role === "assessor" || role === "auditor") {
    return role;
  }
  return "auditor";
}

export function hasInstitutionPermission(
  role: InstitutionMemberRole | string,
  permission: InstitutionPermission
): boolean {
  const normalized = normalizeInstitutionRole(role);
  return ROLE_PERMISSIONS[normalized]?.has(permission) ?? false;
}

/**
 * Determines whether an institutional attestation requires multi-party (two-person) approval.
 * Triggered automatically for:
 * - NSQF Level 5 or higher (Master / Supervisor / Technician Diploma)
 * - Explicitly flagged sensitive attestations
 * - High-risk electrical, high-voltage, gas, structural, or safety supervisor trades
 */
export function requiresMultiPartyApproval(input: {
  nsqfLevel: number;
  isSensitiveAttestation?: boolean;
  tradeTitle?: string;
}): boolean {
  if (input.isSensitiveAttestation) return true;
  if (Number(input.nsqfLevel) >= 5) return true;
  const lower = (input.tradeTitle || "").toLowerCase();
  return (
    lower.includes("master") ||
    lower.includes("high voltage") ||
    lower.includes("high-voltage") ||
    lower.includes("safety officer") ||
    lower.includes("structural") ||
    lower.includes("gas technician")
  );
}

export interface AssessmentReviewDecisionResult {
  allowed: boolean;
  statusCode: number;
  code?: string;
  reason?: string;
  nextStatus?: AssessmentStatus;
  eventType?: "primary_approved" | "secondary_approved" | "assessment_rejected" | "approval_conflict_blocked";
}

/**
 * Evaluates primary review, secondary dual-approval, or rejection on an assessment.
 * Strictly derives actor identity from the authenticated session and enforces:
 * - Separation of duties (`primary_reviewer_id !== secondary_approver_id`)
 * - Terminal state immutability (`rejected` and `credential_issued` cannot be approved)
 * - Mandatory evidence & explicit worker consent before approval
 * - Role checks (`assessor` cannot perform secondary approval)
 */
export function evaluateAssessmentDecision(params: {
  assessment: Pick<
    InstitutionalAssessmentView,
    | "status"
    | "requires_dual_approval"
    | "worker_consent_granted"
    | "primary_reviewer_id"
    | "secondary_approver_id"
  > & { evidenceCount: number };
  actorUserId: string;
  actorRole: InstitutionMemberRole;
  action: "submit" | "primary_approve" | "secondary_approve" | "reject";
  reason?: string;
}): AssessmentReviewDecisionResult {
  const { assessment, actorUserId, actorRole, action } = params;

  if (assessment.status === "credential_issued") {
    return {
      allowed: false,
      statusCode: 409,
      code: "CONFLICT_ALREADY_ISSUED",
      reason: "A cryptographic credential has already been issued for this assessment.",
    };
  }

  if (assessment.status === "rejected") {
    return {
      allowed: false,
      statusCode: 409,
      code: "CONFLICT_ASSESSMENT_REJECTED",
      reason: "This assessment has already been rejected and cannot be approved. Create a new re-assessment instead.",
      eventType: "approval_conflict_blocked",
    };
  }

  if (action === "submit") {
    if (!hasInstitutionPermission(actorRole, "assessments:write")) {
      return {
        allowed: false,
        statusCode: 403,
        code: "FORBIDDEN",
        reason: "Your verifier role cannot submit assessments for review.",
      };
    }
    if (assessment.status !== "draft") {
      return {
        allowed: false,
        statusCode: 409,
        code: "INVALID_STATE",
        reason: `Only draft assessments can be submitted (current status: ${assessment.status}).`,
      };
    }
    return { allowed: true, statusCode: 200, nextStatus: "submitted" };
  }

  if (action === "reject") {
    if (!hasInstitutionPermission(actorRole, "assessments:primary_review")) {
      return {
        allowed: false,
        statusCode: 403,
        code: "FORBIDDEN",
        reason: "Your verifier role does not have permission to reject assessments.",
      };
    }
    if (!params.reason || params.reason.trim().length < 5) {
      return {
        allowed: false,
        statusCode: 400,
        code: "REJECTION_REASON_REQUIRED",
        reason: "Provide a clear rejection reason (at least 5 characters) for the audit trail.",
      };
    }
    return {
      allowed: true,
      statusCode: 200,
      nextStatus: "rejected",
      eventType: "assessment_rejected",
    };
  }

  if (action === "primary_approve") {
    if (!hasInstitutionPermission(actorRole, "assessments:primary_review")) {
      return {
        allowed: false,
        statusCode: 403,
        code: "FORBIDDEN",
        reason: "Your verifier role is not authorized to perform skill assessment reviews.",
      };
    }
    if (assessment.status !== "draft" && assessment.status !== "submitted") {
      return {
        allowed: false,
        statusCode: 409,
        code: "CONFLICT_DUPLICATE_APPROVAL",
        reason: `Primary review is already recorded (current status: ${assessment.status}).`,
        eventType: "approval_conflict_blocked",
      };
    }
    if (!assessment.worker_consent_granted) {
      return {
        allowed: false,
        statusCode: 403,
        code: "WORKER_CONSENT_REQUIRED",
        reason: "Explicit worker consent must be recorded before approving this skill assessment.",
      };
    }
    if (assessment.evidenceCount < 1) {
      return {
        allowed: false,
        statusCode: 400,
        code: "EVIDENCE_REQUIRED",
        reason: "Submit at least one assessment evidence artifact before approving.",
      };
    }

    const nextStatus: AssessmentStatus = assessment.requires_dual_approval
      ? "primary_approved"
      : "approved";

    return {
      allowed: true,
      statusCode: 200,
      nextStatus,
      eventType: "primary_approved",
    };
  }

  // action === "secondary_approve"
  if (!hasInstitutionPermission(actorRole, "assessments:secondary_approve")) {
    return {
      allowed: false,
      statusCode: 403,
      code: "SECONDARY_APPROVAL_ROLE_REQUIRED",
      reason: "Only an Institution Owner or Lead Verifier may grant secondary multi-party approval.",
    };
  }

  if (!assessment.requires_dual_approval) {
    return {
      allowed: false,
      statusCode: 409,
      code: "DUAL_APPROVAL_NOT_REQUIRED",
      reason: "This standard assessment does not require secondary approval.",
    };
  }

  if (assessment.status !== "primary_approved") {
    return {
      allowed: false,
      statusCode: 409,
      code: "PRIMARY_REVIEW_REQUIRED_FIRST",
      reason: `Secondary approval requires primary review first (current status: ${assessment.status}).`,
      eventType: "approval_conflict_blocked",
    };
  }

  if (assessment.primary_reviewer_id && assessment.primary_reviewer_id === actorUserId) {
    return {
      allowed: false,
      statusCode: 409,
      code: "CONFLICT_SELF_APPROVAL",
      reason:
        "Conflict of interest blocked: The primary reviewer cannot also act as the secondary approver on a sensitive attestation.",
      eventType: "approval_conflict_blocked",
    };
  }

  if (!assessment.worker_consent_granted) {
    return {
      allowed: false,
      statusCode: 403,
      code: "WORKER_CONSENT_REQUIRED",
      reason: "Worker consent is currently withdrawn. Secondary approval cannot proceed.",
    };
  }

  return {
    allowed: true,
    statusCode: 200,
    nextStatus: "approved",
    eventType: "secondary_approved",
  };
}

/**
 * Validates whether an institution & authenticated actor are eligible to issue a credential,
 * preventing unauthorized badges and enforcing strict real vs simulated separation.
 */
export function evaluateCredentialIssuanceEligibility(params: {
  institution: Pick<Institution, "verification_status" | "partner_status">;
  actorRole: InstitutionMemberRole;
  actorIsAdmin?: boolean;
  learnerConsentObtained: boolean;
  isSimulated: boolean;
  evidenceOrigin: EvidenceOrigin;
  isStrictLiveProduction: boolean;
  assessment?: Pick<
    InstitutionalAssessmentView,
    | "status"
    | "requires_dual_approval"
    | "primary_reviewer_id"
    | "secondary_approver_id"
    | "evidence_origin"
    | "worker_consent_granted"
  > | null;
}): { allowed: boolean; statusCode: number; code?: string; reason?: string } {
  if (!params.actorIsAdmin && !hasInstitutionPermission(params.actorRole, "credentials:issue")) {
    return {
      allowed: false,
      statusCode: 403,
      code: "UNAUTHORIZED_CREDENTIAL_ISSUER",
      reason: "Only authorized Institution Owners or Lead Verifiers can issue cryptographic credentials.",
    };
  }

  if (!params.learnerConsentObtained) {
    return {
      allowed: false,
      statusCode: 403,
      code: "WORKER_CONSENT_REQUIRED",
      reason: "Explicit worker consent is required before issuing and anchoring an institutional credential.",
    };
  }

  if (params.isStrictLiveProduction && (params.isSimulated || params.evidenceOrigin === "simulated_sandbox")) {
    return {
      allowed: false,
      statusCode: 403,
      code: "SIMULATED_EVIDENCE_BLOCKED_IN_LIVE",
      reason: "Simulated sandbox evidence cannot be issued as a credential in strict live production.",
    };
  }

  // Prevent unverified/suspended institutions from issuing real (non-simulated) institutional badges
  if (!params.isSimulated && params.evidenceOrigin === "real") {
    if (params.institution.verification_status !== "verified") {
      return {
        allowed: false,
        statusCode: 403,
        code: "INSTITUTION_NOT_AUTHORIZED_FOR_LIVE_BADGES",
        reason: `Institution verification status is '${params.institution.verification_status}'. Only verified institutions may issue live institutional badges.`,
      };
    }
  }

  if (params.assessment) {
    if (!params.assessment.worker_consent_granted) {
      return {
        allowed: false,
        statusCode: 403,
        code: "WORKER_CONSENT_REQUIRED",
        reason: "Worker consent is not granted on the linked skill assessment.",
      };
    }

    if (params.assessment.status === "credential_issued") {
      return {
        allowed: false,
        statusCode: 409,
        code: "CONFLICT_ALREADY_ISSUED",
        reason: "A credential has already been issued for this assessment.",
      };
    }

    if (params.assessment.status !== "approved") {
      return {
        allowed: false,
        statusCode: 409,
        code: "ASSESSMENT_NOT_APPROVED",
        reason: `Assessment must be fully approved before credential issuance (current status: ${params.assessment.status}).`,
      };
    }

    if (
      params.assessment.requires_dual_approval &&
      (!params.assessment.primary_reviewer_id ||
        !params.assessment.secondary_approver_id ||
        params.assessment.primary_reviewer_id === params.assessment.secondary_approver_id)
    ) {
      return {
        allowed: false,
        statusCode: 409,
        code: "DUAL_APPROVAL_REQUIRED",
        reason: "Sensitive attestation requires two distinct authenticated verifiers before credential issuance.",
      };
    }

    // Simulated evidence can NEVER produce a real (non-simulated) badge!
    if (params.assessment.evidence_origin === "simulated_sandbox" && (!params.isSimulated || params.evidenceOrigin === "real")) {
      return {
        allowed: false,
        statusCode: 409,
        code: "SIMULATED_EVIDENCE_CANNOT_ISSUE_REAL_BADGE",
        reason: "An assessment backed by simulated sandbox evidence cannot issue a real verified institutional credential.",
      };
    }
  }

  return { allowed: true, statusCode: 200 };
}

/**
 * Computes real, strictly institution-scoped analytics (zero global fake numbers).
 */
export function computeInstitutionScopedAnalytics(input: {
  institutionId: string;
  cohorts: CohortWithMetrics[];
  assessments: InstitutionalAssessmentView[];
  evidenceItems: AssessmentEvidenceItemView[];
  credentials: InstitutionalCredentialView[];
  members: InstitutionMemberView[];
  signatories: InstitutionSignatoryView[];
  nowMs?: number;
}): InstitutionScopedAnalytics {
  const nowMs = input.nowMs ?? Date.now();

  const activeCohortsCount = input.cohorts.filter((c) => c.status === "active").length;
  const totalEnrolledTrainees = input.cohorts.reduce((s, c) => s + (c.enrolledCount || 0), 0);
  const consentedTraineesCount = input.cohorts.reduce((s, c) => s + (c.consentedCount || 0), 0);
  const consentRatePercent =
    totalEnrolledTrainees > 0
      ? Math.round((consentedTraineesCount / totalEnrolledTrainees) * 100)
      : 0;

  const assessmentsSummary = {
    total: input.assessments.length,
    draft: 0,
    submitted: 0,
    primaryApprovedAwaitingDual: 0,
    approvedReadyToIssue: 0,
    rejected: 0,
    credentialIssued: 0,
  };
  for (const a of input.assessments) {
    if (a.status === "draft") assessmentsSummary.draft += 1;
    else if (a.status === "submitted") assessmentsSummary.submitted += 1;
    else if (a.status === "primary_approved") assessmentsSummary.primaryApprovedAwaitingDual += 1;
    else if (a.status === "approved") assessmentsSummary.approvedReadyToIssue += 1;
    else if (a.status === "rejected") assessmentsSummary.rejected += 1;
    else if (a.status === "credential_issued") assessmentsSummary.credentialIssued += 1;
  }

  const credentialsSummary = {
    total: input.credentials.length,
    active: 0,
    suspended: 0,
    revoked: 0,
    expired: 0,
    realCount: 0,
    simulatedCount: 0,
  };
  for (const c of input.credentials) {
    if (c.is_simulated || c.evidence_origin === "simulated_sandbox") {
      credentialsSummary.simulatedCount += 1;
    } else {
      credentialsSummary.realCount += 1;
    }

    const isTimeExpired = Boolean(c.expires_at && Date.parse(c.expires_at) < nowMs);
    if (c.status === "revoked") credentialsSummary.revoked += 1;
    else if (c.status === "suspended") credentialsSummary.suspended += 1;
    else if (c.status === "expired" || isTimeExpired) credentialsSummary.expired += 1;
    else credentialsSummary.active += 1;
  }

  const realEvidence = input.evidenceItems.filter((e) => e.evidence_origin === "real").length;
  const simulatedEvidence = input.evidenceItems.length - realEvidence;

  return {
    institutionId: input.institutionId,
    activeCohortsCount,
    totalEnrolledTrainees,
    consentedTraineesCount,
    consentRatePercent,
    assessments: assessmentsSummary,
    credentials: credentialsSummary,
    verifiers: {
      activeMembersCount: input.members.filter((m) => m.status === "active").length,
      activeSignatoriesCount: input.signatories.filter((s) => s.is_active).length,
    },
    evidenceCount: {
      total: input.evidenceItems.length,
      real: realEvidence,
      simulated: simulatedEvidence,
    },
  };
}
