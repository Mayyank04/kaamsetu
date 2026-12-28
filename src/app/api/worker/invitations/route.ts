import { requireWorker } from "@/lib/auth/server";
import { getWorkerPendingInvitations } from "@/lib/supabase/db/invitations";
import { isDemoPersistenceAllowed, localDemoStore } from "@/lib/demo/local-demo-store";
import { handleApiError, createSuccessResponse } from "@/lib/error/handler";

export async function GET() {
  try {
    const user = await requireWorker();
    let workerProfileId = user.workerProfileId || null;

    if (!workerProfileId && isDemoPersistenceAllowed()) {
      const localWp = localDemoStore.findWorkerProfileByUserId(user.id);
      if (localWp) workerProfileId = localWp.id;
    }

    if (!workerProfileId) {
      return createSuccessResponse([]);
    }

    const invitations = await getWorkerPendingInvitations(workerProfileId);
    return createSuccessResponse(invitations);
  } catch (error) {
    return handleApiError(error);
  }
}
