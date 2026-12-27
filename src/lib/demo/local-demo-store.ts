/**
 * KAAMSETU — Isolated Local & Demonstration Persistence Store
 *
 * Strictly scoped to Local Development (NODE_ENV !== 'production') and
 * Isolated Demonstration Deployments (KAAMSETU_DEPLOYMENT_ENV === 'demo').
 *
 * NEVER enabled in live production. Never accesses or mixes with live production data.
 * Uses scrypt password hashing with per-account random salt (zero plaintext passwords).
 */

import * as crypto from "crypto";
import * as fs from "fs";
import * as path from "path";
import * as os from "os";
import {
  AbuseReport,
  AdminDualApprovalRequest,
  AdminGovernanceAuditLog,
  AppRole,
  Booking,
  BookingStatus,
  ContractorOrganization,
  ContractorProject,
  ContractorWorkforce,
  FinancialAuditEvent,
  FinancialGstLedger,
  FinancialReconciliationException,
  Institution,
  PaymentWebhookEvent,
  PlatformFeatureFlag,
  Review,
  SubscriptionOrder,
  WorkerAssociationEvent,
  WorkforceInvitation,
} from "@/types/database.types";
import { VendorEnquiry, VendorMediaAsset, VendorProfile } from "@/types/vendor";
import {
  DashboardPortfolioItem,
  DashboardReview,
  DashboardSkill,
  DashboardWorkRecord,
} from "@/types/dashboard";
import { CanonicalCredentialPayload } from "@/lib/crypto/credential-signer";

export interface DemoCredentialRecord {
  registry_id: string;
  worker_profile_id: string;
  payload: CanonicalCredentialPayload;
  canonical_payload_hash: string;
  signature: string;
  algorithm: "HMAC-SHA256" | "Ed25519";
  key_version: string;
  issued_at: string;
  expires_at: string | null;
  status: "active" | "suspended" | "revoked";
  status_reason: string | null;
  is_demo: boolean;
  updated_at: string;
}

export interface DemoOnboardingDraftRecord {
  user_id: string;
  role: AppRole;
  workflow_style: "guided_12_step" | "voice_attestation" | "role_guided";
  language: string;
  current_step: number;
  payload: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface DemoCustomerPreferenceRecord {
  user_id: string;
  display_name: string;
  city: string;
  state: string;
  district: string;
  locality: string;
  pincode: string;
  preferred_language: string;
  service_interests: string[];
  contact_preference: "phone" | "whatsapp" | "in_app";
  is_dispatch_eligible: boolean;
  created_at: string;
  updated_at: string;
}

export interface DemoRecoveryCodeRecord {
  id: string;
  hash: string;
  salt: string;
  used_at: string | null;
}

export interface DemoSessionRecord {
  id: string;
  user_id: string;
  device_label: string;
  user_agent_hash: string | null;
  ip_masked: string | null;
  mfa_verified: boolean;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
  revoked_at: string | null;
  revoked_reason: string | null;
}

export interface DemoEmailChangeRecord {
  id: string;
  user_id: string;
  new_email: string;
  token_hash: string;
  attempts: number;
  expires_at: string;
  consumed_at: string | null;
  created_at: string;
}

export interface DemoAccountRecord {
  id: string;
  email: string | null;
  email_verified: boolean;
  full_name: string;
  phone: string;
  role: AppRole;
  password_hash: string;
  account_status: "active" | "suspended" | "deleted";
  phone_verification_status: string;
  verification_method: string;
  phone_verified: boolean;
  is_demo_account: boolean;
  onboarding_completed?: boolean;
  onboarding_completed_at?: string | null;
  privacy_preferences?: Record<string, unknown>;
  mfa_enabled?: boolean;
  mfa_encrypted_secret?: string | null;
  mfa_last_verified_step?: number | null;
  mfa_recovery_codes?: DemoRecoveryCodeRecord[];
  password_changed_at?: string | null;
  suspended_at?: string | null;
  deleted_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface DemoWorkerProfileRecord {
  id: string;
  user_id: string;
  registry_id: string;
  slug: string;
  full_name: string;
  occupation: string;
  category: string;
  category_slug: string;
  headline: string;
  bio: string;
  years_experience: number;
  daily_rate_min: number | null;
  daily_rate_max: number | null;
  city: string;
  state: string;
  district: string | null;
  locality: string | null;
  pincode: string;
  service_radius_km?: number;
  avatar_url?: string | null;
  languages: string[];
  skills: string[];
  skill_records?: DashboardSkill[];
  portfolio_items?: DashboardPortfolioItem[];
  work_records?: DashboardWorkRecord[];
  reviews?: DashboardReview[];
  equipment_handled: string[];
  kaamscore: number;
  kaamscore_level: number;
  is_published: boolean;
  availability_status: "available" | "on_site" | "unavailable";
  phone_verification_status: string;
  is_dispatch_eligible: boolean;
  profile_type: string;
  business_name?: string | null;
  vendor_type?: string | null;
  stall_type?: string | null;
  operating_hours?: string | null;
  product_catalog?: unknown[];
  delivery_available?: boolean;
  contact_preference?: string;
  created_at: string;
  updated_at: string;
}

export interface DemoNotificationRecord {
  id: string;
  user_id: string;
  booking_id: string | null;
  type:
    | "booking_requested"
    | "booking_accepted"
    | "booking_declined"
    | "booking_started"
    | "booking_completed"
    | "booking_rescheduled"
    | "booking_cancelled"
    | "booking_dispute_opened"
    | "review_received"
    | "system_notice";
  title: string;
  body: string;
  action_url: string | null;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

export interface DemoBookingDisputeRecord {
  id: string;
  booking_id: string;
  raised_by_user_id: string;
  raised_by_role: "customer" | "worker" | "contractor" | "admin";
  category:
    | "no_show"
    | "work_quality"
    | "pricing_mismatch"
    | "safety_conduct"
    | "cancellation_dispute"
    | "support_help";
  reason: string;
  status: "open" | "under_review" | "resolved" | "closed";
  resolution_notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface DemoContractorTeamMemberRecord {
  id: string;
  organization_id: string;
  user_id: string;
  full_name: string;
  phone: string;
  member_role: "owner" | "manager" | "supervisor" | "viewer";
  invited_by: string | null;
  status: "active" | "revoked";
  created_at: string;
  updated_at: string;
}

export interface DemoProjectCrewAssignmentRecord {
  id: string;
  project_id: string;
  organization_id: string;
  workforce_id: string;
  worker_profile_id: string;
  assigned_by: string;
  assigned_role: string;
  start_date: string;
  end_date: string | null;
  status: "active" | "released";
  created_at: string;
}

export interface DemoWorkforceOpportunityRecord {
  id: string;
  organization_id: string;
  region_id: string;
  title: string;
  trade_category: string;
  required_skills: string[];
  location_district: string;
  location_pincode: string | null;
  expected_duration_days: number;
  daily_wage_range_min: number | null;
  daily_wage_range_max: number | null;
  payment_terms: string;
  status: "open" | "matching" | "filled" | "closed";
  created_at: string;
  updated_at: string;
}

export interface DemoOpportunityApplicationRecord {
  id: string;
  opportunity_id: string;
  worker_profile_id: string;
  match_score: number;
  status: "applied" | "shortlisted" | "accepted" | "rejected";
  worker_consent_given: boolean;
  applied_at: string;
  updated_at: string;
}

export interface DemoInstitutionMemberRecord {
  id: string;
  institution_id: string;
  user_id: string;
  full_name: string;
  phone: string | null;
  member_role: "owner" | "lead_verifier" | "assessor" | "auditor";
  designation: string | null;
  status: "active" | "revoked";
  invited_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface DemoInstitutionSignatoryRecord {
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

export interface DemoInstitutionalCohortRecord {
  id: string;
  institution_id: string;
  name: string;
  trade: string;
  target_capacity: number;
  start_date: string;
  end_date: string | null;
  status: "upcoming" | "active" | "completed" | "archived";
  created_at: string;
}

export interface DemoCohortParticipantRecord {
  id: string;
  cohort_id: string;
  worker_profile_id: string;
  consent_for_institution: boolean;
  training_completed: boolean;
  credential_issued: boolean;
  lifecycle_stage:
    | "enrolled"
    | "training_in_progress"
    | "assessment_attempted"
    | "assessment_passed"
    | "credential_issued"
    | "employer_introduced"
    | "placement_confirmed";
  enrolled_at: string;
}

export interface DemoInstitutionalAssessmentRecord {
  id: string;
  institution_id: string;
  cohort_id: string | null;
  worker_profile_id: string;
  trade_title: string;
  nsqf_level: number;
  assessment_reference: string;
  is_sensitive_attestation: boolean;
  requires_dual_approval: boolean;
  evidence_origin: "real" | "simulated_sandbox";
  worker_consent_granted: boolean;
  status: "draft" | "submitted" | "primary_approved" | "approved" | "rejected" | "credential_issued";
  score: number | null;
  practical_passed: boolean;
  primary_reviewer_id: string | null;
  primary_reviewer_name: string | null;
  primary_reviewed_at: string | null;
  primary_notes: string | null;
  secondary_approver_id: string | null;
  secondary_approver_name: string | null;
  secondary_approved_at: string | null;
  secondary_notes: string | null;
  rejection_reason: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface DemoAssessmentEvidenceRecord {
  id: string;
  assessment_id: string;
  institution_id: string;
  worker_profile_id: string;
  evidence_type:
    | "practical_rubric"
    | "workshop_photo"
    | "video_demonstration"
    | "attendance_log"
    | "exam_sheet"
    | "external_certificate";
  title: string;
  artifact_summary: string;
  artifact_url: string | null;
  artifact_sha256: string | null;
  evidence_origin: "real" | "simulated_sandbox";
  submitted_by: string;
  submitted_by_name: string;
  worker_disclosure_allowed: boolean;
  created_at: string;
}

export interface DemoInstitutionalCredentialRecord {
  id: string;
  institution_id: string;
  cohort_id: string | null;
  participant_id: string | null;
  assessment_id: string | null;
  worker_profile_id: string;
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
  evidence_origin: "real" | "simulated_sandbox";
  schema_version: string;
  key_version: string;
  canonical_payload_hash: string | null;
  signing_algorithm: string;
  integrity_signature: string;
  created_at: string;
  updated_at: string;
}

export interface DemoCredentialAuditEventRecord {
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

export interface DemoVendorDraftRecord {
  id: string;
  user_id: string;
  draft_step: number;
  draft_payload: Record<string, unknown>;
  updated_at: string;
}

export interface DemoSecurityIncidentRecord {
  id: string;
  incident_reference: string;
  title: string;
  incident_type: string;
  severity: "low" | "medium" | "high" | "critical";
  current_stage: "detected" | "triaged" | "contained" | "investigated" | "remediated" | "recovered" | "reviewed";
  accountable_owner_id: string;
  containment_steps: string | null;
  notification_required: boolean;
  notification_dispatched_at: string | null;
  post_incident_review_notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface DemoOperationalRegionRecord {
  id: string;
  region_code: string;
  region_name: string;
  state: string;
  status: string;
  readiness_score: number;
  active_incident_count: number;
  feature_flags: Record<string, boolean>;
  updated_at: string;
}

export interface DemoEvidenceRecord {
  id: string;
  claim_id: string;
  claim_description: string;
  category: string;
  status: "system_observed" | "independently_verified" | "partner_confirmed" | "revoked";
  verifier_identity: string | null;
  revocation_reason: string | null;
  updated_at: string;
  created_at: string;
}

interface PersistedDemoData {
  accounts: Record<string, DemoAccountRecord>;
  workerProfiles: Record<string, DemoWorkerProfileRecord>;
  vendorProfiles: Record<string, VendorProfile>;
  vendorDrafts: Record<string, DemoVendorDraftRecord>;
  vendorMediaAssets: Record<string, VendorMediaAsset>;
  vendorEnquiries: Record<string, VendorEnquiry>;
  contractorOrgs: Record<string, ContractorOrganization>;
  contractorTeamMembers: Record<string, DemoContractorTeamMemberRecord>;
  contractorWorkforce: Record<string, ContractorWorkforce>;
  workforceInvitations: Record<string, WorkforceInvitation>;
  contractorProjects: Record<string, ContractorProject>;
  projectCrewAssignments: Record<string, DemoProjectCrewAssignmentRecord>;
  workforceOpportunities: Record<string, DemoWorkforceOpportunityRecord>;
  opportunityApplications: Record<string, DemoOpportunityApplicationRecord>;
  subscriptionOrders: Record<string, SubscriptionOrder>;
  paymentWebhookEvents: Record<string, PaymentWebhookEvent>;
  financialGstLedger: Record<string, FinancialGstLedger>;
  financialReconciliationExceptions: Record<string, FinancialReconciliationException>;
  financialAuditEvents: Record<string, FinancialAuditEvent>;
  adminAuditLogs: AdminGovernanceAuditLog[];
  featureFlags: Record<string, PlatformFeatureFlag>;
  adminDualApprovals: Record<string, AdminDualApprovalRequest>;
  abuseReports: Record<string, AbuseReport>;
  securityIncidents: Record<string, DemoSecurityIncidentRecord>;
  evidenceRecords: Record<string, DemoEvidenceRecord>;
  operationalRegions: Record<string, DemoOperationalRegionRecord>;
  userConsents: Array<{
    id: string;
    user_id: string;
    consent_type: string;
    consent_version: string;
    consent_purpose: string;
    granted: boolean;
    action: "granted" | "withdrawn";
    source_surface: string;
    granted_at: string;
    withdrawn_at: string | null;
    ip_hash: string | null;
    context_metadata: Record<string, unknown> | null;
  }>;
  privacyDataRequests: Array<{
    id: string;
    user_id: string;
    request_type: "data_export" | "account_deletion" | "consent_withdrawal";
    status: "requested" | "processing" | "completed" | "rejected";
    export_format: "json" | "csv" | "html" | null;
    export_sha256: string | null;
    retention_basis: string | null;
    reason: string | null;
    summary_metadata: Record<string, unknown>;
    requested_at: string;
    completed_at: string | null;
  }>;
  workerAssociationEvents: Record<string, WorkerAssociationEvent>;
  institutions: Record<string, Institution & { user_id?: string | null; accreditation_code?: string | null; city?: string | null; pincode?: string | null; primary_trades?: string[] }>;
  institutionMembers: Record<string, DemoInstitutionMemberRecord>;
  institutionSignatories: Record<string, DemoInstitutionSignatoryRecord>;
  institutionalCohorts: Record<string, DemoInstitutionalCohortRecord>;
  cohortParticipants: Record<string, DemoCohortParticipantRecord>;
  institutionalAssessments: Record<string, DemoInstitutionalAssessmentRecord>;
  assessmentEvidenceItems: Record<string, DemoAssessmentEvidenceRecord>;
  institutionalCredentials: Record<string, DemoInstitutionalCredentialRecord>;
  credentialVerificationHistory: Record<string, DemoCredentialAuditEventRecord>;
  customerPreferences: Record<string, DemoCustomerPreferenceRecord>;
  onboardingDrafts: Record<string, DemoOnboardingDraftRecord>;
  bookings: Record<string, Booking>;
  reviews: Record<string, Review>;
  notifications: Record<string, DemoNotificationRecord>;
  bookingDisputes: Record<string, DemoBookingDisputeRecord>;
  credentials: Record<string, DemoCredentialRecord>;
  consumedProofJtis: Record<string, number>;
  sessions: Record<string, DemoSessionRecord>;
  emailChangeRequests: Record<string, DemoEmailChangeRecord>;
}

const STORE_FILE_PATH = path.join(os.tmpdir(), "kaamsetu-isolated-demo-store.json");

export function isDemoPersistenceAllowed(): boolean {
  if (process.env.KAAMSETU_DEPLOYMENT_ENV === "demo") {
    return true;
  }
  return process.env.NODE_ENV !== "production";
}

export function isNetworkOrConnectivityError(err: unknown): boolean {
  if (!err) return false;
  const msg =
    typeof err === "string"
      ? err
      : err instanceof Error
      ? `${err.message} ${(err as { cause?: { code?: string; message?: string } }).cause?.code || ""} ${(err as { cause?: { message?: string } }).cause?.message || ""}`
      : typeof err === "object" && err !== null && "message" in err
      ? String((err as { message?: unknown }).message)
      : "";
  const lower = msg.toLowerCase();
  return (
    lower.includes("fetch failed") ||
    lower.includes("enotfound") ||
    lower.includes("econnrefused") ||
    lower.includes("etimedout") ||
    lower.includes("eai_again") ||
    lower.includes("network") ||
    lower.includes("abort")
  );
}

function shouldPersistToDisk(): boolean {
  // Keep automated node:test runs isolated in memory; persist to disk in dev/demo servers
  if (process.env.NODE_ENV === "test") return false;
  if (process.argv.some((a) => a.includes("--test") || a.includes(".test."))) return false;
  return isDemoPersistenceAllowed();
}

function defaultFeatureFlags(): Record<string, PlatformFeatureFlag> {
  const nowIso = new Date().toISOString();
  const seeds: PlatformFeatureFlag[] = [
    {
      flag_key: "voice_onboarding",
      display_name: "Voice-First Worker Onboarding",
      description: "Allows workers to dictate skills in regional languages with mandatory user confirmation.",
      category: "ai_voice",
      is_enabled: true,
      requires_dual_approval: false,
      rollout_scope: "pilot_guwahati_shillong",
      updated_by: null,
      last_change_reason: null,
      updated_at: nowIso,
      created_at: nowIso,
    },
    {
      flag_key: "multilingual_translation",
      display_name: "Multilingual Translation Workspace",
      description: "Enables server-side multilingual text translation and verified audio pronunciation.",
      category: "ai_voice",
      is_enabled: true,
      requires_dual_approval: false,
      rollout_scope: "pilot_guwahati_shillong",
      updated_by: null,
      last_change_reason: null,
      updated_at: nowIso,
      created_at: nowIso,
    },
    {
      flag_key: "direct_customer_booking",
      display_name: "Direct Customer Service Bookings",
      description: "Permits authenticated customers to request service bookings inside authorized rollout zones.",
      category: "marketplace",
      is_enabled: true,
      requires_dual_approval: false,
      rollout_scope: "pilot_guwahati_shillong",
      updated_by: null,
      last_change_reason: null,
      updated_at: nowIso,
      created_at: nowIso,
    },
    {
      flag_key: "offline_qr_verification",
      display_name: "Public QR Skill Card Verification",
      description: "Enables public cryptographic signature validation on worker Registry IDs and QR cards.",
      category: "trust_safety",
      is_enabled: true,
      requires_dual_approval: false,
      rollout_scope: "pilot_guwahati_shillong",
      updated_by: null,
      last_change_reason: null,
      updated_at: nowIso,
      created_at: nowIso,
    },
    {
      flag_key: "contractor_workforce_invitations",
      display_name: "Two-Sided Contractor Workforce Invitations",
      description: "Allows contractor organizations to invite consented workers into project rosters.",
      category: "marketplace",
      is_enabled: true,
      requires_dual_approval: false,
      rollout_scope: "pilot_guwahati_shillong",
      updated_by: null,
      last_change_reason: null,
      updated_at: nowIso,
      created_at: nowIso,
    },
    {
      flag_key: "live_payment_gateway_activation",
      display_name: "Live Commercial Billing Gateway",
      description: "High-impact control: activates live Razorpay billing beyond sandbox mode. Requires dual admin approval.",
      category: "payments",
      is_enabled: false,
      requires_dual_approval: true,
      rollout_scope: "restricted_owner_gate",
      updated_by: null,
      last_change_reason: null,
      updated_at: nowIso,
      created_at: nowIso,
    },
    {
      flag_key: "regional_expansion_beyond_pilot",
      display_name: "Regional Expansion Beyond Guwahati & Shillong",
      description: "High-impact control: expands dispatch outside Class B controlled pilot zones. Requires dual admin approval.",
      category: "rollout",
      is_enabled: false,
      requires_dual_approval: true,
      rollout_scope: "restricted_owner_gate",
      updated_by: null,
      last_change_reason: null,
      updated_at: nowIso,
      created_at: nowIso,
    },
    {
      flag_key: "emergency_registration_freeze",
      display_name: "Emergency New Registration Freeze",
      description: "High-impact incident containment control pausing new signups during security incidents.",
      category: "operations",
      is_enabled: false,
      requires_dual_approval: true,
      rollout_scope: "global_containment",
      updated_by: null,
      last_change_reason: null,
      updated_at: nowIso,
      created_at: nowIso,
    },
  ];
  return Object.fromEntries(seeds.map((f) => [f.flag_key, f]));
}

function defaultOperationalRegions(): Record<string, DemoOperationalRegionRecord> {
  const nowIso = new Date().toISOString();
  return {
    "reg-as-guwahati": {
      id: "reg-as-guwahati",
      region_code: "IN-AS-KMP-METRO",
      region_name: "Guwahati Urban (Kamrup Metropolitan)",
      state: "Assam",
      status: "controlled_pilot",
      readiness_score: 92,
      active_incident_count: 0,
      feature_flags: {
        voice_onboarding: true,
        offline_kiosk_print: true,
        direct_booking: true,
        opportunity_matching: true,
      },
      updated_at: nowIso,
    },
    "reg-ml-shillong": {
      id: "reg-ml-shillong",
      region_code: "IN-ML-EKH-URBAN",
      region_name: "Shillong Urban (East Khasi Hills)",
      state: "Meghalaya",
      status: "controlled_pilot",
      readiness_score: 88,
      active_incident_count: 0,
      feature_flags: {
        voice_onboarding: true,
        offline_kiosk_print: true,
        direct_booking: true,
        opportunity_matching: true,
      },
      updated_at: nowIso,
    },
  };
}

function createEmptyStore(): PersistedDemoData {
  return {
    accounts: {},
    workerProfiles: {},
    vendorProfiles: {},
    vendorDrafts: {},
    vendorMediaAssets: {},
    vendorEnquiries: {},
    contractorOrgs: {},
    contractorTeamMembers: {},
    contractorWorkforce: {},
    workforceInvitations: {},
    contractorProjects: {},
    projectCrewAssignments: {},
    workforceOpportunities: {},
    opportunityApplications: {},
    subscriptionOrders: {},
    paymentWebhookEvents: {},
    financialGstLedger: {},
    financialReconciliationExceptions: {},
    financialAuditEvents: {},
    adminAuditLogs: [],
    featureFlags: defaultFeatureFlags(),
    adminDualApprovals: {},
    abuseReports: {},
    securityIncidents: {},
    evidenceRecords: {},
    operationalRegions: defaultOperationalRegions(),
    userConsents: [],
    privacyDataRequests: [],
    workerAssociationEvents: {},
    institutions: {},
    institutionMembers: {},
    institutionSignatories: {},
    institutionalCohorts: {},
    cohortParticipants: {},
    institutionalAssessments: {},
    assessmentEvidenceItems: {},
    institutionalCredentials: {},
    credentialVerificationHistory: {},
    customerPreferences: {},
    onboardingDrafts: {},
    bookings: {},
    reviews: {},
    notifications: {},
    bookingDisputes: {},
    credentials: {},
    consumedProofJtis: {},
    sessions: {},
    emailChangeRequests: {},
  };
}

function getMemoryContainer(): PersistedDemoData {
  const g = globalThis as unknown as { __kaamsetu_isolated_demo_store?: PersistedDemoData };
  if (!g.__kaamsetu_isolated_demo_store) {
    if (shouldPersistToDisk() && fs.existsSync(STORE_FILE_PATH)) {
      try {
        const raw = fs.readFileSync(STORE_FILE_PATH, "utf-8");
        const parsed = JSON.parse(raw) as Partial<PersistedDemoData>;
        g.__kaamsetu_isolated_demo_store = {
          accounts: parsed.accounts || {},
          workerProfiles: parsed.workerProfiles || {},
          vendorProfiles: parsed.vendorProfiles || {},
          vendorDrafts: parsed.vendorDrafts || {},
          vendorMediaAssets: parsed.vendorMediaAssets || {},
          vendorEnquiries: parsed.vendorEnquiries || {},
          contractorOrgs: parsed.contractorOrgs || {},
          contractorTeamMembers: parsed.contractorTeamMembers || {},
          contractorWorkforce: parsed.contractorWorkforce || {},
          workforceInvitations: parsed.workforceInvitations || {},
          contractorProjects: parsed.contractorProjects || {},
          projectCrewAssignments: parsed.projectCrewAssignments || {},
          workforceOpportunities: parsed.workforceOpportunities || {},
          opportunityApplications: parsed.opportunityApplications || {},
          subscriptionOrders: parsed.subscriptionOrders || {},
          paymentWebhookEvents: parsed.paymentWebhookEvents || {},
          financialGstLedger: parsed.financialGstLedger || {},
          financialReconciliationExceptions: parsed.financialReconciliationExceptions || {},
          financialAuditEvents: parsed.financialAuditEvents || {},
          adminAuditLogs: Array.isArray(parsed.adminAuditLogs) ? parsed.adminAuditLogs : [],
          featureFlags: parsed.featureFlags && Object.keys(parsed.featureFlags).length > 0
            ? parsed.featureFlags
            : defaultFeatureFlags(),
          adminDualApprovals: parsed.adminDualApprovals || {},
          abuseReports: parsed.abuseReports || {},
          securityIncidents: parsed.securityIncidents || {},
          evidenceRecords: parsed.evidenceRecords || {},
          operationalRegions: parsed.operationalRegions && Object.keys(parsed.operationalRegions).length > 0
            ? parsed.operationalRegions
            : defaultOperationalRegions(),
          userConsents: Array.isArray(parsed.userConsents) ? parsed.userConsents : [],
          privacyDataRequests: Array.isArray(parsed.privacyDataRequests)
            ? parsed.privacyDataRequests
            : [],
          workerAssociationEvents: parsed.workerAssociationEvents || {},
          institutions: parsed.institutions || {},
          institutionMembers: parsed.institutionMembers || {},
          institutionSignatories: parsed.institutionSignatories || {},
          institutionalCohorts: parsed.institutionalCohorts || {},
          cohortParticipants: parsed.cohortParticipants || {},
          institutionalAssessments: parsed.institutionalAssessments || {},
          assessmentEvidenceItems: parsed.assessmentEvidenceItems || {},
          institutionalCredentials: parsed.institutionalCredentials || {},
          credentialVerificationHistory: parsed.credentialVerificationHistory || {},
          customerPreferences: parsed.customerPreferences || {},
          onboardingDrafts: parsed.onboardingDrafts || {},
          bookings: parsed.bookings || {},
          reviews: parsed.reviews || {},
          notifications: parsed.notifications || {},
          bookingDisputes: parsed.bookingDisputes || {},
          credentials: parsed.credentials || {},
          consumedProofJtis: parsed.consumedProofJtis || {},
          sessions: parsed.sessions || {},
          emailChangeRequests: parsed.emailChangeRequests || {},
        };
      } catch {
        g.__kaamsetu_isolated_demo_store = createEmptyStore();
      }
    } else {
      g.__kaamsetu_isolated_demo_store = createEmptyStore();
    }
  }
  return g.__kaamsetu_isolated_demo_store;
}

function flushToDisk(store: PersistedDemoData): void {
  if (!shouldPersistToDisk()) return;
  try {
    fs.writeFileSync(STORE_FILE_PATH, JSON.stringify(store, null, 2), { mode: 0o600 });
  } catch {
    // Non-fatal in read-only serverless /tmp edge cases
  }
}

export function hashDemoPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

export function verifyDemoPassword(password: string, storedHash: string): boolean {
  try {
    const [scheme, salt, expectedHex] = storedHash.split(":");
    if (scheme !== "scrypt" || !salt || !expectedHex) return false;
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, "hex");
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export const localDemoStore = {
  findAccountByPhone(phone: string): DemoAccountRecord | null {
    const store = getMemoryContainer();
    const clean = phone.trim();
    const digits10 = clean.replace(/\D/g, "").slice(-10);
    for (const acc of Object.values(store.accounts)) {
      if (acc.phone === clean || acc.phone.replace(/\D/g, "").slice(-10) === digits10) {
        return acc;
      }
    }
    return null;
  },

  findAccountByEmail(email: string): DemoAccountRecord | null {
    const store = getMemoryContainer();
    const lower = email.trim().toLowerCase();
    for (const acc of Object.values(store.accounts)) {
      if (acc.email && acc.email.toLowerCase() === lower) {
        return acc;
      }
    }
    return null;
  },

  findAccountById(id: string): DemoAccountRecord | null {
    const store = getMemoryContainer();
    return store.accounts[id] || null;
  },

  saveAccount(record: DemoAccountRecord): DemoAccountRecord {
    const store = getMemoryContainer();
    store.accounts[record.id] = record;
    flushToDisk(store);
    return record;
  },

  saveWorkerProfile(profile: DemoWorkerProfileRecord): DemoWorkerProfileRecord {
    const store = getMemoryContainer();
    // Enforce one worker profile per user_id: preserve original id/registry_id/slug and collections on updates
    const existing = Object.values(store.workerProfiles).find(
      (wp) => wp.user_id === profile.user_id
    );
    const merged: DemoWorkerProfileRecord = existing
      ? {
          ...existing,
          ...profile,
          id: existing.id,
          registry_id: existing.registry_id,
          slug: existing.slug,
          created_at: existing.created_at,
          service_radius_km:
            profile.service_radius_km ?? existing.service_radius_km ?? 25,
          avatar_url:
            profile.avatar_url !== undefined
              ? profile.avatar_url
              : existing.avatar_url ?? null,
          skill_records:
            profile.skill_records !== undefined
              ? profile.skill_records
              : existing.skill_records,
          portfolio_items:
            profile.portfolio_items !== undefined
              ? profile.portfolio_items
              : existing.portfolio_items,
          work_records:
            profile.work_records !== undefined
              ? profile.work_records
              : existing.work_records,
          reviews:
            profile.reviews !== undefined ? profile.reviews : existing.reviews,
        }
      : {
          ...profile,
          service_radius_km: profile.service_radius_km ?? 25,
          avatar_url: profile.avatar_url ?? null,
        };
    store.workerProfiles[merged.id] = merged;
    flushToDisk(store);
    return merged;
  },

  addWorkerSkill(
    workerProfileId: string,
    skill: DashboardSkill
  ): DashboardSkill | null {
    const store = getMemoryContainer();
    const wp = store.workerProfiles[workerProfileId];
    if (!wp) return null;
    const baseRecords: DashboardSkill[] =
      wp.skill_records ??
      wp.skills.map((name, idx) => ({
        id: `sk-${wp.id}-${idx}`,
        name,
        category: wp.category,
        isPrimary: idx < 2,
        verificationType: "self_declared",
        yearsPracticed: Math.max(1, wp.years_experience || 1),
      }));
    const existingIdx = baseRecords.findIndex(
      (s) => s.name.toLowerCase() === skill.name.toLowerCase()
    );
    const saved: DashboardSkill = {
      ...skill,
      verificationType: "self_declared",
    };
    if (existingIdx >= 0) {
      baseRecords[existingIdx] = { ...baseRecords[existingIdx], ...saved };
    } else {
      baseRecords.push(saved);
    }
    wp.skill_records = baseRecords;
    wp.skills = baseRecords.map((s) => s.name);
    wp.updated_at = new Date().toISOString();
    store.workerProfiles[wp.id] = wp;
    flushToDisk(store);
    return existingIdx >= 0 ? baseRecords[existingIdx] : saved;
  },

  removeWorkerSkill(
    workerProfileId: string,
    skillId: string
  ): boolean {
    const store = getMemoryContainer();
    const wp = store.workerProfiles[workerProfileId];
    if (!wp) return false;
    const baseRecords: DashboardSkill[] =
      wp.skill_records ??
      wp.skills.map((name, idx) => ({
        id: `sk-${wp.id}-${idx}`,
        name,
        category: wp.category,
        isPrimary: idx < 2,
        verificationType: "self_declared",
        yearsPracticed: Math.max(1, wp.years_experience || 1),
      }));
    const next = baseRecords.filter((s) => s.id !== skillId);
    if (next.length === baseRecords.length) return false;
    wp.skill_records = next;
    wp.skills = next.map((s) => s.name);
    wp.updated_at = new Date().toISOString();
    store.workerProfiles[wp.id] = wp;
    flushToDisk(store);
    return true;
  },

  findWorkerSkillOwner(skillId: string): { workerProfile: DemoWorkerProfileRecord; skill: DashboardSkill } | null {
    const store = getMemoryContainer();
    for (const wp of Object.values(store.workerProfiles)) {
      const records: DashboardSkill[] =
        wp.skill_records ??
        wp.skills.map((name, idx) => ({
          id: `sk-${wp.id}-${idx}`,
          name,
          category: wp.category,
          isPrimary: idx < 2,
          verificationType: "self_declared",
          yearsPracticed: Math.max(1, wp.years_experience || 1),
        }));
      const match = records.find((s) => s.id === skillId);
      if (match) return { workerProfile: wp, skill: match };
    }
    return null;
  },

  addWorkerPortfolioItem(
    workerProfileId: string,
    item: DashboardPortfolioItem
  ): DashboardPortfolioItem | null {
    const store = getMemoryContainer();
    const wp = store.workerProfiles[workerProfileId];
    if (!wp) return null;
    const items = wp.portfolio_items ? [...wp.portfolio_items] : [];
    items.unshift(item);
    wp.portfolio_items = items;
    wp.updated_at = new Date().toISOString();
    store.workerProfiles[wp.id] = wp;
    flushToDisk(store);
    return item;
  },

  findPortfolioItemOwner(portfolioId: string): { workerProfile: DemoWorkerProfileRecord; item: DashboardPortfolioItem } | null {
    const store = getMemoryContainer();
    for (const wp of Object.values(store.workerProfiles)) {
      const match = (wp.portfolio_items || []).find((p) => p.id === portfolioId);
      if (match) return { workerProfile: wp, item: match };
    }
    return null;
  },

  deleteWorkerPortfolioItem(portfolioId: string): boolean {
    const store = getMemoryContainer();
    for (const wp of Object.values(store.workerProfiles)) {
      const items = wp.portfolio_items || [];
      const next = items.filter((p) => p.id !== portfolioId);
      if (next.length !== items.length) {
        wp.portfolio_items = next;
        wp.updated_at = new Date().toISOString();
        store.workerProfiles[wp.id] = wp;
        flushToDisk(store);
        return true;
      }
    }
    return false;
  },

  saveCredential(record: DemoCredentialRecord): DemoCredentialRecord {
    const store = getMemoryContainer();
    store.credentials[record.registry_id.toUpperCase()] = record;
    flushToDisk(store);
    return record;
  },

  findCredentialByRegistryId(registryId: string): DemoCredentialRecord | null {
    const store = getMemoryContainer();
    return store.credentials[registryId.toUpperCase()] || null;
  },

  findCredentialByWorkerProfileId(workerProfileId: string): DemoCredentialRecord | null {
    const store = getMemoryContainer();
    return (
      Object.values(store.credentials).find(
        (c) => c.worker_profile_id === workerProfileId
      ) || null
    );
  },

  updateCredentialStatus(
    registryId: string,
    status: "active" | "suspended" | "revoked",
    reason: string | null = null
  ): DemoCredentialRecord | null {
    const store = getMemoryContainer();
    const key = registryId.toUpperCase();
    const existing = store.credentials[key];
    if (!existing) return null;
    const updated: DemoCredentialRecord = {
      ...existing,
      status,
      status_reason: reason,
      payload: {
        ...existing.payload,
        status,
      },
      updated_at: new Date().toISOString(),
    };
    store.credentials[key] = updated;
    flushToDisk(store);
    return updated;
  },

  markAccountOnboardingCompleted(
    userId: string,
    privacyPreferences?: Record<string, unknown>
  ): void {
    const store = getMemoryContainer();
    const acc = store.accounts[userId];
    if (acc) {
      const nowIso = new Date().toISOString();
      acc.onboarding_completed = true;
      acc.onboarding_completed_at = acc.onboarding_completed_at || nowIso;
      if (privacyPreferences) {
        acc.privacy_preferences = {
          ...(acc.privacy_preferences || {}),
          ...privacyPreferences,
        };
      }
      acc.updated_at = nowIso;
      flushToDisk(store);
    }
  },

  saveOnboardingDraft(draft: DemoOnboardingDraftRecord): DemoOnboardingDraftRecord {
    const store = getMemoryContainer();
    const existing = store.onboardingDrafts[draft.user_id];
    const saved: DemoOnboardingDraftRecord = {
      ...draft,
      created_at: existing?.created_at || draft.created_at,
    };
    store.onboardingDrafts[draft.user_id] = saved;
    flushToDisk(store);
    return saved;
  },

  getOnboardingDraft(userId: string): DemoOnboardingDraftRecord | null {
    const store = getMemoryContainer();
    return store.onboardingDrafts[userId] || null;
  },

  deleteOnboardingDraft(userId: string): void {
    const store = getMemoryContainer();
    if (store.onboardingDrafts[userId]) {
      delete store.onboardingDrafts[userId];
      flushToDisk(store);
    }
  },

  saveVendorProfile(profile: VendorProfile): VendorProfile {
    const store = getMemoryContainer();
    const existing = Object.values(store.vendorProfiles).find(
      (v) => v.userId === profile.userId
    );
    const merged: VendorProfile = existing
      ? {
          ...existing,
          ...profile,
          id: existing.id,
          createdAt: existing.createdAt,
        }
      : profile;
    store.vendorProfiles[merged.id] = merged;
    const acc = store.accounts[merged.userId];
    if (acc && !merged.isDraft && !acc.onboarding_completed) {
      const nowIso = new Date().toISOString();
      acc.onboarding_completed = true;
      acc.onboarding_completed_at = nowIso;
      acc.updated_at = nowIso;
    }
    flushToDisk(store);
    return merged;
  },

  findVendorProfileByUserId(userId: string): VendorProfile | null {
    const store = getMemoryContainer();
    return (
      Object.values(store.vendorProfiles).find((v) => v.userId === userId) || null
    );
  },

  findVendorProfileById(vendorId: string): VendorProfile | null {
    const store = getMemoryContainer();
    return store.vendorProfiles[vendorId] || null;
  },

  findVendorProfileBySlug(slug: string): VendorProfile | null {
    const store = getMemoryContainer();
    const norm = slug.trim().toLowerCase();
    return (
      Object.values(store.vendorProfiles).find(
        (v) => v.slug.toLowerCase() === norm || v.id === slug
      ) || null
    );
  },

  listPublishedVendorProfiles(): VendorProfile[] {
    const store = getMemoryContainer();
    return Object.values(store.vendorProfiles)
      .filter((v) => v.isPublished && !v.isDraft)
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  },

  saveVendorDraft(userId: string, draftStep: number, draftPayload: Record<string, unknown>): DemoVendorDraftRecord {
    const store = getMemoryContainer();
    const existing = store.vendorDrafts[userId];
    const rec: DemoVendorDraftRecord = {
      id: existing?.id || `vdraft-${crypto.randomUUID().slice(0, 12)}`,
      user_id: userId,
      draft_step: draftStep,
      draft_payload: draftPayload,
      updated_at: new Date().toISOString(),
    };
    store.vendorDrafts[userId] = rec;
    flushToDisk(store);
    return rec;
  },

  getVendorDraftByUserId(userId: string): DemoVendorDraftRecord | null {
    const store = getMemoryContainer();
    return store.vendorDrafts[userId] || null;
  },

  deleteVendorDraft(userId: string): void {
    const store = getMemoryContainer();
    if (store.vendorDrafts[userId]) {
      delete store.vendorDrafts[userId];
      flushToDisk(store);
    }
  },

  saveVendorMediaAsset(asset: VendorMediaAsset): VendorMediaAsset {
    const store = getMemoryContainer();
    store.vendorMediaAssets[asset.id] = asset;
    flushToDisk(store);
    return asset;
  },

  listVendorMediaAssets(vendorId: string): VendorMediaAsset[] {
    const store = getMemoryContainer();
    return Object.values(store.vendorMediaAssets)
      .filter((m) => m.vendorId === vendorId)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  },

  getVendorMediaAssetById(assetId: string): VendorMediaAsset | null {
    const store = getMemoryContainer();
    return store.vendorMediaAssets[assetId] || null;
  },

  deleteVendorMediaAsset(assetId: string, userId: string): boolean {
    const store = getMemoryContainer();
    const existing = store.vendorMediaAssets[assetId];
    if (!existing || existing.userId !== userId) return false;
    delete store.vendorMediaAssets[assetId];
    flushToDisk(store);
    return true;
  },

  saveVendorEnquiry(enquiry: VendorEnquiry): VendorEnquiry {
    const store = getMemoryContainer();
    store.vendorEnquiries[enquiry.id] = enquiry;
    flushToDisk(store);
    return enquiry;
  },

  getVendorEnquiryById(enquiryId: string): VendorEnquiry | null {
    const store = getMemoryContainer();
    return store.vendorEnquiries[enquiryId] || null;
  },

  findVendorEnquiryByIdempotency(
    customerUserId: string,
    vendorId: string,
    idempotencyKey: string
  ): VendorEnquiry | null {
    const store = getMemoryContainer();
    return (
      Object.values(store.vendorEnquiries).find(
        (e) =>
          e.customerUserId === customerUserId &&
          e.vendorId === vendorId &&
          e.idempotencyKey === idempotencyKey
      ) || null
    );
  },

  listVendorEnquiries(vendorId: string): VendorEnquiry[] {
    const store = getMemoryContainer();
    return Object.values(store.vendorEnquiries)
      .filter((e) => e.vendorId === vendorId)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  },

  listCustomerVendorEnquiries(customerUserId: string): VendorEnquiry[] {
    const store = getMemoryContainer();
    return Object.values(store.vendorEnquiries)
      .filter((e) => e.customerUserId === customerUserId)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  },

  saveContractorOrg(org: ContractorOrganization): ContractorOrganization {
    const store = getMemoryContainer();
    const existing =
      store.contractorOrgs[org.id] ||
      Object.values(store.contractorOrgs).find((c) => c.owner_id === org.owner_id);
    const merged: ContractorOrganization = existing
      ? { ...existing, ...org, id: existing.id, created_at: existing.created_at }
      : org;
    store.contractorOrgs[merged.id] = merged;

    // Auto-ensure active owner membership row
    const existingOwnerMember = Object.values(store.contractorTeamMembers).find(
      (m) => m.organization_id === merged.id && m.user_id === merged.owner_id
    );
    if (!existingOwnerMember) {
      const ownerAcc = store.accounts[merged.owner_id];
      const nowIso = new Date().toISOString();
      const ownerMember: DemoContractorTeamMemberRecord = {
        id: `tm-${crypto.randomUUID().slice(0, 12)}`,
        organization_id: merged.id,
        user_id: merged.owner_id,
        full_name: ownerAcc?.full_name || "Organization Owner",
        phone: ownerAcc?.phone || "",
        member_role: "owner",
        invited_by: merged.owner_id,
        status: "active",
        created_at: nowIso,
        updated_at: nowIso,
      };
      store.contractorTeamMembers[ownerMember.id] = ownerMember;
    }

    flushToDisk(store);
    return merged;
  },

  findContractorOrgById(orgId: string): ContractorOrganization | null {
    const store = getMemoryContainer();
    return store.contractorOrgs[orgId] || null;
  },

  findContractorOrgByOwnerId(ownerId: string): ContractorOrganization | null {
    const store = getMemoryContainer();
    const owned = Object.values(store.contractorOrgs).find((c) => c.owner_id === ownerId);
    if (owned) return owned;
    const activeMembership = Object.values(store.contractorTeamMembers).find(
      (m) => m.user_id === ownerId && m.status === "active"
    );
    if (activeMembership) {
      return store.contractorOrgs[activeMembership.organization_id] || null;
    }
    return null;
  },

  resolveContractorMembership(userId: string): {
    org: ContractorOrganization;
    memberRole: "owner" | "manager" | "supervisor" | "viewer";
  } | null {
    const store = getMemoryContainer();
    const owned = Object.values(store.contractorOrgs).find((c) => c.owner_id === userId);
    if (owned) return { org: owned, memberRole: "owner" };
    const activeMembership = Object.values(store.contractorTeamMembers).find(
      (m) => m.user_id === userId && m.status === "active"
    );
    if (activeMembership) {
      const org = store.contractorOrgs[activeMembership.organization_id];
      if (org) return { org, memberRole: activeMembership.member_role };
    }
    return null;
  },

  listContractorTeamMembers(orgId: string): DemoContractorTeamMemberRecord[] {
    const store = getMemoryContainer();
    return Object.values(store.contractorTeamMembers)
      .filter((m) => m.organization_id === orgId)
      .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  },

  saveContractorTeamMember(member: DemoContractorTeamMemberRecord): DemoContractorTeamMemberRecord {
    const store = getMemoryContainer();
    const existing = Object.values(store.contractorTeamMembers).find(
      (m) => m.organization_id === member.organization_id && m.user_id === member.user_id
    );
    const merged: DemoContractorTeamMemberRecord = existing
      ? { ...existing, ...member, id: existing.id, created_at: existing.created_at }
      : member;
    store.contractorTeamMembers[merged.id] = merged;
    flushToDisk(store);
    return merged;
  },

  getContractorTeamMemberById(memberId: string): DemoContractorTeamMemberRecord | null {
    const store = getMemoryContainer();
    return store.contractorTeamMembers[memberId] || null;
  },

  saveWorkforceInvitation(inv: WorkforceInvitation): WorkforceInvitation {
    const store = getMemoryContainer();
    store.workforceInvitations[inv.id] = inv;
    flushToDisk(store);
    return inv;
  },

  getWorkforceInvitationById(id: string): WorkforceInvitation | null {
    const store = getMemoryContainer();
    return store.workforceInvitations[id] || null;
  },

  listOrganizationInvitations(orgId: string): WorkforceInvitation[] {
    const store = getMemoryContainer();
    const nowMs = Date.now();
    let changed = false;
    const rows = Object.values(store.workforceInvitations)
      .filter((i) => i.organization_id === orgId)
      .map((i) => {
        if (i.status === "pending" && Date.parse(i.expires_at) < nowMs) {
          i.status = "expired";
          changed = true;
        }
        return i;
      })
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    if (changed) flushToDisk(store);
    return rows;
  },

  listWorkerPendingInvitations(workerProfileId: string): WorkforceInvitation[] {
    const store = getMemoryContainer();
    const nowMs = Date.now();
    let changed = false;
    const rows = Object.values(store.workforceInvitations)
      .filter((i) => i.worker_profile_id === workerProfileId)
      .filter((i) => {
        if (i.status === "pending" && Date.parse(i.expires_at) < nowMs) {
          i.status = "expired";
          changed = true;
          return false;
        }
        return i.status === "pending";
      })
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    if (changed) flushToDisk(store);
    return rows;
  },

  saveContractorWorkforceMember(member: ContractorWorkforce): ContractorWorkforce {
    const store = getMemoryContainer();
    const existing = Object.values(store.contractorWorkforce).find(
      (m) =>
        m.organization_id === member.organization_id &&
        m.worker_profile_id === member.worker_profile_id
    );
    const merged: ContractorWorkforce = existing
      ? { ...existing, ...member, id: existing.id }
      : member;
    store.contractorWorkforce[merged.id] = merged;
    flushToDisk(store);
    return merged;
  },

  listOrganizationWorkforce(orgId: string): ContractorWorkforce[] {
    const store = getMemoryContainer();
    return Object.values(store.contractorWorkforce)
      .filter((m) => m.organization_id === orgId)
      .sort((a, b) => Date.parse(b.joined_at || b.added_at) - Date.parse(a.joined_at || a.added_at));
  },

  getWorkforceMemberById(workforceId: string): ContractorWorkforce | null {
    const store = getMemoryContainer();
    return store.contractorWorkforce[workforceId] || null;
  },

  removeOrganizationWorkforceMember(orgId: string, workerProfileId: string): { removed: boolean; releasedAssignments: number } {
    const store = getMemoryContainer();
    const existing = Object.values(store.contractorWorkforce).find(
      (m) => m.organization_id === orgId && m.worker_profile_id === workerProfileId
    );
    if (!existing) return { removed: false, releasedAssignments: 0 };
    delete store.contractorWorkforce[existing.id];

    // Cascade revocation to all active project crew assignments in this org
    let releasedAssignments = 0;
    for (const assign of Object.values(store.projectCrewAssignments)) {
      if (
        assign.organization_id === orgId &&
        (assign.workforce_id === existing.id || assign.worker_profile_id === workerProfileId) &&
        assign.status === "active"
      ) {
        assign.status = "released";
        releasedAssignments += 1;
      }
    }
    flushToDisk(store);
    return { removed: true, releasedAssignments };
  },

  saveContractorProject(project: ContractorProject): ContractorProject {
    const store = getMemoryContainer();
    store.contractorProjects[project.id] = project;
    flushToDisk(store);
    return project;
  },

  getContractorProjectById(projectId: string): ContractorProject | null {
    const store = getMemoryContainer();
    return store.contractorProjects[projectId] || null;
  },

  listOrganizationProjects(orgId: string): ContractorProject[] {
    const store = getMemoryContainer();
    return Object.values(store.contractorProjects)
      .filter((p) => p.organization_id === orgId)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  },

  saveProjectCrewAssignment(assign: DemoProjectCrewAssignmentRecord): DemoProjectCrewAssignmentRecord {
    const store = getMemoryContainer();
    store.projectCrewAssignments[assign.id] = assign;
    flushToDisk(store);
    return assign;
  },

  listProjectCrewAssignments(projectId: string): DemoProjectCrewAssignmentRecord[] {
    const store = getMemoryContainer();
    return Object.values(store.projectCrewAssignments)
      .filter((a) => a.project_id === projectId && a.status === "active")
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  },

  releaseProjectCrewAssignment(projectId: string, assignmentId: string): boolean {
    const store = getMemoryContainer();
    const existing = store.projectCrewAssignments[assignmentId];
    if (!existing || existing.project_id !== projectId) return false;
    existing.status = "released";
    flushToDisk(store);
    return true;
  },

  saveWorkforceOpportunity(opp: DemoWorkforceOpportunityRecord): DemoWorkforceOpportunityRecord {
    const store = getMemoryContainer();
    store.workforceOpportunities[opp.id] = opp;
    flushToDisk(store);
    return opp;
  },

  getWorkforceOpportunityById(id: string): DemoWorkforceOpportunityRecord | null {
    const store = getMemoryContainer();
    return store.workforceOpportunities[id] || null;
  },

  listOrganizationOpportunities(orgId: string): DemoWorkforceOpportunityRecord[] {
    const store = getMemoryContainer();
    return Object.values(store.workforceOpportunities)
      .filter((o) => o.organization_id === orgId)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  },

  listOpenOpportunities(): DemoWorkforceOpportunityRecord[] {
    const store = getMemoryContainer();
    return Object.values(store.workforceOpportunities)
      .filter((o) => o.status === "open" || o.status === "matching")
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  },

  saveOpportunityApplication(app: DemoOpportunityApplicationRecord): DemoOpportunityApplicationRecord {
    const store = getMemoryContainer();
    store.opportunityApplications[app.id] = app;
    flushToDisk(store);
    return app;
  },

  getOpportunityApplicationById(id: string): DemoOpportunityApplicationRecord | null {
    const store = getMemoryContainer();
    return store.opportunityApplications[id] || null;
  },

  listApplicationsByOpportunity(opportunityId: string): DemoOpportunityApplicationRecord[] {
    const store = getMemoryContainer();
    return Object.values(store.opportunityApplications)
      .filter((a) => a.opportunity_id === opportunityId)
      .sort((a, b) => Date.parse(b.applied_at) - Date.parse(a.applied_at));
  },

  listApplicationsByWorker(workerProfileId: string): DemoOpportunityApplicationRecord[] {
    const store = getMemoryContainer();
    return Object.values(store.opportunityApplications)
      .filter((a) => a.worker_profile_id === workerProfileId)
      .sort((a, b) => Date.parse(b.applied_at) - Date.parse(a.applied_at));
  },

  findOpportunityApplication(opportunityId: string, workerProfileId: string): DemoOpportunityApplicationRecord | null {
    const store = getMemoryContainer();
    return (
      Object.values(store.opportunityApplications).find(
        (a) => a.opportunity_id === opportunityId && a.worker_profile_id === workerProfileId
      ) || null
    );
  },

  saveSubscriptionOrder(order: SubscriptionOrder): SubscriptionOrder {
    const store = getMemoryContainer();
    store.subscriptionOrders[order.order_reference] = order;
    flushToDisk(store);
    return order;
  },

  findSubscriptionOrderByReference(orderReference: string): SubscriptionOrder | null {
    const store = getMemoryContainer();
    return store.subscriptionOrders[orderReference] || null;
  },

  findSubscriptionOrderByIdempotencyKey(
    orgId: string,
    idempotencyKey: string
  ): SubscriptionOrder | null {
    const store = getMemoryContainer();
    return (
      Object.values(store.subscriptionOrders).find(
        (o) => o.organization_id === orgId && o.idempotency_key === idempotencyKey
      ) || null
    );
  },

  findSubscriptionOrderByGatewayPaymentId(gatewayPaymentId: string): SubscriptionOrder | null {
    const store = getMemoryContainer();
    return (
      Object.values(store.subscriptionOrders).find(
        (o) => o.gateway_payment_id === gatewayPaymentId
      ) || null
    );
  },

  listOrganizationSubscriptionOrders(orgId: string): SubscriptionOrder[] {
    const store = getMemoryContainer();
    return Object.values(store.subscriptionOrders)
      .filter((o) => o.organization_id === orgId)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  },

  listAllSubscriptionOrders(): SubscriptionOrder[] {
    const store = getMemoryContainer();
    return Object.values(store.subscriptionOrders).sort(
      (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)
    );
  },

  saveWebhookEvent(evt: PaymentWebhookEvent): PaymentWebhookEvent {
    const store = getMemoryContainer();
    const key = `${evt.payment_gateway}:${evt.event_id}`;
    store.paymentWebhookEvents[key] = evt;
    flushToDisk(store);
    return evt;
  },

  findWebhookEvent(gateway: string, eventId: string): PaymentWebhookEvent | null {
    const store = getMemoryContainer();
    return store.paymentWebhookEvents[`${gateway}:${eventId}`] || null;
  },

  listWebhookEvents(): PaymentWebhookEvent[] {
    const store = getMemoryContainer();
    return Object.values(store.paymentWebhookEvents).sort(
      (a, b) => Date.parse(b.processed_at) - Date.parse(a.processed_at)
    );
  },

  saveGstInvoice(inv: FinancialGstLedger): FinancialGstLedger {
    const store = getMemoryContainer();
    store.financialGstLedger[inv.invoice_number] = inv;
    flushToDisk(store);
    return inv;
  },

  findGstInvoiceByOrderReference(orderReference: string): FinancialGstLedger | null {
    const store = getMemoryContainer();
    return (
      Object.values(store.financialGstLedger).find(
        (i) => i.order_reference === orderReference
      ) || null
    );
  },

  listOrganizationGstInvoices(orgId: string): FinancialGstLedger[] {
    const store = getMemoryContainer();
    return Object.values(store.financialGstLedger)
      .filter((i) => i.organization_id === orgId)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  },

  listAllGstInvoices(): FinancialGstLedger[] {
    const store = getMemoryContainer();
    return Object.values(store.financialGstLedger).sort(
      (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)
    );
  },

  saveReconciliationException(
    exc: FinancialReconciliationException
  ): FinancialReconciliationException {
    const store = getMemoryContainer();
    store.financialReconciliationExceptions[exc.id] = exc;
    flushToDisk(store);
    return exc;
  },

  findReconciliationExceptionById(id: string): FinancialReconciliationException | null {
    const store = getMemoryContainer();
    return store.financialReconciliationExceptions[id] || null;
  },

  listReconciliationExceptions(status?: string | null): FinancialReconciliationException[] {
    const store = getMemoryContainer();
    return Object.values(store.financialReconciliationExceptions)
      .filter((e) => (!status ? true : e.status === status))
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  },

  appendFinancialAuditEvent(evt: FinancialAuditEvent): FinancialAuditEvent {
    const store = getMemoryContainer();
    // Append-only: never overwrite an existing audit event ID
    if (!store.financialAuditEvents[evt.id]) {
      store.financialAuditEvents[evt.id] = evt;
      flushToDisk(store);
    }
    return store.financialAuditEvents[evt.id];
  },

  listFinancialAuditEvents(orgId?: string | null): FinancialAuditEvent[] {
    const store = getMemoryContainer();
    return Object.values(store.financialAuditEvents)
      .filter((e) => (!orgId ? true : e.organization_id === orgId))
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  },

  saveWorkerAssociationEvent(evt: WorkerAssociationEvent): WorkerAssociationEvent {
    const store = getMemoryContainer();
    store.workerAssociationEvents[evt.id] = evt;
    flushToDisk(store);
    return evt;
  },

  listWorkerAssociationEvents(orgId: string): WorkerAssociationEvent[] {
    const store = getMemoryContainer();
    return Object.values(store.workerAssociationEvents)
      .filter((e) => e.organization_id === orgId)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  },

  saveInstitution(
    inst: Institution & {
      user_id?: string | null;
      accreditation_code?: string | null;
      city?: string | null;
      pincode?: string | null;
      primary_trades?: string[];
    }
  ) {
    const store = getMemoryContainer();
    const existing = inst.user_id
      ? Object.values(store.institutions).find((i) => i.user_id === inst.user_id)
      : store.institutions[inst.id];
    const merged = existing
      ? { ...inst, id: existing.id, created_at: existing.created_at }
      : inst;
    store.institutions[merged.id] = merged;
    // Automatically ensure active owner membership for linked user_id
    if (merged.user_id) {
      const existingOwnerMem = Object.values(store.institutionMembers).find(
        (m) => m.institution_id === merged.id && m.user_id === merged.user_id
      );
      if (!existingOwnerMem) {
        const acc = store.accounts[merged.user_id];
        const nowIso = new Date().toISOString();
        const memId = `imem-${crypto.randomUUID().slice(0, 12)}`;
        store.institutionMembers[memId] = {
          id: memId,
          institution_id: merged.id,
          user_id: merged.user_id,
          full_name: acc?.full_name || "Institution Administrator",
          phone: acc?.phone || merged.contact_phone || null,
          member_role: "owner",
          designation: "Institution Administrator",
          status: "active",
          invited_by: merged.user_id,
          created_at: nowIso,
          updated_at: nowIso,
        };
      }
    }
    flushToDisk(store);
    return merged;
  },

  findInstitutionByUserId(userId: string) {
    const store = getMemoryContainer();
    return (
      Object.values(store.institutions).find((i) => i.user_id === userId) || null
    );
  },

  findInstitutionById(id: string) {
    const store = getMemoryContainer();
    return store.institutions[id] || null;
  },

  listInstitutions() {
    const store = getMemoryContainer();
    return Object.values(store.institutions).sort((a, b) => a.name.localeCompare(b.name));
  },

  resolveInstitutionMembership(userId: string): {
    institution: Institution & {
      user_id?: string | null;
      accreditation_code?: string | null;
      city?: string | null;
      pincode?: string | null;
      primary_trades?: string[];
    };
    memberRole: "owner" | "lead_verifier" | "assessor" | "auditor";
    designation: string | null;
  } | null {
    const store = getMemoryContainer();
    const owned = Object.values(store.institutions).find((i) => i.user_id === userId);
    if (owned) {
      return {
        institution: owned,
        memberRole: "owner",
        designation: "Institution Administrator",
      };
    }
    const activeMem = Object.values(store.institutionMembers).find(
      (m) => m.user_id === userId && m.status === "active"
    );
    if (!activeMem) return null;
    const inst = store.institutions[activeMem.institution_id];
    if (!inst) return null;
    return {
      institution: inst,
      memberRole: activeMem.member_role,
      designation: activeMem.designation,
    };
  },

  saveInstitutionMember(member: DemoInstitutionMemberRecord): DemoInstitutionMemberRecord {
    const store = getMemoryContainer();
    const existing = Object.values(store.institutionMembers).find(
      (m) => m.institution_id === member.institution_id && m.user_id === member.user_id
    );
    const saved = existing ? { ...member, id: existing.id, created_at: existing.created_at } : member;
    store.institutionMembers[saved.id] = saved;
    flushToDisk(store);
    return saved;
  },

  getInstitutionMemberById(id: string): DemoInstitutionMemberRecord | null {
    const store = getMemoryContainer();
    return store.institutionMembers[id] || null;
  },

  listInstitutionMembers(institutionId: string): DemoInstitutionMemberRecord[] {
    const store = getMemoryContainer();
    return Object.values(store.institutionMembers)
      .filter((m) => m.institution_id === institutionId)
      .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  },

  saveInstitutionSignatory(sig: DemoInstitutionSignatoryRecord): DemoInstitutionSignatoryRecord {
    const store = getMemoryContainer();
    store.institutionSignatories[sig.id] = sig;
    flushToDisk(store);
    return sig;
  },

  getInstitutionSignatoryById(id: string): DemoInstitutionSignatoryRecord | null {
    const store = getMemoryContainer();
    return store.institutionSignatories[id] || null;
  },

  listInstitutionSignatories(institutionId: string): DemoInstitutionSignatoryRecord[] {
    const store = getMemoryContainer();
    return Object.values(store.institutionSignatories)
      .filter((s) => s.institution_id === institutionId)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  },

  saveInstitutionalCohort(cohort: DemoInstitutionalCohortRecord): DemoInstitutionalCohortRecord {
    const store = getMemoryContainer();
    store.institutionalCohorts[cohort.id] = cohort;
    flushToDisk(store);
    return cohort;
  },

  getInstitutionalCohortById(id: string): DemoInstitutionalCohortRecord | null {
    const store = getMemoryContainer();
    return store.institutionalCohorts[id] || null;
  },

  listInstitutionCohorts(institutionId: string): DemoInstitutionalCohortRecord[] {
    const store = getMemoryContainer();
    return Object.values(store.institutionalCohorts)
      .filter((c) => c.institution_id === institutionId)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  },

  saveCohortParticipant(part: DemoCohortParticipantRecord): DemoCohortParticipantRecord {
    const store = getMemoryContainer();
    const existing = Object.values(store.cohortParticipants).find(
      (p) => p.cohort_id === part.cohort_id && p.worker_profile_id === part.worker_profile_id
    );
    const saved = existing ? { ...part, id: existing.id, enrolled_at: existing.enrolled_at } : part;
    store.cohortParticipants[saved.id] = saved;
    flushToDisk(store);
    return saved;
  },

  listCohortParticipants(cohortId: string): DemoCohortParticipantRecord[] {
    const store = getMemoryContainer();
    return Object.values(store.cohortParticipants)
      .filter((p) => p.cohort_id === cohortId)
      .sort((a, b) => Date.parse(b.enrolled_at) - Date.parse(a.enrolled_at));
  },

  saveInstitutionalAssessment(a: DemoInstitutionalAssessmentRecord): DemoInstitutionalAssessmentRecord {
    const store = getMemoryContainer();
    store.institutionalAssessments[a.id] = a;
    flushToDisk(store);
    return a;
  },

  getInstitutionalAssessmentById(id: string): DemoInstitutionalAssessmentRecord | null {
    const store = getMemoryContainer();
    return store.institutionalAssessments[id] || null;
  },

  listInstitutionAssessments(institutionId: string): DemoInstitutionalAssessmentRecord[] {
    const store = getMemoryContainer();
    return Object.values(store.institutionalAssessments)
      .filter((a) => a.institution_id === institutionId)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  },

  listWorkerAssessments(workerProfileId: string): DemoInstitutionalAssessmentRecord[] {
    const store = getMemoryContainer();
    return Object.values(store.institutionalAssessments)
      .filter((a) => a.worker_profile_id === workerProfileId)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  },

  saveAssessmentEvidence(ev: DemoAssessmentEvidenceRecord): DemoAssessmentEvidenceRecord {
    const store = getMemoryContainer();
    store.assessmentEvidenceItems[ev.id] = ev;
    flushToDisk(store);
    return ev;
  },

  listAssessmentEvidence(assessmentId: string): DemoAssessmentEvidenceRecord[] {
    const store = getMemoryContainer();
    return Object.values(store.assessmentEvidenceItems)
      .filter((e) => e.assessment_id === assessmentId)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  },

  listInstitutionEvidence(institutionId: string): DemoAssessmentEvidenceRecord[] {
    const store = getMemoryContainer();
    return Object.values(store.assessmentEvidenceItems)
      .filter((e) => e.institution_id === institutionId)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  },

  saveInstitutionalCredential(c: DemoInstitutionalCredentialRecord): DemoInstitutionalCredentialRecord {
    const store = getMemoryContainer();
    store.institutionalCredentials[c.id] = c;
    flushToDisk(store);
    return c;
  },

  getInstitutionalCredentialById(id: string): DemoInstitutionalCredentialRecord | null {
    const store = getMemoryContainer();
    return store.institutionalCredentials[id] || null;
  },

  findInstitutionalCredentialByIdentifier(identifier: string): DemoInstitutionalCredentialRecord | null {
    const store = getMemoryContainer();
    const norm = identifier.trim().toUpperCase();
    return (
      Object.values(store.institutionalCredentials).find(
        (c) => c.credential_identifier.trim().toUpperCase() === norm
      ) || null
    );
  },

  listInstitutionCredentials(institutionId: string): DemoInstitutionalCredentialRecord[] {
    const store = getMemoryContainer();
    return Object.values(store.institutionalCredentials)
      .filter((c) => c.institution_id === institutionId)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  },

  listWorkerInstitutionalCredentials(workerProfileId: string): DemoInstitutionalCredentialRecord[] {
    const store = getMemoryContainer();
    return Object.values(store.institutionalCredentials)
      .filter((c) => c.worker_profile_id === workerProfileId)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  },

  saveCredentialAuditEvent(evt: DemoCredentialAuditEventRecord): DemoCredentialAuditEventRecord {
    const store = getMemoryContainer();
    store.credentialVerificationHistory[evt.id] = evt;
    flushToDisk(store);
    return evt;
  },

  listInstitutionAuditEvents(institutionId: string): DemoCredentialAuditEventRecord[] {
    const store = getMemoryContainer();
    return Object.values(store.credentialVerificationHistory)
      .filter((e) => e.institution_id === institutionId)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  },

  saveCustomerPreferences(
    pref: DemoCustomerPreferenceRecord
  ): DemoCustomerPreferenceRecord {
    const store = getMemoryContainer();
    const existing = store.customerPreferences[pref.user_id];
    const merged: DemoCustomerPreferenceRecord = existing
      ? { ...pref, created_at: existing.created_at }
      : pref;
    store.customerPreferences[pref.user_id] = merged;
    flushToDisk(store);
    return merged;
  },

  findCustomerPreferencesByUserId(
    userId: string
  ): DemoCustomerPreferenceRecord | null {
    const store = getMemoryContainer();
    return store.customerPreferences[userId] || null;
  },

  findWorkerProfileByUserId(userId: string): DemoWorkerProfileRecord | null {
    const store = getMemoryContainer();
    for (const wp of Object.values(store.workerProfiles)) {
      if (wp.user_id === userId) return wp;
    }
    return null;
  },

  findWorkerProfileBySlugOrId(identifier: string): DemoWorkerProfileRecord | null {
    const store = getMemoryContainer();
    const target = identifier.toLowerCase();
    for (const wp of Object.values(store.workerProfiles)) {
      if (
        wp.id.toLowerCase() === target ||
        wp.slug.toLowerCase() === target ||
        wp.registry_id.toLowerCase() === target
      ) {
        return wp;
      }
    }
    return null;
  },

  isWorkerAccountActive(userId: string): boolean {
    const store = getMemoryContainer();
    const acc = store.accounts[userId];
    if (!acc) return true;
    return acc.account_status === "active";
  },

  listPublishedWorkerProfiles(): DemoWorkerProfileRecord[] {
    const store = getMemoryContainer();
    return Object.values(store.workerProfiles).filter((wp) => {
      if (!wp.is_published) return false;
      const acc = store.accounts[wp.user_id];
      if (acc && acc.account_status !== "active") return false;
      return true;
    });
  },

  saveBooking(booking: Booking): Booking {
    const store = getMemoryContainer();
    store.bookings[booking.id] = booking;
    flushToDisk(store);
    return booking;
  },

  findDuplicateBooking(
    customerId: string,
    workerProfileId: string,
    serviceTitle: string,
    scheduledStart: string
  ): Booking | null {
    const store = getMemoryContainer();
    const fiveMinAgo = Date.now() - 5 * 60 * 1000;
    for (const bk of Object.values(store.bookings)) {
      const createdMs = Date.parse(bk.created_at || "");
      if (
        bk.customer_id === customerId &&
        bk.worker_profile_id === workerProfileId &&
        bk.service_title.toLowerCase() === serviceTitle.toLowerCase() &&
        bk.scheduled_start === scheduledStart &&
        bk.status !== "cancelled" &&
        createdMs >= fiveMinAgo
      ) {
        return bk;
      }
    }
    return null;
  },

  getCustomerBookings(customerId: string): Booking[] {
    const store = getMemoryContainer();
    return Object.values(store.bookings)
      .filter((b) => b.customer_id === customerId)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  },

  getWorkerBookings(workerProfileId: string): Booking[] {
    const store = getMemoryContainer();
    return Object.values(store.bookings)
      .filter((b) => b.worker_profile_id === workerProfileId)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  },

  getBookingById(bookingId: string): Booking | null {
    const store = getMemoryContainer();
    return store.bookings[bookingId] || null;
  },

  findBookingByIdempotencyKey(
    customerId: string,
    idempotencyKey: string
  ): Booking | null {
    const store = getMemoryContainer();
    const key = idempotencyKey.trim();
    if (!key) return null;
    for (const bk of Object.values(store.bookings)) {
      if (bk.customer_id === customerId && bk.idempotency_key === key) {
        return bk;
      }
    }
    return null;
  },

  findWorkerSlotConflict(
    workerProfileId: string,
    scheduledStart: string,
    scheduledEnd?: string | null,
    excludeBookingId?: string
  ): Booking | null {
    const store = getMemoryContainer();
    const a0 = Date.parse(scheduledStart);
    if (Number.isNaN(a0)) return null;
    const TWO_HOURS = 2 * 60 * 60 * 1000;
    const a1 =
      scheduledEnd && !Number.isNaN(Date.parse(scheduledEnd))
        ? Date.parse(scheduledEnd)
        : a0 + TWO_HOURS;
    for (const bk of Object.values(store.bookings)) {
      if (excludeBookingId && bk.id === excludeBookingId) continue;
      if (bk.worker_profile_id !== workerProfileId) continue;
      if (bk.status !== "confirmed" && bk.status !== "in_progress") continue;
      const b0 = Date.parse(bk.scheduled_start);
      if (Number.isNaN(b0)) continue;
      const b1 =
        bk.scheduled_end && !Number.isNaN(Date.parse(bk.scheduled_end))
          ? Date.parse(bk.scheduled_end)
          : b0 + TWO_HOURS;
      if (a0 < b1 && a1 > b0) {
        return bk;
      }
    }
    return null;
  },

  updateBookingStatus(
    bookingId: string,
    status: BookingStatus,
    cancellationReason?: string,
    options?: {
      finalCost?: number;
      actorIsWorker?: boolean;
      actorIsCustomer?: boolean;
    }
  ): Booking | null {
    const store = getMemoryContainer();
    const existing = store.bookings[bookingId];
    if (!existing) return null;
    const nowIso = new Date().toISOString();
    const nextPaymentStatus =
      status === "completed"
        ? "settled_direct"
        : status === "cancelled"
        ? "waived_cancelled"
        : existing.payment_status || "direct_on_completion";
    const updated: Booking = {
      ...existing,
      status,
      cancellation_reason: cancellationReason ?? existing.cancellation_reason,
      final_cost:
        status === "completed"
          ? options?.finalCost ?? existing.final_cost ?? existing.estimated_cost
          : existing.final_cost,
      platform_commission_amount: 0,
      payment_status: nextPaymentStatus,
      worker_completed_at:
        status === "completed" && options?.actorIsWorker
          ? existing.worker_completed_at || nowIso
          : existing.worker_completed_at ?? null,
      customer_confirmed_at:
        status === "completed" && options?.actorIsCustomer
          ? existing.customer_confirmed_at || nowIso
          : existing.customer_confirmed_at ?? null,
      updated_at: nowIso,
    };
    store.bookings[bookingId] = updated;
    flushToDisk(store);
    return updated;
  },

  rescheduleBooking(
    bookingId: string,
    scheduledStart: string,
    scheduledEnd?: string | null,
    reason?: string
  ): Booking | null {
    const store = getMemoryContainer();
    const existing = store.bookings[bookingId];
    if (!existing) return null;
    const nowIso = new Date().toISOString();
    const updated: Booking = {
      ...existing,
      scheduled_start: scheduledStart,
      scheduled_end: scheduledEnd ?? null,
      rescheduled_at: nowIso,
      reschedule_count: (existing.reschedule_count || 0) + 1,
      reschedule_reason: reason?.trim() || existing.reschedule_reason || null,
      updated_at: nowIso,
    };
    store.bookings[bookingId] = updated;
    flushToDisk(store);
    return updated;
  },

  markBookingDisputed(bookingId: string, disputeStatus: "open" | "under_review" | "resolved" = "open"): Booking | null {
    const store = getMemoryContainer();
    const existing = store.bookings[bookingId];
    if (!existing) return null;
    const updated: Booking = {
      ...existing,
      dispute_status: disputeStatus,
      payment_status: disputeStatus === "open" || disputeStatus === "under_review" ? "disputed" : existing.payment_status,
      updated_at: new Date().toISOString(),
    };
    store.bookings[bookingId] = updated;
    flushToDisk(store);
    return updated;
  },

  saveReview(review: Review): Review {
    const store = getMemoryContainer();
    store.reviews[review.id] = review;
    // Also mirror onto worker profile's reviews collection for instant dashboard display
    const wp = store.workerProfiles[review.worker_profile_id];
    if (wp) {
      const reviewer = store.accounts[review.customer_id];
      const existingList = wp.reviews || [];
      if (!existingList.some((r) => r.id === review.id)) {
        wp.reviews = [
          {
            id: review.id,
            customerName: reviewer?.full_name || "Verified Customer",
            rating: review.rating,
            qualityRating: review.quality_rating ?? review.rating,
            punctualityRating: review.punctuality_rating ?? review.rating,
            comment: review.comment || "",
            contractorSigned: Boolean(review.contractor_signed),
            createdAt: review.created_at,
          },
          ...existingList,
        ];
        wp.updated_at = new Date().toISOString();
      }
    }
    flushToDisk(store);
    return review;
  },

  findReviewByBookingId(bookingId: string): Review | null {
    const store = getMemoryContainer();
    for (const r of Object.values(store.reviews)) {
      if (r.booking_id === bookingId) return r;
    }
    return null;
  },

  getWorkerReviews(workerProfileId: string): Review[] {
    const store = getMemoryContainer();
    return Object.values(store.reviews)
      .filter((r) => r.worker_profile_id === workerProfileId)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  },

  saveBookingDispute(dispute: DemoBookingDisputeRecord): DemoBookingDisputeRecord {
    const store = getMemoryContainer();
    store.bookingDisputes[dispute.id] = dispute;
    flushToDisk(store);
    return dispute;
  },

  getDisputesByBookingId(bookingId: string): DemoBookingDisputeRecord[] {
    const store = getMemoryContainer();
    return Object.values(store.bookingDisputes)
      .filter((d) => d.booking_id === bookingId)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  },

  findActiveDisputeByBookingAndRaiser(
    bookingId: string,
    userId: string
  ): DemoBookingDisputeRecord | null {
    const store = getMemoryContainer();
    for (const d of Object.values(store.bookingDisputes)) {
      if (
        d.booking_id === bookingId &&
        d.raised_by_user_id === userId &&
        (d.status === "open" || d.status === "under_review")
      ) {
        return d;
      }
    }
    return null;
  },

  createNotification(input: {
    user_id: string;
    booking_id?: string | null;
    type: DemoNotificationRecord["type"];
    title: string;
    body: string;
    action_url?: string | null;
  }): DemoNotificationRecord {
    const store = getMemoryContainer();
    const record: DemoNotificationRecord = {
      id: `notif-${crypto.randomUUID().slice(0, 12)}`,
      user_id: input.user_id,
      booking_id: input.booking_id ?? null,
      type: input.type,
      title: input.title,
      body: input.body,
      action_url: input.action_url ?? null,
      is_read: false,
      read_at: null,
      created_at: new Date().toISOString(),
    };
    store.notifications[record.id] = record;
    flushToDisk(store);
    return record;
  },

  getUserNotifications(userId: string): DemoNotificationRecord[] {
    const store = getMemoryContainer();
    return Object.values(store.notifications)
      .filter((n) => n.user_id === userId)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  },

  markNotificationsRead(
    userId: string,
    options: { notificationId?: string; markAllRead?: boolean }
  ): number {
    const store = getMemoryContainer();
    const nowIso = new Date().toISOString();
    let updatedCount = 0;
    for (const n of Object.values(store.notifications)) {
      if (n.user_id !== userId || n.is_read) continue;
      if (options.markAllRead || (options.notificationId && n.id === options.notificationId)) {
        n.is_read = true;
        n.read_at = nowIso;
        updatedCount += 1;
      }
    }
    if (updatedCount > 0) flushToDisk(store);
    return updatedCount;
  },

  isProofConsumed(jti: string): boolean {
    const store = getMemoryContainer();
    const nowSec = Math.floor(Date.now() / 1000);
    for (const [key, exp] of Object.entries(store.consumedProofJtis)) {
      if (exp < nowSec) delete store.consumedProofJtis[key];
    }
    return Boolean(store.consumedProofJtis[jti]);
  },

  markProofConsumed(jti: string, expSec: number): void {
    const store = getMemoryContainer();
    store.consumedProofJtis[jti] = expSec;
    flushToDisk(store);
  },

  saveSession(session: DemoSessionRecord): DemoSessionRecord {
    const store = getMemoryContainer();
    store.sessions[session.id] = session;
    flushToDisk(store);
    return session;
  },

  getSession(sessionId: string): DemoSessionRecord | null {
    const store = getMemoryContainer();
    return store.sessions[sessionId] || null;
  },

  listUserSessions(userId: string): DemoSessionRecord[] {
    const store = getMemoryContainer();
    return Object.values(store.sessions)
      .filter((s) => s.user_id === userId)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  },

  revokeSession(sessionId: string, userId: string, reason: string): boolean {
    const store = getMemoryContainer();
    const s = store.sessions[sessionId];
    if (!s || s.user_id !== userId || s.revoked_at) return false;
    s.revoked_at = new Date().toISOString();
    s.revoked_reason = reason;
    flushToDisk(store);
    return true;
  },

  revokeAllUserSessions(userId: string, reason: string, exceptSessionId: string | null = null): number {
    const store = getMemoryContainer();
    const nowIso = new Date().toISOString();
    let count = 0;
    for (const s of Object.values(store.sessions)) {
      if (s.user_id === userId && !s.revoked_at && (!exceptSessionId || s.id !== exceptSessionId)) {
        s.revoked_at = nowIso;
        s.revoked_reason = reason;
        count += 1;
      }
    }
    if (count > 0) flushToDisk(store);
    return count;
  },

  markSessionMfaVerified(sessionId: string, userId: string): void {
    const store = getMemoryContainer();
    const s = store.sessions[sessionId];
    if (s && s.user_id === userId) {
      s.mfa_verified = true;
      s.last_seen_at = new Date().toISOString();
      flushToDisk(store);
    }
  },

  saveEmailChangeRequest(record: DemoEmailChangeRecord): DemoEmailChangeRecord {
    const store = getMemoryContainer();
    store.emailChangeRequests[record.id] = record;
    flushToDisk(store);
    return record;
  },

  getLatestEmailChangeRequest(userId: string): DemoEmailChangeRecord | null {
    const store = getMemoryContainer();
    const matches = Object.values(store.emailChangeRequests)
      .filter((r) => r.user_id === userId && !r.consumed_at)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    return matches[0] || null;
  },

  markEmailChangeConsumed(id: string): void {
    const store = getMemoryContainer();
    const r = store.emailChangeRequests[id];
    if (r) {
      r.consumed_at = new Date().toISOString();
      flushToDisk(store);
    }
  },

  incrementEmailChangeAttempt(id: string): number {
    const store = getMemoryContainer();
    const r = store.emailChangeRequests[id];
    if (!r) return 0;
    r.attempts += 1;
    flushToDisk(store);
    return r.attempts;
  },

  // --- Phase 18 Admin & Operational Governance Store Helpers ---

  listAllAccounts(): DemoAccountRecord[] {
    const store = getMemoryContainer();
    return Object.values(store.accounts).sort(
      (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)
    );
  },

  listAllWorkerProfiles(): DemoWorkerProfileRecord[] {
    const store = getMemoryContainer();
    return Object.values(store.workerProfiles).sort(
      (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)
    );
  },

  listAllContractorOrgs(): ContractorOrganization[] {
    const store = getMemoryContainer();
    return Object.values(store.contractorOrgs).sort(
      (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)
    );
  },

  listAllVendorProfiles(): VendorProfile[] {
    const store = getMemoryContainer();
    return Object.values(store.vendorProfiles).sort(
      (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
    );
  },

  listAllInstitutions() {
    const store = getMemoryContainer();
    return Object.values(store.institutions).sort(
      (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)
    );
  },

  listAllCredentials(): DemoCredentialRecord[] {
    const store = getMemoryContainer();
    return Object.values(store.credentials).sort(
      (a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at)
    );
  },

  listAllInstitutionalCredentials() {
    const store = getMemoryContainer();
    return Object.values(store.institutionalCredentials).sort(
      (a, b) => Date.parse(b.issued_at) - Date.parse(a.issued_at)
    );
  },

  listAllBookings(): Booking[] {
    const store = getMemoryContainer();
    return Object.values(store.bookings).sort(
      (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)
    );
  },

  listAllBookingDisputes(): DemoBookingDisputeRecord[] {
    const store = getMemoryContainer();
    return Object.values(store.bookingDisputes).sort(
      (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)
    );
  },

  appendAdminAuditLog(entry: AdminGovernanceAuditLog): AdminGovernanceAuditLog {
    const store = getMemoryContainer();
    store.adminAuditLogs.push(entry);
    flushToDisk(store);
    return entry;
  },

  listAdminAuditLogs(): AdminGovernanceAuditLog[] {
    const store = getMemoryContainer();
    return [...store.adminAuditLogs];
  },

  listFeatureFlags(): PlatformFeatureFlag[] {
    const store = getMemoryContainer();
    return Object.values(store.featureFlags).sort((a, b) =>
      a.flag_key.localeCompare(b.flag_key)
    );
  },

  findFeatureFlag(flagKey: string): PlatformFeatureFlag | null {
    const store = getMemoryContainer();
    return store.featureFlags[flagKey] || null;
  },

  saveFeatureFlag(flag: PlatformFeatureFlag): PlatformFeatureFlag {
    const store = getMemoryContainer();
    store.featureFlags[flag.flag_key] = flag;
    flushToDisk(store);
    return flag;
  },

  saveAdminDualApproval(req: AdminDualApprovalRequest): AdminDualApprovalRequest {
    const store = getMemoryContainer();
    store.adminDualApprovals[req.id] = req;
    flushToDisk(store);
    return req;
  },

  findAdminDualApproval(id: string): AdminDualApprovalRequest | null {
    const store = getMemoryContainer();
    return store.adminDualApprovals[id] || null;
  },

  listAdminDualApprovals(): AdminDualApprovalRequest[] {
    const store = getMemoryContainer();
    return Object.values(store.adminDualApprovals).sort(
      (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)
    );
  },

  saveAbuseReport(report: AbuseReport): AbuseReport {
    const store = getMemoryContainer();
    store.abuseReports[report.id] = report;
    flushToDisk(store);
    return report;
  },

  findAbuseReport(id: string): AbuseReport | null {
    const store = getMemoryContainer();
    return store.abuseReports[id] || null;
  },

  listAbuseReports(status?: string | null): AbuseReport[] {
    const store = getMemoryContainer();
    return Object.values(store.abuseReports)
      .filter((r) => (!status ? true : r.status === status))
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  },

  saveSecurityIncident(inc: DemoSecurityIncidentRecord): DemoSecurityIncidentRecord {
    const store = getMemoryContainer();
    store.securityIncidents[inc.id] = inc;
    flushToDisk(store);
    return inc;
  },

  findSecurityIncident(id: string): DemoSecurityIncidentRecord | null {
    const store = getMemoryContainer();
    return store.securityIncidents[id] || null;
  },

  listSecurityIncidents(): DemoSecurityIncidentRecord[] {
    const store = getMemoryContainer();
    return Object.values(store.securityIncidents).sort(
      (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)
    );
  },

  saveEvidenceRecord(rec: DemoEvidenceRecord): DemoEvidenceRecord {
    const store = getMemoryContainer();
    store.evidenceRecords[rec.claim_id] = rec;
    flushToDisk(store);
    return rec;
  },

  listEvidenceRecords(): DemoEvidenceRecord[] {
    const store = getMemoryContainer();
    return Object.values(store.evidenceRecords).sort(
      (a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at)
    );
  },

  listOperationalRegions(): DemoOperationalRegionRecord[] {
    const store = getMemoryContainer();
    return Object.values(store.operationalRegions).sort((a, b) =>
      a.region_code.localeCompare(b.region_code)
    );
  },

  findOperationalRegion(idOrCode: string): DemoOperationalRegionRecord | null {
    const store = getMemoryContainer();
    return (
      store.operationalRegions[idOrCode] ||
      Object.values(store.operationalRegions).find((r) => r.region_code === idOrCode) ||
      null
    );
  },

  saveOperationalRegion(reg: DemoOperationalRegionRecord): DemoOperationalRegionRecord {
    const store = getMemoryContainer();
    store.operationalRegions[reg.id] = reg;
    flushToDisk(store);
    return reg;
  },

  // --- Phase 19 Privacy, Consent Ledger & Erasure Helpers ---

  appendUserConsent(record: PersistedDemoData["userConsents"][number]) {
    const store = getMemoryContainer();
    store.userConsents.push(record);
    flushToDisk(store);
    return record;
  },

  listUserConsents(userId: string): PersistedDemoData["userConsents"] {
    const store = getMemoryContainer();
    return store.userConsents
      .filter((c) => c.user_id === userId)
      .sort((a, b) => Date.parse(b.granted_at) - Date.parse(a.granted_at));
  },

  savePrivacyDataRequest(record: PersistedDemoData["privacyDataRequests"][number]) {
    const store = getMemoryContainer();
    store.privacyDataRequests.push(record);
    flushToDisk(store);
    return record;
  },

  listPrivacyDataRequests(userId: string): PersistedDemoData["privacyDataRequests"] {
    const store = getMemoryContainer();
    return store.privacyDataRequests
      .filter((r) => r.user_id === userId)
      .sort((a, b) => Date.parse(b.requested_at) - Date.parse(a.requested_at));
  },

  unpublishProfilesForUser(userId: string): { workerUnpublished: boolean; vendorUnpublished: boolean } {
    const store = getMemoryContainer();
    const nowIso = new Date().toISOString();
    let workerUnpublished = false;
    let vendorUnpublished = false;
    for (const wp of Object.values(store.workerProfiles)) {
      if (wp.user_id === userId && wp.is_published) {
        wp.is_published = false;
        wp.updated_at = nowIso;
        workerUnpublished = true;
      }
    }
    for (const vp of Object.values(store.vendorProfiles)) {
      if (vp.userId === userId && vp.isPublished) {
        vp.isPublished = false;
        vp.updatedAt = nowIso;
        vendorUnpublished = true;
      }
    }
    if (workerUnpublished || vendorUnpublished) {
      flushToDisk(store);
    }
    return { workerUnpublished, vendorUnpublished };
  },

  scrubDeletedAccount(userId: string, anonymizedPhone: string): boolean {
    const store = getMemoryContainer();
    const acc = store.accounts[userId];
    if (!acc) return false;
    const nowIso = new Date().toISOString();
    acc.full_name = "Deleted Account";
    acc.email = null;
    acc.email_verified = false;
    acc.phone = anonymizedPhone;
    acc.account_status = "deleted";
    acc.deleted_at = nowIso;
    acc.updated_at = nowIso;

    for (const wp of Object.values(store.workerProfiles)) {
      if (wp.user_id === userId) {
        wp.is_published = false;
        wp.full_name = "Deleted Account";
        wp.bio = "";
        wp.avatar_url = null;
        wp.updated_at = nowIso;
      }
    }
    for (const vp of Object.values(store.vendorProfiles)) {
      if (vp.userId === userId) {
        vp.isPublished = false;
        vp.showPhonePublicly = false;
        vp.showAddressPublicly = false;
        vp.businessPhone = "";
        vp.email = null;
        vp.ownerName = "Deleted Account";
        vp.updatedAt = nowIso;
      }
    }
    delete store.onboardingDrafts[userId];
    delete store.vendorDrafts[userId];
    flushToDisk(store);
    return true;
  },

  reset(): void {
    const g = globalThis as unknown as { __kaamsetu_isolated_demo_store?: PersistedDemoData };
    g.__kaamsetu_isolated_demo_store = createEmptyStore();
    if (shouldPersistToDisk() && fs.existsSync(STORE_FILE_PATH)) {
      try {
        fs.unlinkSync(STORE_FILE_PATH);
      } catch {
        // ignore
      }
    }
  },
};
