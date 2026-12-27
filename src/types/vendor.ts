/**
 * KAAMSETU — Dedicated Vendor & Local Small Business Types
 * Authoritative contracts for independent merchants, shopkeepers,
 * craft workshops, and local service businesses backed by public.vendors.
 */

export interface VendorProductItem {
  id: string;
  name: string;
  description?: string;
  price: number;
  unit: string; // e.g. "kg", "meter", "pair", "piece", "cup", "plate", "visit"
  inStock: boolean;
  category?: string;
  imageUrl?: string;
}

export interface VendorServiceItem {
  id: string;
  name: string;
  description?: string;
  price: number;
  priceType: "fixed" | "starting_from" | "per_hour" | "per_day" | "per_unit";
  durationEstimate?: string; // e.g. "2 hours", "1-2 days"
  category?: string;
}

export type VendorStallType =
  | "mobile_cart"
  | "fixed_stall"
  | "home_workshop"
  | "street_kiosk"
  | "kiosk"
  | "retail_shop"
  | "other";

export type VendorAvailabilityStatus =
  | "open_today"
  | "closed_today"
  | "by_appointment"
  | "temporarily_paused";

export type VendorVerificationStatus =
  | "self_declared"
  | "phone_verified_business"
  | "community_attested"
  | "physically_inspected"
  | "institution_verified";

export interface VendorNotificationPreferences {
  newEnquiries: boolean;
  bookingUpdates: boolean;
  verificationUpdates: boolean;
  dailySummary: boolean;
  preferredChannel: "in_app" | "phone" | "whatsapp";
}

export interface VendorMediaAsset {
  id: string;
  vendorId: string;
  userId: string;
  kind: "storefront" | "workshop" | "catalog" | "logo";
  storageBucket: string;
  storagePath: string;
  publicUrl: string;
  mimeType: "image/jpeg" | "image/png" | "image/webp";
  byteSize: number;
  sha256Digest: string;
  caption?: string | null;
  createdAt: string;
}

export type VendorEnquiryType =
  | "service_booking"
  | "quote_request"
  | "availability_check"
  | "callback_request";

export type VendorEnquiryStatus =
  | "new"
  | "accepted"
  | "scheduled"
  | "completed"
  | "declined"
  | "cancelled";

export interface VendorEnquiry {
  id: string;
  enquiryReference: string;
  vendorId: string;
  vendorBusinessName?: string;
  customerUserId: string;
  customerName: string;
  customerPhone?: string | null;
  enquiryType: VendorEnquiryType;
  serviceOrItemName: string;
  message: string;
  requestedDate?: string | null;
  locationAddress?: string | null;
  locationCity: string;
  locationPincode: string;
  estimatedAmount?: number | null;
  platformCommissionAmount: number;
  status: VendorEnquiryStatus;
  vendorResponseNote?: string | null;
  idempotencyKey?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface VendorProfile {
  id: string;
  userId: string;
  slug: string;
  businessName: string;
  displayName: string;
  ownerName: string;
  primaryCategory: string;
  secondaryCategories: string[];
  subcategory: string;
  businessDescription: string;
  preferredLanguage: string;
  supportedCustomerLanguages: string[];
  businessPhone: string;
  contactPreference: "phone" | "whatsapp" | "in_person" | "message";
  email?: string | null;
  businessAddress: string;
  state: string;
  district: string;
  city: string;
  locality: string;
  pincode: string;
  coordinates?: { lat: number; lng: number };
  stallType: VendorStallType;
  operatingHours: string;
  serviceRadiusKm: number;
  serviceAreas: string[];
  deliveryAvailable: boolean;
  allowDirectContact: boolean;
  showPhonePublicly: boolean;
  showAddressPublicly: boolean;
  notificationPreferences: VendorNotificationPreferences;
  productCatalog: VendorProductItem[];
  servicesCatalog: VendorServiceItem[];
  businessImages: string[];
  mediaAssets?: VendorMediaAsset[];
  isDraft?: boolean;
  draftStep?: number;
  priceModel: "fixed" | "hourly" | "daily" | "unit" | "custom";
  priceRangeMin?: number | null;
  priceRangeMax?: number | null;
  availability: VendorAvailabilityStatus;
  yearsInBusiness: number;
  categoryAttributes: Record<string, unknown>;
  licenseNumber?: string | null;
  verificationStatus: VendorVerificationStatus;
  platformCommissionAmount: number;
  profileCompletion: number;
  isPublished: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface VendorActivityMetrics {
  totalEnquiries: number;
  newEnquiries: number;
  activeEnquiries: number;
  completedEnquiries: number;
  declinedOrCancelledEnquiries: number;
  servicesCount: number;
  productsCount: number;
  mediaCount: number;
  profileCompletion: number;
  platformCommissionAmount: 0;
}

export interface VendorVerificationSummary {
  status: VendorVerificationStatus;
  label: string;
  badgeVariant: "verified" | "info" | "provisional" | "outline";
  description: string;
  isGovernanceVerified: boolean;
}

export interface VendorDashboardData {
  vendor: VendorProfile | null;
  enquiries: VendorEnquiry[];
  mediaAssets: VendorMediaAsset[];
  metrics: VendorActivityMetrics;
  verificationSummary: VendorVerificationSummary;
  accountInfo: {
    userId: string;
    fullName: string;
    phone: string | null;
    email: string | null;
    isPhoneVerified: boolean;
    phoneVerificationStatus: string;
  };
}

export interface PublicVendorProfileView {
  id: string;
  slug: string;
  businessName: string;
  displayName: string;
  ownerName: string;
  primaryCategory: string;
  subcategory: string;
  businessDescription: string;
  preferredLanguage: string;
  supportedCustomerLanguages: string[];
  contactPreference: VendorProfile["contactPreference"];
  publicPhone: string | null;
  publicAddress: string | null;
  state: string;
  district: string;
  city: string;
  locality: string;
  pincode: string;
  stallType: VendorStallType;
  operatingHours: string;
  serviceRadiusKm: number;
  serviceAreas: string[];
  deliveryAvailable: boolean;
  allowDirectContact: boolean;
  availability: VendorAvailabilityStatus;
  yearsInBusiness: number;
  productCatalog: VendorProductItem[];
  servicesCatalog: VendorServiceItem[];
  mediaAssets: Array<{
    id: string;
    kind: VendorMediaAsset["kind"];
    publicUrl: string;
    caption?: string | null;
  }>;
  verificationStatus: VendorVerificationStatus;
  verificationLabel: string;
  platformCommissionAmount: 0;
  updatedAt: string;
}
