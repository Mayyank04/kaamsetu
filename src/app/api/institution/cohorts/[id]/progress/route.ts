import { NextRequest } from "next/server";
import { AuthError, requireInstitutionCohortOwnership } from "@/lib/auth/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isConfigured } from "@/lib/env";
import { logTraineeProgress, logInstitutionAction } from "@/lib/supabase/db/institutional-ops";
import { handleApiError, createSuccessResponse, ValidationError } from "@/lib/error/handler";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: cohortId } = await params;
    const user = await requireInstitutionCohortOwnership(cohortId);
    const body = await request.json();

    const {
      participantId,
      moduleName,
      hoursAttended,
      assessmentScore,
      practicalVerified,
      evaluatorName,
      placementStatus,
      employerOrContractorName,
      monthlyWage,
    } = body;

    if (!participantId || !moduleName) {
      throw new ValidationError("Participant ID and module name are required.");
    }

    // Verify participant belongs to the owned cohort when database is active
    if (isConfigured.supabase && !user.isDemo && user.role !== "admin") {
      const supabase = await createServerSupabaseClient();
      const { data: participant } = await supabase
        .from("cohort_participants")
        .select("id")
        .eq("id", participantId)
        .eq("cohort_id", cohortId)
        .maybeSingle();

      if (!participant) {
        throw new AuthError("Forbidden: Participant does not belong to this institutional cohort.", 403);
      }
    }

    const progress = await logTraineeProgress({
      participantId,
      moduleName,
      hoursAttended: Number(hoursAttended || 0),
      assessmentScore: assessmentScore ? Number(assessmentScore) : undefined,
      practicalVerified: Boolean(practicalVerified),
      evaluatorName,
      placementStatus,
      employerOrContractorName,
      monthlyWage: monthlyWage ? Number(monthlyWage) : undefined,
    });

    // Record institutional audit trail strictly under the authenticated caller's institution
    if (user.institutionId) {
      await logInstitutionAction({
        institutionId: user.institutionId,
        actorId: user.id,
        action: "LOG_TRAINEE_PROGRESS",
        targetType: "cohort_participant",
        targetId: participantId,
        details: { cohortId, moduleName, placementStatus },
      });
    }

    return createSuccessResponse(progress, {
      message: "Trainee module progress and placement record updated.",
    });
  } catch (error) {
    return handleApiError(error);
  }
}
