import { NextRequest } from "next/server";
import { getInstitutions, getInstitutionCohorts } from "@/lib/supabase/db/institutions";
import { AuthError, requireInstitution, requireOwnedInstitution } from "@/lib/auth/server";
import { handleApiError, createSuccessResponse } from "@/lib/error/handler";

export async function GET(request: NextRequest) {
  try {
    const user = await requireInstitution();
    const { searchParams } = new URL(request.url);
    const requestedInstitutionId = searchParams.get("institutionId");

    if (user.role !== "admin") {
      const targetInstitutionId = requestedInstitutionId || user.institutionId || "";
      if (!targetInstitutionId) {
        throw new AuthError("Forbidden: Institutional account is not linked to an institution.", 403);
      }
      await requireOwnedInstitution(targetInstitutionId);
      const cohorts = await getInstitutionCohorts(targetInstitutionId);
      return createSuccessResponse(cohorts, { institutionId: targetInstitutionId });
    }

    // Admin path
    if (requestedInstitutionId) {
      const cohorts = await getInstitutionCohorts(requestedInstitutionId);
      return createSuccessResponse(cohorts, { institutionId: requestedInstitutionId });
    }

    const institutions = await getInstitutions();
    const targetId = institutions[0]?.id;
    if (!targetId) {
      return createSuccessResponse([], { institutionId: null });
    }
    const cohorts = await getInstitutionCohorts(targetId);

    return createSuccessResponse(cohorts, {
      institutionId: targetId,
      institutionName: institutions[0]?.name,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
