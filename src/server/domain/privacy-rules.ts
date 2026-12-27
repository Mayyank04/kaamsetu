/**
 * KAAMSETU — Pure Privacy Engineering, Consent, Retention & Public Profile Sanitization Rules
 *
 * 100% deterministic, zero I/O, testable without a database.
 */

import * as crypto from "crypto";
import type { WorkerDashboardData } from "@/types/dashboard";

export const PRIVACY_POLICY_VERSION = "2026.12-phase19";

export type ConsentPurposeCode =
  | "terms_and_privacy_core"
  | "public_directory_listing"
  | "voice_ai_processing"
  | "browser_geolocation_discovery"
  | "optional_email_notifications";

export interface ConsentPurposeDefinition {
  code: ConsentPurposeCode;
  title: string;
  description: string;
  requiredForAccount: boolean;
  defaultGranted: boolean;
  withdrawalConsequence: string;
  applicableRoles: Array<"worker" | "vendor" | "customer" | "contractor" | "institution" | "admin">;
}

export const PRIVACY_CONSENT_PURPOSES: readonly ConsentPurposeDefinition[] = [
  {
    code: "terms_and_privacy_core",
    title: "Account Operation, Terms of Service & Privacy Policy",
    description:
      "Required to authenticate your mobile account, protect sessions, and enforce platform safety.",
    requiredForAccount: true,
    defaultGranted: true,
    withdrawalConsequence:
      "Core account processing cannot be disabled while an account remains active. To stop all core processing, use Self-Service Account Deletion below.",
    applicableRoles: ["worker", "vendor", "customer", "contractor", "institution", "admin"],
  },
  {
    code: "public_directory_listing",
    title: "Public Skill & Business Directory Discovery",
    description:
      "Makes your published trade headline, city, state, skills, and QR verification card discoverable on Find Professionals and public profile pages.",
    requiredForAccount: false,
    defaultGranted: false,
    withdrawalConsequence:
      "Immediately switches your worker or vendor profile to private draft mode and removes it from public search and QR lookup.",
    applicableRoles: ["worker", "vendor"],
  },
  {
    code: "voice_ai_processing",
    title: "Voice & AI-Assisted Profile Extraction",
    description:
      "Allows your spoken or typed work summary to be analyzed by the configured AI extraction service to draft skill fields for your explicit review.",
    requiredForAccount: false,
    defaultGranted: false,
    withdrawalConsequence:
      "Disables AI-assisted skill extraction. Manual form entry remains 100% available without AI processing.",
    applicableRoles: ["worker", "vendor"],
  },
  {
    code: "browser_geolocation_discovery",
    title: "Browser Location Check for Pilot Zone Filtering",
    description:
      "Checks browser GPS coordinates strictly inside your browser to suggest Guwahati or Shillong pilot filters. Coordinates are never transmitted or stored on KAAMSETU servers.",
    requiredForAccount: false,
    defaultGranted: false,
    withdrawalConsequence:
      "You can continue selecting Guwahati, Shillong, or All India manually without granting browser location permission.",
    applicableRoles: ["worker", "vendor", "customer", "contractor", "institution", "admin"],
  },
  {
    code: "optional_email_notifications",
    title: "Optional Email Recovery & Operational Notices",
    description:
      "Uses your optional email address (if supplied) for recovery or non-marketing operational notifications.",
    requiredForAccount: false,
    defaultGranted: false,
    withdrawalConsequence:
      "Stops optional email notices. Mobile authentication and in-app notifications continue working normally.",
    applicableRoles: ["worker", "vendor", "customer", "contractor", "institution", "admin"],
  },
] as const;

export interface PersonalDataInventoryItem {
  feature: string;
  dataElements: string[];
  purpose: string;
  storageLocation: string;
  thirdPartySharing: string;
  publicVisibility: "never_public" | "only_if_published_and_consented" | "counterparty_after_acceptance";
  retentionPeriod: string;
}

export const PERSONAL_DATA_INVENTORY: readonly PersonalDataInventoryItem[] = [
  {
    feature: "Phone-First Account & Authentication",
    dataElements: [
      "Full legal name",
      "Normalized E.164 mobile number",
      "Optional email address (unverified unless confirmed)",
      "Salted password hash",
      "Encrypted TOTP MFA secret & hashed recovery codes (when enabled)",
      "Active session metadata (masked IP, device label)",
    ],
    purpose: "Account creation, one-account-per-phone integrity, login, MFA, and session security.",
    storageLocation: "PostgreSQL (Supabase) with Row-Level Security; HttpOnly signed session cookie.",
    thirdPartySharing:
      "Configured SMS gateway (Twilio) strictly for live OTP delivery when enabled; zero ad or data-broker sharing.",
    publicVisibility: "never_public",
    retentionPeriod:
      "Active account lifetime; OTP challenges expire in 10 minutes (purged within 24 hours); revoked session logs retained 30 days.",
  },
  {
    feature: "Worker Digital Skill Profile & Portfolio",
    dataElements: [
      "Display name, trade headline, bio, skills, languages, daily wage range",
      "City, state, service radius (exact PIN code omitted from public SSR profiles)",
      "Profile photo and completed work portfolio photos",
      "Registry ID & cryptographic credential signature metadata",
    ],
    purpose: "Worker-controlled skill recognition, public discovery (opt-in), and QR verification.",
    storageLocation: "PostgreSQL (`worker_profiles`, `worker_skills`, `portfolio`) & Supabase Storage (`avatars`, `portfolio-images`).",
    thirdPartySharing: "None unless explicitly published by the worker into the public directory.",
    publicVisibility: "only_if_published_and_consented",
    retentionPeriod: "Retained while active; immediately hidden on unpublish or scrubbed on self-service account deletion.",
  },
  {
    feature: "Voice Onboarding & Multilingual Translator",
    dataElements: [
      "Spoken transcript or typed work description",
      "Source/target language selections",
      "Optional device-local translation history (skipped in Private Mode)",
    ],
    purpose: "Drafting structured skills for user confirmation and bridging vernacular communication.",
    storageLocation: "In-memory server request; optional localStorage (`kaamsetu_translation_history`) only when Private Mode is off.",
    thirdPartySharing:
      "Google Gemini API when configured and user submits text/extraction; private mode bypasses server translation cache and local history.",
    publicVisibility: "never_public",
    retentionPeriod:
      "Raw audio is not permanently stored; server translation cache expires automatically; local history clearable anytime.",
  },
  {
    feature: "Professional Discovery & Geolocation Filter",
    dataElements: [
      "Search query, trade category, city filter",
      "Optional browser GPS coordinates (evaluated locally in-browser only)",
      "Optional localStorage recent searches (`kaamsetu_recent_searches`)",
    ],
    purpose: "Matching customers with published tradespeople in Guwahati, Shillong, or All India.",
    storageLocation: "Browser URL query params and localStorage only (coordinates never sent to KAAMSETU servers).",
    thirdPartySharing: "None. No third-party geocoding API receives user GPS coordinates.",
    publicVisibility: "never_public",
    retentionPeriod: "Transient in browser; recent searches clearable immediately via Privacy Center or Explore.",
  },
  {
    feature: "Customer Bookings, Reviews & Disputes",
    dataElements: [
      "Service description, preferred date/time slot, estimated direct wage",
      "Job site city, PIN code, and street address",
      "Counterparty phone disclosure strictly after worker accepts booking",
      "Completed-booking reviews and dispute logs",
    ],
    purpose: "Facilitating bilateral work requests, completion verification, and dispute support at ₹0.00 commission.",
    storageLocation: "PostgreSQL (`bookings`, `reviews`, `booking_disputes`, `user_notifications`) with participant-only RLS.",
    thirdPartySharing: "Shared strictly between the customer and assigned worker (and MFA-verified admin on dispute).",
    publicVisibility: "counterparty_after_acceptance",
    retentionPeriod: "Operational records retained 3 years for dispute resolution; anonymized booking metrics thereafter.",
  },
  {
    feature: "Contractor Organizations & Commercial Billing",
    dataElements: [
      "Organization legal name, GSTIN (optional), team memberships, crew invitations",
      "Subscription tier, payment order IDs, gateway payment/refund references, GST tax invoices",
    ],
    purpose: "Team workforce coordination, subscription entitlements, and Indian GST invoice compliance.",
    storageLocation: "PostgreSQL (`contractor_organizations`, `billing_orders`, `billing_invoices`, `billing_webhooks`).",
    thirdPartySharing: "Configured payment gateway (Razorpay) solely when live commercial billing is explicitly enabled.",
    publicVisibility: "never_public",
    retentionPeriod: "8 financial years for GST and statutory accounting/audit compliance (in minimized/anonymized form after account deletion).",
  },
  {
    feature: "Training Institutions & Verified Credentials",
    dataElements: [
      "Institution name, authorized verifier memberships, trainee cohorts",
      "Assessment evidence metadata, issuance/revocation records, cryptographic signatures",
    ],
    purpose: "Auditable institutional skill attestation with worker consent and dual approval where required.",
    storageLocation: "PostgreSQL (`institutions`, `institutional_cohorts`, `credential_registry`, `worker_consent_audit_events`).",
    thirdPartySharing: "Public QR verification reveals only credential validity status, Registry ID, trade, and issuer name.",
    publicVisibility: "only_if_published_and_consented",
    retentionPeriod: "Revocation and credential integrity logs retained for the life of the credential + 5 years for anti-forgery verification.",
  },
  {
    feature: "Local Vendor Business Profiles & Enquiries",
    dataElements: [
      "Business name, category, operating hours, storefront photos, product/service catalog",
      "Optional public business phone and storefront address (explicit opt-in toggle)",
      "Customer enquiry messages",
    ],
    purpose: "Enabling neighborhood shops and artisans to publish offerings with explicit contact visibility controls.",
    storageLocation: "PostgreSQL (`vendor_profiles`, `vendor_enquiries`, `vendor_media_assets`) with owner-only RLS.",
    thirdPartySharing: "Only published storefront fields (and opted-in public phone/address) appear on `/vendor/[slug]`.",
    publicVisibility: "only_if_published_and_consented",
    retentionPeriod: "Active account lifetime; unpublished immediately on consent withdrawal or deleted on account erasure.",
  },
  {
    feature: "Consent, Security & Operational Audit Logs",
    dataElements: [
      "Consent grant/withdrawal records (`user_consents`, `worker_consent_audit_events`)",
      "Admin governance hash-chained audit logs (`admin_governance_audit_logs`)",
      "Abuse reports & security incidents",
    ],
    purpose: "Demonstrating lawful consent, preventing abuse, and preserving tamper-evident accountability.",
    storageLocation: "PostgreSQL append-only tables protected by mutation-blocking triggers and admin/owner RLS.",
    thirdPartySharing: "None, except lawful regulatory/judicial disclosure if legally mandated.",
    publicVisibility: "never_public",
    retentionPeriod: "5 years append-only audit trail (masked/redacted PII in administrative exports).",
  },
] as const;

export interface ClientStorageInventoryItem {
  name: string;
  mechanism: "cookie" | "localStorage" | "sessionStorage";
  category: "strictly_necessary" | "functional_preference" | "optional_history";
  purpose: string;
  attributes: string;
  clearableByUser: boolean;
}

export const CLIENT_STORAGE_INVENTORY: readonly ClientStorageInventoryItem[] = [
  {
    name: "kaamsetu_session",
    mechanism: "cookie",
    category: "strictly_necessary",
    purpose: "Signed authenticated session token.",
    attributes: "HttpOnly; SameSite=Lax; Path=/; Secure (production HTTPS); 7-day max-age",
    clearableByUser: true,
  },
  {
    name: "kaamsetu_user_locale",
    mechanism: "cookie",
    category: "functional_preference",
    purpose: "Remembers selected vernacular UI language for SSR and client rendering.",
    attributes: "SameSite=Lax; Path=/; Secure (on HTTPS); 1-year max-age",
    clearableByUser: true,
  },
  {
    name: "kaamsetu-theme",
    mechanism: "localStorage",
    category: "functional_preference",
    purpose: "Remembers Light / Dark / System appearance preference without hydration flicker.",
    attributes: "Client-only preference string",
    clearableByUser: true,
  },
  {
    name: "kaamsetu_user_locale",
    mechanism: "localStorage",
    category: "functional_preference",
    purpose: "Mirrors selected interface language across 39 Indian languages.",
    attributes: "Client-only preference string",
    clearableByUser: true,
  },
  {
    name: "kaamsetu_text_size",
    mechanism: "localStorage",
    category: "functional_preference",
    purpose: "Remembers accessibility Large Text (A+) toggle state.",
    attributes: "Client-only ('normal' | 'large')",
    clearableByUser: true,
  },
  {
    name: "kaamsetu_recent_searches",
    mechanism: "localStorage",
    category: "optional_history",
    purpose: "Stores up to recent local trade searches on this device for convenience.",
    attributes: "Client-only JSON array; never sent to ad trackers",
    clearableByUser: true,
  },
  {
    name: "kaamsetu_translation_history",
    mechanism: "localStorage",
    category: "optional_history",
    purpose: "Stores recent non-private translations locally (disabled automatically when Private Mode is on).",
    attributes: "Client-only JSON array; skipped in Private Mode",
    clearableByUser: true,
  },
  {
    name: "kaamsetu_onboarding_draft / kaamsetu_guided_onboarding_draft / kaamsetu_role_onboarding_draft_* / kaamsetu_vendor_draft_v1",
    mechanism: "localStorage",
    category: "functional_preference",
    purpose: "Prevents losing partially filled onboarding forms on unstable mobile connections; cleared automatically on submission.",
    attributes: "Client-only JSON draft; never stores passwords or OTP codes",
    clearableByUser: true,
  },
  {
    name: "kaamsetu_reg_draft_v1 / kaamsetu_otp_flow_*",
    mechanism: "sessionStorage",
    category: "strictly_necessary",
    purpose: "Preserves non-sensitive signup progress and OTP resend timer during the active browser tab only.",
    attributes: "Cleared when browser tab closes; never stores passwords or raw OTP codes",
    clearableByUser: true,
  },
] as const;

export const OPTIONAL_BROWSER_STORAGE_KEYS = [
  "kaamsetu_recent_searches",
  "kaamsetu_translation_history",
  "kaamsetu_onboarding_draft",
  "kaamsetu_guided_onboarding_draft",
  "kaamsetu_vendor_draft_v1",
] as const;

/**
 * Strictly sanitizes a WorkerDashboardData payload before crossing the
 * server -> client RSC boundary on public profile pages (/profile/[slug], /worker/[slug]).
 *
 * Prevents leaking:
 *  - Private bookings (including customer names, customer phone numbers, and street addresses)
 *  - Internal auth userId
 *  - Exact residential PIN code (city + state + radius remain visible)
 *  - Private dashboard analytics and completion checklists
 */
export function sanitizePublicWorkerProfileData(
  data: WorkerDashboardData
): WorkerDashboardData {
  return {
    profile: {
      ...data.profile,
      userId: "",
      pincode: "",
      // Never represent unbacked legacy Aadhaar/DigiLocker flags as verified
      aadhaarVerified: false,
      digiLockerLinked: false,
    },
    skills: data.skills.map((s) => ({ ...s })),
    portfolio: data.portfolio.map((p) => ({ ...p })),
    // CRITICAL PRIVACY INVARIANT: Public profile HTML MUST NEVER contain bookings
    bookings: [],
    workRecords: data.workRecords.map((w) => ({
      ...w,
      // Keep client/project context without exposing private personal contact data
      contractorOrClient: w.contractorOrClient,
    })),
    reviews: data.reviews.map((r) => ({ ...r })),
    analytics: {
      profileViewsThisWeek: 0,
      totalProfileViews: 0,
      cardScans: 0,
      inquiriesCount: 0,
      completionPercentage: 0,
      completionTasks: [],
    },
    credential: data.credential
      ? {
          ...data.credential,
        }
      : undefined,
  };
}

export const ACCOUNT_DELETION_CONFIRMATION_PHRASE = "DELETE MY ACCOUNT";

export function validateDeletionConfirmationPhrase(phrase: string): boolean {
  return phrase.trim().toUpperCase() === ACCOUNT_DELETION_CONFIRMATION_PHRASE;
}

export function buildAnonymizedDeletedPhone(userId: string): string {
  const hash = crypto.createHash("sha256").update(`deleted:${userId}`).digest("hex").slice(0, 12);
  return `deleted:${hash}`;
}

export function computeExportSha256(payload: unknown): string {
  const canonical = JSON.stringify(payload);
  return crypto.createHash("sha256").update(canonical).digest("hex");
}

export function maskPhoneForPrivacySummary(phone?: string | null): string | null {
  if (!phone) return null;
  const trimmed = phone.trim();
  if (trimmed.length <= 4) return "••••";
  return `${trimmed.slice(0, 3)}••••••${trimmed.slice(-2)}`;
}
