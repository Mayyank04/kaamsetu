/**
 * KAAMSETU — Server-Only Privacy, Consent Withdrawal, Personal Data Export & Erasure Service
 *
 * Supports all personas (worker, vendor, customer, contractor, institution, admin)
 * across Supabase PostgreSQL and isolated local/demo persistence.
 */

import * as crypto from "crypto";
import { assertServerOnly } from "@/server/guard/server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { isConfigured, isIsolatedDemoEnvironment } from "@/lib/env";
import {
  isDemoPersistenceAllowed,
  isNetworkOrConnectivityError,
  localDemoStore,
} from "@/lib/demo/local-demo-store";
import { hashRateLimitKey } from "@/lib/security/rate-limiter";
import { revokeAllUserSessions } from "@/server/auth/session-store";
import type { AuthenticatedUser } from "@/lib/auth/server";
import type {
  ConsentDecisionInput,
  SelfServiceDeletionInput,
} from "@/schemas/privacy.schema";
import {
  PRIVACY_POLICY_VERSION,
  PRIVACY_CONSENT_PURPOSES,
  PERSONAL_DATA_INVENTORY,
  CLIENT_STORAGE_INVENTORY,
  ConsentPurposeCode,
  buildAnonymizedDeletedPhone,
  computeExportSha256,
  maskPhoneForPrivacySummary,
} from "@/server/domain/privacy-rules";
import { AppError, ValidationError } from "@/lib/errors/app-error";

assertServerOnly("src/server/services/privacy.service");

function hasLiveSupabase(): boolean {
  return (
    isConfigured.supabase &&
    Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL) &&
    !process.env.NEXT_PUBLIC_SUPABASE_URL?.includes("placeholder") &&
    Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY)
  );
}

function isStrictLiveProduction(): boolean {
  return process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();
}

export interface ConsentStatusView {
  code: ConsentPurposeCode;
  title: string;
  description: string;
  requiredForAccount: boolean;
  granted: boolean;
  lastUpdatedAt: string | null;
  policyVersion: string;
  withdrawalConsequence: string;
  applicableToUser: boolean;
}

export interface ConsentAuditEntry {
  id: string;
  consentType: string;
  action: "granted" | "withdrawn";
  granted: boolean;
  policyVersion: string;
  sourceSurface: string;
  timestamp: string;
}

export interface PrivacyRequestEntry {
  id: string;
  requestType: "data_export" | "account_deletion" | "consent_withdrawal";
  status: "requested" | "processing" | "completed" | "rejected";
  exportFormat: string | null;
  exportSha256: string | null;
  retentionBasis: string | null;
  requestedAt: string;
  completedAt: string | null;
}

export interface PrivacyOverviewResponse {
  policyVersion: string;
  accountSummary: {
    userId: string;
    fullName: string;
    role: AuthenticatedUser["role"];
    phoneMasked: string | null;
    phoneVerificationStatus: string;
    email: string | null;
    emailVerified: boolean;
    hasPublishedWorkerProfile: boolean;
    hasPublishedVendorProfile: boolean;
    activeSessionCount: number;
  };
  consents: ConsentStatusView[];
  consentHistory: ConsentAuditEntry[];
  recentRequests: PrivacyRequestEntry[];
  dataInventory: typeof PERSONAL_DATA_INVENTORY;
  clientStorageInventory: typeof CLIENT_STORAGE_INVENTORY;
  complianceNotice: string;
}

async function resolvePublishedProfileFlags(userId: string): Promise<{
  workerPublished: boolean;
  vendorPublished: boolean;
  workerProfileId: string | null;
  vendorProfileId: string | null;
}> {
  if (hasLiveSupabase()) {
    try {
      const admin = createAdminClient();
      const [wpRes, vpRes] = await Promise.all([
        admin
          .from("worker_profiles")
          .select("id, is_published")
          .eq("user_id", userId)
          .maybeSingle(),
        admin
          .from("vendors")
          .select("id, is_published")
          .eq("user_id", userId)
          .maybeSingle(),
      ]);
      if (!wpRes.error || !vpRes.error) {
        return {
          workerPublished: Boolean(wpRes.data?.is_published),
          vendorPublished: Boolean(vpRes.data?.is_published),
          workerProfileId: wpRes.data?.id ?? null,
          vendorProfileId: vpRes.data?.id ?? null,
        };
      }
    } catch {
      // fall through in demo/local only
    }
  }

  if (isDemoPersistenceAllowed()) {
    const wp = localDemoStore.findWorkerProfileByUserId(userId);
    const vp = localDemoStore.findVendorProfileByUserId(userId);
    return {
      workerPublished: Boolean(wp?.is_published),
      vendorPublished: Boolean(vp?.isPublished),
      workerProfileId: wp?.id ?? null,
      vendorProfileId: vp?.id ?? null,
    };
  }

  return {
    workerPublished: false,
    vendorPublished: false,
    workerProfileId: null,
    vendorProfileId: null,
  };
}

async function setPublicDirectoryVisibilityForUser(
  userId: string,
  publish: boolean
): Promise<{ workerUpdated: boolean; vendorUpdated: boolean }> {
  const nowIso = new Date().toISOString();
  let workerUpdated = false;
  let vendorUpdated = false;

  if (hasLiveSupabase()) {
    try {
      const admin = createAdminClient();
      const { data: wpData, error: wpErr } = await admin
        .from("worker_profiles")
        .update({ is_published: publish, updated_at: nowIso })
        .eq("user_id", userId)
        .select("id");
      if (!wpErr && Array.isArray(wpData) && wpData.length > 0) {
        workerUpdated = true;
      }

      const { data: vpData, error: vpErr } = await admin
        .from("vendors")
        .update({ is_published: publish, updated_at: nowIso })
        .eq("user_id", userId)
        .select("id");
      if (!vpErr && Array.isArray(vpData) && vpData.length > 0) {
        vendorUpdated = true;
      }

      if (workerUpdated || vendorUpdated) {
        return { workerUpdated, vendorUpdated };
      }
    } catch (err) {
      if (isStrictLiveProduction() || !isNetworkOrConnectivityError(err)) {
        throw new AppError("Failed to update directory visibility for consent decision.", 500, "CONSENT_SYNC_FAILED");
      }
    }
  }

  if (isDemoPersistenceAllowed()) {
    const wp = localDemoStore.findWorkerProfileByUserId(userId);
    if (wp) {
      localDemoStore.saveWorkerProfile({
        ...wp,
        is_published: publish,
        updated_at: nowIso,
      });
      workerUpdated = true;
    }
    const vp = localDemoStore.findVendorProfileByUserId(userId);
    if (vp) {
      localDemoStore.saveVendorProfile({
        ...vp,
        isPublished: publish,
        updatedAt: nowIso,
      });
      vendorUpdated = true;
    }
  }

  return { workerUpdated, vendorUpdated };
}

export class PrivacyService {
  public static async getPrivacyOverview(
    user: AuthenticatedUser
  ): Promise<PrivacyOverviewResponse> {
    const publishedFlags = await resolvePublishedProfileFlags(user.id);
    let rawConsents: Array<{
      id: string;
      consent_type: string;
      consent_version: string;
      granted: boolean;
      action?: string;
      source_surface?: string;
      granted_at: string;
    }> = [];
    let rawRequests: PrivacyRequestEntry[] = [];
    let activeSessionCount = 1;

    let loadedFromDb = false;
    if (hasLiveSupabase()) {
      try {
        const admin = createAdminClient();
        const [consentRes, reqRes, sessRes] = await Promise.all([
          admin
            .from("user_consents")
            .select("id, consent_type, consent_version, granted, action, source_surface, granted_at")
            .eq("user_id", user.id)
            .order("granted_at", { ascending: false })
            .limit(50),
          admin
            .from("privacy_data_requests")
            .select("id, request_type, status, export_format, export_sha256, retention_basis, requested_at, completed_at")
            .eq("user_id", user.id)
            .order("requested_at", { ascending: false })
            .limit(20),
          admin
            .from("user_sessions")
            .select("id", { count: "exact", head: true })
            .eq("user_id", user.id)
            .is("revoked_at", null),
        ]);

        if (!consentRes.error) {
          rawConsents = (consentRes.data || []) as typeof rawConsents;
          loadedFromDb = true;
        }
        if (!reqRes.error && Array.isArray(reqRes.data)) {
          rawRequests = reqRes.data.map((r) => ({
            id: r.id,
            requestType: r.request_type,
            status: r.status,
            exportFormat: r.export_format,
            exportSha256: r.export_sha256,
            retentionBasis: r.retention_basis,
            requestedAt: r.requested_at,
            completedAt: r.completed_at,
          }));
        }
        if (typeof sessRes.count === "number") {
          activeSessionCount = Math.max(1, sessRes.count);
        }
      } catch (err) {
        if (isStrictLiveProduction() || !isNetworkOrConnectivityError(err)) {
          throw new AppError("Privacy records temporarily unavailable.", 503, "PRIVACY_STORE_UNAVAILABLE");
        }
      }
    }

    if (!loadedFromDb && isDemoPersistenceAllowed()) {
      rawConsents = localDemoStore.listUserConsents(user.id);
      rawRequests = localDemoStore.listPrivacyDataRequests(user.id).map((r) => ({
        id: r.id,
        requestType: r.request_type,
        status: r.status,
        exportFormat: r.export_format,
        exportSha256: r.export_sha256,
        retentionBasis: r.retention_basis,
        requestedAt: r.requested_at,
        completedAt: r.completed_at,
      }));
      const activeSessions = localDemoStore
        .listUserSessions(user.id)
        .filter((s) => !s.revoked_at);
      activeSessionCount = Math.max(1, activeSessions.length);
    }

    // Build latest state per purpose code
    const latestByType = new Map<string, (typeof rawConsents)[number]>();
    for (const c of rawConsents) {
      if (!latestByType.has(c.consent_type)) {
        latestByType.set(c.consent_type, c);
      }
    }

    const consents: ConsentStatusView[] = PRIVACY_CONSENT_PURPOSES.map((def) => {
      const latest = latestByType.get(def.code);
      let granted = def.defaultGranted;
      if (def.code === "public_directory_listing") {
        // Authoritative published status is truth for public discovery
        granted = latest
          ? Boolean(latest.granted) &&
            (publishedFlags.workerPublished || publishedFlags.vendorPublished || !publishedFlags.workerProfileId && !publishedFlags.vendorProfileId)
          : publishedFlags.workerPublished || publishedFlags.vendorPublished;
      } else if (def.code === "terms_and_privacy_core") {
        granted = true;
      } else if (latest) {
        granted = Boolean(latest.granted) && latest.action !== "withdrawn";
      }

      return {
        code: def.code,
        title: def.title,
        description: def.description,
        requiredForAccount: def.requiredForAccount,
        granted,
        lastUpdatedAt: latest?.granted_at ?? null,
        policyVersion: latest?.consent_version ?? PRIVACY_POLICY_VERSION,
        withdrawalConsequence: def.withdrawalConsequence,
        applicableToUser: def.applicableRoles.includes(user.role),
      };
    });

    const consentHistory: ConsentAuditEntry[] = rawConsents.map((c) => ({
      id: c.id,
      consentType: c.consent_type,
      action: c.action === "withdrawn" || !c.granted ? "withdrawn" : "granted",
      granted: Boolean(c.granted),
      policyVersion: c.consent_version,
      sourceSurface: c.source_surface || "registration",
      timestamp: c.granted_at,
    }));

    return {
      policyVersion: PRIVACY_POLICY_VERSION,
      accountSummary: {
        userId: user.id,
        fullName: user.fullName,
        role: user.role,
        phoneMasked: maskPhoneForPrivacySummary(user.phone),
        phoneVerificationStatus: user.phoneVerificationStatus || "not_verified",
        email: user.email || null,
        emailVerified: Boolean(user.emailVerified),
        hasPublishedWorkerProfile: publishedFlags.workerPublished,
        hasPublishedVendorProfile: publishedFlags.vendorPublished,
        activeSessionCount,
      },
      consents,
      consentHistory,
      recentRequests: rawRequests,
      dataInventory: PERSONAL_DATA_INVENTORY,
      clientStorageInventory: CLIENT_STORAGE_INVENTORY,
      complianceNotice:
        "Technical data protection controls aligned with Indian DPDP Act, 2023 principles. Formal legal compliance certification requires review by qualified legal counsel and a designated Data Protection Officer.",
    };
  }

  public static async recordConsentDecision(
    user: AuthenticatedUser,
    input: ConsentDecisionInput,
    clientIp?: string
  ): Promise<{
    eventId: string;
    consentType: ConsentPurposeCode;
    action: "granted" | "withdrawn";
    sideEffects: {
      directoryVisibilityChanged: boolean;
      isNowPublished: boolean | null;
    };
    recordedAt: string;
  }> {
    const def = PRIVACY_CONSENT_PURPOSES.find((p) => p.code === input.consentType);
    if (!def) {
      throw new ValidationError("Unknown consent purpose.");
    }

    if (def.requiredForAccount && input.action === "withdrawn") {
      throw new ValidationError(
        "Core account processing cannot be withdrawn while your account remains active. Use Self-Service Account Deletion to stop all core data processing."
      );
    }

    const nowIso = new Date().toISOString();
    const granted = input.action === "granted";
    const ipHash = clientIp ? hashRateLimitKey("privacy:consent:ip", clientIp) : null;
    const eventId = crypto.randomUUID();

    // Side effects for public directory listing consent
    let directoryVisibilityChanged = false;
    let isNowPublished: boolean | null = null;
    if (input.consentType === "public_directory_listing") {
      const sync = await setPublicDirectoryVisibilityForUser(user.id, granted);
      directoryVisibilityChanged = sync.workerUpdated || sync.vendorUpdated;
      isNowPublished = granted;
    }

    let persistedToDb = false;
    if (hasLiveSupabase()) {
      try {
        const admin = createAdminClient();
        const { error } = await admin.from("user_consents").insert({
          id: eventId,
          user_id: user.id,
          consent_type: input.consentType,
          consent_version: PRIVACY_POLICY_VERSION,
          consent_purpose: def.title,
          granted,
          action: input.action,
          source_surface: input.sourceSurface,
          granted_at: nowIso,
          withdrawn_at: granted ? null : nowIso,
          ip_hash: ipHash,
          context_metadata: {
            note: input.note || null,
            role: user.role,
            directoryVisibilityChanged,
          },
        });
        if (!error) {
          if (!granted) {
            await admin.from("privacy_data_requests").insert({
              user_id: user.id,
              request_type: "consent_withdrawal",
              status: "completed",
              reason: input.note || `Withdrew consent for ${input.consentType}`,
              summary_metadata: {
                consentType: input.consentType,
                directoryVisibilityChanged,
              },
              requested_at: nowIso,
              completed_at: nowIso,
            });
          }
          persistedToDb = true;
        } else if (isStrictLiveProduction() || !isNetworkOrConnectivityError(error)) {
          throw new AppError("Failed to persist consent decision.", 500, "CONSENT_PERSIST_FAILED");
        }
      } catch (err) {
        if (err instanceof AppError) throw err;
        if (isStrictLiveProduction() || !isNetworkOrConnectivityError(err)) {
          throw new AppError("Consent service unavailable.", 503, "CONSENT_SERVICE_UNAVAILABLE");
        }
      }
    }

    if (!persistedToDb) {
      if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
        throw new AppError("Database unavailable for consent recording.", 503, "DATABASE_UNAVAILABLE");
      }
      localDemoStore.appendUserConsent({
        id: eventId,
        user_id: user.id,
        consent_type: input.consentType,
        consent_version: PRIVACY_POLICY_VERSION,
        consent_purpose: def.title,
        granted,
        action: input.action,
        source_surface: input.sourceSurface,
        granted_at: nowIso,
        withdrawn_at: granted ? null : nowIso,
        ip_hash: ipHash,
        context_metadata: {
          note: input.note || null,
          role: user.role,
          directoryVisibilityChanged,
        },
      });
      if (!granted) {
        localDemoStore.savePrivacyDataRequest({
          id: crypto.randomUUID(),
          user_id: user.id,
          request_type: "consent_withdrawal",
          status: "completed",
          export_format: null,
          export_sha256: null,
          retention_basis: null,
          reason: input.note || `Withdrew consent for ${input.consentType}`,
          summary_metadata: {
            consentType: input.consentType,
            directoryVisibilityChanged,
          },
          requested_at: nowIso,
          completed_at: nowIso,
        });
      }
    }

    return {
      eventId,
      consentType: input.consentType,
      action: input.action,
      sideEffects: {
        directoryVisibilityChanged,
        isNowPublished,
      },
      recordedAt: nowIso,
    };
  }

  public static async exportUserPersonalData(user: AuthenticatedUser): Promise<{
    requestId: string;
    exportedAt: string;
    sha256: string;
    archive: Record<string, unknown>;
  }> {
    const exportedAt = new Date().toISOString();
    const requestId = crypto.randomUUID();

    let accountProfile: Record<string, unknown> = {
      id: user.id,
      fullName: user.fullName,
      role: user.role,
      phoneMasked: maskPhoneForPrivacySummary(user.phone),
      phoneVerificationStatus: user.phoneVerificationStatus || "not_verified",
      email: user.email || null,
      emailVerified: Boolean(user.emailVerified),
    };
    let workerProfile: Record<string, unknown> | null = null;
    let vendorProfile: Record<string, unknown> | null = null;
    let bookings: unknown[] = [];
    let reviews: unknown[] = [];
    let consents: unknown[] = [];
    let notifications: unknown[] = [];
    let billingOrders: unknown[] = [];
    let credentials: unknown[] = [];

    let loadedFromDb = false;
    if (hasLiveSupabase()) {
      try {
        const admin = createAdminClient();
        const [pRes, wpRes, vpRes, bkRes, revRes, conRes, notifRes] = await Promise.all([
          admin
            .from("profiles")
            .select("id, full_name, role, phone_e164, phone_verification_status, email, email_verified, account_status, mfa_enabled, created_at, updated_at")
            .eq("id", user.id)
            .maybeSingle(),
          admin
            .from("worker_profiles")
            .select("id, registry_id, slug, headline, bio, years_experience, city, state, pincode, service_radius_km, daily_rate_min, daily_rate_max, languages, is_published, availability_status, kaamscore, kaamscore_level, created_at, updated_at")
            .eq("user_id", user.id)
            .maybeSingle(),
          admin
            .from("vendors")
            .select("id, slug, business_name, primary_category, subcategory, city, state, pincode, is_published, show_phone_publicly, show_address_publicly, created_at, updated_at")
            .eq("user_id", user.id)
            .maybeSingle(),
          admin
            .from("bookings")
            .select("id, booking_reference, service_title, location_city, scheduled_start, estimated_cost, final_cost, platform_commission_amount, status, created_at")
            .eq("customer_id", user.id)
            .order("created_at", { ascending: false })
            .limit(100),
          admin
            .from("reviews")
            .select("id, rating, comment, created_at")
            .eq("customer_id", user.id)
            .limit(100),
          admin
            .from("user_consents")
            .select("id, consent_type, consent_version, granted, action, source_surface, granted_at")
            .eq("user_id", user.id)
            .order("granted_at", { ascending: false })
            .limit(100),
          admin
            .from("user_notifications")
            .select("id, type, title, body, is_read, created_at")
            .eq("user_id", user.id)
            .order("created_at", { ascending: false })
            .limit(50),
        ]);

        if (!pRes.error) {
          loadedFromDb = true;
          if (pRes.data) {
            accountProfile = {
              id: pRes.data.id,
              fullName: pRes.data.full_name,
              role: pRes.data.role,
              phoneMasked: maskPhoneForPrivacySummary(pRes.data.phone_e164),
              phoneVerificationStatus: pRes.data.phone_verification_status,
              email: pRes.data.email,
              emailVerified: pRes.data.email_verified,
              accountStatus: pRes.data.account_status,
              mfaEnabled: pRes.data.mfa_enabled,
              createdAt: pRes.data.created_at,
            };
          }
          workerProfile = (wpRes.data as Record<string, unknown> | null) || null;
          vendorProfile = (vpRes.data as Record<string, unknown> | null) || null;
          bookings = bkRes.data || [];
          reviews = revRes.data || [];
          consents = conRes.data || [];
          notifications = notifRes.data || [];
        }
      } catch (err) {
        if (isStrictLiveProduction() || !isNetworkOrConnectivityError(err)) {
          throw new AppError("Unable to compile personal data archive right now.", 503, "EXPORT_UNAVAILABLE");
        }
      }
    }

    if (!loadedFromDb) {
      if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
        throw new AppError("Personal data export database unavailable.", 503, "DATABASE_UNAVAILABLE");
      }
      const acc = localDemoStore.findAccountById(user.id);
      if (acc) {
        accountProfile = {
          id: acc.id,
          fullName: acc.full_name,
          role: acc.role,
          phoneMasked: maskPhoneForPrivacySummary(acc.phone),
          phoneVerificationStatus: acc.phone_verification_status,
          email: acc.email,
          emailVerified: acc.email_verified,
          accountStatus: acc.account_status,
          mfaEnabled: acc.mfa_enabled,
          createdAt: acc.created_at,
        };
      }
      const wp = localDemoStore.findWorkerProfileByUserId(user.id);
      if (wp) {
        workerProfile = {
          id: wp.id,
          registryId: wp.registry_id,
          slug: wp.slug,
          headline: wp.headline,
          bio: wp.bio,
          yearsExperience: wp.years_experience,
          city: wp.city,
          state: wp.state,
          serviceRadiusKm: wp.service_radius_km,
          dailyRateMin: wp.daily_rate_min,
          dailyRateMax: wp.daily_rate_max,
          languages: wp.languages,
          skills: wp.skills,
          isPublished: wp.is_published,
          availabilityStatus: wp.availability_status,
          kaamscore: wp.kaamscore,
          createdAt: wp.created_at,
        };
        bookings = localDemoStore.getWorkerBookings(wp.id).map((b) => ({
          id: b.id,
          bookingReference: b.booking_reference,
          serviceTitle: b.service_title,
          locationCity: b.location_city,
          scheduledStart: b.scheduled_start,
          estimatedCost: b.estimated_cost,
          platformCommissionAmount: b.platform_commission_amount,
          status: b.status,
          createdAt: b.created_at,
        }));
        reviews = wp.reviews || [];
        const cred = localDemoStore.findCredentialByRegistryId(wp.registry_id);
        if (cred) {
          credentials = [
            {
              registryId: cred.registry_id,
              status: cred.status,
              isDemoCredential: cred.is_demo,
              issuedAt: cred.issued_at,
              expiresAt: cred.expires_at,
            },
          ];
        }
      } else {
        bookings = localDemoStore.getCustomerBookings(user.id).map((b) => ({
          id: b.id,
          bookingReference: b.booking_reference,
          serviceTitle: b.service_title,
          locationCity: b.location_city,
          scheduledStart: b.scheduled_start,
          estimatedCost: b.estimated_cost,
          platformCommissionAmount: b.platform_commission_amount,
          status: b.status,
          createdAt: b.created_at,
        }));
      }

      const vp = localDemoStore.findVendorProfileByUserId(user.id);
      if (vp) {
        vendorProfile = {
          id: vp.id,
          slug: vp.slug,
          businessName: vp.businessName,
          primaryCategory: vp.primaryCategory,
          subcategory: vp.subcategory,
          city: vp.city,
          state: vp.state,
          isPublished: vp.isPublished,
          showPhonePublicly: vp.showPhonePublicly,
          showAddressPublicly: vp.showAddressPublicly,
          createdAt: vp.createdAt,
        };
      }

      const org = localDemoStore.findContractorOrgByOwnerId(user.id);
      if (org) {
        billingOrders = localDemoStore
          .listAllSubscriptionOrders()
          .filter((o) => o.organization_id === org.id)
          .map((o) => ({
            id: o.id,
            planTier: o.plan_tier,
            totalAmountInr: o.total_amount,
            status: o.status,
            createdAt: o.created_at,
          }));
      }

      consents = localDemoStore.listUserConsents(user.id);
      notifications = localDemoStore.getUserNotifications(user.id).map((n) => ({
        id: n.id,
        type: n.type,
        title: n.title,
        isRead: n.is_read,
        createdAt: n.created_at,
      }));
    }

    const archive = {
      schemaVersion: "kaamsetu.privacy-export.v1",
      exportedAt,
      requestId,
      policyVersion: PRIVACY_POLICY_VERSION,
      nonGovernmentNotice:
        "KAAMSETU is an independent digital skill identity platform. This archive is not a government identity record or UIDAI Aadhaar document.",
      account: accountProfile,
      workerProfile,
      vendorProfile,
      credentials,
      bookings,
      reviews,
      billingOrders,
      consents,
      notifications,
      retentionPolicies: PERSONAL_DATA_INVENTORY.map((item) => ({
        feature: item.feature,
        retentionPeriod: item.retentionPeriod,
        publicVisibility: item.publicVisibility,
      })),
    };

    const sha256 = computeExportSha256(archive);

    // Log audit entry for the export request
    if (hasLiveSupabase() && loadedFromDb) {
      try {
        const admin = createAdminClient();
        await admin.from("privacy_data_requests").insert({
          id: requestId,
          user_id: user.id,
          request_type: "data_export",
          status: "completed",
          export_format: "json",
          export_sha256: sha256,
          summary_metadata: {
            role: user.role,
            bookingsCount: bookings.length,
            consentsCount: consents.length,
          },
          requested_at: exportedAt,
          completed_at: exportedAt,
        });
      } catch {
        // Non-blocking audit log
      }
    } else if (isDemoPersistenceAllowed()) {
      localDemoStore.savePrivacyDataRequest({
        id: requestId,
        user_id: user.id,
        request_type: "data_export",
        status: "completed",
        export_format: "json",
        export_sha256: sha256,
        retention_basis: null,
        reason: null,
        summary_metadata: {
          role: user.role,
          bookingsCount: bookings.length,
          consentsCount: consents.length,
        },
        requested_at: exportedAt,
        completed_at: exportedAt,
      });
    }

    return {
      requestId,
      exportedAt,
      sha256,
      archive,
    };
  }

  public static async executeSelfServiceAccountDeletion(
    user: AuthenticatedUser,
    input: SelfServiceDeletionInput,
    clientIp?: string
  ): Promise<{
    requestId: string;
    accountStatus: "deleted";
    revokedSessions: number;
    retentionSummary: string;
    completedAt: string;
  }> {
    const nowIso = new Date().toISOString();
    const requestId = crypto.randomUUID();
    const anonymizedPhone = buildAnonymizedDeletedPhone(user.id);
    const ipHash = clientIp ? hashRateLimitKey("privacy:delete:ip", clientIp) : null;
    const retentionSummary =
      "Your profile has been unpublished, personal contact fields scrubbed, and all active sessions revoked immediately. Anonymized financial tax/invoice records (if any) and append-only consent/security audit digests are retained strictly for statutory GST (8 years) and legal-audit obligations.";

    let updatedDb = false;
    if (hasLiveSupabase()) {
      try {
        const admin = createAdminClient();
        // 1. Unpublish and scrub worker/vendor profiles
        await admin
          .from("worker_profiles")
          .update({
            is_published: false,
            bio: "",
            updated_at: nowIso,
          })
          .eq("user_id", user.id);

        await admin
          .from("vendors")
          .update({
            is_published: false,
            show_phone_publicly: false,
            show_address_publicly: false,
            contact_phone: null,
            contact_email: null,
            updated_at: nowIso,
          })
          .eq("user_id", user.id);

        // 2. Scrub profile PII and mark account deleted
        const { error: profErr } = await admin
          .from("profiles")
          .update({
            full_name: "Deleted Account",
            email: null,
            email_verified: false,
            avatar_url: null,
            account_status: "deleted",
            deleted_at: nowIso,
            updated_at: nowIso,
          })
          .eq("id", user.id);

        if (profErr) {
          if (isStrictLiveProduction() || !isNetworkOrConnectivityError(profErr)) {
            throw new AppError("Failed to complete account deletion.", 500, "DELETION_FAILED");
          }
        } else {
          // 3. Record consent withdrawal & deletion request proof
          await admin.from("user_consents").insert({
            user_id: user.id,
            consent_type: "terms_and_privacy_core",
            consent_version: PRIVACY_POLICY_VERSION,
            consent_purpose: "Self-service account closure & erasure",
            granted: false,
            action: "withdrawn",
            source_surface: "privacy_center",
            granted_at: nowIso,
            withdrawn_at: nowIso,
            ip_hash: ipHash,
            context_metadata: {
              reason: input.reason || "user_requested_deletion",
            },
          });

          await admin.from("privacy_data_requests").insert({
            id: requestId,
            user_id: user.id,
            request_type: "account_deletion",
            status: "completed",
            retention_basis: retentionSummary,
            reason: input.reason || "Self-service account erasure requested by user",
            summary_metadata: {
              scrubbedFields: ["full_name", "email", "avatar_url", "public_directory_visibility"],
            },
            requested_at: nowIso,
            completed_at: nowIso,
          });

          try {
            await admin.auth.admin.updateUserById(user.id, {
              ban_duration: "876000h",
            });
          } catch {
            // Non-fatal if Supabase Auth user is absent
          }
          updatedDb = true;
        }
      } catch (err) {
        if (err instanceof AppError) throw err;
        if (isStrictLiveProduction() || !isNetworkOrConnectivityError(err)) {
          throw new AppError("Account deletion service unavailable.", 503, "DELETION_SERVICE_UNAVAILABLE");
        }
      }
    }

    if (!updatedDb) {
      if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
        throw new AppError("Database unavailable for account deletion.", 503, "DATABASE_UNAVAILABLE");
      }
      const scrubbed = localDemoStore.scrubDeletedAccount(user.id, anonymizedPhone);
      if (!scrubbed) {
        throw new AppError("Account record not found.", 404, "ACCOUNT_NOT_FOUND");
      }
      localDemoStore.appendUserConsent({
        id: crypto.randomUUID(),
        user_id: user.id,
        consent_type: "terms_and_privacy_core",
        consent_version: PRIVACY_POLICY_VERSION,
        consent_purpose: "Self-service account closure & erasure",
        granted: false,
        action: "withdrawn",
        source_surface: "privacy_center",
        granted_at: nowIso,
        withdrawn_at: nowIso,
        ip_hash: ipHash,
        context_metadata: {
          reason: input.reason || "user_requested_deletion",
        },
      });
      localDemoStore.savePrivacyDataRequest({
        id: requestId,
        user_id: user.id,
        request_type: "account_deletion",
        status: "completed",
        export_format: null,
        export_sha256: null,
        retention_basis: retentionSummary,
        reason: input.reason || "Self-service account erasure requested by user",
        summary_metadata: {
          scrubbedFields: ["full_name", "email", "phone", "avatar_url", "public_directory_visibility"],
        },
        requested_at: nowIso,
        completed_at: nowIso,
      });
    }

    const revokedSessions = await revokeAllUserSessions(
      user.id,
      "self_service_account_deletion",
      null
    );

    return {
      requestId,
      accountStatus: "deleted",
      revokedSessions,
      retentionSummary,
      completedAt: nowIso,
    };
  }
}
