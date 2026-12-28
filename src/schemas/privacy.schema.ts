import { z } from "zod";

export const consentPurposeSchema = z.enum([
  "terms_and_privacy_core",
  "public_directory_listing",
  "voice_ai_processing",
  "browser_geolocation_discovery",
  "optional_email_notifications",
]);

export const consentDecisionSchema = z.object({
  consentType: consentPurposeSchema,
  action: z.enum(["granted", "withdrawn"]),
  sourceSurface: z
    .enum(["registration", "onboarding", "privacy_center", "dashboard", "api"])
    .default("privacy_center"),
  note: z.string().trim().max(300).optional(),
});

export const privacyExportQuerySchema = z.object({
  format: z.enum(["json"]).default("json"),
});

export const selfServiceDeletionSchema = z.object({
  reauthProof: z.string().min(10, "Confirm your current password before deleting your account."),
  confirmationPhrase: z
    .string()
    .trim()
    .refine((val) => val.toUpperCase() === "DELETE MY ACCOUNT", {
      message: 'Type "DELETE MY ACCOUNT" exactly to confirm permanent account closure.',
    }),
  reason: z.string().trim().max(500).optional(),
});

export type ConsentDecisionInput = z.infer<typeof consentDecisionSchema>;
export type SelfServiceDeletionInput = z.infer<typeof selfServiceDeletionSchema>;
