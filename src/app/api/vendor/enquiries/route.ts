import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/auth/server";
import { VendorService } from "@/server/services/vendor.service";
import { createVendorEnquirySchema } from "@/schemas/vendor.schema";
import { handleApiError, ValidationError } from "@/lib/error/handler";
import { ZERO_VENDOR_COMMISSION_INR } from "@/server/domain/vendor-rules";
import { validateBookingCreationRateLimit } from "@/lib/security/rate-limiter";
import { extractClientIp } from "@/server/auth/cookie";

export async function GET() {
  try {
    const user = await requireAuthenticatedUser();
    const enquiries = await VendorService.listEnquiriesForActor(user);
    return NextResponse.json(
      {
        success: true,
        data: {
          enquiries,
          platformCommissionAmount: ZERO_VENDOR_COMMISSION_INR,
        },
      },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser();
    const clientIp = extractClientIp(request);
    const rate = await validateBookingCreationRateLimit(user.id, clientIp);
    if (!rate.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: rate.reason || "Too many enquiry requests. Please wait before trying again.",
          code: "RATE_LIMITED",
        },
        {
          status: rate.statusCode || 429,
          headers: rate.remainingSeconds ? { "Retry-After": String(rate.remainingSeconds) } : undefined,
        }
      );
    }

    const rawBody = await request.json().catch(() => null);
    if (!rawBody || typeof rawBody !== "object") {
      throw new ValidationError("Request payload must be a JSON object.");
    }

    const bodyRecord = rawBody as Record<string, unknown>;
    if (
      bodyRecord.platformCommissionAmount !== undefined &&
      Number(bodyRecord.platformCommissionAmount) !== 0
    ) {
      throw new ValidationError(
        "Platform commission is permanently fixed at ₹0.00 and cannot be altered."
      );
    }

    const headerIdem = request.headers.get("idempotency-key")?.trim() || undefined;
    const normalized = {
      ...bodyRecord,
      estimatedAmount:
        bodyRecord.estimatedAmount !== undefined &&
        bodyRecord.estimatedAmount !== null &&
        bodyRecord.estimatedAmount !== ""
          ? Number(bodyRecord.estimatedAmount)
          : null,
      idempotencyKey: headerIdem || (bodyRecord.idempotencyKey as string | undefined) || null,
    };

    const parsed = createVendorEnquirySchema.safeParse(normalized);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid enquiry payload.",
        parsed.error.issues
      );
    }

    const { enquiry, idempotentReplay } = await VendorService.submitCustomerEnquiry({
      customer: user,
      input: parsed.data,
    });

    return NextResponse.json(
      {
        success: true,
        data: {
          enquiry,
          idempotentReplay,
          platformCommissionAmount: ZERO_VENDOR_COMMISSION_INR,
        },
        message: idempotentReplay
          ? "Enquiry already recorded for this submission key."
          : "Enquiry sent directly to the business owner (₹0.00 platform commission).",
      },
      { status: idempotentReplay ? 200 : 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
