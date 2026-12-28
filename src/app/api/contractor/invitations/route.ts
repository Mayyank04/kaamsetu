import { NextRequest } from "next/server";
import { requireContractor } from "@/lib/auth/server";
import { resolveContractorAccess } from "@/lib/supabase/db/contractors";
import {
  createWorkforceInvitation,
  getOrganizationInvitations,
} from "@/lib/supabase/db/invitations";
import { hasContractorPermission } from "@/server/domain/contractor-rules";
import { createInvitationSchema } from "@/schemas/contractor.schema";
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

    if (!hasContractorPermission(access.memberRole, "workforce:read")) {
      throw new AuthorizationError("You do not have permission to view invitations.");
    }

    const invitations = await getOrganizationInvitations(access.organization.id);
    return createSuccessResponse(invitations);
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
      throw new AuthorizationError("Your organization role does not permit inviting workers.");
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      throw new ValidationError("Request payload must be a JSON object.");
    }

    const normalizedPayload = {
      ...body,
      proposedDailyWage:
        body.proposedDailyWage !== undefined && body.proposedDailyWage !== null && body.proposedDailyWage !== ""
          ? Number(body.proposedDailyWage)
          : undefined,
      expiresInDays:
        body.expiresInDays !== undefined && body.expiresInDays !== null && body.expiresInDays !== ""
          ? Number(body.expiresInDays)
          : undefined,
    };

    const parsed = createInvitationSchema.safeParse(normalizedPayload);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid invitation payload.",
        parsed.error.issues
      );
    }

    const invitation = await createWorkforceInvitation({
      organizationId: access.organization.id,
      workerProfileId: parsed.data.workerProfileId,
      invitedBy: user.id,
      proposedRole: parsed.data.proposedRole,
      proposedDailyWage: parsed.data.proposedDailyWage ?? undefined,
      message: parsed.data.message ?? undefined,
      expiresInDays: parsed.data.expiresInDays,
    });

    return createSuccessResponse(
      invitation,
      {
        message: "Workforce invitation sent. The worker must explicitly accept before joining your roster.",
      },
      201
    );
  } catch (error) {
    return handleApiError(error);
  }
}
