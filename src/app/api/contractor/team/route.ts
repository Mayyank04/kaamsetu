import { NextRequest } from "next/server";
import { requireContractor } from "@/lib/auth/server";
import {
  resolveContractorAccess,
  listContractorTeamMembers,
  addContractorTeamMember,
  updateContractorTeamMember,
} from "@/lib/supabase/db/contractors";
import { hasContractorPermission } from "@/server/domain/contractor-rules";
import {
  addTeamMemberSchema,
  updateTeamMemberSchema,
} from "@/schemas/contractor.schema";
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
      throw new NotFoundError("Contractor organization");
    }

    if (!hasContractorPermission(access.memberRole, "team:read")) {
      throw new AuthorizationError("You do not have permission to view organization team members.");
    }

    const members = await listContractorTeamMembers(access.organization.id);
    return createSuccessResponse({
      members,
      memberRole: access.memberRole,
      entitlements: {
        effectiveTier: access.entitlements.effectiveTier,
        maxTeamMembers: access.entitlements.maxTeamMembers,
        canManageTeam: access.entitlements.canManageTeam,
      },
    });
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

    if (!hasContractorPermission(access.memberRole, "team:manage")) {
      throw new AuthorizationError("Only the organization owner can add team members.");
    }

    const body = await request.json().catch(() => null);
    const parsed = addTeamMemberSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid team member details.",
        parsed.error.issues
      );
    }

    if (!parsed.data.phone && !parsed.data.userId) {
      throw new ValidationError("Provide either a registered phone number or user ID for the team member.");
    }

    const member = await addContractorTeamMember({
      org: access.organization,
      actorUserId: user.id,
      targetPhone: parsed.data.phone,
      targetUserId: parsed.data.userId,
      targetName: parsed.data.fullName,
      memberRole: parsed.data.memberRole,
    });

    return createSuccessResponse(
      member,
      { message: `Team member added with ${parsed.data.memberRole} permissions.` },
      201
    );
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const user = await requireContractor();
    const access = await resolveContractorAccess(user.id);
    if (!access) {
      throw new NotFoundError("Contractor organization");
    }

    if (!hasContractorPermission(access.memberRole, "team:manage")) {
      throw new AuthorizationError("Only the organization owner can update team member roles or status.");
    }

    const body = await request.json().catch(() => null);
    const parsed = updateTeamMemberSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid team member update.",
        parsed.error.issues
      );
    }

    const updated = await updateContractorTeamMember({
      organizationId: access.organization.id,
      ownerId: access.organization.owner_id,
      memberId: parsed.data.memberId,
      memberRole: parsed.data.memberRole,
      status: parsed.data.status,
    });

    return createSuccessResponse(updated, {
      message:
        updated.status === "revoked"
          ? "Team member access revoked immediately."
          : "Team member role updated.",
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

    if (!hasContractorPermission(access.memberRole, "team:manage")) {
      throw new AuthorizationError("Only the organization owner can revoke team access.");
    }

    const { searchParams } = new URL(request.url);
    const memberId = searchParams.get("memberId");
    if (!memberId) {
      throw new ValidationError("memberId query parameter is required.");
    }

    const revoked = await updateContractorTeamMember({
      organizationId: access.organization.id,
      ownerId: access.organization.owner_id,
      memberId,
      status: "revoked",
    });

    return createSuccessResponse(revoked, {
      message: "Team member access revoked immediately.",
    });
  } catch (error) {
    return handleApiError(error);
  }
}
