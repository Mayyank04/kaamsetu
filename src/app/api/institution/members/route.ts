import { NextRequest } from "next/server";
import { requireInstitution } from "@/lib/auth/server";
import {
  addInstitutionMember,
  listInstitutionMembers,
  resolveInstitutionAccess,
  updateInstitutionMember,
} from "@/lib/supabase/db/institutions";
import { hasInstitutionPermission } from "@/server/domain/institution-rules";
import {
  addInstitutionMemberSchema,
  updateInstitutionMemberSchema,
} from "@/schemas/institution.schema";
import {
  handleApiError,
  createSuccessResponse,
  ValidationError,
  AuthorizationError,
  NotFoundError,
} from "@/lib/error/handler";

export async function GET() {
  try {
    const user = await requireInstitution();
    const access = await resolveInstitutionAccess(user.id);
    if (!access) {
      throw new NotFoundError("Institution");
    }

    if (!hasInstitutionPermission(access.memberRole, "members:read")) {
      throw new AuthorizationError("You do not have permission to view authorized verifiers.");
    }

    const members = await listInstitutionMembers(access.institution.id);
    return createSuccessResponse({ members, memberRole: access.memberRole });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireInstitution();
    const access = await resolveInstitutionAccess(user.id);
    if (!access) {
      throw new NotFoundError("Institution");
    }

    if (!hasInstitutionPermission(access.memberRole, "members:manage")) {
      throw new AuthorizationError("Only the Institution Owner can add authorized verifier members.");
    }

    const body = await request.json().catch(() => null);
    const parsed = addInstitutionMemberSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid verifier member details.",
        parsed.error.issues
      );
    }

    if (!parsed.data.phone && !parsed.data.userId) {
      throw new ValidationError("Provide either a registered mobile number or user ID for the verifier.");
    }

    const created = await addInstitutionMember({
      institution: access.institution,
      actorUserId: user.id,
      actorName: user.fullName,
      targetPhone: parsed.data.phone,
      targetUserId: parsed.data.userId,
      targetName: parsed.data.fullName,
      designation: parsed.data.designation,
      memberRole: parsed.data.memberRole,
    });

    return createSuccessResponse(
      created,
      { message: `Verifier added with ${parsed.data.memberRole} authorization.` },
      201
    );
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const user = await requireInstitution();
    const access = await resolveInstitutionAccess(user.id);
    if (!access) {
      throw new NotFoundError("Institution");
    }

    if (!hasInstitutionPermission(access.memberRole, "members:manage")) {
      throw new AuthorizationError("Only the Institution Owner can update verifier roles or revoke access.");
    }

    const body = await request.json().catch(() => null);
    const parsed = updateInstitutionMemberSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid verifier member update.",
        parsed.error.issues
      );
    }

    const updated = await updateInstitutionMember({
      institutionId: access.institution.id,
      ownerUserId: access.institution.user_id,
      actorUserId: user.id,
      actorName: user.fullName,
      memberId: parsed.data.memberId,
      memberRole: parsed.data.memberRole,
      designation: parsed.data.designation,
      status: parsed.data.status,
    });

    return createSuccessResponse(updated, {
      message:
        updated.status === "revoked"
          ? "Verifier access revoked immediately."
          : "Verifier member updated.",
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const user = await requireInstitution();
    const access = await resolveInstitutionAccess(user.id);
    if (!access) {
      throw new NotFoundError("Institution");
    }

    if (!hasInstitutionPermission(access.memberRole, "members:manage")) {
      throw new AuthorizationError("Only the Institution Owner can revoke verifier access.");
    }

    const { searchParams } = new URL(request.url);
    const memberId = searchParams.get("memberId");
    if (!memberId) {
      throw new ValidationError("memberId query parameter is required.");
    }

    const revoked = await updateInstitutionMember({
      institutionId: access.institution.id,
      ownerUserId: access.institution.user_id,
      actorUserId: user.id,
      actorName: user.fullName,
      memberId,
      status: "revoked",
    });

    return createSuccessResponse(revoked, {
      message: "Verifier access revoked immediately.",
    });
  } catch (error) {
    return handleApiError(error);
  }
}
