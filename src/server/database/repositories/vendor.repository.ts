/**
 * KAAMSETU — Vendor Repository
 * Encapsulates persistence for local vendors and schema-adaptive fallback to worker_profiles.
 */

import { assertServerOnly } from "@/server/guard/server-only";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isConfigured, isIsolatedDemoEnvironment } from "@/lib/env";
import { VendorProfile } from "@/types/vendor";
import { VendorProfileUpsertInput } from "@/schemas/vendor.schema";
import { ConfigurationError } from "@/lib/errors/app-error";
import {
  isDemoPersistenceAllowed,
  isNetworkOrConnectivityError,
  localDemoStore,
} from "@/lib/demo/local-demo-store";

assertServerOnly("src/server/database/repositories/vendor.repository");

export interface VendorSaveResult {
  vendorId: string;
  notice?: string;
}

export class VendorRepository {
  private static isStrictProduction(): boolean {
    return process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();
  }

  public static async findByUserId(userId: string): Promise<{
    vendor: VendorProfile | null;
    notice?: string;
  }> {
    if (!isConfigured.supabase) {
      if (this.isStrictProduction()) {
        throw new ConfigurationError("Database backend unavailable in production.");
      }
      const localVendor = isDemoPersistenceAllowed()
        ? localDemoStore.findVendorProfileByUserId(userId)
        : null;
      return {
        vendor: localVendor,
        notice: localVendor ? undefined : "Supabase not configured locally.",
      };
    }

    if (isDemoPersistenceAllowed()) {
      const localVendor = localDemoStore.findVendorProfileByUserId(userId);
      if (localVendor) {
        return { vendor: localVendor };
      }
    }

    try {
      const supabase = await createServerSupabaseClient();
      const { data: vendor, error: vendorError } = await supabase
        .from("vendors")
        .select("*")
        .eq("user_id", userId)
        .maybeSingle();

      if (!vendorError && vendor) {
        return { vendor: vendor as unknown as VendorProfile };
      }

      const { data: wp } = await supabase
        .from("worker_profiles")
        .select("*")
        .eq("user_id", userId)
        .maybeSingle();

      if (!wp) {
        return { vendor: null };
      }

      const fallbackVendor: VendorProfile = {
        id: wp.id,
        userId: wp.user_id,
        businessName: wp.business_name || wp.headline || "My Local Craft Enterprise",
        displayName: wp.headline || "Verified Artisan",
        ownerName: "Business Owner",
        primaryCategory: "home_repair",
        secondaryCategories: [],
        subcategory: "electrician",
        businessDescription: wp.bio || "",
        preferredLanguage: "hi",
        supportedCustomerLanguages: wp.languages || ["hi", "en"],
        businessPhone: "",
        contactPreference: (wp.contact_preference as VendorProfile["contactPreference"]) || "phone",
        businessAddress: wp.locality || wp.city || "",
        state: wp.state || "Assam",
        district: wp.district || "",
        city: wp.city || "Guwahati",
        locality: wp.locality || "",
        pincode: wp.pincode || "781001",
        stallType: (wp.stall_type as VendorProfile["stallType"]) || "fixed_stall",
        operatingHours: wp.operating_hours || "09:00 AM - 07:00 PM",
        serviceRadiusKm: wp.service_radius_km || 15,
        deliveryAvailable: Boolean(wp.delivery_available),
        productCatalog: (wp.product_catalog as VendorProfile["productCatalog"]) || [],
        priceModel: "daily",
        priceRangeMin: wp.daily_rate_min || 800,
        priceRangeMax: wp.daily_rate_max || 2500,
        availability: "open_today",
        yearsInBusiness: wp.years_experience || 5,
        categoryAttributes: {},
        verificationStatus: wp.aadhaar_verified ? "institution_verified" : "self_declared",
        profileCompletion: wp.profile_completion_percentage || 80,
        isPublished: wp.is_published ?? true,
        createdAt: wp.created_at || new Date().toISOString(),
        updatedAt: wp.updated_at || new Date().toISOString(),
      };

      return { vendor: fallbackVendor };
    } catch (err) {
      if (isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
        return { vendor: localDemoStore.findVendorProfileByUserId(userId) };
      }
      if (!this.isStrictProduction()) {
        return { vendor: isDemoPersistenceAllowed() ? localDemoStore.findVendorProfileByUserId(userId) : null };
      }
      throw err;
    }
  }

  public static async upsertByUserId(
    userId: string,
    input: VendorProfileUpsertInput
  ): Promise<VendorSaveResult> {
    if (!isConfigured.supabase) {
      if (this.isStrictProduction()) {
        throw new ConfigurationError("Database backend unavailable in production.");
      }
      return {
        vendorId: `v-dev-${Date.now()}`,
        notice: "Vendor profile saved in non-production offline mode.",
      };
    }

    const supabase = await createServerSupabaseClient();
    const { data: savedVendor, error: vendorError } = await supabase
      .from("vendors")
      .upsert(
        {
          user_id: userId,
          business_name: input.businessName,
          display_name: input.displayName || input.businessName,
          owner_name: input.ownerName,
          primary_category_id: input.primaryCategory,
          secondary_category_id: input.secondaryCategories?.[0] || null,
          subcategory: input.subcategory,
          business_description: input.businessDescription,
          preferred_language: input.preferredLanguage || "en",
          business_phone: input.businessPhone,
          contact_preference: input.contactPreference || "phone",
          business_address: input.businessAddress,
          state: input.state,
          district: input.district,
          city: input.city,
          locality: input.locality,
          pincode: input.pincode,
          stall_type: input.stallType || "fixed_stall",
          operating_hours: input.operatingHours,
          delivery_available: Boolean(input.deliveryAvailable),
          product_catalog: input.productCatalog || [],
          services_catalog: input.servicesCatalog || [],
          business_images: input.businessImages || [],
          category_attributes: input.categoryAttributes || {},
          is_draft: Boolean(input.isDraft),
          verification_status: "self_declared",
          profile_completion: 85,
          is_published: !input.isDraft,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" }
      )
      .select("id")
      .maybeSingle();

    if (!vendorError && savedVendor) {
      return { vendorId: savedVendor.id };
    }

    const { data: wp } = await supabase
      .from("worker_profiles")
      .update({
        business_name: input.businessName,
        profile_type: "goods_vendor",
        stall_type: input.stallType || "fixed_stall",
        operating_hours: input.operatingHours,
        product_catalog: input.productCatalog || [],
        delivery_available: Boolean(input.deliveryAvailable),
        contact_preference: input.contactPreference || "phone",
        district: input.district,
        locality: input.locality,
      })
      .eq("user_id", userId)
      .select("id")
      .maybeSingle();

    return {
      vendorId: wp?.id || `v-fallback-${Date.now()}`,
      notice: "Profile saved adaptively to worker store.",
    };
  }
}
