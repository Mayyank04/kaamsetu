import { NextRequest } from "next/server";
import { requireContractor } from "@/lib/auth/server";
import { resolveContractorAccess } from "@/lib/supabase/db/contractors";
import { hasContractorPermission } from "@/server/domain/contractor-rules";
import { verifyAndCapturePayment } from "@/lib/billing/payment-service";
import { verifyBillingPaymentSchema } from "@/schemas/contractor.schema";
import {
  handleApiError,
  createSuccessResponse,
  ValidationError,
  AuthorizationError,
  NotFoundError,
} from "@/lib/error/handler";
import { AppError } from "@/lib/errors/app-error";

export async function POST(request: NextRequest) {
  try {
    const user = await requireContractor();
    const access = await resolveContractorAccess(user.id);
    if (!access) {
      throw new NotFoundError("Contractor organization");
    }

    if (!hasContractorPermission(access.memberRole, "billing:manage")) {
      throw new AuthorizationError("Only the organization owner can verify subscription payments.");
    }

    const body = await request.json().catch(() => null);
    const parsed = verifyBillingPaymentSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ||
          "Missing required payment verification parameters (orderReference, gatewayOrderId, gatewayPaymentId).",
        parsed.error.issues
      );
    }

    const result = await verifyAndCapturePayment({
      organizationId: access.organization.id,
      orderReference: parsed.data.orderReference,
      gatewayOrderId: parsed.data.gatewayOrderId,
      gatewayPaymentId: parsed.data.gatewayPaymentId,
      gatewaySignature: parsed.data.gatewaySignature,
      amountPaise: parsed.data.amountPaise,
      currency: parsed.data.currency,
      sandboxSimulateCapture: parsed.data.sandboxSimulateCapture,
      sandboxSimulateFailure: parsed.data.sandboxSimulateFailure,
      actorUserId: user.id,
    });

    if (!result.isVerified) {
      throw new AppError(
        result.errorMessage || "Payment verification failed. Entitlements unchanged.",
        result.statusCode || 400,
        "PAYMENT_VERIFICATION_FAILED"
      );
    }

    return createSuccessResponse(
      {
        order: result.order,
        organization: result.organization,
        alreadyCaptured: Boolean(result.alreadyCaptured),
        invoiceNumber: result.invoiceNumber || result.order?.invoice_number || null,
      },
      {
        message: result.alreadyCaptured
          ? "Payment was already verified and captured. Existing entitlements preserved."
          : "Payment verified and captured on server. Subscription entitlements activated.",
      }
    );
  } catch (error) {
    return handleApiError(error);
  }
}
