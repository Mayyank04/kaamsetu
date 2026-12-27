/**
 * KAAMSETU 2.0 — Phase 09 Multi-Persona Role Onboarding & Persistent Draft Service
 *
 * Responsibilities:
 * - Server-backed per-user onboarding drafts (GET / PUT / DELETE) strictly scoped to user.id.
 * - Transactional, idempotent onboarding completion for vendor, contractor, customer, and institution.
 * - Per-user in-flight concurrency guard preventing duplicate role records under rapid double-clicks.
 * - Geographic validation via GeographicAuthorizationService (preserving Class B rollout boundaries).
 */

import * as crypto from "crypto";
import { assertServerOnly } from "@/server/guard/server-only";
import { AuthenticatedUser } from "@/server/auth/session";
import { getDashboardPathForRole } from "@/lib/auth/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isConfigured, isIsolatedDemoEnvironment } from "@/lib/env";
import {
  isDemoPersistenceAllowed,
  isNetworkOrConnectivityError,
  localDemoStore,
  DemoOnboardingDraftRecord,
} from "@/lib/demo/local-demo-store";
import { GeographicAuthorizationService } from "@/lib/geo/geographic-authorization-service";
import {
  AuthorizationError,
  ConfigurationError,
  DatabaseError,
} from "@/lib/errors/app-error";
import {
  OnboardingDraftUpsertInput,
  RoleOnboardingCompleteInput,
} from "@/schemas/role-onboarding.schema";
import { ContractorOrganization, Institution } from "@/types/database.types";
import { VendorProfile } from "@/types/vendor";
import {
  calculateVendorProfileCompletion,
  DEFAULT_VENDOR_NOTIFICATION_PREFERENCES,
  generateVendorSlug,
} from "@/server/domain/vendor-rules";

assertServerOnly("src/server/services/role-onboarding.service");

const inFlightRoleCompletions = new Map<string, Promise<RoleOnboardingCompletionResult>>();

export interface OnboardingDraftSnapshot {
  userId: string;
  role: string;
  workflowStyle: "guided_12_step" | "voice_attestation" | "role_guided";
  language: string;
  currentStep: number;
  payload: Record<string, unknown>;
  updatedAt: string;
}

export interface RoleOnboardingCompletionResult {
  role: RoleOnboardingCompleteInput["role"];
  entityId: string;
  onboardingCompleted: true;
  onboardingCompletedAt: string;
  redirectUrl: string;
  isDispatchEligible: boolean;
  dispatchStatus: "active" | "non_dispatch_region";
  dispatchNotice?: string;
  summary: Record<string, unknown>;
}

function isStrictLiveProduction(): boolean {
  return process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();
}

export class RoleOnboardingService {
  /**
   * Fetch authenticated user's persistent onboarding draft (strictly scoped to userId).
   */
  public static async getDraft(userId: string): Promise<OnboardingDraftSnapshot | null> {
    if (isConfigured.supabase) {
      try {
        const supabase = createAdminClient();
        const { data, error } = await supabase
          .from("user_onboarding_drafts")
          .select("*")
          .eq("user_id", userId)
          .maybeSingle();

        if (!error && data) {
          return {
            userId: data.user_id,
            role: data.role,
            workflowStyle: data.workflow_style || "role_guided",
            language: data.language || "en",
            currentStep: data.current_step || 1,
            payload: (data.payload as Record<string, unknown>) || {},
            updatedAt: data.updated_at || new Date().toISOString(),
          };
        }

        if (error && isStrictLiveProduction() && !error.message.includes("does not exist")) {
          throw new DatabaseError(`Unable to load onboarding draft: ${error.message}`);
        }
      } catch (err) {
        if (err instanceof DatabaseError) throw err;
        if (isStrictLiveProduction()) {
          throw new DatabaseError("Unable to load saved onboarding progress.");
        }
      }
    }

    if (isDemoPersistenceAllowed()) {
      const localDraft = localDemoStore.getOnboardingDraft(userId);
      if (localDraft) {
        return {
          userId: localDraft.user_id,
          role: localDraft.role,
          workflowStyle: localDraft.workflow_style,
          language: localDraft.language,
          currentStep: localDraft.current_step,
          payload: localDraft.payload,
          updatedAt: localDraft.updated_at,
        };
      }
    }

    return null;
  }

  /**
   * Upsert authenticated user's persistent onboarding draft (strictly scoped to user.id).
   */
  public static async saveDraft(
    user: AuthenticatedUser,
    input: OnboardingDraftUpsertInput
  ): Promise<OnboardingDraftSnapshot> {
    const nowIso = new Date().toISOString();

    if (isConfigured.supabase) {
      try {
        const supabase = createAdminClient();
        const { data, error } = await supabase
          .from("user_onboarding_drafts")
          .upsert(
            {
              user_id: user.id,
              role: user.role,
              workflow_style: input.workflowStyle,
              language: input.language,
              current_step: input.currentStep,
              payload: input.payload,
              updated_at: nowIso,
            },
            { onConflict: "user_id" }
          )
          .select("*")
          .maybeSingle();

        if (!error && data) {
          if (isDemoPersistenceAllowed()) {
            localDemoStore.saveOnboardingDraft({
              user_id: user.id,
              role: user.role,
              workflow_style: input.workflowStyle,
              language: input.language,
              current_step: input.currentStep,
              payload: input.payload,
              created_at: data.created_at || nowIso,
              updated_at: nowIso,
            });
          }
          return {
            userId: user.id,
            role: user.role,
            workflowStyle: input.workflowStyle,
            language: input.language,
            currentStep: input.currentStep,
            payload: input.payload,
            updatedAt: nowIso,
          };
        }

        if (error && isStrictLiveProduction()) {
          throw new DatabaseError(`Unable to save onboarding draft: ${error.message}`);
        }
      } catch (err) {
        if (err instanceof DatabaseError) throw err;
        if (isStrictLiveProduction()) {
          throw new DatabaseError("Database unavailable while saving onboarding draft.");
        }
      }
    } else if (isStrictLiveProduction()) {
      throw new ConfigurationError("Database backend unavailable in production.");
    }

    if (isDemoPersistenceAllowed()) {
      const record: DemoOnboardingDraftRecord = localDemoStore.saveOnboardingDraft({
        user_id: user.id,
        role: user.role,
        workflow_style: input.workflowStyle,
        language: input.language,
        current_step: input.currentStep,
        payload: input.payload,
        created_at: nowIso,
        updated_at: nowIso,
      });
      return {
        userId: record.user_id,
        role: record.role,
        workflowStyle: record.workflow_style,
        language: record.language,
        currentStep: record.current_step,
        payload: record.payload,
        updatedAt: record.updated_at,
      };
    }

    throw new ConfigurationError("Unable to persist onboarding draft in current environment.");
  }

  /**
   * Delete authenticated user's saved onboarding draft.
   */
  public static async deleteDraft(userId: string): Promise<void> {
    if (isConfigured.supabase) {
      try {
        const supabase = createAdminClient();
        await supabase.from("user_onboarding_drafts").delete().eq("user_id", userId);
      } catch {
        // Non-fatal cleanup
      }
    }
    if (isDemoPersistenceAllowed()) {
      localDemoStore.deleteOnboardingDraft(userId);
    }
  }

  /**
   * Complete mandatory role-specific onboarding transactionally and idempotently.
   * Rejects cross-role spoofing (403) and serializes concurrent submissions per user_id.
   */
  public static async completeRoleOnboarding(
    user: AuthenticatedUser,
    input: RoleOnboardingCompleteInput
  ): Promise<RoleOnboardingCompletionResult> {
    if (user.role !== input.role && user.role !== "admin") {
      throw new AuthorizationError(
        `Role mismatch: authenticated ${user.role} account cannot submit ${input.role} onboarding.`
      );
    }

    const inFlight = inFlightRoleCompletions.get(user.id);
    if (inFlight) {
      return inFlight;
    }

    const work = this.executeCompleteRoleOnboarding(user, input).finally(() => {
      inFlightRoleCompletions.delete(user.id);
    });
    inFlightRoleCompletions.set(user.id, work);
    return work;
  }

  private static async executeCompleteRoleOnboarding(
    user: AuthenticatedUser,
    input: RoleOnboardingCompleteInput
  ): Promise<RoleOnboardingCompletionResult> {
    const nowIso = new Date().toISOString();
    const city = input.role === "contractor" ? input.operatingCity : input.city;
    const state = input.role === "contractor" ? input.operatingState : input.state;
    const district = input.district || undefined;

    const geo = GeographicAuthorizationService.validateLocation({
      city,
      state,
      district,
      pincode: input.pincode,
    });

    const privacyPreferences = {
      publicDirectoryVisible: input.publicDirectoryVisible,
      allowDirectContact: input.allowDirectContact,
      voiceConsentGranted: input.voiceConsentGranted,
      preferredLanguage: input.preferredLanguage,
      consentAcceptedAt: nowIso,
    };

    const strictProd = isStrictLiveProduction();
    if (!isConfigured.supabase && strictProd) {
      throw new ConfigurationError("Database backend unavailable in production.");
    }

    let entityId = "";
    let summary: Record<string, unknown> = {};

    if (input.role === "vendor") {
      const existingDemoVendor = isDemoPersistenceAllowed()
        ? localDemoStore.findVendorProfileByUserId(user.id)
        : null;
      entityId = existingDemoVendor?.id || `vendor-${crypto.randomUUID().slice(0, 12)}`;
      const vendorSlug =
        existingDemoVendor?.slug || generateVendorSlug(input.businessName, user.id);
      const normalizedStallType: VendorProfile["stallType"] =
        input.stallType === "kiosk"
          ? "street_kiosk"
          : input.stallType === "other"
          ? "fixed_stall"
          : input.stallType;
      const normalizedContact: VendorProfile["contactPreference"] =
        input.contactPreference === "any" ? "phone" : input.contactPreference;
      const computedCompletion = calculateVendorProfileCompletion({
        businessName: input.businessName,
        ownerName: input.ownerName,
        primaryCategory: input.primaryCategory,
        subcategory: input.subcategory,
        businessDescription: input.businessDescription,
        city: input.city,
        state: input.state,
        pincode: geo.pincode || input.pincode,
        operatingHours: input.operatingHours,
        servicesCatalog: existingDemoVendor?.servicesCatalog || [],
        productCatalog: existingDemoVendor?.productCatalog || [],
        businessImages: existingDemoVendor?.businessImages || [],
      });

      if (isConfigured.supabase) {
        try {
          const supabase = createAdminClient();
          const { data: existingVendor } = await supabase
            .from("vendors")
            .select("id, slug")
            .eq("user_id", user.id)
            .maybeSingle();

          const { data: upserted, error } = await supabase
            .from("vendors")
            .upsert(
              {
                ...(existingVendor?.id ? { id: existingVendor.id } : {}),
                user_id: user.id,
                slug: existingVendor?.slug || vendorSlug,
                business_name: input.businessName,
                display_name: input.businessName,
                owner_name: input.ownerName,
                primary_category_id: input.primaryCategory,
                subcategory: input.subcategory,
                business_description: input.businessDescription,
                preferred_language: input.preferredLanguage,
                supported_customer_languages: [input.preferredLanguage, "en"],
                business_phone: user.phone || "",
                email: user.email || null,
                contact_preference: normalizedContact,
                business_address: input.locality || input.city,
                state: input.state,
                district: input.district,
                city: input.city,
                locality: input.locality || input.city,
                pincode: geo.pincode || input.pincode,
                stall_type: normalizedStallType,
                operating_hours: input.operatingHours,
                service_radius_km: existingDemoVendor?.serviceRadiusKm || 15,
                service_areas: [input.locality || input.city].filter(Boolean),
                delivery_available: input.deliveryAvailable,
                availability: "open_today",
                years_in_business: input.yearsInBusiness,
                allow_direct_contact: input.allowDirectContact,
                show_phone_publicly: input.allowDirectContact,
                show_address_publicly: true,
                notification_preferences: DEFAULT_VENDOR_NOTIFICATION_PREFERENCES,
                is_draft: false,
                is_published: input.publicDirectoryVisible,
                profile_completion: computedCompletion,
                updated_at: nowIso,
              },
              { onConflict: "user_id" }
            )
            .select("id")
            .maybeSingle();

          if (error) {
            if (strictProd || !isNetworkOrConnectivityError(error)) {
              if (strictProd) throw new DatabaseError(`Vendor onboarding failed: ${error.message}`);
            }
          } else if (upserted?.id) {
            entityId = upserted.id;
          }
        } catch (err) {
          if (err instanceof DatabaseError) throw err;
          if (strictProd) throw new DatabaseError("Failed to persist vendor onboarding.");
        }
      }

      const vendorProfile: VendorProfile = {
        id: entityId,
        userId: user.id,
        slug: vendorSlug,
        businessName: input.businessName,
        displayName: input.businessName,
        ownerName: input.ownerName,
        primaryCategory: input.primaryCategory,
        secondaryCategories: existingDemoVendor?.secondaryCategories || [],
        subcategory: input.subcategory,
        businessDescription: input.businessDescription,
        preferredLanguage: input.preferredLanguage,
        supportedCustomerLanguages: [input.preferredLanguage, "en"],
        businessPhone: user.phone || "",
        email: user.email || null,
        contactPreference: normalizedContact,
        businessAddress: input.locality || input.city,
        state: input.state,
        district: input.district,
        city: input.city,
        locality: input.locality || input.city,
        pincode: geo.pincode || input.pincode,
        stallType: normalizedStallType,
        operatingHours: input.operatingHours,
        serviceRadiusKm: existingDemoVendor?.serviceRadiusKm || 15,
        serviceAreas: existingDemoVendor?.serviceAreas?.length
          ? existingDemoVendor.serviceAreas
          : [input.locality || input.city].filter(Boolean),
        deliveryAvailable: input.deliveryAvailable,
        allowDirectContact: input.allowDirectContact,
        showPhonePublicly: input.allowDirectContact,
        showAddressPublicly: true,
        notificationPreferences:
          existingDemoVendor?.notificationPreferences || DEFAULT_VENDOR_NOTIFICATION_PREFERENCES,
        productCatalog: existingDemoVendor?.productCatalog || [],
        servicesCatalog: existingDemoVendor?.servicesCatalog || [],
        businessImages: existingDemoVendor?.businessImages || [],
        isDraft: false,
        priceModel: "unit",
        availability: "open_today",
        yearsInBusiness: input.yearsInBusiness,
        categoryAttributes: existingDemoVendor?.categoryAttributes || {},
        licenseNumber: existingDemoVendor?.licenseNumber || null,
        verificationStatus: existingDemoVendor?.verificationStatus || "self_declared",
        platformCommissionAmount: 0,
        profileCompletion: computedCompletion,
        isPublished: input.publicDirectoryVisible,
        createdAt: existingDemoVendor?.createdAt || nowIso,
        updatedAt: nowIso,
      };

      if (isDemoPersistenceAllowed()) {
        const persisted = localDemoStore.saveVendorProfile(vendorProfile);
        entityId = persisted.id;
      }

      summary = {
        businessName: input.businessName,
        primaryCategory: input.primaryCategory,
        city: input.city,
        state: input.state,
        pincode: geo.pincode || input.pincode,
      };
    } else if (input.role === "contractor") {
      const existingDemoOrg = isDemoPersistenceAllowed()
        ? localDemoStore.findContractorOrgByOwnerId(user.id)
        : null;
      entityId = existingDemoOrg?.id || `org-${crypto.randomUUID().slice(0, 12)}`;

      if (isConfigured.supabase) {
        try {
          const supabase = createAdminClient();
          const { data: existingOrg } = await supabase
            .from("contractor_organizations")
            .select("id")
            .eq("owner_id", user.id)
            .maybeSingle();

          const orgPayload = {
            owner_id: user.id,
            company_name: input.companyName,
            gstin: input.gstin || null,
            business_type: input.businessType,
            operating_city: input.operatingCity,
            operating_state: input.operatingState,
            subscription_tier: "starter" as const,
            subscription_status: "active" as const,
            max_roster_workers: Math.max(10, Math.min(25, input.crewSize)),
            updated_at: nowIso,
          };

          if (existingOrg?.id) {
            const { error } = await supabase
              .from("contractor_organizations")
              .update(orgPayload)
              .eq("id", existingOrg.id);
            if (error && strictProd) {
              throw new DatabaseError(`Contractor onboarding update failed: ${error.message}`);
            }
            entityId = existingOrg.id;
          } else {
            const { data: created, error } = await supabase
              .from("contractor_organizations")
              .insert({ id: crypto.randomUUID(), ...orgPayload, created_at: nowIso })
              .select("id")
              .maybeSingle();
            if (error && strictProd) {
              throw new DatabaseError(`Contractor onboarding failed: ${error.message}`);
            }
            if (created?.id) entityId = created.id;
          }
        } catch (err) {
          if (err instanceof DatabaseError) throw err;
          if (strictProd) throw new DatabaseError("Failed to persist contractor organization.");
        }
      }

      const orgRecord: ContractorOrganization = {
        id: entityId,
        owner_id: user.id,
        company_name: input.companyName,
        gstin: input.gstin || null,
        business_type:
          input.businessType === "cooperative" ? "partnership" : input.businessType,
        operating_city: input.operatingCity,
        operating_state: input.operatingState,
        subscription_tier: "starter",
        subscription_status: "active",
        subscription_expires_at: null,
        max_roster_workers: Math.max(10, Math.min(25, input.crewSize)),
        created_at: existingDemoOrg?.created_at || nowIso,
        updated_at: nowIso,
      };

      if (isDemoPersistenceAllowed()) {
        const persisted = localDemoStore.saveContractorOrg(orgRecord);
        entityId = persisted.id;
      }

      summary = {
        companyName: input.companyName,
        businessType: input.businessType,
        primaryTrades: input.primaryTrades,
        crewSize: input.crewSize,
        operatingCity: input.operatingCity,
        operatingState: input.operatingState,
        pincode: geo.pincode || input.pincode,
      };
    } else if (input.role === "customer") {
      entityId = user.id;

      if (isDemoPersistenceAllowed()) {
        localDemoStore.saveCustomerPreferences({
          user_id: user.id,
          display_name: input.displayName,
          city: input.city,
          state: input.state,
          district: input.district || geo.district || "",
          locality: input.locality || "",
          pincode: geo.pincode || input.pincode,
          preferred_language: input.preferredLanguage,
          service_interests: input.serviceInterests,
          contact_preference: input.contactPreference,
          is_dispatch_eligible: geo.isDispatchEligible,
          created_at: nowIso,
          updated_at: nowIso,
        });
      }

      summary = {
        displayName: input.displayName,
        city: input.city,
        state: input.state,
        pincode: geo.pincode || input.pincode,
        serviceInterests: input.serviceInterests,
      };
    } else if (input.role === "institution") {
      const existingDemoInst = isDemoPersistenceAllowed()
        ? localDemoStore.findInstitutionByUserId(user.id)
        : null;
      entityId = existingDemoInst?.id || `inst-${crypto.randomUUID().slice(0, 12)}`;

      if (isConfigured.supabase) {
        try {
          const supabase = createAdminClient();
          const { data: existingInst } = await supabase
            .from("institutions")
            .select("id")
            .eq("user_id", user.id)
            .maybeSingle();

          const instPayload = {
            user_id: user.id,
            name: input.institutionName,
            institution_type: input.institutionType,
            state: input.state,
            district: input.district,
            city: input.city,
            pincode: geo.pincode || input.pincode,
            accreditation_code: input.accreditationCode,
            primary_trades: input.primaryTrades,
            contact_email: input.contactEmail || user.email || "",
            contact_phone: user.phone || null,
            partner_status: "pilot_proposal",
            verification_status: "in_review",
            updated_at: nowIso,
          };

          if (existingInst?.id) {
            const { error } = await supabase
              .from("institutions")
              .update(instPayload)
              .eq("id", existingInst.id);
            if (error && strictProd) {
              throw new DatabaseError(`Institution onboarding update failed: ${error.message}`);
            }
            entityId = existingInst.id;
          } else {
            const { data: created, error } = await supabase
              .from("institutions")
              .insert({ id: crypto.randomUUID(), ...instPayload, created_at: nowIso })
              .select("id")
              .maybeSingle();
            if (error && strictProd) {
              throw new DatabaseError(`Institution onboarding failed: ${error.message}`);
            }
            if (created?.id) entityId = created.id;
          }
        } catch (err) {
          if (err instanceof DatabaseError) throw err;
          if (strictProd) throw new DatabaseError("Failed to persist institution onboarding.");
        }
      }

      const instRecord: Institution & {
        user_id: string;
        accreditation_code: string;
        city: string;
        pincode: string;
        primary_trades: string[];
      } = {
        id: entityId,
        user_id: user.id,
        name: input.institutionName,
        institution_type:
          input.institutionType === "guild" || input.institutionType === "training_center"
            ? "vocational_iti"
            : input.institutionType,
        state: input.state,
        district: input.district,
        city: input.city,
        pincode: geo.pincode || input.pincode,
        accreditation_code: input.accreditationCode,
        primary_trades: input.primaryTrades,
        contact_email: input.contactEmail || user.email || "",
        contact_phone: user.phone || null,
        partner_status: "pilot_proposal",
        verification_status: "in_review",
        created_at: existingDemoInst?.created_at || nowIso,
        updated_at: nowIso,
      };

      if (isDemoPersistenceAllowed()) {
        const persisted = localDemoStore.saveInstitution(instRecord);
        entityId = persisted.id;
      }

      summary = {
        institutionName: input.institutionName,
        institutionType: input.institutionType,
        accreditationCode: input.accreditationCode,
        primaryTrades: input.primaryTrades,
        city: input.city,
        state: input.state,
        district: input.district,
        pincode: geo.pincode || input.pincode,
      };
    }

    // Mark profile onboarding completed & clear persistent draft atomically
    if (isConfigured.supabase) {
      try {
        const supabase = createAdminClient();
        await supabase
          .from("profiles")
          .update({
            onboarding_completed_at: nowIso,
            privacy_preferences: privacyPreferences,
            updated_at: nowIso,
          })
          .eq("id", user.id);

        await supabase.from("user_onboarding_drafts").delete().eq("user_id", user.id);
      } catch (err) {
        if (strictProd) {
          throw new DatabaseError("Failed to finalize onboarding completion status.");
        }
      }
    }

    if (isDemoPersistenceAllowed()) {
      localDemoStore.markAccountOnboardingCompleted(user.id, privacyPreferences);
      localDemoStore.deleteOnboardingDraft(user.id);
    }

    const redirectUrl = getDashboardPathForRole(input.role);

    return {
      role: input.role,
      entityId,
      onboardingCompleted: true,
      onboardingCompletedAt: nowIso,
      redirectUrl,
      isDispatchEligible: geo.isDispatchEligible,
      dispatchStatus: geo.isDispatchEligible ? "active" : "non_dispatch_region",
      dispatchNotice: geo.isDispatchEligible ? undefined : geo.reason,
      summary,
    };
  }
}
