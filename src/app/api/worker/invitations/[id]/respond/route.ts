import { NextRequest } from "next/server";
import { requireWorker } from "@/lib/auth/server";
import { respondToWorkforceInvitation } from "@/lib/supabase/db/invitations";
import {
  handleApiError,
  createSuccessResponse,
  ValidationError,
} from "@/lib/error/handler";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireWorker();
    const { id: invitationId } = await params;
    const body = await request.json().catch(() => null);

    const action = body?.action as "accept" | "reject" | undefined;
    if (!action || !["accept", "reject"].includes(action)) {
      throw new ValidationError("Action must be either 'accept' or 'reject'.");
    }

    const result = await respondToWorkforceInvitation({
      invitationId,
      workerUserId: user.id,
      action,
    });

    const msg =
      action === "accept"
        ? "Invitation accepted. You have joined the organization roster with full control over your skill profile."
        : "Invitation declined.";

    return createSuccessResponse(result, { message: msg });
  } catch (error) {
    return handleApiError(error);
  }
}
