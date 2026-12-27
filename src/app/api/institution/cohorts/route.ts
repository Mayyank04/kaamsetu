import { NextRequest } from "next/server";
import {
  createInstitutionalCohort,
  getInstitutions,
  getInstitutionCohorts,
  resolveInstitutionAccess,
} from "@/lib/supabase/db/institutions";
import { AuthError, requireInstitution, requireOwnedInstitution } from "@/lib/auth/server";
import { hasInstitutionPermission } from "@/server/domain/institution-rules";
import { createCohortSchema } from "@/schemas/institution.schema";
import {
  handleApiError,
  createSuccessResponse,
  ValidationError,
  AuthorizationError,
} from "@/lib/error/handler";

export async function GET(request: NextRequest) {
  try {
    const user = await requireInstitution();
    const { searchParams } = new URL(request.url);
    const requestedInstitutionId = searchParams.get("institutionId");

    if (user.role !== "admin") {
      const access = await resolveInstitutionAccess(user.id);
      const effectiveId = access?.institution.id || user.institutionId || "";
      const targetInstitutionId = requestedInstitutionId || effectiveId;
      if (!effectiveId || !targetInstitutionId || targetInstitutionId !== effectiveId) {
        if (!targetInstitutionId) {
          throw new AuthError("Forbidden: Institutional account is not linked to an institution.", 403);
        }
        await requireOwnedInstitution(targetInstitutionId);
      }
      const cohorts = await getInstitutionCohorts(targetInstitutionId);
      return createSuccessResponse(cohorts, { institutionId: targetInstitutionId });
    }

    if (requestedInstitutionId) {
      const cohorts = await getInstitutionCohorts(requestedInstitutionId);
      return createSuccessResponse(cohorts, { institutionId: requestedInstitutionId });
    }

    const institutions = await getInstitutions();
    const targetId = institutions[0]?.id;
    if (!targetId) {
      return createSuccessResponse([], { institutionId: null });
    }
    const cohorts = await getInstitutionCohorts(targetId);

    return createSuccessResponse(cohorts, {
      institutionId: targetId,
      institutionName: institutions[0]?.name,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireInstitution();
    const access = await resolveInstitutionAccess(user.id);
    if (!access) {
      throw new AuthError("Forbidden: Institutional account is not linked to an institution.", 403);
    }
    if (!hasInstitutionPermission(access.memberRole, "cohorts:write")) {
      throw new AuthorizationError("Your verifier role does not permit creating training cohorts.");
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      throw new ValidationError("Request payload must be a JSON object.");
    }

    const normalized = {
      ...body,
      targetCapacity:
        body.targetCapacity !== undefined && body.targetCapacity !== null && body.targetCapacity !== ""
          ? Number(body.targetCapacity)
          : 30,
    };

    const parsed = createCohortSchema.safeParse(normalized);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid cohort details.",
        parsed.error.issues
      );
    }

    const cohort = await createInstitutionalCohort({
      institutionId: access.institution.id,
      name: parsed.data.name,
      trade: parsed.data.trade,
      targetCapacity: parsed.data.targetCapacity,
      startDate: parsed.data.startDate,
      endDate: parsed.data.endDate ?? null,
    });

    return createSuccessResponse(
      cohort,
      { message: "Vocational training cohort created successfully." },
      201
    );
  } catch (error) {
    return handleApiError(error);
  }
}
