import { NextRequest } from "next/server";
import { requireContractor } from "@/lib/auth/server";
import {
  resolveContractorAccess,
  updateOrganizationOpportunityOrApplication,
} from "@/lib/supabase/db/contractors";
import { hasContractorPermission } from "@/server/domain/contractor-rules";
import { updateOpportunitySchema } from "@/schemas/contractor.schema";
import {
  handleApiError,
  createSuccessResponse,
  ValidationError,
  AuthorizationError,
  NotFoundError,
} from "@/lib/error/handler";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireContractor();
    const { id: opportunityId } = await params;

    const access = await resolveContractorAccess(user.id);
    if (!access) {
      throw new NotFoundError("Opportunity not found or inaccessible.");
    }

    if (!hasContractorPermission(access.memberRole, "opportunities:write")) {
      throw new AuthorizationError("Your organization role does not permit updating opportunities or applications.");
    }

    const body = await request.json().catch(() => null);
    const parsed = updateOpportunitySchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid opportunity or application update.",
        parsed.error.issues
      );
    }

    const result = await updateOrganizationOpportunityOrApplication({
      organizationId: access.organization.id,
      opportunityId,
      status: parsed.data.status,
      applicationId: parsed.data.applicationId,
      applicationStatus: parsed.data.applicationStatus,
    });

    return createSuccessResponse(result, {
      message: parsed.data.applicationId
        ? `Application marked as ${parsed.data.applicationStatus}.`
        : "Opportunity status updated.",
    });
  } catch (error) {
    return handleApiError(error);
  }
}
