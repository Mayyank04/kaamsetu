import { Institution, InstitutionalCohort, CohortParticipant } from "./database.types";

export type { Institution, InstitutionalCohort, CohortParticipant };

export type InstitutionType =
  | "state_mission"
  | "vocational_iti"
  | "polytechnic"
  | "ngo"
  | "industry_association";

export type PartnerStatus =
  | "identified"
  | "contacted"
  | "in_discussion"
  | "pilot_proposal"
  | "agreement_signed"
  | "operational";

export type InstitutionMemberRole = "owner" | "lead_verifier" | "assessor" | "auditor";

export type EvidenceOrigin = "real" | "simulated_sandbox";

export type AssessmentStatus =
  | "draft"
  | "submitted"
  | "primary_approved"
  | "approved"
  | "rejected"
  | "credential_issued";

export type EvidenceType =
  | "practical_rubric"
  | "workshop_photo"
  | "video_demonstration"
  | "attendance_log"
  | "exam_sheet"
  | "external_certificate";

export interface CohortWithMetrics extends InstitutionalCohort {
  enrolledCount: number;
  consentedCount: number;
  completedCount: number;
  credentialsIssuedCount: number;
  institutionName?: string;
}

export interface InstitutionalAggregateMetrics {
  totalInstitutions: number;
  operationalPartners: number;
  activeCohorts: number;
  totalEnrolledWorkers: number;
  totalConsentedWorkers: number;
  credentialsIssued: number;
  districtsCovered: string[];
  tradesCovered: string[];
}

export interface InstitutionScopedAnalytics {
  institutionId: string;
  activeCohortsCount: number;
  totalEnrolledTrainees: number;
  consentedTraineesCount: number;
  consentRatePercent: number;
  assessments: {
    total: number;
    draft: number;
    submitted: number;
    primaryApprovedAwaitingDual: number;
    approvedReadyToIssue: number;
    rejected: number;
    credentialIssued: number;
  };
  credentials: {
    total: number;
    active: number;
    suspended: number;
    revoked: number;
    expired: number;
    realCount: number;
    simulatedCount: number;
  };
  verifiers: {
    activeMembersCount: number;
    activeSignatoriesCount: number;
  };
  evidenceCount: {
    total: number;
    real: number;
    simulated: number;
  };
}

export interface ParticipantWithWorkerDetail extends CohortParticipant {
  worker: {
    id: string;
    fullName: string;
    phoneMasked: string;
    trade: string;
    city: string;
    kaamscore: number;
    aadhaarVerified: boolean;
    slug: string;
  };
}

export interface InstitutionMemberView {
  id: string;
  institution_id: string;
  user_id: string;
  fullName: string;
  phoneMasked: string;
  member_role: InstitutionMemberRole;
  designation: string | null;
  status: "active" | "revoked";
  created_at: string;
}

export interface InstitutionSignatoryView {
  id: string;
  institution_id: string;
  full_name: string;
  designation: string;
  signatory_key_fingerprint: string;
  is_active: boolean;
  authorized_from: string;
  authorized_until: string | null;
  created_at: string;
}

export interface AssessmentEvidenceItemView {
  id: string;
  assessment_id: string;
  institution_id: string;
  worker_profile_id: string;
  evidence_type: EvidenceType;
  title: string;
  artifact_summary: string;
  artifact_url: string | null;
  artifact_sha256: string | null;
  evidence_origin: EvidenceOrigin;
  submitted_by: string;
  submittedByName?: string;
  worker_disclosure_allowed: boolean;
  created_at: string;
}

export interface InstitutionalAssessmentView {
  id: string;
  institution_id: string;
  cohort_id: string | null;
  cohortName?: string | null;
  worker_profile_id: string;
  workerName: string;
  workerTrade: string;
  workerSlug?: string;
  trade_title: string;
  nsqf_level: number;
  assessment_reference: string;
  is_sensitive_attestation: boolean;
  requires_dual_approval: boolean;
  evidence_origin: EvidenceOrigin;
  worker_consent_granted: boolean;
  status: AssessmentStatus;
  score: number | null;
  practical_passed: boolean;
  primary_reviewer_id: string | null;
  primaryReviewerName?: string | null;
  primary_reviewed_at: string | null;
  primary_notes: string | null;
  secondary_approver_id: string | null;
  secondaryApproverName?: string | null;
  secondary_approved_at: string | null;
  secondary_notes: string | null;
  rejection_reason: string | null;
  created_by: string | null;
  evidenceItems: AssessmentEvidenceItemView[];
  created_at: string;
  updated_at: string;
}

export interface InstitutionalCredentialView {
  id: string;
  institution_id: string;
  institutionName?: string;
  cohort_id: string | null;
  participant_id: string | null;
  assessment_id: string | null;
  worker_profile_id: string;
  workerName: string;
  workerSlug?: string;
  credential_identifier: string;
  trade_title: string;
  nsqf_level: number;
  assessment_reference: string;
  authorized_issuer_name: string;
  authorized_issuer_role: string;
  issued_by_user_id: string | null;
  approved_by_user_id: string | null;
  learner_consent_obtained: boolean;
  worker_disclosure_enabled: boolean;
  status: "issued" | "active" | "verified" | "suspended" | "revoked" | "expired";
  issued_at: string;
  expires_at: string | null;
  verified_at: string | null;
  revoked_at: string | null;
  revocation_reason: string | null;
  is_simulated: boolean;
  evidence_origin: EvidenceOrigin;
  schema_version: string;
  key_version: string;
  canonical_payload_hash: string | null;
  signing_algorithm: string;
  integrity_signature: string;
  created_at: string;
  updated_at: string;
}

export interface CredentialVerificationAuditEvent {
  id: string;
  institution_id: string;
  credential_id: string | null;
  assessment_id: string | null;
  event_type: string;
  actor_user_id: string | null;
  actor_role: string;
  actor_name: string;
  is_simulated: boolean;
  details: Record<string, unknown> | null;
  created_at: string;
}

export interface InstitutionDashboardData {
  institution: Institution;
  memberRole: InstitutionMemberRole;
  canIssueLiveCredentials: boolean;
  cohorts: CohortWithMetrics[];
  members: InstitutionMemberView[];
  signatories: InstitutionSignatoryView[];
  assessments: InstitutionalAssessmentView[];
  credentials: InstitutionalCredentialView[];
  auditHistory: CredentialVerificationAuditEvent[];
  analytics: InstitutionScopedAnalytics;
  aggregateMetrics: InstitutionalAggregateMetrics;
}
