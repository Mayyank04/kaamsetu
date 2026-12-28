import { NextRequest } from "next/server";
import { requireContractor } from "@/lib/auth/server";
import { resolveContractorAccess } from "@/lib/supabase/db/contractors";
import { revokeWorkforceInvitation } from "@/lib/supabase/db/invitations";
import { hasContractorPermission } from "@/server/domain/contractor-rules";
import {
  handleApiError,
  createSuccessResponse,
  AuthorizationError,
  NotFoundError,
} from "@/lib/error/handler";

async function handleRevoke(invitationId: string) {
  const user = await requireContractor();
  const access = await resolveContractorAccess(user.id);
  if (!access) {
    throw new NotFoundError("Contractor organization");
  }

  if (!hasContractorPermission(access.memberRole, "workforce:invite")) {
    throw new AuthorizationError("Your organization role does not permit revoking invitations.");
  }

  const revoked = await revokeWorkforceInvitation({
    invitationId,
    organizationId: access.organization.id,
    revokedBy: user.id,
  });

  return createSuccessResponse(revoked, {
    message: "Workforce invitation revoked. The worker can no longer accept this invitation.",
  });
}

export async function PATCH(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    return await handleRevoke(id);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    return await handleRevoke(id);
  } catch (error) {
    return handleApiError(error);
  }
}
