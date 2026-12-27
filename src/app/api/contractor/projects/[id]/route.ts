import { NextRequest } from "next/server";
import { requireContractor } from "@/lib/auth/server";
import {
  resolveContractorAccess,
  updateContractorProject,
} from "@/lib/supabase/db/contractors";
import { hasContractorPermission } from "@/server/domain/contractor-rules";
import { updateProjectSchema } from "@/schemas/contractor.schema";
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
    const { id: projectId } = await params;

    const access = await resolveContractorAccess(user.id);
    if (!access) {
      throw new NotFoundError("Project not found or inaccessible.");
    }

    if (!hasContractorPermission(access.memberRole, "projects:write")) {
      throw new AuthorizationError("Your organization role does not permit updating projects.");
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      throw new ValidationError("Request payload must be a JSON object.");
    }

    const normalized = {
      ...body,
      budget:
        body.budget === undefined
          ? undefined
          : body.budget === null || body.budget === ""
            ? null
            : Number(body.budget),
    };

    const parsed = updateProjectSchema.safeParse(normalized);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid project update.",
        parsed.error.issues
      );
    }

    const updated = await updateContractorProject({
      organizationId: access.organization.id,
      projectId,
      updates: {
        title: parsed.data.title,
        location: parsed.data.location,
        description: parsed.data.description,
        budget: parsed.data.budget,
        end_date: parsed.data.endDate,
        status: parsed.data.status,
        staffing_requirements: parsed.data.staffingRequirements,
      },
    });

    return createSuccessResponse(updated, {
      message: "Project updated successfully.",
    });
  } catch (error) {
    return handleApiError(error);
  }
}
