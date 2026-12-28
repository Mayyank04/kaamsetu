import { NextRequest } from "next/server";
import { requireContractor } from "@/lib/auth/server";
import {
  resolveContractorAccess,
  getContractorProjects,
  createContractorProject,
} from "@/lib/supabase/db/contractors";
import { hasContractorPermission } from "@/server/domain/contractor-rules";
import { createProjectSchema } from "@/schemas/contractor.schema";
import {
  handleApiError,
  createSuccessResponse,
  ValidationError,
  AuthorizationError,
  NotFoundError,
} from "@/lib/error/handler";

export async function GET() {
  try {
    const user = await requireContractor();
    const access = await resolveContractorAccess(user.id);
    if (!access) {
      return createSuccessResponse([]);
    }

    if (!hasContractorPermission(access.memberRole, "projects:read")) {
      throw new AuthorizationError("You do not have permission to view projects.");
    }

    const projects = await getContractorProjects(access.organization.id);
    return createSuccessResponse(projects);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireContractor();
    const access = await resolveContractorAccess(user.id);
    if (!access) {
      throw new NotFoundError("Contractor organization");
    }

    if (!hasContractorPermission(access.memberRole, "projects:write")) {
      throw new AuthorizationError("Your organization role does not permit creating projects.");
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      throw new ValidationError("Request payload must be a JSON object.");
    }

    const normalized = {
      ...body,
      budget:
        body.budget !== undefined && body.budget !== null && body.budget !== ""
          ? Number(body.budget)
          : null,
    };

    const parsed = createProjectSchema.safeParse(normalized);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid project details.",
        parsed.error.issues
      );
    }

    const project = await createContractorProject(access.organization.id, {
      title: parsed.data.title,
      client_name: parsed.data.clientName,
      location: parsed.data.location,
      description: parsed.data.description || null,
      budget: parsed.data.budget ?? null,
      start_date: parsed.data.startDate,
      end_date: parsed.data.endDate || null,
      status: parsed.data.status,
      staffing_requirements: parsed.data.staffingRequirements,
    });

    return createSuccessResponse(
      project,
      {
        message: "Contractor project created successfully.",
      },
      201
    );
  } catch (error) {
    return handleApiError(error);
  }
}
