/**
 * KAAMSETU — Marketplace Discovery Domain Service
 * Orchestrates professional discovery queries, filter normalization, and 12-category browsing.
 */

import { assertServerOnly } from "@/server/guard/server-only";
import { MarketplaceRepository } from "@/server/database/repositories/marketplace.repository";
import { MarketplaceWorkerQuery } from "@/schemas/marketplace.schema";
import { WorkerFilterParams } from "@/lib/supabase/db/profiles";
import { SITE_CONFIG } from "@/lib/config/site";

assertServerOnly("src/server/services/marketplace.service");

const PRIVATE_WORKER_FIELDS = [
  "user_id",
  "phone",
  "email",
  "password_hash",
  "aadhaar_hash",
  "aadhaar_number",
  "mfa_secret",
  "mfa_encrypted_secret",
  "home_address",
  "street_address",
] as const;

function stripPrivateWorkerFields<T extends Record<string, unknown>>(worker: T): Omit<T, (typeof PRIVATE_WORKER_FIELDS)[number]> {
  const sanitized: Record<string, unknown> = { ...worker };
  for (const field of PRIVATE_WORKER_FIELDS) {
    delete sanitized[field];
  }
  return sanitized as Omit<T, (typeof PRIVATE_WORKER_FIELDS)[number]>;
}

export class MarketplaceService {
  public static async searchProfessionals(query: MarketplaceWorkerQuery) {
    const filters: WorkerFilterParams = {
      search: query.search,
      categorySlug: query.category,
      subcategory: query.subcategory,
      phoneVerificationStatus: query.phoneVerificationStatus || query.phoneStatus,
      profileType: query.profileType,
      vendorType: query.vendorType,
      stallType: query.stallType,
      skill: query.skill,
      state: query.state,
      district: query.district,
      city: query.city,
      pincode: query.pincode,
      language: query.language,
      minExperience: query.minExp,
      maxExperience: query.maxExp,
      availability: query.availability,
      minKaamScore: query.minScore,
      limit: query.limit ?? 24,
      offset: query.offset ?? 0,
    };

    const rawWorkers = await MarketplaceRepository.findPublishedProfessionals(filters);
    // Privacy defense-in-depth: strictly enforce is_published and strip private identifiers
    const workers = rawWorkers
      .filter((w) => w.is_published !== false)
      .map((w) => stripPrivateWorkerFields(w as unknown as Record<string, unknown>));

    return {
      workers,
      total: workers.length,
      filters: {
        search: filters.search,
        categorySlug: filters.categorySlug,
        profileType: filters.profileType,
        vendorType: filters.vendorType,
        stallType: filters.stallType,
        skill: filters.skill,
        state: filters.state,
        district: filters.district,
        city: filters.city,
        pincode: filters.pincode,
        minExperience: filters.minExperience,
        maxExperience: filters.maxExperience,
        availability: filters.availability,
      },
    };
  }

  public static getCategoryLookup(params: { slug?: string; query?: string }) {
    if (params.slug) {
      const category = MarketplaceRepository.findCategoryBySlug(params.slug);
      return {
        kind: "single" as const,
        found: Boolean(category),
        data: category ?? null,
        message: category ? undefined : `Category with slug '${params.slug}' not found`,
      };
    }

    if (params.query) {
      const matching = MarketplaceRepository.searchCategories(params.query);
      return {
        kind: "search" as const,
        data: matching,
        total: matching.length,
        query: params.query,
      };
    }

    const categories = MarketplaceRepository.listCategories();
    return {
      kind: "all" as const,
      data: categories,
      total: categories.length,
      rolloutClassification: SITE_CONFIG.operatingClassification,
      authorizedZones: [...SITE_CONFIG.authorizedDispatchZones],
    };
  }
}
