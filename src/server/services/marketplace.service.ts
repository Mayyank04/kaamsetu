/**
 * KAAMSETU — Marketplace Discovery Domain Service
 * Orchestrates professional discovery queries, filter normalization, cursor/offset pagination,
 * server-side sorting, controlled rollout governance, and 12-category browsing.
 */

import { assertServerOnly } from "@/server/guard/server-only";
import { MarketplaceRepository } from "@/server/database/repositories/marketplace.repository";
import { MarketplaceWorkerQuery } from "@/schemas/marketplace.schema";
import {
  decodeMarketplaceCursor,
  WorkerFilterParams,
} from "@/lib/supabase/db/profiles";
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
  "account_status",
  "profile",
] as const;

function stripPrivateWorkerFields<T extends Record<string, unknown>>(
  worker: T
): Omit<T, (typeof PRIVATE_WORKER_FIELDS)[number]> {
  const sanitized: Record<string, unknown> = { ...worker };
  for (const field of PRIVATE_WORKER_FIELDS) {
    delete sanitized[field];
  }
  return sanitized as Omit<T, (typeof PRIVATE_WORKER_FIELDS)[number]>;
}

export class MarketplaceService {
  public static async searchProfessionals(query: MarketplaceWorkerQuery) {
    const limit = query.limit ?? 12;
    const cursorOffset = decodeMarketplaceCursor(query.cursor);
    const resolvedOffset =
      cursorOffset !== null
        ? cursorOffset
        : query.offset !== undefined
          ? query.offset
          : query.page !== undefined
            ? (query.page - 1) * limit
            : 0;
    const page = Math.floor(resolvedOffset / limit) + 1;

    const filters: WorkerFilterParams = {
      search: query.search || query.q,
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
      sort: query.sort ?? "recommended",
      rolloutScope: query.rolloutScope ?? "all",
      limit,
      offset: resolvedOffset,
    };

    const pageResult =
      await MarketplaceRepository.findPublishedProfessionalsPage(filters);

    // Privacy defense-in-depth: strictly enforce is_published + active status & strip private fields
    const workers = pageResult.workers
      .filter((w) => {
        const rec = w as unknown as Record<string, unknown>;
        if (rec.is_published === false) return false;
        const prof = rec.profile as { account_status?: string } | undefined;
        if (prof?.account_status && prof.account_status !== "active") {
          return false;
        }
        return true;
      })
      .map((w) =>
        stripPrivateWorkerFields(w as unknown as Record<string, unknown>)
      );

    return {
      workers,
      total: workers.length,
      totalCount: pageResult.totalCount,
      pagination: {
        page,
        limit: pageResult.limit,
        offset: pageResult.offset,
        totalCount: pageResult.totalCount,
        totalPages: Math.max(1, Math.ceil(pageResult.totalCount / pageResult.limit)),
        hasMore: pageResult.hasMore,
        nextOffset: pageResult.nextOffset,
        nextCursor: pageResult.nextCursor,
      },
      sort: filters.sort,
      rollout: {
        classification: SITE_CONFIG.operatingClassification,
        authorizedZones: [...SITE_CONFIG.authorizedDispatchZones],
        scopeApplied: filters.rolloutScope,
      },
      filters: {
        search: filters.search,
        categorySlug: filters.categorySlug,
        subcategory: filters.subcategory,
        phoneVerificationStatus: filters.phoneVerificationStatus,
        profileType: filters.profileType,
        vendorType: filters.vendorType,
        stallType: filters.stallType,
        skill: filters.skill,
        state: filters.state,
        district: filters.district,
        city: filters.city,
        pincode: filters.pincode,
        language: filters.language,
        minExperience: filters.minExperience,
        maxExperience: filters.maxExperience,
        availability: filters.availability,
        sort: filters.sort,
        rolloutScope: filters.rolloutScope,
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
        message: category
          ? undefined
          : `Category with slug '${params.slug}' not found`,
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
