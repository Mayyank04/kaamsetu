import { NextRequest } from "next/server";
import { requireAuthenticatedUser } from "@/lib/auth/server";
import { resolveContractorAccess } from "@/lib/supabase/db/contractors";
import { hasContractorPermission } from "@/server/domain/contractor-rules";
import { processSubscriptionRefund } from "@/lib/billing/payment-service";
import { refundBillingOrderSchema } from "@/schemas/contractor.schema";
import {
  AuthorizationError,
  createSuccessResponse,
  handleApiError,
  NotFoundError,
  ValidationError,
} from "@/lib/error/handler";

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser();
    const isAdmin = user.role === "admin";

    let organizationId: string | undefined;
    if (!isAdmin) {
      if (user.role !== "contractor") {
        throw new AuthorizationError("Only organization owners or finance administrators can issue refunds.");
      }
      const access = await resolveContractorAccess(user.id);
      if (!access) {
        throw new NotFoundError("Contractor organization");
      }
      if (!hasContractorPermission(access.memberRole, "billing:manage")) {
        throw new AuthorizationError("Only the organization owner can initiate a refund request.");
      }
      organizationId = access.organization.id;
    }

    const body = await request.json().catch(() => null);
    const parsed = refundBillingOrderSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid refund parameters.",
        parsed.error.issues
      );
    }

    const result = await processSubscriptionRefund({
      orderReference: parsed.data.orderReference,
      organizationId,
      refundAmountPaise: parsed.data.refundAmountPaise,
      reason: parsed.data.reason,
      actorUserId: user.id,
      actorRole: user.role,
      allowSandboxOwnerRefund: !isAdmin,
    });

    return createSuccessResponse(result, {
      message: result.entitlementsRevoked
        ? `Full refund processed (${result.creditNoteNumber}). Paid entitlements reverted to Starter; worker identity cards remain permanently free.`
        : `Partial refund processed (${result.creditNoteNumber}).`,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
