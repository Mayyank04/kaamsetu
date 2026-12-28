import { z } from "zod";
import { supportedLanguageCodes } from "@/schemas/onboarding.schema";

const FORBIDDEN_DRAFT_KEYS = new Set([
  "password",
  "confirmpassword",
  "confirm_password",
  "otp",
  "verificationproof",
  "verification_proof",
  "token",
  "secret",
  "mfasecret",
]);

function containsForbiddenKey(obj: unknown, depth = 0): boolean {
  if (depth > 6 || !obj || typeof obj !== "object") return false;
  if (Array.isArray(obj)) {
    return obj.some((item) => containsForbiddenKey(item, depth + 1));
  }
  for (const [key, val] of Object.entries(obj as Record<string, unknown>)) {
    if (FORBIDDEN_DRAFT_KEYS.has(key.toLowerCase())) {
      return true;
    }
    if (containsForbiddenKey(val, depth + 1)) {
      return true;
    }
  }
  return false;
}

const indianPincodeSchema = z
  .string()
  .trim()
  .regex(/^[1-9][0-9]{5}$/, "Please enter a valid 6-digit Indian PIN code.");

const gstinOptionalSchema = z
  .string()
  .trim()
  .transform((v) => v.toUpperCase())
  .refine(
    (v) => v === "" || /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(v),
    "Enter a valid 15-character GSTIN or leave blank."
  )
  .optional()
  .transform((v) => (v === "" ? undefined : v));

/**
 * Persistent onboarding draft schema (strictly excludes passwords/OTPs/proofs).
 */
export const onboardingDraftUpsertSchema = z.object({
  workflowStyle: z
    .enum(["guided_12_step", "voice_attestation", "role_guided"])
    .default("role_guided"),
  language: z
    .enum(supportedLanguageCodes as unknown as [string, ...string[]])
    .default("en"),
  currentStep: z.number().int().min(1).max(12).default(1),
  payload: z
    .record(z.string(), z.unknown())
    .default({})
    .refine(
      (data) => !containsForbiddenKey(data),
      "Draft payload must not contain passwords, OTP codes, or security tokens."
    ),
});

export type OnboardingDraftUpsertInput = z.infer<typeof onboardingDraftUpsertSchema>;

const consentAndPrivacySchema = z.object({
  publicDirectoryVisible: z.boolean().default(true),
  allowDirectContact: z.boolean().default(true),
  voiceConsentGranted: z.boolean().default(false),
  consentAccepted: z.literal(true, {
    errorMap: () => ({
      message: "Please confirm your onboarding declaration and privacy settings to continue.",
    }),
  }),
});

export const vendorOnboardingSchema = z
  .object({
    role: z.literal("vendor"),
    businessName: z.string().trim().min(2, "Shop or business name must be at least 2 characters.").max(120),
    ownerName: z.string().trim().min(2, "Owner name must be at least 2 characters.").max(100),
    primaryCategory: z.string().trim().min(2, "Please select your primary shop category.").max(80),
    subcategory: z.string().trim().min(2, "Please specify your trade or goods focus.").max(100),
    stallType: z
      .enum(["mobile_cart", "fixed_stall", "home_workshop", "kiosk", "retail_shop", "other"])
      .default("fixed_stall"),
    operatingHours: z.string().trim().min(3, "Enter your daily operating hours.").max(80),
    yearsInBusiness: z.number().int().min(0, "Experience cannot be negative.").max(60, "Maximum 60 years."),
    city: z.string().trim().min(2, "City or town is required.").max(80),
    state: z.string().trim().min(2, "State is required.").max(80),
    district: z.string().trim().min(2, "District is required.").max(80),
    locality: z.string().trim().max(120).optional().default(""),
    pincode: indianPincodeSchema,
    deliveryAvailable: z.boolean().default(false),
    contactPreference: z.enum(["phone", "whatsapp", "in_person", "any"]).default("phone"),
    preferredLanguage: z
      .enum(supportedLanguageCodes as unknown as [string, ...string[]])
      .default("en"),
    businessDescription: z
      .string()
      .trim()
      .min(10, "Describe your shop or services in at least 10 characters.")
      .max(600),
  })
  .merge(consentAndPrivacySchema);

export const contractorOnboardingSchema = z
  .object({
    role: z.literal("contractor"),
    companyName: z.string().trim().min(2, "Company or firm name must be at least 2 characters.").max(140),
    businessType: z
      .enum(["proprietorship", "partnership", "private_limited", "llp", "cooperative"])
      .default("proprietorship"),
    primaryTrades: z
      .array(z.string().trim().min(2).max(60))
      .min(1, "Select or add at least one trade your crew handles.")
      .max(12),
    crewSize: z.number().int().min(1, "Crew size must be at least 1.").max(5000),
    yearsOperating: z.number().int().min(0, "Years operating cannot be negative.").max(80),
    gstin: gstinOptionalSchema,
    operatingCity: z.string().trim().min(2, "Operating city is required.").max(80),
    operatingState: z.string().trim().min(2, "Operating state is required.").max(80),
    district: z.string().trim().min(2, "District is required.").max(80),
    pincode: indianPincodeSchema,
    preferredLanguage: z
      .enum(supportedLanguageCodes as unknown as [string, ...string[]])
      .default("en"),
  })
  .merge(consentAndPrivacySchema);

export const customerOnboardingSchema = z
  .object({
    role: z.literal("customer"),
    displayName: z.string().trim().min(2, "Name must be at least 2 characters.").max(100),
    city: z.string().trim().min(2, "City or town is required.").max(80),
    state: z.string().trim().min(2, "State is required.").max(80),
    district: z.string().trim().max(80).optional().default(""),
    locality: z.string().trim().max(120).optional().default(""),
    pincode: indianPincodeSchema,
    preferredLanguage: z
      .enum(supportedLanguageCodes as unknown as [string, ...string[]])
      .default("en"),
    serviceInterests: z.array(z.string().trim().min(2).max(60)).max(10).default([]),
    contactPreference: z.enum(["phone", "whatsapp", "in_app"]).default("phone"),
  })
  .merge(consentAndPrivacySchema);

export const institutionOnboardingSchema = z
  .object({
    role: z.literal("institution"),
    institutionName: z
      .string()
      .trim()
      .min(3, "Institution name must be at least 3 characters.")
      .max(160),
    institutionType: z
      .enum(["vocational_iti", "state_mission", "polytechnic", "ngo", "guild", "training_center"])
      .default("vocational_iti"),
    accreditationCode: z
      .string()
      .trim()
      .min(3, "Provide your registration, NCVT, NSDC, or society code.")
      .max(60),
    primaryTrades: z
      .array(z.string().trim().min(2).max(60))
      .min(1, "Select at least one trade trained by your institution.")
      .max(15),
    contactEmail: z
      .string()
      .trim()
      .email("Enter a valid institutional contact email.")
      .optional()
      .or(z.literal(""))
      .transform((v) => (v === "" ? undefined : v?.toLowerCase())),
    city: z.string().trim().min(2, "City is required.").max(80),
    state: z.string().trim().min(2, "State is required.").max(80),
    district: z.string().trim().min(2, "District is required.").max(80),
    pincode: indianPincodeSchema,
    preferredLanguage: z
      .enum(supportedLanguageCodes as unknown as [string, ...string[]])
      .default("en"),
  })
  .merge(consentAndPrivacySchema);

export const roleOnboardingCompleteSchema = z.discriminatedUnion("role", [
  vendorOnboardingSchema,
  contractorOnboardingSchema,
  customerOnboardingSchema,
  institutionOnboardingSchema,
]);

export type VendorOnboardingInput = z.infer<typeof vendorOnboardingSchema>;
export type ContractorOnboardingInput = z.infer<typeof contractorOnboardingSchema>;
export type CustomerOnboardingInput = z.infer<typeof customerOnboardingSchema>;
export type InstitutionOnboardingInput = z.infer<typeof institutionOnboardingSchema>;
export type RoleOnboardingCompleteInput = z.infer<typeof roleOnboardingCompleteSchema>;
