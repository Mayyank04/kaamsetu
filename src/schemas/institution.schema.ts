import { z } from "zod";

export const INSTITUTION_TYPES = [
  "state_mission",
  "vocational_iti",
  "polytechnic",
  "ngo",
  "industry_association",
] as const;

export const INSTITUTION_MEMBER_ROLES = [
  "owner",
  "lead_verifier",
  "assessor",
  "auditor",
] as const;

export const EVIDENCE_TYPES = [
  "practical_rubric",
  "workshop_photo",
  "video_demonstration",
  "attendance_log",
  "exam_sheet",
  "external_certificate",
] as const;

export const EVIDENCE_ORIGINS = ["real", "simulated_sandbox"] as const;

export const createInstitutionSchema = z.object({
  name: z.string().trim().min(3, "Institution name must be at least 3 characters").max(180),
  institutionType: z.enum(INSTITUTION_TYPES).default("vocational_iti"),
  state: z.string().trim().min(2).max(100).default("Assam"),
  district: z.string().trim().min(2, "District is required").max(120),
  city: z.string().trim().min(2).max(100).optional(),
  pincode: z
    .string()
    .trim()
    .regex(/^[1-9][0-9]{5}$/, "Enter a valid 6-digit Indian PIN code")
    .optional()
    .nullable(),
  accreditationCode: z.string().trim().max(80).optional().nullable(),
  primaryTrades: z.array(z.string().trim().min(1).max(80)).max(20).optional().default([]),
  contactEmail: z.string().trim().email("Enter a valid official email address"),
  contactPhone: z.string().trim().min(8).max(20).optional().nullable(),
});

export const updateInstitutionSchema = z.object({
  name: z.string().trim().min(3).max(180).optional(),
  institutionType: z.enum(INSTITUTION_TYPES).optional(),
  state: z.string().trim().min(2).max(100).optional(),
  district: z.string().trim().min(2).max(120).optional(),
  city: z.string().trim().min(2).max(100).optional().nullable(),
  pincode: z
    .string()
    .trim()
    .regex(/^[1-9][0-9]{5}$/, "Enter a valid 6-digit Indian PIN code")
    .optional()
    .nullable(),
  accreditationCode: z.string().trim().max(80).optional().nullable(),
  primaryTrades: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
  contactEmail: z.string().trim().email().optional(),
  contactPhone: z.string().trim().min(8).max(20).optional().nullable(),
});

export const addInstitutionMemberSchema = z.object({
  phone: z.string().trim().min(10, "Enter a valid mobile number").max(20).optional(),
  userId: z.string().trim().min(1).max(128).optional(),
  fullName: z.string().trim().min(2).max(120).optional(),
  designation: z.string().trim().min(2).max(120).optional().default("Authorized Verifier"),
  memberRole: z.enum(["lead_verifier", "assessor", "auditor"]),
});

export const updateInstitutionMemberSchema = z.object({
  memberId: z.string().trim().min(1).max(128),
  memberRole: z.enum(["lead_verifier", "assessor", "auditor"]).optional(),
  designation: z.string().trim().min(2).max(120).optional(),
  status: z.enum(["active", "revoked"]).optional(),
});

export const registerSignatorySchema = z.object({
  institutionId: z.string().trim().min(1).max(128).optional(),
  fullName: z.string().trim().min(2, "Signatory full name is required").max(120),
  designation: z.string().trim().min(2, "Signatory designation is required").max(120),
  authorizedUntil: z.string().trim().max(40).optional().nullable(),
});

export const createCohortSchema = z.object({
  name: z.string().trim().min(3, "Cohort name must be at least 3 characters").max(180),
  trade: z.string().trim().min(2, "Trade name is required").max(120),
  targetCapacity: z.number().int().min(1).max(500).default(30),
  startDate: z.string().trim().min(4, "Start date is required").max(40),
  endDate: z.string().trim().max(40).optional().nullable(),
});

export const createAssessmentSchema = z.object({
  cohortId: z.string().trim().min(1).max(128).optional().nullable(),
  workerProfileId: z.string().trim().min(1, "Worker profile ID is required").max(128),
  tradeTitle: z.string().trim().min(2, "Trade title is required").max(140),
  nsqfLevel: z.number().int().min(1).max(8).default(4),
  assessmentReference: z.string().trim().min(3, "Assessment reference code is required").max(80),
  isSensitiveAttestation: z.boolean().optional().default(false),
  evidenceOrigin: z.enum(EVIDENCE_ORIGINS).optional(),
  workerConsentGranted: z.boolean().optional().default(true),
  score: z.number().min(0).max(100).optional().nullable(),
  practicalPassed: z.boolean().optional().default(false),
});

export const reviewAssessmentSchema = z.object({
  action: z.enum(["submit", "primary_approve", "secondary_approve", "reject", "toggle_worker_consent"]),
  notes: z.string().trim().max(1000).optional().nullable(),
  reason: z.string().trim().max(500).optional().nullable(),
  score: z.number().min(0).max(100).optional().nullable(),
  practicalPassed: z.boolean().optional(),
  workerConsentGranted: z.boolean().optional(),
});

export const submitEvidenceSchema = z.object({
  evidenceType: z.enum(EVIDENCE_TYPES),
  title: z.string().trim().min(3, "Evidence title is required").max(160),
  artifactSummary: z.string().trim().min(10, "Provide a concise factual summary of the reviewed evidence").max(1500),
  artifactUrl: z.string().trim().url("Artifact URL must be a valid https:// URL").max(500).optional().nullable(),
  evidenceOrigin: z.enum(EVIDENCE_ORIGINS).optional(),
  workerDisclosureAllowed: z.boolean().optional().default(false),
});

export const issueInstitutionalCredentialSchema = z.object({
  institutionId: z.string().trim().min(1).max(128).optional(),
  cohortId: z.string().trim().min(1).max(128).optional().nullable(),
  participantId: z.string().trim().min(1).max(128).optional().nullable(),
  assessmentId: z.string().trim().min(1).max(128).optional().nullable(),
  workerProfileId: z.string().trim().min(1, "workerProfileId is required").max(128),
  tradeTitle: z.string().trim().min(2, "tradeTitle is required").max(140),
  nsqfLevel: z.number().int().min(1).max(8).default(4),
  assessmentReference: z.string().trim().min(2).max(100).optional(),
  learnerConsentObtained: z.boolean().optional().default(true),
  expiresInDays: z.number().int().min(1).max(1825).optional().default(365),
  expiresAt: z.string().trim().max(40).optional().nullable(),
  evidenceOrigin: z.enum(EVIDENCE_ORIGINS).optional(),
  isSimulated: z.boolean().optional(),
});

export const transitionCredentialSchema = z.object({
  credentialId: z.string().trim().min(1, "credentialId is required").max(128),
  action: z.enum(["suspend", "revoke", "reactivate", "toggle_disclosure"]),
  reason: z.string().trim().max(500).optional().nullable(),
  workerDisclosureEnabled: z.boolean().optional(),
});
