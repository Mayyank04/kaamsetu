import { NextRequest } from "next/server";
import { requireContractor } from "@/lib/auth/server";
import {
  resolveContractorAccess,
  getContractorWorkforce,
  addWorkerToWorkforce,
  removeWorkerFromWorkforce,
} from "@/lib/supabase/db/contractors";
import { hasContractorPermission } from "@/server/domain/contractor-rules";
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
      return createSuccessResponse([], { message: "No contractor organization found." });
    }

    if (!hasContractorPermission(access.memberRole, "workforce:read")) {
      throw new AuthorizationError("You do not have permission to view workforce roster.");
    }

    const workforce = await getContractorWorkforce(access.organization.id);
    return createSuccessResponse(workforce);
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

    if (!hasContractorPermission(access.memberRole, "workforce:invite")) {
      throw new AuthorizationError("Your organization role does not permit modifying roster membership.");
    }

    const body = await request.json().catch(() => null);
    const workerProfileId = typeof body?.workerProfileId === "string" ? body.workerProfileId.trim() : "";
    const projectRole = typeof body?.projectRole === "string" ? body.projectRole.trim() : "Crew Member";
    const dailyWageRate =
      body?.dailyWageRate !== undefined && body?.dailyWageRate !== null && body?.dailyWageRate !== ""
        ? Number(body.dailyWageRate)
        : undefined;

    if (!workerProfileId) {
      throw new ValidationError("Worker Profile ID is required.");
    }

    // Strictly enforces two-sided worker consent (throws 403 WORKER_CONSENT_REQUIRED if no accepted invitation exists)
    const member = await addWorkerToWorkforce(
      access.organization.id,
      workerProfileId,
      projectRole || "Crew Member",
      dailyWageRate
    );

    return createSuccessResponse(member, {
      message: "Consented worker added to organization workforce roster.",
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const user = await requireContractor();
    const access = await resolveContractorAccess(user.id);
    if (!access) {
      throw new NotFoundError("Contractor organization");
    }

    if (!hasContractorPermission(access.memberRole, "workforce:remove")) {
      throw new AuthorizationError("Your organization role does not permit removing workers from the roster.");
    }

    const { searchParams } = new URL(request.url);
    const workerProfileId = searchParams.get("workerProfileId");
    const reason = searchParams.get("reason") || undefined;

    if (!workerProfileId) {
      throw new ValidationError("workerProfileId query parameter is required.");
    }

    const res = await removeWorkerFromWorkforce(
      access.organization.id,
      workerProfileId,
      user.id,
      reason
    );

    return createSuccessResponse(
      {
        success: true,
        removed: res.removed,
        releasedAssignments: res.releasedAssignments,
      },
      {
        message:
          "Worker removed from roster and active project assignments revoked. Worker's digital skill identity remains permanently intact.",
      }
    );
  } catch (error) {
    return handleApiError(error);
  }
}
