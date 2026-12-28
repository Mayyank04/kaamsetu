import { requireInstitution } from "@/lib/auth/server";
import {
  listInstitutionAuditHistory,
  resolveInstitutionAccess,
} from "@/lib/supabase/db/institutions";
import { hasInstitutionPermission } from "@/server/domain/institution-rules";
import {
  handleApiError,
  createSuccessResponse,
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

    if (!hasInstitutionPermission(access.memberRole, "audit:read")) {
      throw new AuthorizationError("You do not have permission to view verification audit history.");
    }

    const events = await listInstitutionAuditHistory(access.institution.id);
    return createSuccessResponse({ events, institutionId: access.institution.id });
  } catch (error) {
    return handleApiError(error);
  }
}
