import { createServerSupabaseClient } from "@/lib/supabase/server";
import { sanitizePostgrestFilterValue } from "@/lib/security/sanitize";
import { isConfigured, isIsolatedDemoEnvironment } from "@/lib/env";
import { WorkerProfile, Occupation, Skill, PortfolioItem, Review, WorkRecord } from "@/types/database.types";
import { FEATURED_PROFESSIONALS } from "@/lib/data/professionals";
import { isDemoPersistenceAllowed, localDemoStore } from "@/lib/demo/local-demo-store";
import { resolveLocalizedCategorySlugsForQuery } from "@/lib/constants/marketplace-categories";
import { resolveHonestTrustTier } from "@/lib/worker/trust-tier";
import { ServiceCoverageRegistry } from "@/lib/geo/service-coverage-registry";
import { MarketplaceSortOption } from "@/schemas/marketplace.schema";
import { AppError } from "@/lib/errors/app-error";

// Test-only outage simulator (strictly forbidden in live production)
let __testSimulateMarketplaceOutage = false;

export function __setTestMarketplaceOutage(enabled: boolean): void {
  if (process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment()) {
    throw new Error("FATAL: Test outage injection is forbidden in live production.");
  }
  __testSimulateMarketplaceOutage = enabled;
}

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
  availability?: "all" | "available" | "on_site" | "unavailable";
  minKaamScore?: number;
  sort?: MarketplaceSortOption;
  rolloutScope?: "all" | "pilot_only";
  limit?: number;
  offset?: number;
}

export interface PublishedWorkerPageResult {
  workers: WorkerProfile[];
  totalCount: number;
  limit: number;
  offset: number;
  hasMore: boolean;
  nextOffset: number | null;
  nextCursor: string | null;
  source: "supabase" | "demo_isolated";
}

export function encodeMarketplaceCursor(offset: number): string {
  return Buffer.from(JSON.stringify({ o: Math.max(0, Math.floor(offset)) }), "utf8").toString("base64url");
}

export function decodeMarketplaceCursor(cursor?: string): number | null {
  if (!cursor) return null;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as { o?: unknown };
    if (typeof parsed.o === "number" && Number.isInteger(parsed.o) && parsed.o >= 0 && parsed.o <= 10000) {
      return parsed.o;
    }
    return null;
  } catch {
    return null;
  }
}

function resolveWorkerRolloutMetadata(city?: string | null, state?: string | null, pincode?: string | null): {
  isDispatchEligible: boolean;
  rolloutZone: string | null;
} {
  const coverage = ServiceCoverageRegistry.resolveCapabilities({
    city: city || undefined,
    state: state || undefined,
    pincode: pincode || undefined,
  });
  const isDispatchEligible = Boolean(coverage.capabilities.dispatch_access);
  let rolloutZone: string | null = null;
  if (isDispatchEligible) {
    const cityLower = (city || "").toLowerCase();
    if (cityLower.includes("shillong") || (pincode || "").startsWith("793")) {
      rolloutZone = "Shillong Urban";
    } else {
      rolloutZone = "Guwahati Urban";
    }
  }
  return { isDispatchEligible, rolloutZone };
}

function sortMarketplaceWorkers<T extends Record<string, any>>(
  items: T[],
  sort: MarketplaceSortOption = "recommended"
): T[] {
  const availabilityRank = (status?: string | null): number => {
    if (status === "available") return 0;
    if (status === "on_site") return 1;
    return 2;
  };
  const verificationRank = (w: Record<string, any>): number => {
    if (w.aadhaar_verified || w.digilocker_linked) return 3;
    if (w.phone_verification_status === "sms_verified") return 2;
    if (w.phone_verification_status === "sandbox_verified") return 1;
    return 0;
  };

  return [...items].sort((a, b) => {
    switch (sort) {
      case "score":
        return (Number(b.kaamscore) || 0) - (Number(a.kaamscore) || 0);
      case "experience":
        return (Number(b.years_experience) || 0) - (Number(a.years_experience) || 0);
      case "rate_asc": {
        const aMin = Number(a.daily_rate_min) || Number.MAX_SAFE_INTEGER;
        const bMin = Number(b.daily_rate_min) || Number.MAX_SAFE_INTEGER;
        return aMin - bMin || (Number(b.kaamscore) || 0) - (Number(a.kaamscore) || 0);
      }
      case "rate_desc": {
        const aMax = Number(a.daily_rate_max ?? a.daily_rate_min) || 0;
        const bMax = Number(b.daily_rate_max ?? b.daily_rate_min) || 0;
        return bMax - aMax || (Number(b.kaamscore) || 0) - (Number(a.kaamscore) || 0);
      }
      case "availability":
        return (
          availabilityRank(a.availability_status) - availabilityRank(b.availability_status) ||
          (Number(b.kaamscore) || 0) - (Number(a.kaamscore) || 0)
        );
      case "recommended":
      default: {
        // Real onboarded workers in pilot zones & higher authoritative verification first, then availability & score
        const pilotDiff = (b.isDispatchEligible ? 1 : 0) - (a.isDispatchEligible ? 1 : 0);
        if (pilotDiff !== 0) return pilotDiff;
        const verDiff = verificationRank(b) - verificationRank(a);
        if (verDiff !== 0) return verDiff;
        const availDiff = availabilityRank(a.availability_status) - availabilityRank(b.availability_status);
        if (availDiff !== 0) return availDiff;
        return (Number(b.kaamscore) || 0) - (Number(a.kaamscore) || 0);
      }
    }
  });
}

export interface WorkerProfileWithRelations extends WorkerProfile {
  occupation?: Occupation;
  skills?: Skill[];
  portfolio?: PortfolioItem[];
  reviews?: Review[];
  work_records?: WorkRecord[];
}

/**
 * Returns isolated local + sample published worker profiles strictly for local dev & demo environments.
 * NEVER invoked in strict live production.
 */
function getMockWorkerProfilesPage(filters: WorkerFilterParams): PublishedWorkerPageResult {
  const localPublished = isDemoPersistenceAllowed()
    ? localDemoStore.listPublishedWorkerProfiles().map((wp) => {
        const rollout = resolveWorkerRolloutMetadata(wp.city, wp.state, wp.pincode);
        const honestTier = resolveHonestTrustTier({
          totalScore: wp.kaamscore,
          aadhaarVerified: false,
          digiLockerLinked: false,
          phoneVerificationStatus: wp.phone_verification_status,
        });
        return {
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
          daily_rate_min: wp.daily_rate_min ?? null,
          daily_rate_max: wp.daily_rate_max ?? null,
          city: wp.city,
          state: wp.state,
          district: wp.district,
          pincode: wp.pincode,
          service_radius_km: wp.service_radius_km ?? 25,
          languages: wp.languages,
          kaamscore: wp.kaamscore,
          kaamscore_level: wp.kaamscore_level,
          honestTier: honestTier.tier,
          aadhaar_verified: false,
          digilocker_linked: false,
          peerVerifiedCount: 0,
          is_published: true,
          availability_status: wp.availability_status,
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
          category_slug: wp.category_slug || "other-skilled-services",
          isDispatchEligible: rollout.isDispatchEligible,
          rolloutZone: rollout.rolloutZone,
          created_at: wp.created_at,
          updated_at: wp.updated_at,
          subTrades: wp.skills,
          photoUrl: wp.avatar_url ?? null,
          isDemoRecord: false,
        };
      })
    : [];

  let result: Record<string, any>[] = [
    ...localPublished,
    ...FEATURED_PROFESSIONALS.map((p) => {
      const rollout = resolveWorkerRolloutMetadata(p.location.city, p.location.state, p.location.pincode);
      const phoneStatus = (p as any).phoneVerificationStatus || "sandbox_verified";
      // Synthetic demo catalog entries never claim authoritative institutional, Aadhaar, or DigiLocker credentials
      return {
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
        district: (p.location as { district?: string }).district || null,
        pincode: p.location.pincode,
        service_radius_km: 25,
        languages: p.languages,
        kaamscore: p.kaamScore.totalScore,
        kaamscore_level: p.kaamScore.level,
        honestTier: "Demo Sample Profile",
        aadhaar_verified: false,
        digilocker_linked: false,
        peerVerifiedCount: 0,
        is_published: true,
        availability_status: p.availabilityStatus || "available",
        travel_willingness: "adjacent_districts" as const,
        profile_type: p.profileType || "service_professional",
        business_name: p.businessName || null,
        vendor_type: p.vendorType || null,
        stall_type: p.stallType || null,
        operating_hours: p.operatingHours || null,
        product_catalog: p.productCatalog || [],
        delivery_available: Boolean(p.deliveryAvailable),
        contact_preference: p.contactPreference || "phone",
        phone_verification_status: phoneStatus,
        category_slug: (p as any).categorySlug || "electrical",
        isDispatchEligible: rollout.isDispatchEligible,
        rolloutZone: rollout.rolloutZone,
        created_at: p.createdAt,
        updated_at: p.updatedAt,
        subTrades: p.subTrades,
        photoUrl: p.photoUrl,
        isDemoRecord: true,
      };
    }),
  ];

  if (filters.rolloutScope === "pilot_only") {
    result = result.filter((w) => Boolean(w.isDispatchEligible));
  }

  if (filters.profileType && filters.profileType !== "all") {
    result = result.filter(
      (w) => (w.profile_type || "service_professional") === filters.profileType
    );
  }

  if (filters.vendorType && filters.vendorType !== "all") {
    result = result.filter((w) => w.vendor_type === filters.vendorType);
  }

  if (filters.stallType && filters.stallType !== "all") {
    result = result.filter((w) => w.stall_type === filters.stallType);
  }

  if (filters.search && filters.search.trim()) {
    const q = filters.search.toLowerCase().trim();
    const localizedSlugs = new Set(resolveLocalizedCategorySlugsForQuery(q));
    result = result.filter(
      (w) =>
        (w.fullName || "").toLowerCase().includes(q) ||
        (w.headline || "").toLowerCase().includes(q) ||
        (w.bio || "").toLowerCase().includes(q) ||
        (w.city || "").toLowerCase().includes(q) ||
        (w.state || "").toLowerCase().includes(q) ||
        (w.district || "").toLowerCase().includes(q) ||
        (w.pincode || "").includes(q) ||
        (w.registry_id || "").toLowerCase().includes(q) ||
        (Array.isArray(w.subTrades) &&
          w.subTrades.some((s: string) => s.toLowerCase().includes(q))) ||
        (localizedSlugs.size > 0 && localizedSlugs.has(String(w.category_slug || "")))
    );
  }

  if (filters.categorySlug && filters.categorySlug !== "all") {
    const q = filters.categorySlug.toLowerCase().replace(/-/g, " ");
    result = result.filter(
      (w) =>
        w.category_slug === filters.categorySlug ||
        (w.headline || "").toLowerCase().includes(q) ||
        (Array.isArray(w.subTrades) &&
          w.subTrades.some((s: string) => s.toLowerCase().includes(q)))
    );
  }

  if (filters.subcategory && filters.subcategory !== "all") {
    const sub = filters.subcategory.toLowerCase().trim();
    const subTokens = sub.split(/[\s&/]+/).filter((t) => t.length >= 3);
    result = result.filter(
      (w) =>
        (w.headline || "").toLowerCase().includes(sub) ||
        (w.bio || "").toLowerCase().includes(sub) ||
        (Array.isArray(w.subTrades) &&
          w.subTrades.some((s: string) => s.toLowerCase().includes(sub))) ||
        (subTokens.length > 0 &&
          subTokens.some(
            (tok) =>
              (w.headline || "").toLowerCase().includes(tok) ||
              (Array.isArray(w.subTrades) &&
                w.subTrades.some((s: string) => s.toLowerCase().includes(tok)))
          ))
    );
  }

  if (filters.phoneVerificationStatus && filters.phoneVerificationStatus !== "all") {
    if (filters.phoneVerificationStatus === "verified_any") {
      result = result.filter(
        (w) =>
          w.phone_verification_status === "sms_verified" ||
          w.phone_verification_status === "sandbox_verified"
      );
    } else {
      result = result.filter(
        (w) => w.phone_verification_status === filters.phoneVerificationStatus
      );
    }
  }

  if (filters.skill && filters.skill !== "all") {
    const sk = filters.skill.toLowerCase();
    result = result.filter(
      (w) =>
        (w.headline || "").toLowerCase().includes(sk) ||
        (Array.isArray(w.subTrades) &&
          w.subTrades.some((s: string) => s.toLowerCase().includes(sk)))
    );
  }

  if (filters.state && filters.state !== "all") {
    result = result.filter(
      (w) => (w.state || "").toLowerCase() === filters.state!.toLowerCase()
    );
  }

  if (filters.district && filters.district !== "all") {
    result = result.filter(
      (w) => (w.district || "").toLowerCase() === filters.district!.toLowerCase()
    );
  }

  if (filters.city && filters.city !== "all") {
    result = result.filter(
      (w) => (w.city || "").toLowerCase() === filters.city!.toLowerCase()
    );
  }

  if (filters.pincode && filters.pincode.trim()) {
    result = result.filter((w) => w.pincode === filters.pincode!.trim());
  }

  if (filters.language && filters.language !== "all") {
    const langLower = filters.language.toLowerCase();
    result = result.filter(
      (w) =>
        Array.isArray(w.languages) &&
        w.languages.some((l: string) => l.toLowerCase().includes(langLower))
    );
  }

  if (filters.minExperience !== undefined) {
    result = result.filter((w) => (w.years_experience || 0) >= filters.minExperience!);
  }

  if (filters.maxExperience !== undefined) {
    result = result.filter((w) => (w.years_experience || 0) <= filters.maxExperience!);
  }

  if (filters.availability && filters.availability !== "all") {
    result = result.filter((w) => w.availability_status === filters.availability);
  }

  if (filters.minKaamScore) {
    result = result.filter((w) => (w.kaamscore || 0) >= filters.minKaamScore!);
  }

  const sorted = sortMarketplaceWorkers(result, filters.sort || "recommended");
  const totalCount = sorted.length;
  const limit = Math.min(Math.max(filters.limit || 24, 1), 100);
  const offset = Math.max(filters.offset || 0, 0);
  const sliced = sorted.slice(offset, offset + limit);
  const hasMore = offset + sliced.length < totalCount;
  const nextOffset = hasMore ? offset + sliced.length : null;

  return {
    workers: sliced as unknown as WorkerProfile[],
    totalCount,
    limit,
    offset,
    hasMore,
    nextOffset,
    nextCursor: nextOffset !== null ? encodeMarketplaceCursor(nextOffset) : null,
    source: "demo_isolated",
  };
}

/**
 * Fetch published, active worker profiles with pagination, sorting, rollout tagging,
 * and strict fail-closed production semantics (zero fabricated fallback on DB outage).
 */
export async function getPublishedWorkerProfilesPage(
  filters: WorkerFilterParams = {}
): Promise<PublishedWorkerPageResult> {
  const isStrictLiveProduction =
    process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();
  const limit = Math.min(Math.max(filters.limit || 24, 1), 100);
  const offset = Math.max(filters.offset || 0, 0);

  if (__testSimulateMarketplaceOutage) {
    throw new AppError(
      "Marketplace directory database is temporarily unreachable. Please retry shortly.",
      503,
      "DATABASE_UNAVAILABLE"
    );
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction) {
      throw new AppError(
        "Marketplace directory database is not configured for live production.",
        503,
        "DATABASE_UNAVAILABLE"
      );
    }
    return getMockWorkerProfilesPage(filters);
  }

  try {
    const supabase = await createServerSupabaseClient();
    const buildQuery = (withExtendedColumns: boolean) => {
      let query = supabase
        .from("worker_profiles")
        .select(
          `
          *,
          occupation:occupations(*),
          profile:profiles!inner(full_name, avatar_url, account_status)
        `,
          { count: "exact" }
        )
        .eq("is_published", true)
        .eq("profile.account_status", "active");

      // Server-side sort ordering
      switch (filters.sort) {
        case "experience":
          query = query
            .order("years_experience", { ascending: false })
            .order("kaamscore", { ascending: false });
          break;
        case "rate_asc":
          query = query
            .order("daily_rate_min", { ascending: true, nullsFirst: false })
            .order("kaamscore", { ascending: false });
          break;
        case "rate_desc":
          query = query
            .order("daily_rate_max", { ascending: false, nullsFirst: false })
            .order("kaamscore", { ascending: false });
          break;
        case "availability":
          query = query
            .order("availability_status", { ascending: true })
            .order("kaamscore", { ascending: false });
          break;
        case "score":
        case "recommended":
        default:
          query = query
            .order("kaamscore", { ascending: false })
            .order("years_experience", { ascending: false });
          break;
      }

      if (filters.search && filters.search.trim()) {
        const safeSearch = sanitizePostgrestFilterValue(filters.search);
        const localizedSlugs = resolveLocalizedCategorySlugsForQuery(filters.search);
        const orClauses: string[] = [];
        if (safeSearch) {
          const q = `%${safeSearch}%`;
          orClauses.push(`headline.ilike.${q}`, `bio.ilike.${q}`, `city.ilike.${q}`, `registry_id.ilike.${q}`);
        }
        if (withExtendedColumns && localizedSlugs.length > 0) {
          orClauses.push(`category_slug.in.(${localizedSlugs.join(",")})`);
        }
        if (orClauses.length > 0) {
          query = query.or(orClauses.join(","));
        }
      }

      if (withExtendedColumns) {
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
        if (filters.profileType && filters.profileType !== "all") {
          query = query.eq("profile_type", filters.profileType);
        }
        if (filters.vendorType && filters.vendorType !== "all") {
          query = query.eq("vendor_type", filters.vendorType);
        }
        if (filters.stallType && filters.stallType !== "all") {
          query = query.eq("stall_type", filters.stallType);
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

      if (filters.minKaamScore) {
        query = query.gte("kaamscore", filters.minKaamScore);
      }

      if (filters.rolloutScope === "pilot_only") {
        query = query.in("city", ["Guwahati", "Dispur", "Shillong"]);
      }

      return query.range(offset, offset + limit - 1);
    };

    let { data, count, error } = await buildQuery(true);
    if (
      error &&
      (error.message.includes("profile_type does not exist") ||
        error.message.includes("vendor_type does not exist") ||
        error.message.includes("stall_type does not exist") ||
        error.message.includes("category_slug does not exist"))
    ) {
      const retryResult = await buildQuery(false);
      data = retryResult.data;
      count = retryResult.count;
      error = retryResult.error;
    }

    if (error) {
      if (isDemoPersistenceAllowed() && !isStrictLiveProduction) {
        console.warn(
          "[getPublishedWorkerProfilesPage] Remote DB unavailable in local/demo mode; returning isolated demo dataset"
        );
        return getMockWorkerProfilesPage(filters);
      }
      console.error("[getPublishedWorkerProfilesPage] Production database error:", error);
      throw new AppError(
        "Unable to query professionals directory right now. Please retry shortly.",
        503,
        "DATABASE_UNAVAILABLE"
      );
    }

    // In isolated local/demo mode with empty remote table, fall back to isolated demo dataset.
    // In strict live production, an empty database truthfully returns 0 workers (NEVER fabricated profiles!).
    if (
      (!data || data.length === 0) &&
      isDemoPersistenceAllowed() &&
      !isStrictLiveProduction &&
      offset === 0
    ) {
      return getMockWorkerProfilesPage(filters);
    }

    const mapped = (data || [])
      .filter((row: any) => {
        const prof = Array.isArray(row.profile) ? row.profile[0] : row.profile;
        return !prof?.account_status || prof.account_status === "active";
      })
      .map((row: any) => {
        const prof = Array.isArray(row.profile) ? row.profile[0] : row.profile;
        const rollout = resolveWorkerRolloutMetadata(row.city, row.state, row.pincode);
        const phoneStatus = row.phone_verification_status || "not_verified";
        const honestTier = resolveHonestTrustTier({
          totalScore: Number(row.kaamscore) || 300,
          aadhaarVerified: Boolean(row.aadhaar_verified),
          digiLockerLinked: Boolean(row.digilocker_linked),
          phoneVerificationStatus: phoneStatus,
        });
        return {
          ...row,
          fullName: prof?.full_name || row.fullName || "Skilled Professional",
          photoUrl: prof?.avatar_url || row.photoUrl || null,
          honestTier: honestTier.tier,
          peerVerifiedCount: 0,
          isDispatchEligible: rollout.isDispatchEligible,
          rolloutZone: rollout.rolloutZone,
          isDemoRecord: false,
        };
      });

    const totalCount = typeof count === "number" ? count : offset + mapped.length;
    const hasMore = offset + mapped.length < totalCount;
    const nextOffset = hasMore ? offset + mapped.length : null;

    return {
      workers: mapped as unknown as WorkerProfile[],
      totalCount,
      limit,
      offset,
      hasMore,
      nextOffset,
      nextCursor: nextOffset !== null ? encodeMarketplaceCursor(nextOffset) : null,
      source: "supabase",
    };
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (isDemoPersistenceAllowed() && !isStrictLiveProduction) {
      console.warn(
        "[getPublishedWorkerProfilesPage] Query exception in local/demo mode; falling back to isolated dataset"
      );
      return getMockWorkerProfilesPage(filters);
    }
    throw new AppError(
      "Unable to load professionals directory right now. Please try again.",
      503,
      "DATABASE_UNAVAILABLE"
    );
  }
}

export async function getPublishedWorkerProfiles(
  filters: WorkerFilterParams = {}
): Promise<WorkerProfile[]> {
  const page = await getPublishedWorkerProfilesPage(filters);
  return page.workers;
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
      if (!localDemoStore.isWorkerAccountActive(localWp.user_id)) {
        return null;
      }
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
      profile:profiles!inner(account_status),
      occupation:occupations(*),
      portfolio(*),
      reviews(*),
      work_records(*)
    `)
    .eq("slug", slug)
    .eq("profile.account_status", "active")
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
