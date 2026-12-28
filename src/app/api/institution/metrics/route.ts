import { NextRequest } from "next/server";
import {
  getInstitutions,
  getInstitutionDashboardData,
  getInstitutionalAggregateMetrics,
  resolveInstitutionAccess,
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
      const access = await resolveInstitutionAccess(user.id);
      const effectiveId = access?.institution.id || user.institutionId;
      if (!effectiveId) {
        throw new AuthError("Forbidden: Institutional account is not linked to an institution.", 403);
      }
      const dashboard = await getInstitutionDashboardData(user.id);
      const aggregateMetrics =
        dashboard?.aggregateMetrics || (await getInstitutionalAggregateMetrics(effectiveId));

      return createSuccessResponse({
        institutions: dashboard?.institution ? [dashboard.institution] : [],
        analytics: dashboard?.analytics || null,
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
