import { NextRequest } from "next/server";
import {
  MARKETPLACE_CATEGORIES,
  getAllCategories,
  getCategoryBySlug,
  searchCategories,
} from "@/lib/constants/marketplace-categories";
import { createSuccessResponse, handleApiError } from "@/lib/error/handler";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const slug = searchParams.get("slug");
    const query = searchParams.get("q") || searchParams.get("query");

    if (slug) {
      const category = getCategoryBySlug(slug);
      if (!category) {
        return createSuccessResponse(null, {
          found: false,
          message: `Category with slug '${slug}' not found`,
        });
      }
      const res = createSuccessResponse(category, { found: true });
      res.headers.set("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
      return res;
    }

    if (query) {
      const matching = searchCategories(query);
      const res = createSuccessResponse(matching, {
        total: matching.length,
        query,
      });
      res.headers.set("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
      return res;
    }

    const categories = getAllCategories();
    const res = createSuccessResponse(categories, {
      total: categories.length,
      rolloutClassification: "CLASS_B_CONTROLLED_ROLLOUT",
      authorizedZones: ["Guwahati Urban", "Shillong Urban"],
    });
    res.headers.set("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
