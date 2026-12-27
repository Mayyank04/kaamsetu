import { z } from "zod";

const INDIAN_PINCODE_REGEX = /^[1-9][0-9]{5}$/;

export const VENDOR_STALL_TYPES = [
  "mobile_cart",
  "fixed_stall",
  "home_workshop",
  "street_kiosk",
  "kiosk",
  "retail_shop",
  "other",
] as const;

export const VENDOR_AVAILABILITY_STATES = [
  "open_today",
  "closed_today",
  "by_appointment",
  "temporarily_paused",
] as const;

export const VENDOR_CONTACT_PREFERENCES = [
  "phone",
  "whatsapp",
  "in_person",
  "message",
] as const;

export const vendorProductItemSchema = z.object({
  id: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1, "Offering name is required").max(120),
  description: z.string().trim().max(400).optional(),
  price: z.number().min(0).max(10_000_000),
  unit: z.string().trim().min(1).max(40).default("unit"),
  inStock: z.boolean().default(true),
  category: z.string().trim().max(80).optional(),
  imageUrl: z.string().trim().max(1000).optional(),
});

export const vendorServiceItemSchema = z.object({
  id: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1, "Service name is required").max(120),
  description: z.string().trim().max(400).optional(),
  price: z.number().min(0).max(10_000_000),
  priceType: z
    .enum(["fixed", "starting_from", "per_hour", "per_day", "per_unit"])
    .default("fixed"),
  durationEstimate: z.string().trim().max(80).optional(),
  category: z.string().trim().max(80).optional(),
});

export const vendorNotificationPreferencesSchema = z.object({
  newEnquiries: z.boolean().default(true),
  bookingUpdates: z.boolean().default(true),
  verificationUpdates: z.boolean().default(true),
  dailySummary: z.boolean().default(false),
  preferredChannel: z.enum(["in_app", "phone", "whatsapp"]).default("in_app"),
});

export const vendorProfileUpsertSchema = z.object({
  businessName: z.string().trim().min(2, "Business name must be at least 2 characters").max(160),
  displayName: z.string().trim().max(160).optional(),
  ownerName: z.string().trim().max(120).optional(),
  primaryCategory: z.string().trim().min(2).max(80).optional().default("home_repair"),
  secondaryCategories: z.array(z.string().trim().max(80)).max(10).optional().default([]),
  subcategory: z.string().trim().min(1).max(100).optional().default("general"),
  businessDescription: z.string().trim().max(2000).optional().default(""),
  preferredLanguage: z.string().trim().max(24).optional().default("en"),
  supportedCustomerLanguages: z.array(z.string().trim().max(24)).max(12).optional(),
  businessPhone: z.string().trim().max(32).optional().default(""),
  email: z
    .string()
    .trim()
    .email("Enter a valid business email address")
    .optional()
    .nullable()
    .or(z.literal("")),
  contactPreference: z.enum(VENDOR_CONTACT_PREFERENCES).optional().default("phone"),
  businessAddress: z.string().trim().max(300).optional().default(""),
  state: z.string().trim().max(80).optional().default("Assam"),
  district: z.string().trim().max(80).optional().default("Kamrup Metropolitan"),
  city: z.string().trim().max(80).optional().default("Guwahati"),
  locality: z.string().trim().max(120).optional().default(""),
  pincode: z
    .string()
    .trim()
    .refine(
      (val) => val === "" || INDIAN_PINCODE_REGEX.test(val),
      "Enter a valid 6-digit Indian PIN code"
    )
    .optional()
    .default("781001"),
  stallType: z.enum(VENDOR_STALL_TYPES).optional().default("fixed_stall"),
  operatingHours: z.string().trim().max(150).optional().default("09:00 AM - 07:00 PM"),
  serviceRadiusKm: z.number().int().min(1).max(100).optional().default(15),
  serviceAreas: z.array(z.string().trim().min(1).max(80)).max(25).optional().default([]),
  deliveryAvailable: z.boolean().optional().default(false),
  availability: z.enum(VENDOR_AVAILABILITY_STATES).optional().default("open_today"),
  yearsInBusiness: z.number().int().min(0).max(80).optional().default(1),
  licenseNumber: z.string().trim().max(80).optional().nullable(),
  allowDirectContact: z.boolean().optional().default(true),
  showPhonePublicly: z.boolean().optional().default(true),
  showAddressPublicly: z.boolean().optional().default(true),
  notificationPreferences: vendorNotificationPreferencesSchema.optional(),
  productCatalog: z.array(vendorProductItemSchema).max(60).optional().default([]),
  servicesCatalog: z.array(vendorServiceItemSchema).max(60).optional().default([]),
  businessImages: z.array(z.string().max(1000)).max(20).optional().default([]),
  categoryAttributes: z.record(z.unknown()).optional().default({}),
  isPublished: z.boolean().optional(),
  isDraft: z.boolean().optional().default(false),
});

export const vendorSettingsPatchSchema = z.object({
  businessName: z.string().trim().min(2).max(160).optional(),
  ownerName: z.string().trim().min(2).max(120).optional(),
  businessDescription: z.string().trim().max(2000).optional(),
  primaryCategory: z.string().trim().min(2).max(80).optional(),
  subcategory: z.string().trim().min(1).max(100).optional(),
  businessPhone: z.string().trim().max(32).optional(),
  email: z
    .string()
    .trim()
    .email("Enter a valid business email address")
    .optional()
    .nullable()
    .or(z.literal("")),
  contactPreference: z.enum(VENDOR_CONTACT_PREFERENCES).optional(),
  businessAddress: z.string().trim().max(300).optional(),
  state: z.string().trim().max(80).optional(),
  district: z.string().trim().max(80).optional(),
  city: z.string().trim().max(80).optional(),
  locality: z.string().trim().max(120).optional(),
  pincode: z
    .string()
    .trim()
    .regex(INDIAN_PINCODE_REGEX, "Enter a valid 6-digit Indian PIN code")
    .optional(),
  stallType: z.enum(VENDOR_STALL_TYPES).optional(),
  operatingHours: z.string().trim().max(150).optional(),
  serviceRadiusKm: z.number().int().min(1).max(100).optional(),
  serviceAreas: z.array(z.string().trim().min(1).max(80)).max(25).optional(),
  deliveryAvailable: z.boolean().optional(),
  availability: z.enum(VENDOR_AVAILABILITY_STATES).optional(),
  yearsInBusiness: z.number().int().min(0).max(80).optional(),
  licenseNumber: z.string().trim().max(80).optional().nullable(),
  preferredLanguage: z.string().trim().max(24).optional(),
  isPublished: z.boolean().optional(),
  allowDirectContact: z.boolean().optional(),
  showPhonePublicly: z.boolean().optional(),
  showAddressPublicly: z.boolean().optional(),
  notificationPreferences: vendorNotificationPreferencesSchema.partial().optional(),
  productCatalog: z.array(vendorProductItemSchema).max(60).optional(),
  servicesCatalog: z.array(vendorServiceItemSchema).max(60).optional(),
});

export const createVendorEnquirySchema = z.object({
  vendorId: z.string().trim().min(1, "Vendor ID is required").max(128),
  enquiryType: z
    .enum(["service_booking", "quote_request", "availability_check", "callback_request"])
    .default("service_booking"),
  serviceOrItemName: z.string().trim().min(2, "Specify the service or offering requested").max(160),
  message: z.string().trim().min(5, "Describe what you need (at least 5 characters)").max(1500),
  requestedDate: z.string().trim().max(40).optional().nullable(),
  locationAddress: z.string().trim().max(300).optional().nullable(),
  locationCity: z.string().trim().min(2, "City is required").max(80),
  locationState: z.string().trim().max(80).optional().default("Assam"),
  locationPincode: z
    .string()
    .trim()
    .regex(INDIAN_PINCODE_REGEX, "Enter a valid 6-digit Indian PIN code"),
  estimatedAmount: z.number().min(0).max(10_000_000).optional().nullable(),
  idempotencyKey: z.string().trim().min(4).max(128).optional().nullable(),
});

export const transitionVendorEnquirySchema = z.object({
  action: z.enum(["accept", "schedule", "complete", "decline", "cancel"]),
  responseNote: z.string().trim().max(1000).optional().nullable(),
});

export type VendorProfileUpsertInput = z.infer<typeof vendorProfileUpsertSchema>;
export type VendorSettingsPatchInput = z.infer<typeof vendorSettingsPatchSchema>;
export type CreateVendorEnquiryInput = z.infer<typeof createVendorEnquirySchema>;
export type TransitionVendorEnquiryInput = z.infer<typeof transitionVendorEnquirySchema>;
