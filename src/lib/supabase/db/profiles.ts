import { createServerSupabaseClient } from "@/lib/supabase/server";
import { sanitizePostgrestFilterValue } from "@/lib/security/sanitize";
import { isConfigured, isIsolatedDemoEnvironment } from "@/lib/env";
import { WorkerProfile, Occupation, Skill, PortfolioItem, Review, WorkRecord } from "@/types/database.types";
import { FEATURED_PROFESSIONALS } from "@/lib/data/professionals";
import { isDemoPersistenceAllowed, localDemoStore } from "@/lib/demo/local-demo-store";

export interface WorkerFilterParams {
  search?: string;
  categorySlug?: string;
  subcategory?: string;
  phoneVerificationStatus?: "all" | "sms_verified" | "sandbox_verified" | "verified_any" | string;
  profileType?: "all" | "service_professional" | "goods_vendor" | "hybrid_artisan";
  vendorType?: string;
  stallType?: string;
  skill?: string;
  state?: string;
  district?: string;
  city?: string;
  pincode?: string;
  language?: string;
  minExperience?: number;
  maxExperience?: number;
  availability?: "all" | "available" | "on_site";
  minKaamScore?: number;
  limit?: number;
  offset?: number;
}

export interface WorkerProfileWithRelations extends WorkerProfile {
  occupation?: Occupation;
  skills?: Skill[];
  portfolio?: PortfolioItem[];
  reviews?: Review[];
  work_records?: WorkRecord[];
}

/**
 * Returns mock published worker profiles for local development and test resilience
 */
function getMockWorkerProfiles(filters: WorkerFilterParams): WorkerProfile[] {
  const localPublished = isDemoPersistenceAllowed()
    ? localDemoStore.listPublishedWorkerProfiles().map((wp) => ({
        id: wp.id,
        user_id: wp.user_id,
        registry_id: wp.registry_id,
        slug: wp.slug,
        fullName: wp.full_name,
        occupation_id: "11111111-1111-1111-1111-111111111101",
        headline: wp.headline || wp.occupation,
        bio: wp.bio,
        years_experience: wp.years_experience,
        hourly_rate: 150.0,
        daily_rate_min: wp.daily_rate_min || 800,
        daily_rate_max: wp.daily_rate_max || 1500,
        city: wp.city,
        state: wp.state,
        district: wp.district,
        pincode: wp.pincode,
        service_radius_km: wp.service_radius_km ?? 25,
        languages: wp.languages,
        kaamscore: wp.kaamscore,
        kaamscore_level: wp.kaamscore_level,
        aadhaar_verified: false,
        digilocker_linked: false,
        is_published: true,
        availability_status: wp.availability_status as "available",
        travel_willingness: "adjacent_districts" as const,
        profile_type: wp.profile_type || "service_professional",
        business_name: wp.business_name || null,
        vendor_type: wp.vendor_type || null,
        stall_type: wp.stall_type || null,
        operating_hours: wp.operating_hours || null,
        product_catalog: wp.product_catalog || [],
        delivery_available: Boolean(wp.delivery_available),
        contact_preference: wp.contact_preference || "phone",
        phone_verification_status: wp.phone_verification_status || "sandbox_verified",
        category_slug: wp.category_slug || "other",
        created_at: wp.created_at,
        updated_at: wp.updated_at,
        subTrades: wp.skills,
        photoUrl: wp.avatar_url ?? null,
        isDemoRecord: false,
      }))
    : [];

  let result = [
    ...localPublished,
    ...FEATURED_PROFESSIONALS.map((p) => ({
      id: p.id,
      user_id: `33333333-3333-3333-3333-33333333000${p.id.slice(-1)}`,
      registry_id: p.registryId,
      slug: p.fullName.toLowerCase().replace(/\s+/g, "-") + "-" + p.location.city.toLowerCase(),
      fullName: p.fullName,
      occupation_id: "11111111-1111-1111-1111-111111111101",
      headline: p.primaryTrade,
      bio: p.bio,
      years_experience: p.yearsExperience,
      hourly_rate: 150.0,
      daily_rate_min: p.dailyRateEstimate?.min || 1000,
      daily_rate_max: p.dailyRateEstimate?.max || 1800,
      city: p.location.city,
      state: p.location.state,
      pincode: p.location.pincode,
      service_radius_km: 25,
      languages: p.languages,
      kaamscore: p.kaamScore.totalScore,
      kaamscore_level: p.kaamScore.level,
      aadhaar_verified: p.aadhaarVerified,
      digilocker_linked: p.digiLockerLinked,
      is_published: true,
      availability_status: p.availabilityStatus as "available",
      travel_willingness: "adjacent_districts" as const,
      profile_type: p.profileType || "service_professional",
      business_name: p.businessName || null,
      vendor_type: p.vendorType || null,
      stall_type: p.stallType || null,
      operating_hours: p.operatingHours || null,
      product_catalog: p.productCatalog || [],
      delivery_available: Boolean(p.deliveryAvailable),
      contact_preference: p.contactPreference || "phone",
      phone_verification_status: (p as any).phoneVerificationStatus || "sms_verified",
      category_slug: (p as any).categorySlug || "electrical",
      created_at: p.createdAt,
      updated_at: p.updatedAt,
      subTrades: p.subTrades,
      photoUrl: p.photoUrl,
      isDemoRecord: true,
    })),
  ];

  if (filters.profileType && filters.profileType !== "all") {
    result = result.filter(
      (w) => ((w as any).profile_type || "service_professional") === filters.profileType
    );
  }

  if (filters.vendorType && filters.vendorType !== "all") {
    result = result.filter(
      (w) => (w as any).vendor_type === filters.vendorType
    );
  }

  if (filters.stallType && filters.stallType !== "all") {
    result = result.filter(
      (w) => (w as any).stall_type === filters.stallType
    );
  }

  if (filters.search && filters.search.trim()) {
    const q = filters.search.toLowerCase().trim();
    result = result.filter(
      (w) =>
        ((w as any).fullName || "").toLowerCase().includes(q) ||
        w.headline.toLowerCase().includes(q) ||
        w.bio.toLowerCase().includes(q) ||
        w.city.toLowerCase().includes(q) ||
        w.state.toLowerCase().includes(q) ||
        w.registry_id.toLowerCase().includes(q) ||
        w.subTrades?.some((s) => s.toLowerCase().includes(q))
    );
  }

  if (filters.categorySlug && filters.categorySlug !== "all") {
    const q = filters.categorySlug.toLowerCase().replace(/-/g, " ");
    result = result.filter(
      (w) =>
        (w as any).category_slug === filters.categorySlug ||
        w.headline.toLowerCase().includes(q) ||
        w.subTrades?.some((s) => s.toLowerCase().includes(q))
    );
  }

  if (filters.subcategory && filters.subcategory !== "all") {
    const sub = filters.subcategory.toLowerCase().trim();
    result = result.filter(
      (w) =>
        w.headline.toLowerCase().includes(sub) ||
        w.subTrades?.some((s) => s.toLowerCase().includes(sub))
    );
  }

  if (filters.phoneVerificationStatus && filters.phoneVerificationStatus !== "all") {
    if (filters.phoneVerificationStatus === "verified_any") {
      result = result.filter(
        (w) =>
          (w as any).phone_verification_status === "sms_verified" ||
          (w as any).phone_verification_status === "sandbox_verified"
      );
    } else {
      result = result.filter(
        (w) => (w as any).phone_verification_status === filters.phoneVerificationStatus
      );
    }
  }

  if (filters.skill && filters.skill !== "all") {
    const sk = filters.skill.toLowerCase();
    result = result.filter((w) =>
      w.subTrades?.some((s) => s.toLowerCase().includes(sk))
    );
  }

  if (filters.state && filters.state !== "all") {
    result = result.filter(
      (w) => w.state.toLowerCase() === filters.state!.toLowerCase()
    );
  }

  if (filters.district && filters.district !== "all") {
    result = result.filter(
      (w) => (w as any).district?.toLowerCase() === filters.district!.toLowerCase()
    );
  }

  if (filters.city && filters.city !== "all") {
    result = result.filter(
      (w) => w.city.toLowerCase() === filters.city!.toLowerCase()
    );
  }

  if (filters.pincode && filters.pincode.trim()) {
    result = result.filter(
      (w) => w.pincode === filters.pincode!.trim()
    );
  }

  if (filters.language && filters.language !== "all") {
    const langLower = filters.language.toLowerCase();
    result = result.filter((w) =>
      w.languages?.some((l) => l.toLowerCase().includes(langLower))
    );
  }

  if (filters.minExperience !== undefined) {
    result = result.filter((w) => w.years_experience >= filters.minExperience!);
  }

  if (filters.maxExperience !== undefined) {
    result = result.filter((w) => w.years_experience <= filters.maxExperience!);
  }

  if (filters.availability && filters.availability !== "all") {
    result = result.filter((w) => w.availability_status === filters.availability);
  }

  if (filters.minKaamScore) {
    result = result.filter((w) => w.kaamscore >= filters.minKaamScore!);
  }

  return result.slice(
    filters.offset || 0,
    (filters.offset || 0) + (filters.limit || 20)
  ) as unknown as WorkerProfile[];
}

/**
 * Fetch published worker profiles.
 * Strict RLS ensures only `is_published = true` profiles are visible to general clients.
 */
export async function getPublishedWorkerProfiles(
  filters: WorkerFilterParams = {}
): Promise<WorkerProfile[]> {
  if (!isConfigured.supabase) {
    if (process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment()) {
      throw new Error("FATAL DATABASE CONFIGURATION: Supabase is unconfigured in production. Cannot query worker profiles.");
    }
    return getMockWorkerProfiles(filters);
  }

  try {
    const supabase = await createServerSupabaseClient();
    let query = supabase
      .from("worker_profiles")
      .select(`
        *,
        occupation:occupations(*)
      `)
      .eq("is_published", true)
      .order("kaamscore", { ascending: false });

    if (filters.search && filters.search.trim()) {
      const safeSearch = sanitizePostgrestFilterValue(filters.search);
      if (safeSearch) {
        const q = `%${safeSearch}%`;
        query = query.or(`headline.ilike.${q},bio.ilike.${q},city.ilike.${q}`);
      }
    }

    if (filters.categorySlug && filters.categorySlug !== "all") {
      query = query.eq("category_slug", filters.categorySlug);
    }

    if (filters.subcategory && filters.subcategory !== "all") {
      query = query.contains("subcategories", [filters.subcategory]);
    }

    if (filters.phoneVerificationStatus && filters.phoneVerificationStatus !== "all") {
      if (filters.phoneVerificationStatus === "verified_any") {
        query = query.in("phone_verification_status", ["sms_verified", "sandbox_verified"]);
      } else {
        query = query.eq("phone_verification_status", filters.phoneVerificationStatus);
      }
    }

    if (filters.skill && filters.skill !== "all") {
      const safeSkill = sanitizePostgrestFilterValue(filters.skill);
      if (safeSkill) {
        const sk = `%${safeSkill}%`;
        query = query.or(`headline.ilike.${sk},bio.ilike.${sk}`);
      }
    }

    if (filters.state && filters.state !== "all") {
      const safeState = sanitizePostgrestFilterValue(filters.state);
      if (safeState) query = query.ilike("state", safeState);
    }

    if (filters.district && filters.district !== "all") {
      const safeDistrict = sanitizePostgrestFilterValue(filters.district);
      if (safeDistrict) query = query.ilike("district", safeDistrict);
    }

    if (filters.city && filters.city !== "all") {
      const safeCity = sanitizePostgrestFilterValue(filters.city);
      if (safeCity) query = query.ilike("city", safeCity);
    }

    if (filters.pincode && filters.pincode.trim()) {
      query = query.eq("pincode", filters.pincode.trim());
    }

    if (filters.language && filters.language !== "all") {
      query = query.contains("languages", [filters.language]);
    }

    if (filters.minExperience !== undefined) {
      query = query.gte("years_experience", filters.minExperience);
    }

    if (filters.maxExperience !== undefined) {
      query = query.lte("years_experience", filters.maxExperience);
    }

    if (filters.availability && filters.availability !== "all") {
      query = query.eq("availability_status", filters.availability);
    }

    if (filters.profileType && filters.profileType !== "all") {
      query = query.eq("profile_type", filters.profileType);
    }

    if (filters.vendorType && filters.vendorType !== "all") {
      query = query.eq("vendor_type", filters.vendorType);
    }

    if (filters.stallType && filters.stallType !== "all") {
      query = query.eq("stall_type", filters.stallType);
    }

    if (filters.minKaamScore) {
      query = query.gte("kaamscore", filters.minKaamScore);
    }

    if (filters.limit) {
      query = query.limit(filters.limit);
    }

    if (filters.offset) {
      query = query.range(filters.offset, filters.offset + (filters.limit || 20) - 1);
    }

    let { data, error } = await query;
    if (error && (error.message.includes("profile_type does not exist") || error.message.includes("vendor_type does not exist") || error.message.includes("stall_type does not exist"))) {
      let fallbackQuery = supabase
        .from("worker_profiles")
        .select(`
          *,
          occupation:occupations(*)
        `)
        .eq("is_published", true)
        .order("kaamscore", { ascending: false });

      if (filters.search && filters.search.trim()) {
        const safeSearch = sanitizePostgrestFilterValue(filters.search);
        if (safeSearch) {
          const q = `%${safeSearch}%`;
          fallbackQuery = fallbackQuery.or(`headline.ilike.${q},bio.ilike.${q},city.ilike.${q}`);
        }
      }
      if (filters.state && filters.state !== "all") {
        const safeState = sanitizePostgrestFilterValue(filters.state);
        if (safeState) fallbackQuery = fallbackQuery.ilike("state", safeState);
      }
      if (filters.city && filters.city !== "all") {
        const safeCity = sanitizePostgrestFilterValue(filters.city);
        if (safeCity) fallbackQuery = fallbackQuery.ilike("city", safeCity);
      }
      if (filters.pincode && filters.pincode.trim()) {
        fallbackQuery = fallbackQuery.eq("pincode", filters.pincode.trim());
      }
      if (filters.limit) {
        fallbackQuery = fallbackQuery.limit(filters.limit);
      }
      const retryResult = await fallbackQuery;
      data = retryResult.data;
      error = retryResult.error;
    }

    if (error || (isDemoPersistenceAllowed() && (!data || data.length === 0 || (data[0] && !(data[0] as any).profile_type)))) {
      if (isDemoPersistenceAllowed()) {
        if (error) {
          console.warn("[getPublishedWorkerProfiles] Remote DB unavailable in local/demo mode; returning local & sample dataset");
        }
        return getMockWorkerProfiles(filters);
      }
      if (error) {
        console.error("Error fetching published worker profiles:", error);
        throw error;
      }
    }

    return (data as unknown as WorkerProfile[]) || [];
  } catch (err: any) {
    if (isDemoPersistenceAllowed()) {
      console.warn("[getPublishedWorkerProfiles] Query exception in local/demo mode; falling back to local dataset");
      return getMockWorkerProfiles(filters);
    }
    throw err;
  }
}

/**
 * Fetch a worker profile by unique slug.
 */
export async function getWorkerProfileBySlug(slug: string): Promise<WorkerProfileWithRelations | null> {
  const isStrictLiveProduction =
    process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();

  if (isDemoPersistenceAllowed()) {
    const localWp = localDemoStore.findWorkerProfileBySlugOrId(slug);
    if (localWp) {
      return {
        id: localWp.id,
        user_id: localWp.user_id,
        registry_id: localWp.registry_id,
        slug: localWp.slug,
        occupation_id: "11111111-1111-1111-1111-111111111101",
        headline: localWp.headline || localWp.occupation,
        bio: localWp.bio,
        years_experience: localWp.years_experience,
        hourly_rate: 150.0,
        daily_rate_min: localWp.daily_rate_min || 800,
        daily_rate_max: localWp.daily_rate_max || 1500,
        city: localWp.city,
        state: localWp.state,
        pincode: localWp.pincode,
        service_radius_km: 30,
        languages: localWp.languages,
        kaamscore: localWp.kaamscore,
        kaamscore_level: localWp.kaamscore_level,
        aadhaar_verified: false,
        digilocker_linked: false,
        is_published: localWp.is_published,
        availability_status: localWp.availability_status,
        travel_willingness: "adjacent_districts" as const,
        created_at: localWp.created_at,
        updated_at: localWp.updated_at,
      };
    }
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction) {
      throw new Error("FATAL DATABASE CONFIGURATION: Supabase is unconfigured in production. Cannot query worker profile.");
    }
    const demo = FEATURED_PROFESSIONALS.find((p) => {
      const pSlug =
        p.fullName.toLowerCase().replace(/\s+/g, "-") +
        "-" +
        p.location.city.toLowerCase();
      return pSlug === slug || p.id === slug || p.registryId === slug;
    });

    if (!demo) {
      return null;
    }

    return {
      id: demo.id,
      user_id: `33333333-3333-3333-3333-33333333000${demo.id.slice(-1)}`,
      registry_id: demo.registryId,
      slug: slug || "rameshwar-sharma-jaipur",
      occupation_id: "11111111-1111-1111-1111-111111111101",
      headline: demo.primaryTrade,
      bio: demo.bio,
      years_experience: demo.yearsExperience,
      hourly_rate: 150.0,
      daily_rate_min: demo.dailyRateEstimate?.min || 1100,
      daily_rate_max: demo.dailyRateEstimate?.max || 1700,
      city: demo.location.city,
      state: demo.location.state,
      pincode: demo.location.pincode,
      service_radius_km: 30,
      languages: demo.languages,
      kaamscore: demo.kaamScore.totalScore,
      kaamscore_level: demo.kaamScore.level,
      aadhaar_verified: demo.aadhaarVerified,
      digilocker_linked: demo.digiLockerLinked,
      is_published: true,
      availability_status: (demo.availabilityStatus as any) || "available",
      travel_willingness: "adjacent_districts" as const,
      created_at: demo.createdAt,
      updated_at: demo.updatedAt,
      occupation: {
        id: "11111111-1111-1111-1111-111111111101",
        name: demo.primaryTrade.split("&")[0].trim(),
        hindi_name: "विद्युत एवं सौर ऊर्जा",
        slug: "electrical-solar",
        description: demo.primaryTrade,
        nsqf_level: 4,
        icon_name: "Zap",
        is_active: true,
        created_at: new Date().toISOString(),
      },
    };
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("worker_profiles")
    .select(`
      *,
      occupation:occupations(*),
      portfolio(*),
      reviews(*),
      work_records(*)
    `)
    .eq("slug", slug)
    .single();

  if (error || !data) return null;
  return data as unknown as WorkerProfileWithRelations;
}

/**
 * Fetch a worker profile by ID.
 */
export async function getWorkerProfileById(id: string): Promise<WorkerProfile | null> {
  if (!isConfigured.supabase) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("FATAL DATABASE CONFIGURATION: Supabase is unconfigured in production. Cannot query worker profile.");
    }
    const p = await getWorkerProfileBySlug("rameshwar-sharma-jaipur");
    return p;
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("worker_profiles")
    .select("*")
    .eq("id", id)
    .single();

  if (error || !data) return null;
  return data;
}

/**
 * Update worker profile details (headline, bio, rates, service radius, languages).
 * Worker self-sovereignty: ensures worker owns and controls their profile.
 */
export async function updateWorkerProfile(
  id: string,
  updates: Partial<WorkerProfile>
): Promise<WorkerProfile | null> {
  if (!isConfigured.supabase) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("FATAL DATABASE CONFIGURATION: Supabase is unconfigured in production. Cannot update worker profile.");
    }
    const existing = await getWorkerProfileBySlug("rameshwar-sharma-jaipur");
    if (!existing) return null;
    return {
      ...existing,
      ...updates,
      updated_at: new Date().toISOString(),
    };
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("worker_profiles")
    .update({
      ...updates,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .select("*")
    .single();

  if (error) {
    console.error("Error updating worker profile:", error);
    throw error;
  }

  return data;
}

/**
 * Toggle publish status of the worker profile.
 * When is_published is false, profile is hidden from all public explore searches.
 */
export async function setWorkerPublished(
  id: string,
  isPublished: boolean
): Promise<boolean> {
  if (!isConfigured.supabase) {
    return true;
  }

  const supabase = await createServerSupabaseClient();
  const { error } = await supabase
    .from("worker_profiles")
    .update({
      is_published: isPublished,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id);

  if (error) {
    console.error("Error setting worker publish status:", error);
    throw error;
  }

  return true;
}

/**
 * Update worker availability status ("available" | "on_site" | "unavailable").
 */
export async function updateWorkerAvailability(
  id: string,
  status: "available" | "on_site" | "unavailable"
): Promise<boolean> {
  if (!isConfigured.supabase) {
    return true;
  }

  const supabase = await createServerSupabaseClient();
  const { error } = await supabase
    .from("worker_profiles")
    .update({
      availability_status: status,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id);

  if (error) {
    console.error("Error updating availability status:", error);
    throw error;
  }

  return true;
}

/**
 * Add a skill to the worker profile.
 */
export async function addWorkerSkill(
  workerProfileId: string,
  skillId: string,
  isPrimary: boolean = false
) {
  if (!isConfigured.supabase) {
    return {
      id: `ws-${Date.now()}`,
      worker_profile_id: workerProfileId,
      skill_id: skillId,
      is_primary: isPrimary,
      verified_by_peer_count: 0,
      created_at: new Date().toISOString(),
    };
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("worker_skills")
    .insert({
      worker_profile_id: workerProfileId,
      skill_id: skillId,
      is_primary: isPrimary,
      verified_by_peer_count: 0,
    })
    .select("*")
    .single();

  if (error) {
    console.error("Error adding worker skill:", error);
    throw error;
  }

  return data;
}

/**
 * Remove a skill from the worker profile.
 */
export async function removeWorkerSkill(workerSkillId: string): Promise<boolean> {
  if (!isConfigured.supabase) {
    return true;
  }

  const supabase = await createServerSupabaseClient();
  const { error } = await supabase
    .from("worker_skills")
    .delete()
    .eq("id", workerSkillId);

  if (error) {
    console.error("Error removing worker skill:", error);
    throw error;
  }

  return true;
}
