import { z } from "zod";

export const geoValidationRequestSchema = z.object({
  city: z.string().trim().max(100).optional().default(""),
  state: z.string().trim().max(100).optional().default(""),
  district: z.string().trim().max(100).optional(),
  pincode: z.string().trim().max(12).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
});

export const gstInvoiceCreateSchema = z.object({
  organizationId: z.string().trim().min(1, "organizationId is required").max(128),
  regionId: z.string().trim().max(128).optional(),
  taxableAmount: z.number().positive("taxableAmount must be positive").max(100_000_000),
  contractorStateCode: z.string().trim().min(2).max(4),
  platformStateCode: z.string().trim().min(2).max(4).optional(),
});

export const institutionSignatoryCreateSchema = z.object({
  institutionId: z.string().trim().min(1, "institutionId is required").max(128),
  fullName: z.string().trim().min(2, "fullName is required").max(120),
  designation: z.string().trim().min(2, "designation is required").max(120),
  authorizedUntil: z.string().trim().max(64).optional(),
});

export type GeoValidationRequestInput = z.infer<typeof geoValidationRequestSchema>;
export type GstInvoiceCreateInput = z.infer<typeof gstInvoiceCreateSchema>;
export type InstitutionSignatoryCreateInput = z.infer<typeof institutionSignatoryCreateSchema>;
