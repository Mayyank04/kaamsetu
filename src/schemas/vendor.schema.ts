import { z } from "zod";

export const vendorProfileUpsertSchema = z.object({
  businessName: z.string().trim().min(2, "Business name is required").max(160),
  displayName: z.string().trim().max(160).optional(),
  ownerName: z.string().trim().max(120).optional(),
  primaryCategory: z.string().trim().max(80).optional(),
  secondaryCategories: z.array(z.string().trim().max(80)).max(10).optional(),
  subcategory: z.string().trim().max(100).optional(),
  businessDescription: z.string().trim().max(2000).optional(),
  preferredLanguage: z.string().trim().max(24).optional().default("en"),
  businessPhone: z.string().trim().max(32).optional(),
  contactPreference: z.enum(["phone", "whatsapp", "in_person", "message"]).optional().default("phone"),
  businessAddress: z.string().trim().max(300).optional(),
  state: z.string().trim().max(80).optional(),
  district: z.string().trim().max(80).optional(),
  city: z.string().trim().max(80).optional(),
  locality: z.string().trim().max(120).optional(),
  pincode: z.string().trim().max(12).optional(),
  stallType: z.string().trim().max(60).optional().default("fixed_stall"),
  operatingHours: z.string().trim().max(120).optional(),
  deliveryAvailable: z.boolean().optional().default(false),
  productCatalog: z.array(z.unknown()).max(100).optional().default([]),
  servicesCatalog: z.array(z.unknown()).max(100).optional().default([]),
  businessImages: z.array(z.string().max(1000)).max(20).optional().default([]),
  categoryAttributes: z.record(z.unknown()).optional().default({}),
  isDraft: z.boolean().optional().default(false),
});

export type VendorProfileUpsertInput = z.infer<typeof vendorProfileUpsertSchema>;
