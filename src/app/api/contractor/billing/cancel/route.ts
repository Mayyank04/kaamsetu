import { requireContractor } from "@/lib/auth/server";
import { resolveContractorAccess } from "@/lib/supabase/db/contractors";
import { hasContractorPermission } from "@/server/domain/contractor-rules";
import { cancelContractorSubscription } from "@/lib/billing/payment-service";
import {
  handleApiError,
  createSuccessResponse,
  AuthorizationError,
  NotFoundError,
} from "@/lib/error/handler";

export async function POST() {
  try {
    const user = await requireContractor();
    const access = await resolveContractorAccess(user.id);
    if (!access) {
      throw new NotFoundError("Contractor organization");
    }

    if (!hasContractorPermission(access.memberRole, "billing:manage")) {
      throw new AuthorizationError("Only the organization owner can cancel the subscription.");
    }

    const updated = await cancelContractorSubscription(access.organization.id, user.id);

    return createSuccessResponse(updated, {
      message:
        "Subscription cancelled and reverted to Starter limits. Worker identity cards and credentials remain permanently free and active.",
    });
  } catch (error) {
    return handleApiError(error);
  }
}
