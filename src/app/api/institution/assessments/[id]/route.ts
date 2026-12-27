import { NextRequest } from "next/server";
import { requireAuthenticatedUser } from "@/lib/auth/server";
import {
  resolveInstitutionAccess,
  reviewInstitutionalAssessment,
  updateAssessmentWorkerConsent,
} from "@/lib/supabase/db/institutions";
import { reviewAssessmentSchema } from "@/schemas/institution.schema";
import { isDemoPersistenceAllowed, localDemoStore } from "@/lib/demo/local-demo-store";
import {
  handleApiError,
  createSuccessResponse,
  ValidationError,
  AuthorizationError,
  NotFoundError,
} from "@/lib/error/handler";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthenticatedUser();
    const { id: assessmentId } = await params;

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      throw new ValidationError("Request payload must be a JSON object.");
    }

    const normalized = {
      ...body,
      score:
        body.score === undefined
          ? undefined
          : body.score === null || body.score === ""
            ? null
            : Number(body.score),
    };

    const parsed = reviewAssessmentSchema.safeParse(normalized);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid assessment review payload.",
        parsed.error.issues
      );
    }

    // Worker self-sovereign consent toggle path
    if (parsed.data.action === "toggle_worker_consent") {
      if (user.role !== "worker") {
        throw new AuthorizationError("Only the worker subject can grant or withdraw assessment consent.");
      }
      const wpId =
        user.workerProfileId ||
        (isDemoPersistenceAllowed()
          ? localDemoStore.findWorkerProfileByUserId(user.id)?.id || null
          : null);
      if (!wpId) {
        throw new AuthorizationError("Worker profile not found for this account.");
      }
      const updated = await updateAssessmentWorkerConsent({
        assessmentId,
        workerUserId: user.id,
        workerProfileId: wpId,
        workerName: user.fullName,
        consentGranted: Boolean(parsed.data.workerConsentGranted),
      });
      return createSuccessResponse(
        { assessment: updated },
        {
          message: parsed.data.workerConsentGranted
            ? "Assessment disclosure consent granted."
            : "Assessment consent withdrawn. Credential issuance paused.",
        }
      );
    }

    if (user.role !== "institution" && user.role !== "admin") {
      throw new AuthorizationError("Only authorized institutional verifiers can review skill assessments.");
    }

    const access = await resolveInstitutionAccess(user.id);
    if (!access) {
      throw new NotFoundError("Institution");
    }

    // Actor identity is ALWAYS derived strictly from the authenticated session (never client payload)
    const updated = await reviewInstitutionalAssessment({
      institutionId: access.institution.id,
      assessmentId,
      action: parsed.data.action,
      actorUserId: user.id,
      actorRole: access.memberRole,
      actorName: user.fullName,
      notes: parsed.data.notes ?? null,
      reason: parsed.data.reason ?? null,
      score: parsed.data.score,
      practicalPassed: parsed.data.practicalPassed,
    });

    return createSuccessResponse(
      { assessment: updated },
      {
        message:
          updated.status === "primary_approved"
            ? "Primary review recorded. Awaiting independent secondary approval from a distinct Lead Verifier or Owner."
            : updated.status === "approved"
              ? "Skill assessment fully approved and eligible for cryptographic credential issuance."
              : updated.status === "rejected"
                ? "Skill assessment rejected and logged in the verification audit trail."
                : "Assessment status updated.",
      }
    );
  } catch (error) {
    return handleApiError(error);
  }
}
