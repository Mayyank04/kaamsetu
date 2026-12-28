/**
 * KAAMSETU — Authoritative Vendor Repository
 *
 * Persists strictly to `public.vendors`, `public.vendor_drafts`,
 * `public.vendor_media_assets`, and `public.vendor_enquiries` (or isolated
 * `localDemoStore` in local development / isolated demo deployments).
 *
 * Reconciles worker/vendor role separation: NEVER writes to or mutates
 * `public.worker_profiles` from vendor operations.
 */

import * as crypto from "crypto";
import { assertServerOnly } from "@/server/guard/server-only";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isConfigured, isIsolatedDemoEnvironment } from "@/lib/env";
import {
  VendorEnquiry,
  VendorEnquiryStatus,
  VendorMediaAsset,
  VendorProfile,
} from "@/types/vendor";
import {
  VendorProfileUpsertInput,
  VendorSettingsPatchInput,
} from "@/schemas/vendor.schema";
import {
  calculateVendorProfileCompletion,
  DEFAULT_VENDOR_NOTIFICATION_PREFERENCES,
  generateVendorSlug,
  normalizeNotificationPreferences,
  ZERO_VENDOR_COMMISSION_INR,
} from "@/server/domain/vendor-rules";
import {
  AppError,
  ConfigurationError,
  NotFoundError,
} from "@/lib/errors/app-error";
import {
  isDemoPersistenceAllowed,
  isNetworkOrConnectivityError,
  localDemoStore,
} from "@/lib/demo/local-demo-store";

assertServerOnly("src/server/database/repositories/vendor.repository");

export interface VendorSaveResult {
  vendorId: string;
  vendor: VendorProfile;
  notice?: string;
}

function isStrictProduction(): boolean {
  return process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();
}

function mapVendorRowToProfile(row: Record<string, unknown>): VendorProfile {
  const businessName = String(row.business_name || "Local Business");
  const userId = String(row.user_id || "");
  const productCatalog = Array.isArray(row.product_catalog)
    ? (row.product_catalog as VendorProfile["productCatalog"])
    : [];
  const servicesCatalog = Array.isArray(row.services_catalog)
    ? (row.services_catalog as VendorProfile["servicesCatalog"])
    : [];
  const businessImages = Array.isArray(row.business_images)
    ? (row.business_images as string[])
    : [];
  const serviceAreas = Array.isArray(row.service_areas)
    ? (row.service_areas as string[])
    : [];
  const supportedCustomerLanguages = Array.isArray(row.supported_customer_languages)
    ? (row.supported_customer_languages as string[])
    : [String(row.preferred_language || "en")];

  const partial: VendorProfile = {
    id: String(row.id),
    userId,
    slug: String(row.slug || generateVendorSlug(businessName, userId)),
    businessName,
    displayName: String(row.display_name || businessName),
    ownerName: String(row.owner_name || ""),
    primaryCategory: String(row.primary_category_id || "home_repair"),
    secondaryCategories: row.secondary_category_id ? [String(row.secondary_category_id)] : [],
    subcategory: String(row.subcategory || "general"),
    businessDescription: String(row.business_description || ""),
    preferredLanguage: String(row.preferred_language || "en"),
    supportedCustomerLanguages,
    businessPhone: String(row.business_phone || ""),
    email: row.email ? String(row.email) : null,
    contactPreference:
      (row.contact_preference as VendorProfile["contactPreference"]) || "phone",
    businessAddress: String(row.business_address || ""),
    state: String(row.state || "Assam"),
    district: String(row.district || "Kamrup Metropolitan"),
    city: String(row.city || "Guwahati"),
    locality: String(row.locality || ""),
    pincode: String(row.pincode || "781001"),
    stallType: (row.stall_type as VendorProfile["stallType"]) || "fixed_stall",
    operatingHours: String(row.operating_hours || "09:00 AM - 07:00 PM"),
    serviceRadiusKm: Number(row.service_radius_km ?? 15),
    serviceAreas,
    deliveryAvailable: Boolean(row.delivery_available),
    allowDirectContact: row.allow_direct_contact !== false,
    showPhonePublicly: row.show_phone_publicly !== false,
    showAddressPublicly: row.show_address_publicly !== false,
    notificationPreferences: normalizeNotificationPreferences(
      row.notification_preferences as Partial<VendorProfile["notificationPreferences"]> | null
    ),
    productCatalog,
    servicesCatalog,
    businessImages,
    isDraft: Boolean(row.is_draft),
    priceModel: (row.price_model as VendorProfile["priceModel"]) || "fixed",
    priceRangeMin: row.price_range_min !== null && row.price_range_min !== undefined ? Number(row.price_range_min) : null,
    priceRangeMax: row.price_range_max !== null && row.price_range_max !== undefined ? Number(row.price_range_max) : null,
    availability: (row.availability as VendorProfile["availability"]) || "open_today",
    yearsInBusiness: Number(row.years_in_business ?? 1),
    categoryAttributes:
      row.category_attributes && typeof row.category_attributes === "object"
        ? (row.category_attributes as Record<string, unknown>)
        : {},
    licenseNumber: row.license_number ? String(row.license_number) : null,
    verificationStatus:
      (row.verification_status as VendorProfile["verificationStatus"]) || "self_declared",
    platformCommissionAmount: ZERO_VENDOR_COMMISSION_INR,
    profileCompletion: Number(row.profile_completion ?? 0),
    isPublished: row.is_published !== false,
    createdAt: String(row.created_at || new Date().toISOString()),
    updatedAt: String(row.updated_at || new Date().toISOString()),
  };

  partial.profileCompletion = calculateVendorProfileCompletion(partial);
  return partial;
}

function mapMediaRow(row: Record<string, unknown>): VendorMediaAsset {
  return {
    id: String(row.id),
    vendorId: String(row.vendor_id),
    userId: String(row.user_id),
    kind: (row.kind as VendorMediaAsset["kind"]) || "storefront",
    storageBucket: String(row.storage_bucket || "portfolio-images"),
    storagePath: String(row.storage_path || ""),
    publicUrl: String(row.public_url || ""),
    mimeType: (row.mime_type as VendorMediaAsset["mimeType"]) || "image/jpeg",
    byteSize: Number(row.byte_size || 0),
    sha256Digest: String(row.sha256_digest || ""),
    caption: row.caption ? String(row.caption) : null,
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}

function mapEnquiryRow(row: Record<string, unknown>): VendorEnquiry {
  const vendorRelation = row.vendors as { business_name?: string } | null | undefined;
  return {
    id: String(row.id),
    enquiryReference: String(row.enquiry_reference),
    vendorId: String(row.vendor_id),
    vendorBusinessName: vendorRelation?.business_name,
    customerUserId: String(row.customer_user_id),
    customerName: String(row.customer_name || "Customer"),
    customerPhone: row.customer_phone ? String(row.customer_phone) : null,
    enquiryType: (row.enquiry_type as VendorEnquiry["enquiryType"]) || "service_booking",
    serviceOrItemName: String(row.service_or_item_name || ""),
    message: String(row.message || ""),
    requestedDate: row.requested_date ? String(row.requested_date) : null,
    locationAddress: row.location_address ? String(row.location_address) : null,
    locationCity: String(row.location_city || ""),
    locationPincode: String(row.location_pincode || ""),
    estimatedAmount:
      row.estimated_amount !== null && row.estimated_amount !== undefined
        ? Number(row.estimated_amount)
        : null,
    platformCommissionAmount: ZERO_VENDOR_COMMISSION_INR,
    status: (row.status as VendorEnquiryStatus) || "new",
    vendorResponseNote: row.vendor_response_note ? String(row.vendor_response_note) : null,
    idempotencyKey: row.idempotency_key ? String(row.idempotency_key) : null,
    createdAt: String(row.created_at || new Date().toISOString()),
    updatedAt: String(row.updated_at || new Date().toISOString()),
  };
}

export class VendorRepository {
  public static async findByUserId(userId: string): Promise<{
    vendor: VendorProfile | null;
    notice?: string;
  }> {
    if (isDemoPersistenceAllowed()) {
      const localVendor = localDemoStore.findVendorProfileByUserId(userId);
      if (localVendor) {
        return { vendor: localVendor };
      }
    }

    if (!isConfigured.supabase) {
      if (isStrictProduction()) {
        throw new ConfigurationError("Database backend unavailable in production.");
      }
      return {
        vendor: null,
        notice: "Supabase not configured locally.",
      };
    }

    try {
      const admin = createAdminClient();
      const { data: vendor, error } = await admin
        .from("vendors")
        .select("*")
        .eq("user_id", userId)
        .maybeSingle();

      if (error) throw error;
      if (!vendor) return { vendor: null };
      return { vendor: mapVendorRowToProfile(vendor as unknown as Record<string, unknown>) };
    } catch (err) {
      if (isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
        return { vendor: localDemoStore.findVendorProfileByUserId(userId) };
      }
      if (!isStrictProduction()) {
        return {
          vendor: isDemoPersistenceAllowed()
            ? localDemoStore.findVendorProfileByUserId(userId)
            : null,
        };
      }
      throw err;
    }
  }

  public static async findById(vendorId: string): Promise<VendorProfile | null> {
    if (isDemoPersistenceAllowed()) {
      const localVendor = localDemoStore.findVendorProfileById(vendorId);
      if (localVendor) return localVendor;
    }

    if (!isConfigured.supabase) {
      if (isStrictProduction()) {
        throw new ConfigurationError("Database backend unavailable in production.");
      }
      return null;
    }

    try {
      const admin = createAdminClient();
      const { data, error } = await admin
        .from("vendors")
        .select("*")
        .eq("id", vendorId)
        .maybeSingle();
      if (error) throw error;
      return data ? mapVendorRowToProfile(data as unknown as Record<string, unknown>) : null;
    } catch (err) {
      if (isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
        return localDemoStore.findVendorProfileById(vendorId);
      }
      if (isStrictProduction()) throw err;
      return null;
    }
  }

  public static async findBySlug(slug: string): Promise<VendorProfile | null> {
    if (isDemoPersistenceAllowed()) {
      const localVendor = localDemoStore.findVendorProfileBySlug(slug);
      if (localVendor) return localVendor;
    }

    if (!isConfigured.supabase) {
      if (isStrictProduction()) {
        throw new ConfigurationError("Database backend unavailable in production.");
      }
      return null;
    }

    try {
      const admin = createAdminClient();
      const { data, error } = await admin
        .from("vendors")
        .select("*")
        .eq("slug", slug.trim().toLowerCase())
        .maybeSingle();
      if (error) throw error;
      return data ? mapVendorRowToProfile(data as unknown as Record<string, unknown>) : null;
    } catch (err) {
      if (isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
        return localDemoStore.findVendorProfileBySlug(slug);
      }
      if (isStrictProduction()) throw err;
      return null;
    }
  }

  public static async upsertByUserId(
    userId: string,
    input: VendorProfileUpsertInput
  ): Promise<VendorSaveResult> {
    const nowIso = new Date().toISOString();

    const persistLocal = (): VendorSaveResult => {
      const existing = localDemoStore.findVendorProfileByUserId(userId);
      const id = existing?.id || `vendor-${crypto.randomUUID().slice(0, 12)}`;
      const slug = existing?.slug || generateVendorSlug(input.businessName, userId);
      const existingMedia = localDemoStore.listVendorMediaAssets(id);
      const nextIsDraft = Boolean(input.isDraft);
      const nextIsPublished =
        input.isPublished !== undefined
          ? Boolean(input.isPublished) && !nextIsDraft
          : existing
            ? existing.isPublished && !nextIsDraft
            : !nextIsDraft;

      const profile: VendorProfile = {
        id,
        userId,
        slug,
        businessName: input.businessName.trim(),
        displayName: (input.displayName || input.businessName).trim(),
        ownerName: (input.ownerName || existing?.ownerName || "").trim(),
        primaryCategory: input.primaryCategory || existing?.primaryCategory || "home_repair",
        secondaryCategories: input.secondaryCategories || existing?.secondaryCategories || [],
        subcategory: input.subcategory || existing?.subcategory || "general",
        businessDescription: input.businessDescription ?? existing?.businessDescription ?? "",
        preferredLanguage: input.preferredLanguage || existing?.preferredLanguage || "en",
        supportedCustomerLanguages:
          input.supportedCustomerLanguages ||
          existing?.supportedCustomerLanguages || [input.preferredLanguage || "en", "en"],
        businessPhone: input.businessPhone ?? existing?.businessPhone ?? "",
        email:
          input.email !== undefined
            ? input.email
              ? input.email.trim().toLowerCase()
              : null
            : existing?.email ?? null,
        contactPreference: input.contactPreference || existing?.contactPreference || "phone",
        businessAddress: input.businessAddress ?? existing?.businessAddress ?? "",
        state: input.state || existing?.state || "Assam",
        district: input.district || existing?.district || "Kamrup Metropolitan",
        city: input.city || existing?.city || "Guwahati",
        locality: input.locality ?? existing?.locality ?? "",
        pincode: input.pincode || existing?.pincode || "781001",
        stallType: input.stallType || existing?.stallType || "fixed_stall",
        operatingHours: input.operatingHours || existing?.operatingHours || "09:00 AM - 07:00 PM",
        serviceRadiusKm: input.serviceRadiusKm ?? existing?.serviceRadiusKm ?? 15,
        serviceAreas:
          input.serviceAreas && input.serviceAreas.length > 0
            ? input.serviceAreas
            : existing?.serviceAreas || [input.locality || input.city || "Guwahati"],
        deliveryAvailable: Boolean(input.deliveryAvailable),
        allowDirectContact:
          input.allowDirectContact !== undefined
            ? Boolean(input.allowDirectContact)
            : existing?.allowDirectContact ?? true,
        showPhonePublicly:
          input.showPhonePublicly !== undefined
            ? Boolean(input.showPhonePublicly)
            : existing?.showPhonePublicly ?? true,
        showAddressPublicly:
          input.showAddressPublicly !== undefined
            ? Boolean(input.showAddressPublicly)
            : existing?.showAddressPublicly ?? true,
        notificationPreferences: normalizeNotificationPreferences(
          input.notificationPreferences || existing?.notificationPreferences
        ),
        productCatalog: input.productCatalog || [],
        servicesCatalog: input.servicesCatalog || [],
        businessImages:
          input.businessImages && input.businessImages.length > 0
            ? input.businessImages
            : existingMedia.map((m) => m.publicUrl),
        isDraft: nextIsDraft,
        priceModel: existing?.priceModel || "fixed",
        availability: input.availability || existing?.availability || "open_today",
        yearsInBusiness: input.yearsInBusiness ?? existing?.yearsInBusiness ?? 1,
        categoryAttributes: input.categoryAttributes || existing?.categoryAttributes || {},
        licenseNumber:
          input.licenseNumber !== undefined
            ? input.licenseNumber || null
            : existing?.licenseNumber ?? null,
        // Preserve existing governance verification status; never let self-save escalate or reset verified tier
        verificationStatus: existing?.verificationStatus || "self_declared",
        platformCommissionAmount: ZERO_VENDOR_COMMISSION_INR,
        profileCompletion: 0,
        isPublished: nextIsPublished,
        createdAt: existing?.createdAt || nowIso,
        updatedAt: nowIso,
      };
      profile.profileCompletion = calculateVendorProfileCompletion(profile, existingMedia.length);

      const saved = localDemoStore.saveVendorProfile(profile);
      if (!nextIsDraft) {
        localDemoStore.deleteVendorDraft(userId);
      }
      return { vendorId: saved.id, vendor: saved };
    };

    if (
      isDemoPersistenceAllowed() &&
      (localDemoStore.findAccountById(userId) || localDemoStore.findVendorProfileByUserId(userId))
    ) {
      return persistLocal();
    }

    if (!isConfigured.supabase) {
      if (isStrictProduction() || !isDemoPersistenceAllowed()) {
        throw new ConfigurationError("Database backend unavailable in production.");
      }
      return persistLocal();
    }

    try {
      const admin = createAdminClient();
      const { data: existingRow } = await admin
        .from("vendors")
        .select("*")
        .eq("user_id", userId)
        .maybeSingle();

      const existingProfile = existingRow
        ? mapVendorRowToProfile(existingRow as unknown as Record<string, unknown>)
        : null;
      const slug = existingProfile?.slug || generateVendorSlug(input.businessName, userId);
      const nextIsDraft = Boolean(input.isDraft);
      const nextIsPublished =
        input.isPublished !== undefined
          ? Boolean(input.isPublished) && !nextIsDraft
          : existingProfile
            ? existingProfile.isPublished && !nextIsDraft
            : !nextIsDraft;

      const notifPrefs = normalizeNotificationPreferences(
        input.notificationPreferences || existingProfile?.notificationPreferences
      );

      const computedCompletion = calculateVendorProfileCompletion({
        businessName: input.businessName,
        ownerName: input.ownerName || existingProfile?.ownerName,
        primaryCategory: input.primaryCategory,
        subcategory: input.subcategory,
        businessDescription: input.businessDescription,
        city: input.city,
        state: input.state,
        pincode: input.pincode,
        operatingHours: input.operatingHours,
        servicesCatalog: input.servicesCatalog,
        productCatalog: input.productCatalog,
        businessImages: input.businessImages,
      });

      const { data: savedRow, error } = await admin
        .from("vendors")
        .upsert(
          {
            ...(existingRow?.id ? { id: existingRow.id } : {}),
            user_id: userId,
            slug,
            business_name: input.businessName.trim(),
            display_name: (input.displayName || input.businessName).trim(),
            owner_name: (input.ownerName || existingProfile?.ownerName || "").trim(),
            primary_category_id: input.primaryCategory || existingProfile?.primaryCategory || "home_repair",
            secondary_category_id: input.secondaryCategories?.[0] || null,
            subcategory: input.subcategory || existingProfile?.subcategory || "general",
            business_description: input.businessDescription ?? "",
            preferred_language: input.preferredLanguage || "en",
            supported_customer_languages:
              input.supportedCustomerLanguages ||
              existingProfile?.supportedCustomerLanguages || [input.preferredLanguage || "en", "en"],
            business_phone: input.businessPhone ?? "",
            email:
              input.email !== undefined
                ? input.email
                  ? input.email.trim().toLowerCase()
                  : null
                : existingProfile?.email ?? null,
            contact_preference: input.contactPreference || "phone",
            business_address: input.businessAddress ?? "",
            state: input.state || "Assam",
            district: input.district || "Kamrup Metropolitan",
            city: input.city || "Guwahati",
            locality: input.locality || "",
            pincode: input.pincode || "781001",
            stall_type: input.stallType || "fixed_stall",
            operating_hours: input.operatingHours || "09:00 AM - 07:00 PM",
            service_radius_km: input.serviceRadiusKm ?? existingProfile?.serviceRadiusKm ?? 15,
            service_areas:
              input.serviceAreas && input.serviceAreas.length > 0
                ? input.serviceAreas
                : existingProfile?.serviceAreas || [input.locality || input.city || "Guwahati"],
            delivery_available: Boolean(input.deliveryAvailable),
            availability: input.availability || existingProfile?.availability || "open_today",
            years_in_business: input.yearsInBusiness ?? existingProfile?.yearsInBusiness ?? 1,
            license_number:
              input.licenseNumber !== undefined
                ? input.licenseNumber || null
                : existingProfile?.licenseNumber ?? null,
            allow_direct_contact:
              input.allowDirectContact !== undefined
                ? Boolean(input.allowDirectContact)
                : existingProfile?.allowDirectContact ?? true,
            show_phone_publicly:
              input.showPhonePublicly !== undefined
                ? Boolean(input.showPhonePublicly)
                : existingProfile?.showPhonePublicly ?? true,
            show_address_publicly:
              input.showAddressPublicly !== undefined
                ? Boolean(input.showAddressPublicly)
                : existingProfile?.showAddressPublicly ?? true,
            notification_preferences: notifPrefs,
            product_catalog: input.productCatalog || [],
            services_catalog: input.servicesCatalog || [],
            business_images: input.businessImages || existingProfile?.businessImages || [],
            category_attributes: input.categoryAttributes || {},
            is_draft: nextIsDraft,
            verification_status: existingProfile?.verificationStatus || "self_declared",
            platform_commission_amount: ZERO_VENDOR_COMMISSION_INR,
            profile_completion: computedCompletion,
            is_published: nextIsPublished,
            updated_at: nowIso,
          },
          { onConflict: "user_id" }
        )
        .select("*")
        .single();

      if (error || !savedRow) {
        throw new AppError(
          `Failed to persist vendor profile: ${error?.message || "database error"}`,
          500,
          "VENDOR_PERSIST_FAILED"
        );
      }

      if (!nextIsDraft) {
        await admin
          .from("profiles")
          .update({ onboarding_completed: true, onboarding_completed_at: nowIso })
          .eq("id", userId);
        await admin.from("vendor_drafts").delete().eq("user_id", userId);
      }

      const mapped = mapVendorRowToProfile(savedRow as unknown as Record<string, unknown>);
      return { vendorId: mapped.id, vendor: mapped };
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
        return persistLocal();
      }
      throw new AppError("Unable to save vendor profile right now.", 503, "DATABASE_UNAVAILABLE");
    }
  }

  public static async patchSettingsByUserId(
    userId: string,
    patch: VendorSettingsPatchInput
  ): Promise<VendorProfile> {
    const existingRes = await this.findByUserId(userId);
    const existing = existingRes.vendor;
    if (!existing) {
      throw new NotFoundError("Vendor profile");
    }

    const mergedInput: VendorProfileUpsertInput = {
      businessName: patch.businessName ?? existing.businessName,
      displayName: patch.businessName ?? existing.displayName,
      ownerName: patch.ownerName ?? existing.ownerName,
      primaryCategory: patch.primaryCategory ?? existing.primaryCategory,
      secondaryCategories: existing.secondaryCategories || [],
      subcategory: patch.subcategory ?? existing.subcategory,
      businessDescription: patch.businessDescription ?? existing.businessDescription,
      preferredLanguage: patch.preferredLanguage ?? existing.preferredLanguage,
      supportedCustomerLanguages: existing.supportedCustomerLanguages,
      businessPhone: patch.businessPhone ?? existing.businessPhone,
      email: patch.email !== undefined ? patch.email : existing.email,
      contactPreference: patch.contactPreference ?? existing.contactPreference,
      businessAddress: patch.businessAddress ?? existing.businessAddress,
      state: patch.state ?? existing.state,
      district: patch.district ?? existing.district,
      city: patch.city ?? existing.city,
      locality: patch.locality ?? existing.locality,
      pincode: patch.pincode ?? existing.pincode,
      stallType: patch.stallType ?? existing.stallType,
      operatingHours: patch.operatingHours ?? existing.operatingHours,
      serviceRadiusKm: patch.serviceRadiusKm ?? existing.serviceRadiusKm,
      serviceAreas: patch.serviceAreas ?? existing.serviceAreas,
      deliveryAvailable: patch.deliveryAvailable ?? existing.deliveryAvailable,
      availability: patch.availability ?? existing.availability,
      yearsInBusiness: patch.yearsInBusiness ?? existing.yearsInBusiness,
      licenseNumber:
        patch.licenseNumber !== undefined ? patch.licenseNumber : existing.licenseNumber,
      allowDirectContact: patch.allowDirectContact ?? existing.allowDirectContact,
      showPhonePublicly: patch.showPhonePublicly ?? existing.showPhonePublicly,
      showAddressPublicly: patch.showAddressPublicly ?? existing.showAddressPublicly,
      notificationPreferences: normalizeNotificationPreferences({
        ...DEFAULT_VENDOR_NOTIFICATION_PREFERENCES,
        ...existing.notificationPreferences,
        ...(patch.notificationPreferences || {}),
      }),
      productCatalog: patch.productCatalog ?? existing.productCatalog,
      servicesCatalog: patch.servicesCatalog ?? existing.servicesCatalog,
      businessImages: existing.businessImages,
      categoryAttributes: existing.categoryAttributes,
      isPublished: patch.isPublished ?? existing.isPublished,
      isDraft: false,
    };

    const result = await this.upsertByUserId(userId, mergedInput);
    return result.vendor;
  }

  // ── DRAFTS ─────────────────────────────────────────────────────────────────
  public static async getDraftByUserId(userId: string) {
    if (isDemoPersistenceAllowed()) {
      const localDraft = localDemoStore.getVendorDraftByUserId(userId);
      if (localDraft) return localDraft;
    }

    if (!isConfigured.supabase) {
      return null;
    }

    try {
      const supabase = await createServerSupabaseClient();
      const { data, error } = await supabase
        .from("vendor_drafts")
        .select("*")
        .eq("user_id", userId)
        .maybeSingle();
      if (error && error.code !== "PGRST116") throw error;
      return data || null;
    } catch (err) {
      if (isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
        return localDemoStore.getVendorDraftByUserId(userId);
      }
      return null;
    }
  }

  public static async saveDraftByUserId(
    userId: string,
    draftStep: number,
    draftPayload: Record<string, unknown>
  ) {
    if (isDemoPersistenceAllowed()) {
      const saved = localDemoStore.saveVendorDraft(userId, draftStep, draftPayload);
      if (!isConfigured.supabase || localDemoStore.findAccountById(userId)) {
        return saved;
      }
    }

    if (!isConfigured.supabase) {
      if (isStrictProduction()) {
        throw new ConfigurationError("Draft storage unavailable in production.");
      }
      return localDemoStore.saveVendorDraft(userId, draftStep, draftPayload);
    }

    try {
      const supabase = await createServerSupabaseClient();
      const { data, error } = await supabase
        .from("vendor_drafts")
        .upsert(
          {
            user_id: userId,
            draft_step: draftStep,
            draft_payload: draftPayload,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "user_id" }
        )
        .select("*")
        .single();
      if (error) throw error;
      return data;
    } catch (err) {
      if (isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
        return localDemoStore.saveVendorDraft(userId, draftStep, draftPayload);
      }
      throw new AppError("Failed to save vendor draft.", 503, "DATABASE_UNAVAILABLE");
    }
  }

  public static async deleteDraftByUserId(userId: string): Promise<void> {
    if (isDemoPersistenceAllowed()) {
      localDemoStore.deleteVendorDraft(userId);
    }
    if (!isConfigured.supabase) return;
    try {
      const supabase = await createServerSupabaseClient();
      await supabase.from("vendor_drafts").delete().eq("user_id", userId);
    } catch {
      // Safe no-op in unreachable demo mode
    }
  }

  // ── MEDIA ASSETS ───────────────────────────────────────────────────────────
  public static async listMediaAssets(vendorId: string): Promise<VendorMediaAsset[]> {
    if (isDemoPersistenceAllowed() && localDemoStore.findVendorProfileById(vendorId)) {
      return localDemoStore.listVendorMediaAssets(vendorId);
    }

    if (!isConfigured.supabase) {
      return isDemoPersistenceAllowed() ? localDemoStore.listVendorMediaAssets(vendorId) : [];
    }

    try {
      const admin = createAdminClient();
      const { data, error } = await admin
        .from("vendor_media_assets")
        .select("*")
        .eq("vendor_id", vendorId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data || []).map((r) => mapMediaRow(r as unknown as Record<string, unknown>));
    } catch (err) {
      if (isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
        return localDemoStore.listVendorMediaAssets(vendorId);
      }
      return [];
    }
  }

  public static async createMediaAsset(params: {
    vendorId: string;
    userId: string;
    kind: VendorMediaAsset["kind"];
    storageBucket: string;
    storagePath: string;
    publicUrl: string;
    mimeType: VendorMediaAsset["mimeType"];
    byteSize: number;
    sha256Digest: string;
    caption?: string | null;
  }): Promise<VendorMediaAsset> {
    const nowIso = new Date().toISOString();
    const saveLocal = (): VendorMediaAsset => {
      const asset: VendorMediaAsset = {
        id: `vmedia-${crypto.randomUUID().slice(0, 12)}`,
        vendorId: params.vendorId,
        userId: params.userId,
        kind: params.kind,
        storageBucket: params.storageBucket,
        storagePath: params.storagePath,
        publicUrl: params.publicUrl,
        mimeType: params.mimeType,
        byteSize: params.byteSize,
        sha256Digest: params.sha256Digest,
        caption: params.caption ?? null,
        createdAt: nowIso,
      };
      const saved = localDemoStore.saveVendorMediaAsset(asset);
      const v = localDemoStore.findVendorProfileById(params.vendorId);
      if (v) {
        const imgs = Array.from(new Set([...(v.businessImages || []), saved.publicUrl]));
        const totalMedia = localDemoStore.listVendorMediaAssets(params.vendorId).length;
        localDemoStore.saveVendorProfile({
          ...v,
          businessImages: imgs,
          profileCompletion: calculateVendorProfileCompletion(
            { ...v, businessImages: imgs },
            totalMedia
          ),
          updatedAt: nowIso,
        });
      }
      return saved;
    };

    if (isDemoPersistenceAllowed() && localDemoStore.findVendorProfileById(params.vendorId)) {
      return saveLocal();
    }

    if (!isConfigured.supabase) {
      if (isStrictProduction() || !isDemoPersistenceAllowed()) {
        throw new ConfigurationError("Media registry unavailable in production.");
      }
      return saveLocal();
    }

    try {
      const admin = createAdminClient();
      const { data, error } = await admin
        .from("vendor_media_assets")
        .insert({
          vendor_id: params.vendorId,
          user_id: params.userId,
          kind: params.kind,
          storage_bucket: params.storageBucket,
          storage_path: params.storagePath,
          public_url: params.publicUrl,
          mime_type: params.mimeType,
          byte_size: params.byteSize,
          sha256_digest: params.sha256Digest,
          caption: params.caption ?? null,
        })
        .select("*")
        .single();
      if (error || !data) throw error || new AppError("Failed to persist media record.", 500);
      return mapMediaRow(data as unknown as Record<string, unknown>);
    } catch (err) {
      if (isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
        return saveLocal();
      }
      throw new AppError("Could not record uploaded media.", 503, "DATABASE_UNAVAILABLE");
    }
  }

  public static async deleteMediaAsset(assetId: string, userId: string, vendorId: string): Promise<boolean> {
    if (isDemoPersistenceAllowed() && localDemoStore.findVendorProfileById(vendorId)) {
      const existing = localDemoStore.getVendorMediaAssetById(assetId);
      if (!existing || existing.vendorId !== vendorId || existing.userId !== userId) {
        return false;
      }
      const deleted = localDemoStore.deleteVendorMediaAsset(assetId, userId);
      if (deleted) {
        const v = localDemoStore.findVendorProfileById(vendorId);
        if (v) {
          const remaining = localDemoStore.listVendorMediaAssets(vendorId);
          localDemoStore.saveVendorProfile({
            ...v,
            businessImages: remaining.map((m) => m.publicUrl),
            profileCompletion: calculateVendorProfileCompletion(
              { ...v, businessImages: remaining.map((m) => m.publicUrl) },
              remaining.length
            ),
            updatedAt: new Date().toISOString(),
          });
        }
      }
      return deleted;
    }

    if (!isConfigured.supabase) return false;

    try {
      const admin = createAdminClient();
      const { data: existing } = await admin
        .from("vendor_media_assets")
        .select("id, vendor_id, user_id, storage_bucket, storage_path")
        .eq("id", assetId)
        .maybeSingle();

      if (!existing || existing.vendor_id !== vendorId || existing.user_id !== userId) {
        return false;
      }

      await admin.storage.from(existing.storage_bucket).remove([existing.storage_path]);
      const { error } = await admin
        .from("vendor_media_assets")
        .delete()
        .eq("id", assetId)
        .eq("user_id", userId);
      if (error) throw error;
      return true;
    } catch (err) {
      if (isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
        return localDemoStore.deleteVendorMediaAsset(assetId, userId);
      }
      throw new AppError("Failed to delete media asset.", 503, "DATABASE_UNAVAILABLE");
    }
  }

  // ── CUSTOMER ENQUIRIES & BOOKING REQUESTS ──────────────────────────────────
  public static async listEnquiriesForVendor(vendorId: string): Promise<VendorEnquiry[]> {
    if (isDemoPersistenceAllowed() && localDemoStore.findVendorProfileById(vendorId)) {
      return localDemoStore.listVendorEnquiries(vendorId);
    }

    if (!isConfigured.supabase) {
      return isDemoPersistenceAllowed() ? localDemoStore.listVendorEnquiries(vendorId) : [];
    }

    try {
      const admin = createAdminClient();
      const { data, error } = await admin
        .from("vendor_enquiries")
        .select("*, vendors:vendor_id(business_name)")
        .eq("vendor_id", vendorId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data || []).map((r) => mapEnquiryRow(r as unknown as Record<string, unknown>));
    } catch (err) {
      if (isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
        return localDemoStore.listVendorEnquiries(vendorId);
      }
      return [];
    }
  }

  public static async listEnquiriesForCustomer(customerUserId: string): Promise<VendorEnquiry[]> {
    if (isDemoPersistenceAllowed() && localDemoStore.findAccountById(customerUserId)) {
      return localDemoStore.listCustomerVendorEnquiries(customerUserId);
    }

    if (!isConfigured.supabase) {
      return isDemoPersistenceAllowed()
        ? localDemoStore.listCustomerVendorEnquiries(customerUserId)
        : [];
    }

    try {
      const admin = createAdminClient();
      const { data, error } = await admin
        .from("vendor_enquiries")
        .select("*, vendors:vendor_id(business_name)")
        .eq("customer_user_id", customerUserId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data || []).map((r) => mapEnquiryRow(r as unknown as Record<string, unknown>));
    } catch (err) {
      if (isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
        return localDemoStore.listCustomerVendorEnquiries(customerUserId);
      }
      return [];
    }
  }

  public static async findEnquiryById(enquiryId: string): Promise<VendorEnquiry | null> {
    if (isDemoPersistenceAllowed()) {
      const localEnq = localDemoStore.getVendorEnquiryById(enquiryId);
      if (localEnq) return localEnq;
    }

    if (!isConfigured.supabase) return null;

    try {
      const admin = createAdminClient();
      const { data, error } = await admin
        .from("vendor_enquiries")
        .select("*, vendors:vendor_id(business_name)")
        .eq("id", enquiryId)
        .maybeSingle();
      if (error) throw error;
      return data ? mapEnquiryRow(data as unknown as Record<string, unknown>) : null;
    } catch (err) {
      if (isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
        return localDemoStore.getVendorEnquiryById(enquiryId);
      }
      return null;
    }
  }

  public static async createEnquiry(params: {
    vendor: VendorProfile;
    customerUserId: string;
    customerName: string;
    customerPhone: string | null;
    enquiryType: VendorEnquiry["enquiryType"];
    serviceOrItemName: string;
    message: string;
    requestedDate?: string | null;
    locationAddress?: string | null;
    locationCity: string;
    locationPincode: string;
    estimatedAmount?: number | null;
    idempotencyKey?: string | null;
  }): Promise<{ enquiry: VendorEnquiry; idempotentReplay: boolean }> {
    const nowIso = new Date().toISOString();
    const reference = `KS-VEN-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;

    const runLocal = (): { enquiry: VendorEnquiry; idempotentReplay: boolean } => {
      if (params.idempotencyKey) {
        const existing = localDemoStore.findVendorEnquiryByIdempotency(
          params.customerUserId,
          params.vendor.id,
          params.idempotencyKey
        );
        if (existing) return { enquiry: existing, idempotentReplay: true };
      }

      const rec: VendorEnquiry = {
        id: `venq-${crypto.randomUUID().slice(0, 12)}`,
        enquiryReference: reference,
        vendorId: params.vendor.id,
        vendorBusinessName: params.vendor.businessName,
        customerUserId: params.customerUserId,
        customerName: params.customerName,
        customerPhone: params.customerPhone,
        enquiryType: params.enquiryType,
        serviceOrItemName: params.serviceOrItemName.trim(),
        message: params.message.trim(),
        requestedDate: params.requestedDate || null,
        locationAddress: params.locationAddress?.trim() || null,
        locationCity: params.locationCity.trim(),
        locationPincode: params.locationPincode.trim(),
        estimatedAmount: params.estimatedAmount ?? null,
        platformCommissionAmount: ZERO_VENDOR_COMMISSION_INR,
        status: "new",
        vendorResponseNote: null,
        idempotencyKey: params.idempotencyKey || null,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      const saved = localDemoStore.saveVendorEnquiry(rec);
      return { enquiry: saved, idempotentReplay: false };
    };

    if (isDemoPersistenceAllowed() && localDemoStore.findVendorProfileById(params.vendor.id)) {
      return runLocal();
    }

    if (!isConfigured.supabase) {
      if (isStrictProduction() || !isDemoPersistenceAllowed()) {
        throw new ConfigurationError("Enquiries database unavailable in production.");
      }
      return runLocal();
    }

    try {
      const admin = createAdminClient();
      if (params.idempotencyKey) {
        const { data: existing } = await admin
          .from("vendor_enquiries")
          .select("*, vendors:vendor_id(business_name)")
          .eq("customer_user_id", params.customerUserId)
          .eq("vendor_id", params.vendor.id)
          .eq("idempotency_key", params.idempotencyKey)
          .maybeSingle();
        if (existing) {
          return {
            enquiry: mapEnquiryRow(existing as unknown as Record<string, unknown>),
            idempotentReplay: true,
          };
        }
      }

      const { data, error } = await admin
        .from("vendor_enquiries")
        .insert({
          enquiry_reference: reference,
          vendor_id: params.vendor.id,
          customer_user_id: params.customerUserId,
          customer_name: params.customerName,
          customer_phone: params.customerPhone,
          enquiry_type: params.enquiryType,
          service_or_item_name: params.serviceOrItemName.trim(),
          message: params.message.trim(),
          requested_date: params.requestedDate || null,
          location_address: params.locationAddress?.trim() || null,
          location_city: params.locationCity.trim(),
          location_pincode: params.locationPincode.trim(),
          estimated_amount: params.estimatedAmount ?? null,
          platform_commission_amount: ZERO_VENDOR_COMMISSION_INR,
          status: "new",
          idempotency_key: params.idempotencyKey || null,
        })
        .select("*, vendors:vendor_id(business_name)")
        .single();
      if (error || !data) throw error || new AppError("Failed to create vendor enquiry.", 500);
      return {
        enquiry: mapEnquiryRow(data as unknown as Record<string, unknown>),
        idempotentReplay: false,
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
        return runLocal();
      }
      throw new AppError("Unable to submit enquiry right now.", 503, "DATABASE_UNAVAILABLE");
    }
  }

  public static async transitionEnquiryAtomic(params: {
    enquiryId: string;
    actorUserId: string;
    actorRole: "vendor" | "customer" | "admin";
    nextStatus: VendorEnquiryStatus;
    responseNote?: string | null;
  }): Promise<VendorEnquiry> {
    const runLocal = (): VendorEnquiry => {
      const existing = localDemoStore.getVendorEnquiryById(params.enquiryId);
      if (!existing) throw new NotFoundError("Vendor enquiry");
      const updated: VendorEnquiry = {
        ...existing,
        status: params.nextStatus,
        vendorResponseNote:
          params.responseNote && params.responseNote.trim()
            ? params.responseNote.trim()
            : existing.vendorResponseNote ?? null,
        updatedAt: new Date().toISOString(),
      };
      return localDemoStore.saveVendorEnquiry(updated);
    };

    if (isDemoPersistenceAllowed() && localDemoStore.getVendorEnquiryById(params.enquiryId)) {
      return runLocal();
    }

    if (!isConfigured.supabase) {
      if (isStrictProduction() || !isDemoPersistenceAllowed()) {
        throw new ConfigurationError("Enquiry database unavailable in production.");
      }
      return runLocal();
    }

    try {
      const admin = createAdminClient();
      const { data, error } = await (admin as any).rpc("transition_vendor_enquiry_atomic", {
        p_enquiry_id: params.enquiryId,
        p_actor_user_id: params.actorUserId,
        p_actor_role: params.actorRole,
        p_next_status: params.nextStatus,
        p_response_note: params.responseNote || null,
      });

      if (error) {
        const msg = error.message || "";
        if (msg.includes("VENDOR_ENQUIRY_NOT_FOUND")) {
          throw new NotFoundError("Vendor enquiry");
        }
        if (msg.includes("TERMINAL_ENQUIRY_STATE") || msg.includes("INVALID_ENQUIRY_TRANSITION")) {
          throw new AppError(msg, 409, "INVALID_ENQUIRY_TRANSITION");
        }
        if (msg.includes("FORBIDDEN") || msg.includes("ONLY_CANCEL") || msg.includes("CANNOT_CANCEL")) {
          throw new AppError(msg, 403, "FORBIDDEN");
        }
        throw error;
      }

      return mapEnquiryRow(data as unknown as Record<string, unknown>);
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
        return runLocal();
      }
      throw new AppError("Failed to update enquiry status.", 503, "DATABASE_UNAVAILABLE");
    }
  }
}
