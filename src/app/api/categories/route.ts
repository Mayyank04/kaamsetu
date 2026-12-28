import { createApiHandler, parseQueryParams } from "@/server/http/api-handler";
import { MarketplaceService } from "@/server/services/marketplace.service";
import { marketplaceCategoryQuerySchema } from "@/schemas/marketplace.schema";
import { createSuccessResponse } from "@/lib/errors";

export const GET = createApiHandler(
  async (request) => {
    const query = parseQueryParams(request, marketplaceCategoryQuerySchema);
    const result = MarketplaceService.getCategoryLookup({
      slug: query.slug,
      query: query.q || query.query,
    });

    if (result.kind === "single") {
      return createSuccessResponse(result.data, {
        found: result.found,
        ...(result.message ? { message: result.message } : {}),
      });
    }

    if (result.kind === "search") {
      return createSuccessResponse(result.data, {
        total: result.total,
        query: result.query,
      });
    }

    return createSuccessResponse(result.data, {
      total: result.total,
      rolloutClassification: result.rolloutClassification,
      authorizedZones: result.authorizedZones,
    });
  },
  {
    route: "/api/categories",
    cacheControl: "public, s-maxage=3600, stale-while-revalidate=86400",
  }
);
