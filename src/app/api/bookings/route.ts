import { NextResponse } from "next/server";
import { BookingService } from "@/server/services/booking.service";
import { assertZeroCommission, ZERO_COMMISSION_INR } from "@/server/domain/booking-rules";
import { createApiHandler, parseJsonBody } from "@/server/http/api-handler";
import { createBookingRequestSchema } from "@/schemas/booking.schema";
import { AppError, createSuccessResponse, ValidationError } from "@/lib/errors";
import { requireAuthenticatedUser } from "@/lib/auth/server";
import { GeographicAuthorizationService } from "@/lib/geo/geographic-authorization-service";
import { validateBookingCreationRateLimit } from "@/lib/security/rate-limiter";
import { extractClientIp } from "@/server/auth/cookie";

export const POST = createApiHandler(
  async (request) => {
    const user = await requireAuthenticatedUser();
    const clientIp = extractClientIp(request);
    const rate = await validateBookingCreationRateLimit(user.id, clientIp);
    if (!rate.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: rate.reason || "Too many booking requests. Please wait before submitting another.",
          code: "RATE_LIMITED",
        },
        {
          status: rate.statusCode || 429,
          headers: rate.remainingSeconds ? { "Retry-After": String(rate.remainingSeconds) } : undefined,
        }
      );
    }

    const data = await parseJsonBody(request, createBookingRequestSchema, { maxBytes: 32 * 1024 });

    // Optional Idempotency-Key header (or body field) for safe network retries
    const headerIdempotencyKey = request.headers.get("idempotency-key")?.trim() || undefined;
    const idempotencyKey = headerIdempotencyKey || data.idempotency_key?.trim() || null;

    // Fast anti-self-booking guard before DB call
    if (user.workerProfileId && user.workerProfileId === data.worker_profile_id) {
      return NextResponse.json(
        {
          success: false,
          error: "You cannot create a booking for your own worker profile.",
          code: "SELF_BOOKING_FORBIDDEN",
        },
        { status: 400 }
      );
    }

    // Reject explicit non-zero commission attempts (permanent constitutional invariant)
    try {
      assertZeroCommission(data.platform_commission_amount);
    } catch (err) {
      if (err instanceof ValidationError) {
        return NextResponse.json(
          {
            success: false,
            error: err.message,
            code: "ZERO_COMMISSION_INVARIANT_VIOLATION",
          },
          { status: 400 }
        );
      }
      throw err;
    }

    // Geographic boundary validation (Guwahati Urban & Shillong Urban permitted under CLASS_B_CONTROLLED_ROLLOUT)
    const geoValidation = GeographicAuthorizationService.validateLocation({
      city: data.location_city,
      state: data.location_state || "Assam",
      pincode: data.location_pincode,
      latitude: data.latitude,
      longitude: data.longitude,
    });

    if (!geoValidation.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: `Commercial booking dispatch is currently restricted to Guwahati Urban (PIN 781001-781039) and Shillong Urban (PIN 793001-793022) under CLASS_B_CONTROLLED_ROLLOUT. ${geoValidation.reason || ""}`.trim(),
          code: "OUTSIDE_ROLLOUT_SCOPE",
          status: geoValidation.status,
          district: geoValidation.district,
        },
        { status: 403 }
      );
    }

    try {
      const { booking, idempotentReplay } = await BookingService.requestBookingAtomic(user.id, {
        worker_profile_id: data.worker_profile_id,
        service_title: data.service_title,
        description: data.description,
        location_address: data.location_address,
        location_city: data.location_city,
        location_pincode: data.location_pincode,
        scheduled_start: data.scheduled_start,
        scheduled_end: data.scheduled_end,
        estimated_cost: data.estimated_cost,
        status: "requested",
        platform_commission_amount: ZERO_COMMISSION_INR,
        idempotency_key: idempotencyKey,
      });

      return createSuccessResponse(booking, {
        message: idempotentReplay
          ? "Booking request already recorded for this submission key."
          : "Booking request transmitted to professional. 100% of wages go directly to the worker with ₹0.00 commission.",
        platformCommissionAmount: ZERO_COMMISSION_INR,
        idempotentReplay,
      });
    } catch (err) {
      if (err instanceof AppError) {
        const details = (err.details || {}) as Record<string, unknown>;
        return NextResponse.json(
          {
            success: false,
            error: err.message,
            code: err.code,
            ...(details.bookingReference ? { bookingReference: details.bookingReference } : {}),
            ...(details.conflictingReference ? { conflictingReference: details.conflictingReference } : {}),
          },
          { status: err.statusCode }
        );
      }
      throw err;
    }
  },
  { route: "/api/bookings" }
);
