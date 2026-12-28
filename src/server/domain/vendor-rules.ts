/**
 * KAAMSETU — Pure Vendor & Small-Business Domain Rules
 *
 * Framework-agnostic, repository-agnostic business invariants:
 * 1. Honest profile completion calculation (no hardcoded fake scores)
 * 2. Honest business verification tier presentation (no unearned "Verified" badges)
 * 3. Enquiry & service-booking state machine with role-bound transitions
 * 4. Privacy-preserving public business view projection
 * 5. Permanent 0.00 platform commission invariant
 */

import type {
  PublicVendorProfileView,
  VendorActivityMetrics,
  VendorEnquiry,
  VendorEnquiryStatus,
  VendorMediaAsset,
  VendorNotificationPreferences,
  VendorProfile,
  VendorVerificationSummary,
} from "@/types/vendor";

export const ZERO_VENDOR_COMMISSION_INR = 0 as const;

export const FORBIDDEN_VENDOR_PRIVILEGED_KEYS = [
  "verificationStatus",
  "verification_status",
  "platformCommissionAmount",
  "platform_commission_amount",
] as const;

export const DEFAULT_VENDOR_NOTIFICATION_PREFERENCES: VendorNotificationPreferences = {
  newEnquiries: true,
  bookingUpdates: true,
  verificationUpdates: true,
  dailySummary: false,
  preferredChannel: "in_app",
};

export function normalizeNotificationPreferences(
  raw?: Partial<VendorNotificationPreferences> | null
): VendorNotificationPreferences {
  const channel =
    raw?.preferredChannel === "phone" || raw?.preferredChannel === "whatsapp"
      ? raw.preferredChannel
      : "in_app";
  return {
    newEnquiries: raw?.newEnquiries !== undefined ? Boolean(raw.newEnquiries) : true,
    bookingUpdates: raw?.bookingUpdates !== undefined ? Boolean(raw.bookingUpdates) : true,
    verificationUpdates:
      raw?.verificationUpdates !== undefined ? Boolean(raw.verificationUpdates) : true,
    dailySummary: raw?.dailySummary !== undefined ? Boolean(raw.dailySummary) : false,
    preferredChannel: channel,
  };
}

export function generateVendorSlug(businessName: string, userId: string): string {
  const base = businessName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 44) || "local-business";
  const suffix = userId.replace(/[^a-zA-Z0-9]/g, "").slice(-6).toLowerCase() || "vendor";
  return `${base}-${suffix}`;
}

export function calculateVendorProfileCompletion(
  vendor: Partial<VendorProfile>,
  mediaCount = 0
): number {
  let score = 0;
  if (vendor.businessName && vendor.businessName.trim().length >= 2) score += 20;
  if (vendor.ownerName && vendor.ownerName.trim().length >= 2) score += 10;
  if (vendor.primaryCategory && vendor.subcategory) score += 15;
  if (vendor.businessDescription && vendor.businessDescription.trim().length >= 20) score += 15;
  if (vendor.city && vendor.state && vendor.pincode && /^[1-9][0-9]{5}$/.test(vendor.pincode)) score += 15;
  if (vendor.operatingHours && vendor.operatingHours.trim().length >= 3) score += 10;
  const offerings = (vendor.servicesCatalog?.length || 0) + (vendor.productCatalog?.length || 0);
  if (offerings > 0) score += 10;
  const totalPhotos = Math.max(mediaCount, vendor.businessImages?.length || 0);
  if (totalPhotos > 0) score += 5;
  return Math.min(100, score);
}

export function resolveVendorVerificationSummary(
  vendor: Pick<VendorProfile, "verificationStatus"> | null,
  phoneVerificationStatus?: string | null
): VendorVerificationSummary {
  const status = vendor?.verificationStatus || "self_declared";

  if (status === "institution_verified") {
    return {
      status,
      label: "Institution Verified Business",
      badgeVariant: "verified",
      description:
        "Reviewed and attested by an accredited partner institution or skill governance authority.",
      isGovernanceVerified: true,
    };
  }
  if (status === "physically_inspected") {
    return {
      status,
      label: "Site Inspected Business",
      badgeVariant: "verified",
      description:
        "Business premises and operating details confirmed during an authorized field inspection.",
      isGovernanceVerified: true,
    };
  }
  if (status === "community_attested") {
    return {
      status,
      label: "Community Attested",
      badgeVariant: "info",
      description:
        "Supported by local guild or neighborhood references. Not a government registration certificate.",
      isGovernanceVerified: false,
    };
  }
  if (status === "phone_verified_business" || phoneVerificationStatus === "sms_verified") {
    return {
      status: status === "phone_verified_business" ? "phone_verified_business" : "self_declared",
      label: "Phone-Checked Business",
      badgeVariant: "info",
      description:
        "Owner phone number passed carrier OTP check. Business registration and premises remain self-declared.",
      isGovernanceVerified: false,
    };
  }
  return {
    status: "self_declared",
    label: "Self-Declared Business",
    badgeVariant: "provisional",
    description:
      phoneVerificationStatus === "sandbox_verified"
        ? "Account completed sandbox test OTP. Business details are self-declared and not independently audited."
        : "Business profile details are self-declared by the owner and not yet independently verified.",
    isGovernanceVerified: false,
  };
}

export interface VendorEnquiryTransitionInput {
  currentStatus: VendorEnquiryStatus;
  action: "accept" | "schedule" | "complete" | "decline" | "cancel";
  actorRole: "vendor" | "customer" | "admin";
  isVendorOwner: boolean;
  isCustomerOwner: boolean;
}

export interface VendorEnquiryTransitionDecision {
  allowed: boolean;
  statusCode: number;
  code?: string;
  reason?: string;
  nextStatus?: VendorEnquiryStatus;
}

const ACTION_TO_STATUS: Record<VendorEnquiryTransitionInput["action"], VendorEnquiryStatus> = {
  accept: "accepted",
  schedule: "scheduled",
  complete: "completed",
  decline: "declined",
  cancel: "cancelled",
};

const VALID_TRANSITIONS: Record<VendorEnquiryStatus, ReadonlySet<VendorEnquiryStatus>> = {
  new: new Set(["accepted", "declined", "cancelled"]),
  accepted: new Set(["scheduled", "completed", "cancelled"]),
  scheduled: new Set(["completed", "cancelled"]),
  completed: new Set(),
  declined: new Set(),
  cancelled: new Set(),
};

export function evaluateVendorEnquiryTransition(
  input: VendorEnquiryTransitionInput
): VendorEnquiryTransitionDecision {
  const nextStatus = ACTION_TO_STATUS[input.action];

  // Role & ownership authorization
  if (input.actorRole === "admin") {
    // Admin permitted within valid state transitions
  } else if (input.actorRole === "vendor") {
    if (!input.isVendorOwner) {
      return {
        allowed: false,
        statusCode: 403,
        code: "CROSS_VENDOR_ACCESS_DENIED",
        reason: "Forbidden: You can only manage enquiries belonging to your own business.",
      };
    }
    if (input.action === "cancel") {
      return {
        allowed: false,
        statusCode: 403,
        code: "VENDOR_USE_DECLINE",
        reason: "Vendors decline enquiries rather than cancelling as a customer.",
      };
    }
  } else {
    if (!input.isCustomerOwner) {
      return {
        allowed: false,
        statusCode: 403,
        code: "FORBIDDEN_CUSTOMER_ENQUIRY",
        reason: "Forbidden: You can only cancel your own submitted enquiries.",
      };
    }
    if (input.action !== "cancel") {
      return {
        allowed: false,
        statusCode: 403,
        code: "CUSTOMER_CANCEL_ONLY",
        reason: "Only the business owner can accept, schedule, complete, or decline an enquiry.",
      };
    }
  }

  // Terminal guard
  if (
    input.currentStatus === "completed" ||
    input.currentStatus === "declined" ||
    input.currentStatus === "cancelled"
  ) {
    return {
      allowed: false,
      statusCode: 409,
      code: "TERMINAL_ENQUIRY_STATE",
      reason: `Enquiry is already ${input.currentStatus} and cannot be modified further.`,
    };
  }

  if (!VALID_TRANSITIONS[input.currentStatus].has(nextStatus)) {
    return {
      allowed: false,
      statusCode: 409,
      code: "INVALID_ENQUIRY_TRANSITION",
      reason: `Cannot move enquiry from '${input.currentStatus}' to '${nextStatus}'.`,
    };
  }

  return {
    allowed: true,
    statusCode: 200,
    nextStatus,
  };
}

export function computeVendorActivityMetrics(
  vendor: VendorProfile | null,
  enquiries: VendorEnquiry[],
  mediaAssets: VendorMediaAsset[]
): VendorActivityMetrics {
  const newEnquiries = enquiries.filter((e) => e.status === "new").length;
  const activeEnquiries = enquiries.filter(
    (e) => e.status === "accepted" || e.status === "scheduled"
  ).length;
  const completedEnquiries = enquiries.filter((e) => e.status === "completed").length;
  const declinedOrCancelledEnquiries = enquiries.filter(
    (e) => e.status === "declined" || e.status === "cancelled"
  ).length;

  return {
    totalEnquiries: enquiries.length,
    newEnquiries,
    activeEnquiries,
    completedEnquiries,
    declinedOrCancelledEnquiries,
    servicesCount: vendor?.servicesCatalog?.length || 0,
    productsCount: vendor?.productCatalog?.length || 0,
    mediaCount: mediaAssets.length,
    profileCompletion: vendor
      ? calculateVendorProfileCompletion(vendor, mediaAssets.length)
      : 0,
    platformCommissionAmount: ZERO_VENDOR_COMMISSION_INR,
  };
}

/**
 * Projects a strictly privacy-filtered public view of a vendor profile.
 * Returns null if the vendor is unpublished or still a draft.
 */
export function buildPublicVendorView(
  vendor: VendorProfile,
  mediaAssets: VendorMediaAsset[],
  phoneVerificationStatus?: string | null
): PublicVendorProfileView | null {
  if (!vendor.isPublished || vendor.isDraft) {
    return null;
  }

  const verification = resolveVendorVerificationSummary(vendor, phoneVerificationStatus);

  return {
    id: vendor.id,
    slug: vendor.slug,
    businessName: vendor.businessName,
    displayName: vendor.displayName || vendor.businessName,
    ownerName: vendor.ownerName,
    primaryCategory: vendor.primaryCategory,
    subcategory: vendor.subcategory,
    businessDescription: vendor.businessDescription,
    preferredLanguage: vendor.preferredLanguage,
    supportedCustomerLanguages: vendor.supportedCustomerLanguages || [vendor.preferredLanguage || "en"],
    contactPreference: vendor.contactPreference,
    publicPhone: vendor.showPhonePublicly && vendor.businessPhone ? vendor.businessPhone : null,
    publicAddress: vendor.showAddressPublicly && vendor.businessAddress ? vendor.businessAddress : null,
    state: vendor.state,
    district: vendor.district,
    city: vendor.city,
    locality: vendor.locality,
    pincode: vendor.pincode,
    stallType: vendor.stallType,
    operatingHours: vendor.operatingHours,
    serviceRadiusKm: vendor.serviceRadiusKm,
    serviceAreas: vendor.serviceAreas || [],
    deliveryAvailable: vendor.deliveryAvailable,
    allowDirectContact: vendor.allowDirectContact,
    availability: vendor.availability,
    yearsInBusiness: vendor.yearsInBusiness,
    productCatalog: vendor.productCatalog || [],
    servicesCatalog: vendor.servicesCatalog || [],
    mediaAssets: mediaAssets.map((m) => ({
      id: m.id,
      kind: m.kind,
      publicUrl: m.publicUrl,
      caption: m.caption ?? null,
    })),
    verificationStatus: vendor.verificationStatus,
    verificationLabel: verification.label,
    platformCommissionAmount: ZERO_VENDOR_COMMISSION_INR,
    updatedAt: vendor.updatedAt,
  };
}
