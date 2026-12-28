import { z } from "zod";

const mandatoryReasonField = z
  .string()
  .trim()
  .min(10, "A clear operational reason (at least 10 characters) is required.")
  .max(1000, "Reason cannot exceed 1000 characters.");

export const adminUserActionSchema = z.object({
  targetType: z.enum(["user", "contractor_org", "vendor_org", "institution_org"]),
  targetId: z.string().trim().min(1, "targetId is required").max(128),
  action: z.enum([
    "suspend",
    "reinstate",
    "request_deletion",
    "verify_org",
    "suspend_org",
  ]),
  reason: mandatoryReasonField,
});

export const adminModerationActionSchema = z.object({
  targetType: z.enum(["worker_profile", "worker_credential", "institutional_credential"]),
  targetId: z.string().trim().min(1, "targetId is required").max(128),
  action: z.enum(["unpublish", "republish", "suspend", "revoke", "reinstate"]),
  reason: mandatoryReasonField,
});

export const adminSupportActionSchema = z.discriminatedUnion("queueType", [
  z.object({
    queueType: z.literal("abuse_report"),
    reportId: z.string().trim().min(1).max(128),
    status: z.enum(["under_review", "resolved", "dismissed"]),
    reason: mandatoryReasonField,
  }),
  z.object({
    queueType: z.literal("booking_dispute"),
    disputeId: z.string().trim().min(1).max(128),
    status: z.enum(["under_review", "resolved", "dismissed"]),
    reason: mandatoryReasonField,
  }),
  z.object({
    queueType: z.literal("worker_dispute"),
    disputeId: z.string().trim().min(1).max(128),
    targetStage: z.enum(["under_review", "evidence_requested", "resolved", "escalated", "closed"]),
    reason: mandatoryReasonField,
  }),
  z.object({
    queueType: z.literal("security_incident_create"),
    title: z.string().trim().min(4).max(200),
    incidentType: z.enum([
      "wage_theft",
      "labor_violence",
      "safety_violation",
      "system_outage",
      "credential_fraud",
      "data_breach",
      "regulatory_action",
    ]),
    severity: z.enum(["low", "medium", "high", "critical"]),
    notificationRequired: z.boolean().optional().default(false),
    reason: mandatoryReasonField,
  }),
  z.object({
    queueType: z.literal("security_incident_progress"),
    incidentId: z.string().trim().min(1).max(128),
    toStage: z.enum([
      "triaged",
      "contained",
      "investigated",
      "remediated",
      "recovered",
      "reviewed",
    ]),
    containmentSteps: z.string().trim().max(1500).optional(),
    notificationRequired: z.boolean().optional(),
    reason: mandatoryReasonField,
  }),
]);

export const adminGovernanceMutationSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("feature_flag"),
    flagKey: z.string().trim().min(2).max(100),
    isEnabled: z.boolean(),
    reason: mandatoryReasonField,
  }),
  z.object({
    kind: z.literal("region_control"),
    regionId: z.string().trim().min(1).max(128),
    targetStatus: z.enum([
      "controlled_pilot",
      "approved_for_launch",
      "soft_launch",
      "active",
      "suspended",
      "archived",
    ]),
    readinessScore: z.number().min(0).max(100).optional().default(85),
    hasSignedMou: z.boolean().optional().default(false),
    reason: mandatoryReasonField,
  }),
  z.object({
    kind: z.literal("dual_approval_initiate"),
    operationType: z.enum([
      "regional_activation",
      "regional_suspension",
      "regional_expansion",
      "feature_flag_critical_change",
      "account_permanent_deletion",
      "bulk_credential_revocation",
      "live_payment_policy_change",
    ]),
    targetType: z.string().trim().min(2).max(80),
    targetId: z.string().trim().min(1).max(128),
    proposedPayload: z.record(z.unknown()).optional().default({}),
    reason: mandatoryReasonField,
  }),
  z.object({
    kind: z.literal("dual_approval_decide"),
    approvalId: z.string().trim().min(1).max(128),
    decision: z.enum(["approved", "rejected"]),
    reason: mandatoryReasonField,
  }),
  z.object({
    kind: z.literal("evidence_attest"),
    claimId: z.string().trim().min(2).max(120),
    claimDescription: z.string().trim().min(5).max(500).optional(),
    category: z.enum([
      "regional_readiness",
      "institutional_ratification",
      "security_audit",
      "financial_reconciliation",
      "worker_welfare",
    ]).optional().default("security_audit"),
    action: z.enum(["register", "verify", "revoke"]),
    reason: mandatoryReasonField,
  }),
]);

export const abuseReportSubmitSchema = z.object({
  targetType: z.enum(["worker_profile", "review", "booking", "contractor"]),
  targetId: z.string().trim().min(1, "targetId is required").max(128),
  reason: z.string().trim().min(5, "Please describe the issue (at least 5 characters)").max(500),
  details: z.string().trim().max(2000).optional().nullable(),
});
