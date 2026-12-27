import { NextRequest } from "next/server";
import {
  getInstitutions,
  getInstitutionById,
  getInstitutionalAggregateMetrics,
} from "@/lib/supabase/db/institutions";
import { AuthError, requireInstitution } from "@/lib/auth/server";
import { handleApiError, createSuccessResponse } from "@/lib/error/handler";

export async function GET(request: NextRequest) {
  try {
    const user = await requireInstitution();
    const { searchParams } = new URL(request.url);
    const district = searchParams.get("district") || undefined;
    const status = searchParams.get("status") || undefined;

    if (user.role !== "admin") {
      if (!user.institutionId) {
        throw new AuthError("Forbidden: Institutional account is not linked to an institution.", 403);
      }
      const [ownInstitution, aggregateMetrics] = await Promise.all([
        getInstitutionById(user.institutionId),
        getInstitutionalAggregateMetrics(),
      ]);
      return createSuccessResponse({
        institutions: ownInstitution ? [ownInstitution] : [],
        aggregateMetrics,
      });
    }

    const [institutions, aggregateMetrics] = await Promise.all([
      getInstitutions(district, status),
      getInstitutionalAggregateMetrics(),
    ]);

    return createSuccessResponse({
      institutions,
      aggregateMetrics,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
