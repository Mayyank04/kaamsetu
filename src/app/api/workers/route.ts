import { createApiHandler, parseQueryParams } from "@/server/http/api-handler";
import { MarketplaceService } from "@/server/services/marketplace.service";
import { marketplaceWorkerQuerySchema } from "@/schemas/marketplace.schema";
import { createSuccessResponse } from "@/lib/errors";

export const GET = createApiHandler(
  async (request) => {
    const query = parseQueryParams(request, marketplaceWorkerQuerySchema);
    const result = await MarketplaceService.searchProfessionals(query);

    return createSuccessResponse(result.workers, {
      total: result.total,
      totalCount: result.totalCount,
      pagination: result.pagination,
      sort: result.sort,
      rollout: result.rollout,
      filters: result.filters,
    });
  },
  {
    route: "/api/workers",
    cacheControl: "public, s-maxage=60, stale-while-revalidate=300",
  }
);
