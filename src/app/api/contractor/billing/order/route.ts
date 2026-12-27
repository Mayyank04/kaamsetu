import { NextRequest } from "next/server";
import { requireContractor } from "@/lib/auth/server";
import { resolveContractorAccess } from "@/lib/supabase/db/contractors";
import { hasContractorPermission } from "@/server/domain/contractor-rules";
import { createSubscriptionOrder } from "@/lib/billing/payment-service";
import { createBillingOrderSchema } from "@/schemas/contractor.schema";
import {
  handleApiError,
  createSuccessResponse,
  ValidationError,
  AuthorizationError,
  NotFoundError,
} from "@/lib/error/handler";

export async function POST(request: NextRequest) {
  try {
    const user = await requireContractor();
    const access = await resolveContractorAccess(user.id);
    if (!access) {
      throw new NotFoundError("Contractor organization");
    }

    if (!hasContractorPermission(access.memberRole, "billing:manage")) {
      throw new AuthorizationError("Only the organization owner can initiate subscription billing orders.");
    }

    const body = await request.json().catch(() => null);
    const parsed = createBillingOrderSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid billing order parameters.",
        parsed.error.issues
      );
    }

    const idempotencyKey =
      parsed.data.idempotencyKey ||
      request.headers.get("idempotency-key")?.trim() ||
      request.headers.get("x-idempotency-key")?.trim() ||
      undefined;

    const { order, breakdown, idempotentReplay } = await createSubscriptionOrder({
      organizationId: access.organization.id,
      tier: parsed.data.tier,
      cycle: parsed.data.cycle,
      gateway: parsed.data.gateway,
      idempotencyKey,
      contractorStateCode: parsed.data.contractorStateCode,
      customerConsentAgreed: true,
      actorUserId: user.id,
    });

    return createSuccessResponse(
      { order, breakdown, idempotentReplay: Boolean(idempotentReplay) },
      {
        message: idempotentReplay
          ? "Existing subscription billing order returned for idempotency key."
          : "Subscription billing order generated successfully.",
      },
      idempotentReplay ? 200 : 201
    );
  } catch (error) {
    return handleApiError(error);
  }
}
