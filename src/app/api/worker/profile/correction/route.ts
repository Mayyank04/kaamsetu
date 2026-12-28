import { NextRequest } from "next/server";
import { requireWorker, requireOwnedWorkerProfile } from "@/lib/auth/server";
import { submitProfileCorrection } from "@/lib/supabase/db/institutions";
import { handleApiError, createSuccessResponse, ValidationError } from "@/lib/error/handler";

export async function POST(request: NextRequest) {
  try {
    const user = await requireWorker();
    const body = await request.json();

    const { workerProfileId, fieldName, correctionReason } = body;
    if (!fieldName || !correctionReason) {
      throw new ValidationError("Field name and correction reason are required.");
    }

    const targetProfileId = workerProfileId || user.workerProfileId || "";
    if (!targetProfileId) {
      throw new ValidationError("No worker profile is linked to this account.");
    }

    await requireOwnedWorkerProfile(targetProfileId);

    const correction = await submitProfileCorrection(targetProfileId, user.id, {
      fieldName,
      correctionReason,
    });

    return createSuccessResponse(correction, {
      message: "Profile correction request submitted under DPDP Act right-to-rectification.",
    });
  } catch (error) {
    return handleApiError(error);
  }
}
