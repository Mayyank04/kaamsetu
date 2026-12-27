import { NextResponse } from "next/server";
import { BookingService } from "@/server/services/booking.service";
import { assertZeroCommission, ZERO_COMMISSION_INR } from "@/server/domain/booking-rules";
import { createApiHandler, parseJsonBody } from "@/server/http/api-handler";
import { createBookingRequestSchema } from "@/schemas/booking.schema";
import { createSuccessResponse, ValidationError } from "@/lib/errors";
import { requireAuthenticatedUser } from "@/lib/auth/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isConfigured } from "@/lib/env";
import { GeographicAuthorizationService } from "@/lib/geo/geographic-authorization-service";
import { isDemoPersistenceAllowed, localDemoStore } from "@/lib/demo/local-demo-store";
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

    // Anti-self-booking invariant: a worker cannot book their own worker profile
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

    if (isDemoPersistenceAllowed()) {
      const localWp = localDemoStore.findWorkerProfileBySlugOrId(data.worker_profile_id);
      if (localWp && localWp.user_id === user.id) {
        return NextResponse.json(
          {
            success: false,
            error: "You cannot create a booking for your own worker profile.",
            code: "SELF_BOOKING_FORBIDDEN",
          },
          { status: 400 }
        );
      }
    } else if (isConfigured.supabase) {
      const supabase = await createServerSupabaseClient();
      const { data: wpOwner } = await supabase
        .from("worker_profiles")
        .select("user_id")
        .eq("id", data.worker_profile_id)
        .maybeSingle();
      if (wpOwner && wpOwner.user_id === user.id) {
        return NextResponse.json(
          {
            success: false,
            error: "You cannot create a booking for your own worker profile.",
            code: "SELF_BOOKING_FORBIDDEN",
          },
          { status: 400 }
        );
      }
    }

    // Reject explicit non-zero commission attempts (permanent constitutional invariant)
    try {
      assertZeroCommission(data.platform_commission_amount);
    } catch (err) {
      if (err instanceof ValidationError) {
        return NextResponse.json(
          {
            error: err.message,
            code: "ZERO_COMMISSION_INVARIANT_VIOLATION",
          },
          { status: 400 }
        );
      }
      throw err;
    }

    // Geographic boundary validation (Guwahati Urban & Shillong Urban permitted)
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
          error: `Commercial booking dispatch is currently restricted to Guwahati Urban (PIN 781001-781039) and Shillong Urban (PIN 793001-793022) under CLASS_B_CONTROLLED_ROLLOUT. ${geoValidation.reason || ""}`.trim(),
          status: geoValidation.status,
          district: geoValidation.district,
        },
        { status: 403 }
      );
    }

    // Duplicate submission prevention in isolated demo persistence
    if (isDemoPersistenceAllowed()) {
      const duplicate = localDemoStore.findDuplicateBooking(
        user.id,
        data.worker_profile_id,
        data.service_title,
        data.scheduled_start
      );
      if (duplicate) {
        return NextResponse.json(
          {
            success: false,
            error: "You already sent this exact booking request a moment ago.",
            code: "DUPLICATE_BOOKING",
            bookingReference: duplicate.booking_reference,
          },
          { status: 409 }
        );
      }
    }

    // Constitutional Invariant: 100% of estimated_cost belongs to worker, platform commission = 0.00
    const booking = await BookingService.requestBooking(user.id, {
      worker_profile_id: data.worker_profile_id,
      service_title: data.service_title,
      description: data.description,
      location_address: data.location_address,
      location_city: data.location_city,
      scheduled_start: data.scheduled_start,
      scheduled_end: data.scheduled_end,
      estimated_cost: data.estimated_cost,
      status: "requested",
      platform_commission_amount: ZERO_COMMISSION_INR,
    } as Parameters<typeof BookingService.requestBooking>[1]);

    return createSuccessResponse(booking, {
      message: "Booking request transmitted to worker. 100% of payment goes directly to the professional with zero commission.",
      platformCommissionAmount: ZERO_COMMISSION_INR,
    });
  },
  { route: "/api/bookings" }
);
