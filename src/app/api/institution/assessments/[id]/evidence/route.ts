import { NextRequest } from "next/server";
import { requireAuthenticatedUser, requireInstitution } from "@/lib/auth/server";
import {
  listAssessmentEvidenceScoped,
  resolveInstitutionAccess,
  submitAssessmentEvidence,
} from "@/lib/supabase/db/institutions";
import { hasInstitutionPermission } from "@/server/domain/institution-rules";
import { submitEvidenceSchema } from "@/schemas/institution.schema";
import { isDemoPersistenceAllowed, localDemoStore } from "@/lib/demo/local-demo-store";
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
    const user = await requireAuthenticatedUser();
    const { id: assessmentId } = await params;

    if (user.role === "admin") {
      const evidence = await listAssessmentEvidenceScoped({ assessmentId, isAdmin: true });
      return createSuccessResponse({ evidence });
    }

    if (user.role === "worker") {
      const wpId =
        user.workerProfileId ||
        (isDemoPersistenceAllowed()
          ? localDemoStore.findWorkerProfileByUserId(user.id)?.id || null
          : null);
      if (!wpId) {
        throw new AuthorizationError("Forbidden: Worker profile not found.");
      }
      const evidence = await listAssessmentEvidenceScoped({
        assessmentId,
        workerProfileId: wpId,
      });
      return createSuccessResponse({ evidence });
    }

    if (user.role === "institution") {
      const access = await resolveInstitutionAccess(user.id);
      if (!access || !hasInstitutionPermission(access.memberRole, "evidence:read")) {
        throw new AuthorizationError("Forbidden: Active institutional verifier membership required to inspect evidence.");
      }
      const evidence = await listAssessmentEvidenceScoped({
        assessmentId,
        institutionId: access.institution.id,
      });
      return createSuccessResponse({ evidence });
    }

    throw new AuthorizationError(
      "Forbidden: Restricted assessment evidence is accessible only to the owning institution and worker subject."
    );
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireInstitution();
    const { id: assessmentId } = await params;

    const access = await resolveInstitutionAccess(user.id);
    if (!access) {
      throw new NotFoundError("Institution");
    }

    if (!hasInstitutionPermission(access.memberRole, "evidence:submit")) {
      throw new AuthorizationError("Your verifier role does not permit submitting assessment evidence.");
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      throw new ValidationError("Request payload must be a JSON object.");
    }

    const normalized = {
      ...body,
      artifactUrl:
        typeof body.artifactUrl === "string" && body.artifactUrl.trim().length > 0
          ? body.artifactUrl.trim()
          : null,
    };

    const parsed = submitEvidenceSchema.safeParse(normalized);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid assessment evidence payload.",
        parsed.error.issues
      );
    }

    const evidence = await submitAssessmentEvidence({
      institutionId: access.institution.id,
      assessmentId,
      evidenceType: parsed.data.evidenceType,
      title: parsed.data.title,
      artifactSummary: parsed.data.artifactSummary,
      artifactUrl: parsed.data.artifactUrl,
      evidenceOrigin: parsed.data.evidenceOrigin,
      workerDisclosureAllowed: parsed.data.workerDisclosureAllowed,
      actorUserId: user.id,
      actorRole: access.memberRole,
      actorName: user.fullName,
    });

    return createSuccessResponse(
      { evidence },
      { message: "Assessment evidence recorded with SHA-256 fingerprint in restricted vault." },
      201
    );
  } catch (error) {
    return handleApiError(error);
  }
}
