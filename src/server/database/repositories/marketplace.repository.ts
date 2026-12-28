/**
 * KAAMSETU — Marketplace Repository
 * Encapsulates server-side reads for published worker discovery and structured service categories.
 */

import { assertServerOnly } from "@/server/guard/server-only";
import {
  getPublishedWorkerProfiles,
  getPublishedWorkerProfilesPage,
  PublishedWorkerPageResult,
  WorkerFilterParams,
} from "@/lib/supabase/db/profiles";
import {
  getAllCategories,
  getCategoryBySlug,
  searchCategories,
  MarketplaceCategory,
} from "@/lib/constants/marketplace-categories";
import { WorkerProfile } from "@/types/database.types";

assertServerOnly("src/server/database/repositories/marketplace.repository");

export class MarketplaceRepository {
  public static async findPublishedProfessionals(
    filters: WorkerFilterParams
  ): Promise<WorkerProfile[]> {
    return getPublishedWorkerProfiles(filters);
  }

  public static async findPublishedProfessionalsPage(
    filters: WorkerFilterParams
  ): Promise<PublishedWorkerPageResult> {
    return getPublishedWorkerProfilesPage(filters);
  }

  public static listCategories(): MarketplaceCategory[] {
    return getAllCategories();
  }

  public static findCategoryBySlug(slug: string): MarketplaceCategory | undefined {
    return getCategoryBySlug(slug);
  }

  public static searchCategories(query: string): MarketplaceCategory[] {
    return searchCategories(query);
  }
}
