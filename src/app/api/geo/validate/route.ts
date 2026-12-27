import { createApiHandler, parseJsonBody } from "@/server/http/api-handler";
import { AdministrationService } from "@/server/services/administration.service";
import { geoValidationRequestSchema } from "@/schemas/administration.schema";
import { createSuccessResponse } from "@/lib/errors";

export const dynamic = "force-dynamic";

/**
 * POST /api/geo/validate
 * Validates a location payload and returns the decoupled capability matrix.
 */
export const POST = createApiHandler(
  async (request) => {
    const input = await parseJsonBody(request, geoValidationRequestSchema, { maxBytes: 16 * 1024 });
    const { validation, meta } = AdministrationService.validateRegionalLocation(input);
    return createSuccessResponse(validation, meta);
  },
  { route: "/api/geo/validate" }
);
