import { NextRequest } from "next/server";
import { requireContractor } from "@/lib/auth/server";
import {
  resolveContractorAccess,
  listProjectCrew,
  assignCrewToProject,
  releaseProjectCrew,
} from "@/lib/supabase/db/contractors";
import { hasContractorPermission } from "@/server/domain/contractor-rules";
import { assignCrewSchema } from "@/schemas/contractor.schema";
import {
  handleApiError,
  createSuccessResponse,
  ValidationError,
  AuthorizationError,
  NotFoundError,
} from "@/lib/error/handler";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireContractor();
    const { id: projectId } = await params;

    const access = await resolveContractorAccess(user.id);
    if (!access) {
      // Return 404 to prevent cross-tenant project existence leak
      throw new NotFoundError("Project not found or inaccessible.");
    }

    if (!hasContractorPermission(access.memberRole, "projects:read")) {
      throw new AuthorizationError("You do not have permission to view project crew.");
    }

    const crew = await listProjectCrew(access.organization.id, projectId);
    return createSuccessResponse({ projectId, crew });
  } catch (err: unknown) {
    return handleApiError(err);
  }
}

export async function POST(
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

    if (!hasContractorPermission(access.memberRole, "crew:assign")) {
      throw new AuthorizationError("Your organization role does not permit assigning crew members.");
    }

    const body = await request.json().catch(() => null);
    const parsed = assignCrewSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "workforceId and assignedRole are required fields.",
        parsed.error.issues
      );
    }

    const assignment = await assignCrewToProject({
      organizationId: access.organization.id,
      projectId,
      workforceId: parsed.data.workforceId,
      assignedBy: user.id,
      assignedRole: parsed.data.assignedRole,
      startDate: parsed.data.startDate,
      endDate: parsed.data.endDate,
    });

    return createSuccessResponse(
      assignment,
      { message: "Consented worker assigned to project crew." },
      201
    );
  } catch (err: unknown) {
    return handleApiError(err);
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireContractor();
    const { id: projectId } = await params;
    const { searchParams } = new URL(request.url);
    const assignmentId = searchParams.get("assignmentId");

    if (!assignmentId) {
      throw new ValidationError("assignmentId query parameter required.");
    }

    const access = await resolveContractorAccess(user.id);
    if (!access) {
      throw new NotFoundError("Project not found or inaccessible.");
    }

    if (!hasContractorPermission(access.memberRole, "crew:assign")) {
      throw new AuthorizationError("Your organization role does not permit releasing crew members.");
    }

    await releaseProjectCrew(access.organization.id, projectId, assignmentId);
    return createSuccessResponse({ success: true, released: true });
  } catch (err: unknown) {
    return handleApiError(err);
  }
}
