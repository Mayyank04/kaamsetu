import { NextRequest } from "next/server";
import { requireAuthenticatedUser, requireInstitution } from "@/lib/auth/server";
import {
  createInstitutionalAssessment,
  listInstitutionAssessments,
  resolveInstitutionAccess,
} from "@/lib/supabase/db/institutions";
import { hasInstitutionPermission } from "@/server/domain/institution-rules";
import { createAssessmentSchema } from "@/schemas/institution.schema";
import { isDemoPersistenceAllowed, localDemoStore } from "@/lib/demo/local-demo-store";
import {
  handleApiError,
  createSuccessResponse,
  ValidationError,
  AuthorizationError,
  NotFoundError,
} from "@/lib/error/handler";

export async function GET() {
  try {
    const user = await requireAuthenticatedUser();

    if (user.role === "worker") {
      const wpId =
        user.workerProfileId ||
        (isDemoPersistenceAllowed()
          ? localDemoStore.findWorkerProfileByUserId(user.id)?.id || null
          : null);
      if (!wpId) return createSuccessResponse({ assessments: [] });
      if (isDemoPersistenceAllowed()) {
        const rows = localDemoStore.listWorkerAssessments(wpId).map((a) => ({
          ...a,
          evidenceItems: localDemoStore.listAssessmentEvidence(a.id),
        }));
        return createSuccessResponse({ assessments: rows });
      }
      return createSuccessResponse({ assessments: [] });
    }

    if (user.role !== "institution" && user.role !== "admin") {
      throw new AuthorizationError("You do not have permission to view institutional assessments.");
    }

    const access = await resolveInstitutionAccess(user.id);
    if (!access) {
      throw new NotFoundError("Institution");
    }

    if (!hasInstitutionPermission(access.memberRole, "assessments:read")) {
      throw new AuthorizationError("Your verifier role cannot view assessments.");
    }

    const assessments = await listInstitutionAssessments(access.institution.id);
    return createSuccessResponse({ assessments });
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

    if (!hasInstitutionPermission(access.memberRole, "assessments:write")) {
      throw new AuthorizationError("Your verifier role does not permit creating skill assessments.");
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      throw new ValidationError("Request payload must be a JSON object.");
    }

    const normalized = {
      ...body,
      nsqfLevel: body.nsqfLevel !== undefined ? Number(body.nsqfLevel) : 4,
      score:
        body.score !== undefined && body.score !== null && body.score !== ""
          ? Number(body.score)
          : null,
    };

    const parsed = createAssessmentSchema.safeParse(normalized);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid assessment details.",
        parsed.error.issues
      );
    }

    const assessment = await createInstitutionalAssessment({
      institutionId: access.institution.id,
      cohortId: parsed.data.cohortId ?? null,
      workerProfileId: parsed.data.workerProfileId,
      tradeTitle: parsed.data.tradeTitle,
      nsqfLevel: parsed.data.nsqfLevel,
      assessmentReference: parsed.data.assessmentReference,
      isSensitiveAttestation: parsed.data.isSensitiveAttestation,
      evidenceOrigin: parsed.data.evidenceOrigin,
      workerConsentGranted: parsed.data.workerConsentGranted,
      score: parsed.data.score ?? null,
      practicalPassed: parsed.data.practicalPassed,
      actorUserId: user.id,
      actorRole: access.memberRole,
      actorName: user.fullName,
    });

    return createSuccessResponse(
      { assessment },
      {
        message: assessment.requires_dual_approval
          ? "Sensitive skill assessment created. Two distinct authorized verifiers must approve before credential issuance."
          : "Skill assessment created. Submit evidence and complete verifier review to approve.",
      },
      201
    );
  } catch (error) {
    return handleApiError(error);
  }
}
