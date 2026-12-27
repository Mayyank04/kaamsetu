import { requireContractor } from "@/lib/auth/server";
import { resolveContractorAccess } from "@/lib/supabase/db/contractors";
import { hasContractorPermission } from "@/server/domain/contractor-rules";
import {
  getOrganizationBillingHistory,
  getPaymentGatewayStatus,
} from "@/lib/billing/payment-service";
import {
  handleApiError,
  createSuccessResponse,
  AuthorizationError,
} from "@/lib/error/handler";

export async function GET() {
  try {
    const user = await requireContractor();
    const access = await resolveContractorAccess(user.id);
    if (!access) {
      return createSuccessResponse([], {
        gatewayStatus: getPaymentGatewayStatus(),
      });
    }

    if (!hasContractorPermission(access.memberRole, "billing:read")) {
      throw new AuthorizationError("Only organization owners and managers can view billing history.");
    }

    const history = await getOrganizationBillingHistory(access.organization.id);
    return createSuccessResponse(history, {
      gatewayStatus: getPaymentGatewayStatus(),
    });
  } catch (error) {
    return handleApiError(error);
  }
}
