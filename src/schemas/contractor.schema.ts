import { z } from "zod";

export const CONTRACTOR_BUSINESS_TYPES = [
  "proprietorship",
  "partnership",
  "private_limited",
  "llp",
  "individual",
] as const;

export const CONTRACTOR_TEAM_ROLES = [
  "owner",
  "manager",
  "supervisor",
  "viewer",
] as const;

export const createOrganizationSchema = z.object({
  companyName: z.string().trim().min(2, "Company name must be at least 2 characters").max(160),
  gstin: z
    .string()
    .trim()
    .max(20)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v.toUpperCase() : null)),
  businessType: z.enum(CONTRACTOR_BUSINESS_TYPES).optional().default("proprietorship"),
  operatingCity: z.string().trim().min(2, "Operating city is required").max(100),
  operatingState: z.string().trim().min(2).max(100).optional().default("Assam"),
});

export const updateOrganizationSchema = z.object({
  companyName: z.string().trim().min(2, "Company name must be at least 2 characters").max(160).optional(),
  gstin: z
    .string()
    .trim()
    .max(20)
    .optional()
    .nullable()
    .transform((v) => (v === undefined ? undefined : v && v.length > 0 ? v.toUpperCase() : null)),
  businessType: z.enum(CONTRACTOR_BUSINESS_TYPES).optional(),
  operatingCity: z.string().trim().min(2).max(100).optional(),
  operatingState: z.string().trim().min(2).max(100).optional(),
});

export const addTeamMemberSchema = z.object({
  phone: z.string().trim().min(10, "Enter a valid mobile number").max(20).optional(),
  userId: z.string().trim().min(1).max(128).optional(),
  fullName: z.string().trim().min(2).max(120).optional(),
  memberRole: z.enum(["manager", "supervisor", "viewer"]),
});

export const updateTeamMemberSchema = z.object({
  memberId: z.string().trim().min(1).max(128),
  memberRole: z.enum(["manager", "supervisor", "viewer"]).optional(),
  status: z.enum(["active", "revoked"]).optional(),
});

export const createInvitationSchema = z.object({
  workerProfileId: z.string().trim().min(1, "Worker Profile ID is required").max(128),
  proposedRole: z.string().trim().min(2).max(120).optional().default("Crew Specialist"),
  proposedDailyWage: z.number().positive().max(100000).optional().nullable(),
  message: z.string().trim().max(500).optional().nullable(),
  expiresInDays: z.number().int().min(1).max(30).optional().default(7),
});

export const staffingRequirementSchema = z.object({
  trade: z.string().trim().min(2).max(80),
  count: z.number().int().min(1).max(200),
  dailyWageEstimate: z.number().positive().max(100000).optional().nullable(),
});

export const createProjectSchema = z.object({
  title: z.string().trim().min(3, "Project title must be at least 3 characters").max(160),
  clientName: z.string().trim().min(2, "Client name is required").max(160),
  location: z.string().trim().min(2, "Project location is required").max(200),
  description: z.string().trim().max(1500).optional().default(""),
  budget: z.number().positive().max(1_000_000_000).optional().nullable(),
  startDate: z.string().trim().min(4, "Start date is required").max(40),
  endDate: z.string().trim().max(40).optional().nullable(),
  status: z.enum(["planning", "in_progress", "on_hold", "completed", "cancelled"]).optional().default("planning"),
  staffingRequirements: z.array(staffingRequirementSchema).max(20).optional().default([]),
});

export const updateProjectSchema = z.object({
  title: z.string().trim().min(3).max(160).optional(),
  location: z.string().trim().min(2).max(200).optional(),
  description: z.string().trim().max(1500).optional(),
  budget: z.number().positive().max(1_000_000_000).optional().nullable(),
  endDate: z.string().trim().max(40).optional().nullable(),
  status: z.enum(["planning", "in_progress", "on_hold", "completed", "cancelled"]).optional(),
  staffingRequirements: z.array(staffingRequirementSchema).max(20).optional(),
});

export const assignCrewSchema = z.object({
  workforceId: z.string().trim().min(1, "Workforce member ID is required").max(128),
  assignedRole: z.string().trim().min(2, "Assigned role is required").max(120),
  startDate: z.string().trim().max(40).optional(),
  endDate: z.string().trim().max(40).optional().nullable(),
});

export const createOpportunitySchema = z.object({
  regionId: z.string().trim().min(1).max(128).optional().default("guwahati-urban"),
  title: z.string().trim().min(3, "Opportunity title must be at least 3 characters").max(160),
  tradeCategory: z.string().trim().min(2, "Trade category is required").max(100),
  requiredSkills: z.array(z.string().trim().min(1).max(80)).max(15).optional().default([]),
  locationDistrict: z.string().trim().min(2, "District / city is required").max(120),
  locationPincode: z
    .string()
    .trim()
    .regex(/^[1-9][0-9]{5}$/, "Enter a valid 6-digit Indian PIN code")
    .optional()
    .nullable(),
  expectedDurationDays: z.number().int().min(1).max(365).optional().default(7),
  dailyWageMin: z.number().positive().max(100000).optional().nullable(),
  dailyWageMax: z.number().positive().max(100000).optional().nullable(),
  paymentTerms: z.string().trim().max(240).optional().default("Direct weekly wage settlement (₹0.00 platform commission)"),
});

export const updateOpportunitySchema = z.object({
  status: z.enum(["open", "matching", "filled", "closed"]).optional(),
  applicationId: z.string().trim().min(1).max(128).optional(),
  applicationStatus: z.enum(["shortlisted", "accepted", "rejected"]).optional(),
});

export const createBillingOrderSchema = z.object({
  tier: z.enum(["pro", "business"]),
  cycle: z.enum(["monthly", "annual"]).optional().default("monthly"),
  gateway: z.enum(["sandbox", "razorpay", "stripe", "manual_invoice"]).optional(),
  idempotencyKey: z.string().trim().min(6).max(128).optional().nullable(),
  contractorStateCode: z
    .string()
    .trim()
    .regex(/^[0-3][0-9]$/, "State code must be a valid 2-digit Indian GST state code (e.g. 18 for Assam)")
    .optional()
    .nullable(),
  customerConsentAgreed: z.literal(true, {
    errorMap: () => ({
      message: "Explicit customer agreement to subscription billing and renewal terms is required.",
    }),
  }),
});

export const verifyBillingPaymentSchema = z.object({
  orderReference: z.string().trim().min(3).max(80),
  gatewayOrderId: z.string().trim().min(3).max(128),
  gatewayPaymentId: z.string().trim().min(3).max(128),
  gatewaySignature: z.string().trim().min(8).max(256).optional(),
  amountPaise: z.number().int().positive().max(1_000_000_000).optional(),
  currency: z.string().trim().min(3).max(8).optional(),
  sandboxSimulateCapture: z.boolean().optional(),
  sandboxSimulateFailure: z.boolean().optional(),
});

export const refundBillingOrderSchema = z.object({
  orderReference: z.string().trim().min(3).max(80),
  refundAmountPaise: z.number().int().positive().max(1_000_000_000).optional(),
  reason: z.string().trim().min(3, "Provide a brief reason for the refund").max(500),
});

export const FINANCIAL_EXCEPTION_TYPES = [
  "refund",
  "chargeback",
  "duplicate_webhook_attempt",
  "disputed_tax",
  "unreconciled_gateway_difference",
  "gateway_fee_mismatch",
  "amount_mismatch",
  "currency_mismatch",
  "orphaned_gateway_payment",
  "worker_commission_violation",
] as const;

export const FINANCIAL_EXCEPTION_STATUSES = [
  "open",
  "investigating",
  "resolved_credited",
  "resolved_adjusted",
  "written_off",
] as const;

export const createBillingExceptionSchema = z.object({
  ledgerEntryId: z.string().uuid().optional().nullable(),
  invoiceNumber: z.string().trim().max(80).optional().nullable(),
  orderReference: z.string().trim().max(80).optional().nullable(),
  exceptionType: z.enum(FINANCIAL_EXCEPTION_TYPES),
  amount: z.number().nonnegative().max(100_000_000),
  isTestMode: z.boolean().optional(),
  resolutionNotes: z.string().trim().max(1000).optional(),
});

export const resolveBillingExceptionSchema = z.object({
  exceptionId: z.string().trim().min(3).max(128),
  status: z.enum(FINANCIAL_EXCEPTION_STATUSES),
  resolutionNotes: z.string().trim().min(3, "Resolution notes are required").max(1000),
});
