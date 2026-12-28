import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { Booking, BookingStatus, Database, Review } from "@/types/database.types";
import { isConfigured, isIsolatedDemoEnvironment } from "@/lib/env";
import {
  DemoBookingDisputeRecord,
  DemoNotificationRecord,
  isDemoPersistenceAllowed,
  isNetworkOrConnectivityError,
  localDemoStore,
} from "@/lib/demo/local-demo-store";
import {
  assertZeroCommission,
  BookingPricingSummary,
  ContactDisclosureResult,
  resolveBookingContactDisclosure,
  resolveBookingPaymentSummary,
  validateRoleBookingTransition,
  ZERO_COMMISSION_INR,
} from "@/server/domain/booking-rules";
import { AppError } from "@/lib/errors/app-error";
import { FEATURED_PROFESSIONALS } from "@/lib/data/professionals";
import * as crypto from "crypto";

export type InsertBooking = Database["public"]["Tables"]["bookings"]["Insert"];

export interface EnrichedCustomerBooking extends Booking {
  worker_profile: {
    id: string;
    full_name: string;
    headline: string;
    slug: string;
    registry_id: string;
    city: string;
    state?: string | null;
    kaamscore?: number | null;
    avatar_url?: string | null;
  };
  contact_disclosure: ContactDisclosureResult;
  pricing: BookingPricingSummary;
  review_state: {
    eligible: boolean;
    has_review: boolean;
    review: Pick<Review, "id" | "rating" | "quality_rating" | "punctuality_rating" | "comment" | "created_at"> | null;
  };
  disputes: DemoBookingDisputeRecord[];
}

export interface AtomicCreateBookingResult {
  booking: Booking;
  idempotentReplay: boolean;
}

let testSimulatedBookingOutage = false;

/**
 * Test-only hook to simulate booking database/provider outages.
 * Strictly forbidden in live production environments.
 */
export function __setTestBookingOutage(enabled: boolean): void {
  const isStrictLiveProduction =
    process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();
  if (isStrictLiveProduction) {
    throw new Error("FATAL SECURITY VIOLATION: Booking outage injection is prohibited in live production.");
  }
  testSimulatedBookingOutage = enabled;
}

function isStrictLiveProduction(): boolean {
  return process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();
}

function assertBookingDbAvailable(): void {
  if (testSimulatedBookingOutage) {
    throw new AppError(
      "Booking service is temporarily unavailable due to a database outage. No booking was lost or duplicated; please retry shortly.",
      503,
      "DATABASE_UNAVAILABLE"
    );
  }
}

function resolveDemoWorkerInfo(workerProfileId: string): {
  id: string;
  userId: string | null;
  fullName: string;
  headline: string;
  slug: string;
  registryId: string;
  city: string;
  state: string | null;
  kaamscore: number | null;
  avatarUrl: string | null;
  phone: string | null;
  isPublished: boolean;
  isActive: boolean;
} | null {
  const localWp = localDemoStore.findWorkerProfileBySlugOrId(workerProfileId);
  if (localWp) {
    const acc = localDemoStore.findAccountById(localWp.user_id);
    return {
      id: localWp.id,
      userId: localWp.user_id,
      fullName: localWp.full_name,
      headline: localWp.headline || localWp.occupation,
      slug: localWp.slug,
      registryId: localWp.registry_id,
      city: localWp.city,
      state: localWp.state,
      kaamscore: localWp.kaamscore,
      avatarUrl: localWp.avatar_url ?? null,
      phone: acc?.phone || null,
      isPublished: Boolean(localWp.is_published),
      isActive: localDemoStore.isWorkerAccountActive(localWp.user_id),
    };
  }

  const featured = FEATURED_PROFESSIONALS.find(
    (p) => p.id === workerProfileId || p.registryId === workerProfileId
  );
  if (featured) {
    return {
      id: featured.id,
      userId: null,
      fullName: featured.fullName,
      headline: featured.primaryTrade,
      slug:
        featured.fullName.toLowerCase().replace(/\s+/g, "-") +
        "-" +
        featured.location.city.toLowerCase(),
      registryId: featured.registryId,
      city: featured.location.city,
      state: featured.location.state,
      kaamscore: featured.kaamScore.totalScore,
      avatarUrl: featured.photoUrl ?? null,
      phone: null,
      isPublished: true,
      isActive: true,
    };
  }

  return null;
}

/**
 * Atomic, idempotent booking creation with duplicate guard, concurrent worker slot
 * conflict protection, zero-commission enforcement, and worker notification delivery.
 */
export async function createBookingAtomic(
  input: InsertBooking & { idempotency_key?: string | null }
): Promise<AtomicCreateBookingResult> {
  assertBookingDbAvailable();
  assertZeroCommission(input.platform_commission_amount);

  const normalizedKey = input.idempotency_key?.trim() || null;

  const persistLocalDemo = (): AtomicCreateBookingResult => {
    // 1. Check idempotency key first (scoped to caller)
    if (normalizedKey) {
      const existingByKey = localDemoStore.findBookingByIdempotencyKey(
        input.customer_id,
        normalizedKey
      );
      if (existingByKey) {
        if (
          existingByKey.worker_profile_id !== input.worker_profile_id ||
          existingByKey.service_title.toLowerCase() !== input.service_title.trim().toLowerCase()
        ) {
          throw new AppError(
            "This Idempotency-Key was already used for a different booking request.",
            409,
            "IDEMPOTENCY_CONFLICT"
          );
        }
        return { booking: existingByKey, idempotentReplay: true };
      }
    }

    // 2. Check worker existence / active status if known in local store
    const localWp = localDemoStore.findWorkerProfileBySlugOrId(input.worker_profile_id);
    if (localWp) {
      if (localWp.user_id === input.customer_id) {
        throw new AppError(
          "You cannot create a booking for your own worker profile.",
          400,
          "SELF_BOOKING_FORBIDDEN"
        );
      }
      if (!localWp.is_published || !localDemoStore.isWorkerAccountActive(localWp.user_id)) {
        throw new AppError(
          "The selected professional profile is not currently available for booking.",
          409,
          "WORKER_UNAVAILABLE"
        );
      }
    }

    // 3. Duplicate active submission guard
    const existingDup = localDemoStore.findDuplicateBooking(
      input.customer_id,
      input.worker_profile_id,
      input.service_title.trim(),
      input.scheduled_start
    );
    if (existingDup) {
      throw new AppError(
        "You already sent this exact booking request.",
        409,
        "DUPLICATE_BOOKING",
        { bookingReference: existingDup.booking_reference }
      );
    }

    // 4. Concurrent worker slot conflict guard (against confirmed/in_progress bookings)
    const slotConflict = localDemoStore.findWorkerSlotConflict(
      input.worker_profile_id,
      input.scheduled_start,
      input.scheduled_end
    );
    if (slotConflict) {
      throw new AppError(
        "This professional is already booked for an overlapping time slot. Please choose another date or time.",
        409,
        "WORKER_SLOT_CONFLICT",
        { conflictingReference: slotConflict.booking_reference }
      );
    }

    const reference =
      input.booking_reference ||
      `BK-${new Date().getFullYear()}-${crypto.randomInt(1000, 9999)}`;
    const nowIso = new Date().toISOString();
    const record: Booking = {
      id: `bk-${crypto.randomUUID().slice(0, 12)}`,
      booking_reference: reference,
      customer_id: input.customer_id,
      worker_profile_id: input.worker_profile_id,
      service_title: input.service_title.trim(),
      description: input.description?.trim() || null,
      location_address: input.location_address.trim(),
      location_city: input.location_city.trim(),
      location_pincode: input.location_pincode || null,
      scheduled_start: input.scheduled_start,
      scheduled_end: input.scheduled_end || null,
      estimated_cost: input.estimated_cost ?? 2000,
      final_cost: null,
      platform_commission_amount: ZERO_COMMISSION_INR,
      payment_status: "direct_on_completion",
      idempotency_key: normalizedKey,
      rescheduled_at: null,
      reschedule_count: 0,
      reschedule_reason: null,
      worker_completed_at: null,
      customer_confirmed_at: null,
      dispute_status: "none",
      status: "requested",
      cancellation_reason: null,
      created_at: nowIso,
      updated_at: nowIso,
    };

    const saved = localDemoStore.saveBooking(record);

    // Deliver unread notification to assigned worker
    if (localWp?.user_id) {
      localDemoStore.createNotification({
        user_id: localWp.user_id,
        booking_id: saved.id,
        type: "booking_requested",
        title: `New service request: ${saved.service_title}`,
        body: `Reference ${saved.booking_reference} in ${saved.location_city}. Estimated ₹${(saved.estimated_cost || 0).toLocaleString("en-IN")} (₹0.00 commission).`,
        action_url: "/dashboard",
      });
    }

    return { booking: saved, idempotentReplay: false };
  };

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError(
        "Database service is unavailable. Production requires active Supabase credentials.",
        503,
        "DATABASE_UNAVAILABLE"
      );
    }
    return persistLocalDemo();
  }

  try {
    const admin = createAdminClient();
    const { data: rpcResult, error: rpcErr } = await admin.rpc("create_booking_atomic", {
      p_customer_id: input.customer_id,
      p_worker_profile_id: input.worker_profile_id,
      p_service_title: input.service_title.trim(),
      p_description: input.description?.trim() || null,
      p_location_address: input.location_address.trim(),
      p_location_city: input.location_city.trim(),
      p_location_pincode: input.location_pincode || null,
      p_scheduled_start: input.scheduled_start,
      p_scheduled_end: input.scheduled_end || null,
      p_estimated_cost: input.estimated_cost ?? 2000,
      p_idempotency_key: normalizedKey,
    });

    if (rpcErr) {
      throw rpcErr;
    }

    const payload = rpcResult as {
      ok: boolean;
      code?: string;
      message?: string;
      booking_reference?: string;
      idempotent_replay?: boolean;
      booking?: Booking;
    };

    if (!payload?.ok || !payload.booking) {
      const code = payload?.code || "BOOKING_CREATION_FAILED";
      const status =
        code === "DUPLICATE_BOOKING" ||
        code === "IDEMPOTENCY_CONFLICT" ||
        code === "WORKER_SLOT_CONFLICT" ||
        code === "WORKER_UNAVAILABLE"
          ? 409
          : code === "SELF_BOOKING_FORBIDDEN" || code === "INVALID_COST"
          ? 400
          : 500;
      throw new AppError(
        payload?.message || "Could not create booking.",
        status,
        code,
        payload?.booking_reference ? { bookingReference: payload.booking_reference } : undefined
      );
    }

    return {
      booking: payload.booking,
      idempotentReplay: Boolean(payload.idempotent_replay),
    };
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    const errObj = err as { code?: string; message?: string };
    if (
      !isStrictLiveProduction() &&
      isDemoPersistenceAllowed() &&
      (isNetworkOrConnectivityError(err) ||
        errObj?.code === "PGRST202" ||
        errObj?.code === "PGRST205" ||
        errObj?.code === "42883" ||
        (errObj?.message || "").includes("schema cache") ||
        (errObj?.message || "").includes("does not exist"))
    ) {
      return persistLocalDemo();
    }
    throw new AppError(
      "Booking service is currently unavailable. Please try again in a moment.",
      503,
      "DATABASE_UNAVAILABLE"
    );
  }
}

/**
 * Legacy-compatible wrapper around createBookingAtomic.
 */
export async function createBooking(input: InsertBooking): Promise<Booking> {
  const { booking } = await createBookingAtomic(input);
  return booking;
}

/**
 * Transactional role-checked status transition with slot conflict guard and automatic notifications.
 */
export async function transitionBookingAtomic(params: {
  bookingId: string;
  actorUserId: string;
  actorRole: string;
  actorWorkerProfileId?: string | null;
  targetStatus: BookingStatus;
  cancellationReason?: string;
  finalCost?: number;
}): Promise<Booking> {
  assertBookingDbAvailable();

  const runLocalTransition = (): Booking => {
    const existing = localDemoStore.getBookingById(params.bookingId);
    if (!existing) {
      throw new AppError("Booking record not found.", 404, "NOT_FOUND");
    }
    const localWp = localDemoStore.findWorkerProfileBySlugOrId(existing.worker_profile_id);
    const isCustomer = existing.customer_id === params.actorUserId;
    const isAssignedWorker =
      localWp?.user_id === params.actorUserId ||
      (Boolean(params.actorWorkerProfileId) &&
        existing.worker_profile_id === params.actorWorkerProfileId);
    const isAdmin = params.actorRole === "admin";

    const roleCheck = validateRoleBookingTransition({
      currentStatus: existing.status,
      targetStatus: params.targetStatus,
      isCustomer,
      isAssignedWorker,
      isAdmin,
    });
    if (!roleCheck.allowed) {
      throw new AppError(
        roleCheck.reason || "Transition not permitted.",
        roleCheck.statusCode,
        roleCheck.code || "TRANSITION_DENIED"
      );
    }

    // Prevent double-booking when worker accepts a slot overlapping an already confirmed/in_progress job
    if (params.targetStatus === "confirmed") {
      const conflict = localDemoStore.findWorkerSlotConflict(
        existing.worker_profile_id,
        existing.scheduled_start,
        existing.scheduled_end,
        existing.id
      );
      if (conflict) {
        throw new AppError(
          `Slot conflict: You already have confirmed booking ${conflict.booking_reference} during this time window.`,
          409,
          "WORKER_SLOT_CONFLICT",
          { conflictingReference: conflict.booking_reference }
        );
      }
    }

    const updated = localDemoStore.updateBookingStatus(
      existing.id,
      params.targetStatus,
      params.cancellationReason,
      {
        finalCost: params.finalCost,
        actorIsWorker: isAssignedWorker,
        actorIsCustomer: isCustomer,
      }
    );
    if (!updated) {
      throw new AppError("Booking record not found.", 404, "NOT_FOUND");
    }

    // Deliver unread notification to counterparty
    const notifyUserId = isAssignedWorker ? existing.customer_id : localWp?.user_id || null;
    const notifyUrl = isAssignedWorker ? "/customer/bookings" : "/dashboard";
    if (notifyUserId) {
      let type: DemoNotificationRecord["type"] = "system_notice";
      let title = `Booking updated: ${existing.service_title}`;
      let body = `Booking ${existing.booking_reference} is now ${params.targetStatus}.`;

      if (params.targetStatus === "confirmed") {
        type = "booking_accepted";
        title = `Booking accepted: ${existing.service_title}`;
        body = `Reference ${existing.booking_reference} was accepted. Direct contact coordination is now unlocked.`;
      } else if (params.targetStatus === "in_progress") {
        type = "booking_started";
        title = `Work started on-site: ${existing.service_title}`;
        body = `Booking ${existing.booking_reference} is now in progress. You can confirm completion once work finishes.`;
      } else if (params.targetStatus === "completed") {
        type = "booking_completed";
        title = `Booking completed: ${existing.service_title}`;
        body = isAssignedWorker
          ? `Reference ${existing.booking_reference} was marked complete (₹0.00 commission). You can now leave a verified review.`
          : `Customer confirmed completion of ${existing.booking_reference}. Direct earnings updated with ₹0.00 commission.`;
      } else if (params.targetStatus === "cancelled") {
        const isDecline = isAssignedWorker && existing.status === "requested";
        type = isDecline ? "booking_declined" : "booking_cancelled";
        title = isDecline
          ? `Booking declined: ${existing.service_title}`
          : `Booking cancelled: ${existing.service_title}`;
        body =
          params.cancellationReason?.trim() ||
          `Booking ${existing.booking_reference} was ${isDecline ? "declined by the professional" : "cancelled"}.`;
      }

      localDemoStore.createNotification({
        user_id: notifyUserId,
        booking_id: existing.id,
        type,
        title,
        body,
        action_url: notifyUrl,
      });
    }

    return updated;
  };

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError(
        "Database service is unavailable.",
        503,
        "DATABASE_UNAVAILABLE"
      );
    }
    return runLocalTransition();
  }

  try {
    const admin = createAdminClient();
    const { data: rpcResult, error: rpcErr } = await admin.rpc("transition_booking_atomic", {
      p_booking_id: params.bookingId,
      p_actor_user_id: params.actorUserId,
      p_actor_role: params.actorRole,
      p_target_status: params.targetStatus,
      p_cancellation_reason: params.cancellationReason?.trim() || null,
      p_final_cost: params.finalCost ?? null,
    });

    if (rpcErr) throw rpcErr;

    const payload = rpcResult as {
      ok: boolean;
      code?: string;
      message?: string;
      booking?: Booking;
    };
    if (!payload?.ok || !payload.booking) {
      const code = payload?.code || "TRANSITION_FAILED";
      const status =
        code === "NOT_FOUND"
          ? 404
          : code === "FORBIDDEN" || code === "FORBIDDEN_ROLE_TRANSITION"
          ? 403
          : code === "WORKER_SLOT_CONFLICT"
          ? 409
          : 400;
      throw new AppError(payload?.message || "Invalid booking transition.", status, code);
    }
    return payload.booking;
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    const errObj = err as { code?: string; message?: string };
    if (
      !isStrictLiveProduction() &&
      isDemoPersistenceAllowed() &&
      (isNetworkOrConnectivityError(err) ||
        errObj?.code === "PGRST202" ||
        errObj?.code === "PGRST205" ||
        errObj?.code === "42883" ||
        (errObj?.message || "").includes("schema cache") ||
        (errObj?.message || "").includes("does not exist"))
    ) {
      return runLocalTransition();
    }
    throw new AppError(
      "Could not update booking status because the database is temporarily unavailable.",
      503,
      "DATABASE_UNAVAILABLE"
    );
  }
}

/**
 * Transactional rescheduling for active requested/confirmed bookings with slot-conflict guard.
 */
export async function rescheduleBookingAtomic(params: {
  bookingId: string;
  actorUserId: string;
  actorRole: string;
  actorWorkerProfileId?: string | null;
  newScheduledStart: string;
  newScheduledEnd?: string | null;
  reason?: string;
}): Promise<Booking> {
  assertBookingDbAvailable();

  const newMs = Date.parse(params.newScheduledStart);
  if (Number.isNaN(newMs)) {
    throw new AppError("Invalid reschedule date/time.", 400, "INVALID_SCHEDULE");
  }
  if (newMs < Date.now() - 5 * 60 * 1000) {
    throw new AppError(
      "Please select an upcoming date and time for rescheduling.",
      400,
      "PAST_SCHEDULE_NOT_ALLOWED"
    );
  }

  const runLocalReschedule = (): Booking => {
    const existing = localDemoStore.getBookingById(params.bookingId);
    if (!existing) {
      throw new AppError("Booking record not found.", 404, "NOT_FOUND");
    }
    const localWp = localDemoStore.findWorkerProfileBySlugOrId(existing.worker_profile_id);
    const isCustomer = existing.customer_id === params.actorUserId;
    const isAssignedWorker =
      localWp?.user_id === params.actorUserId ||
      (Boolean(params.actorWorkerProfileId) &&
        existing.worker_profile_id === params.actorWorkerProfileId);
    if (!isCustomer && !isAssignedWorker && params.actorRole !== "admin") {
      throw new AppError("Forbidden: You are not authorized to reschedule this booking.", 403, "FORBIDDEN");
    }
    if (existing.status !== "requested" && existing.status !== "confirmed") {
      throw new AppError(
        "Only pending or confirmed bookings can be rescheduled.",
        400,
        "INVALID_STATE"
      );
    }
    const conflict = localDemoStore.findWorkerSlotConflict(
      existing.worker_profile_id,
      params.newScheduledStart,
      params.newScheduledEnd,
      existing.id
    );
    if (conflict) {
      throw new AppError(
        "The selected new time conflicts with another confirmed booking for this professional.",
        409,
        "WORKER_SLOT_CONFLICT",
        { conflictingReference: conflict.booking_reference }
      );
    }

    const updated = localDemoStore.rescheduleBooking(
      existing.id,
      params.newScheduledStart,
      params.newScheduledEnd,
      params.reason
    );
    if (!updated) {
      throw new AppError("Booking record not found.", 404, "NOT_FOUND");
    }

    const notifyUserId = isCustomer ? localWp?.user_id || null : existing.customer_id;
    if (notifyUserId) {
      localDemoStore.createNotification({
        user_id: notifyUserId,
        booking_id: existing.id,
        type: "booking_rescheduled",
        title: `Booking rescheduled: ${existing.service_title}`,
        body: `Reference ${existing.booking_reference} moved to ${new Date(
          params.newScheduledStart
        ).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}.${
          params.reason?.trim() ? ` Reason: ${params.reason.trim()}` : ""
        }`,
        action_url: isCustomer ? "/dashboard" : "/customer/bookings",
      });
    }

    return updated;
  };

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Database service is unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return runLocalReschedule();
  }

  try {
    const admin = createAdminClient();
    const { data: rpcResult, error: rpcErr } = await admin.rpc("reschedule_booking_atomic", {
      p_booking_id: params.bookingId,
      p_actor_user_id: params.actorUserId,
      p_actor_role: params.actorRole,
      p_new_scheduled_start: params.newScheduledStart,
      p_new_scheduled_end: params.newScheduledEnd || null,
      p_reason: params.reason?.trim() || null,
    });
    if (rpcErr) throw rpcErr;
    const payload = rpcResult as { ok: boolean; code?: string; message?: string; booking?: Booking };
    if (!payload?.ok || !payload.booking) {
      const code = payload?.code || "RESCHEDULE_FAILED";
      const status =
        code === "NOT_FOUND" ? 404 : code === "FORBIDDEN" ? 403 : code === "WORKER_SLOT_CONFLICT" ? 409 : 400;
      throw new AppError(payload?.message || "Could not reschedule booking.", status, code);
    }
    return payload.booking;
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    const errObj = err as { code?: string; message?: string };
    if (
      !isStrictLiveProduction() &&
      isDemoPersistenceAllowed() &&
      (isNetworkOrConnectivityError(err) ||
        errObj?.code === "PGRST202" ||
        errObj?.code === "PGRST205" ||
        errObj?.code === "42883" ||
        (errObj?.message || "").includes("schema cache") ||
        (errObj?.message || "").includes("does not exist"))
    ) {
      return runLocalReschedule();
    }
    throw new AppError("Could not reschedule booking right now.", 503, "DATABASE_UNAVAILABLE");
  }
}

/**
 * Fetch enriched bookings created by a specific customer, with truthful worker details,
 * privacy-preserving contact disclosure, zero-commission pricing, reviews, and disputes.
 */
export async function getCustomerBookings(customerId: string): Promise<EnrichedCustomerBooking[]> {
  assertBookingDbAvailable();
  if (!customerId) return [];

  const buildLocalEnriched = (): EnrichedCustomerBooking[] => {
    const rows = localDemoStore.getCustomerBookings(customerId);
    return rows.map((b) => {
      const worker = resolveDemoWorkerInfo(b.worker_profile_id);
      const review = localDemoStore.findReviewByBookingId(b.id);
      const disputes = localDemoStore.getDisputesByBookingId(b.id);
      const contactDisclosure = resolveBookingContactDisclosure({
        status: b.status,
        counterpartyPhone: worker?.phone || null,
      });
      const pricing = resolveBookingPaymentSummary({
        estimatedCost: b.estimated_cost,
        finalCost: b.final_cost,
        status: b.status,
        paymentStatus: b.payment_status,
        disputeStatus: b.dispute_status || (disputes.some((d) => d.status === "open" || d.status === "under_review") ? "open" : "none"),
      });

      return {
        ...b,
        platform_commission_amount: ZERO_COMMISSION_INR,
        worker_profile: {
          id: worker?.id || b.worker_profile_id,
          full_name: worker?.fullName || "Assigned Professional",
          headline: worker?.headline || b.service_title,
          slug: worker?.slug || b.worker_profile_id,
          registry_id: worker?.registryId || "IN-KS-PENDING",
          city: worker?.city || b.location_city,
          state: worker?.state || null,
          kaamscore: worker?.kaamscore ?? null,
          avatar_url: worker?.avatarUrl ?? null,
        },
        contact_disclosure: contactDisclosure,
        pricing,
        review_state: {
          eligible: b.status === "completed" && !review,
          has_review: Boolean(review),
          review: review
            ? {
                id: review.id,
                rating: review.rating,
                quality_rating: review.quality_rating,
                punctuality_rating: review.punctuality_rating,
                comment: review.comment,
                created_at: review.created_at,
              }
            : null,
        },
        disputes,
      };
    });
  };

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Booking history database is unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return buildLocalEnriched();
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("bookings")
      .select(`
        *,
        worker_profile:worker_profiles(
          id, headline, slug, registry_id, city, state, kaamscore, user_id,
          profile:profiles(full_name, avatar_url, phone)
        ),
        reviews(id, rating, quality_rating, punctuality_rating, comment, created_at),
        booking_disputes(id, booking_id, raised_by_user_id, raised_by_role, category, reason, status, resolution_notes, created_at, updated_at)
      `)
      .eq("customer_id", customerId)
      .order("created_at", { ascending: false });

    if (error) throw error;

    const rows = (data as unknown as Array<Record<string, unknown>>) || [];
    if (rows.length === 0 && isDemoPersistenceAllowed()) {
      const localRows = buildLocalEnriched();
      if (localRows.length > 0) return localRows;
    }

    return rows.map((raw) => {
      const b = raw as unknown as Booking & {
        worker_profile?: {
          id: string;
          headline: string;
          slug: string;
          registry_id: string;
          city: string;
          state?: string | null;
          kaamscore?: number | null;
          profile?: { full_name?: string; avatar_url?: string | null; phone?: string | null };
        };
        reviews?: Array<Pick<Review, "id" | "rating" | "quality_rating" | "punctuality_rating" | "comment" | "created_at">>;
        booking_disputes?: DemoBookingDisputeRecord[];
      };

      const existingReview = Array.isArray(b.reviews) && b.reviews.length > 0 ? b.reviews[0] : null;
      const disputes = Array.isArray(b.booking_disputes) ? b.booking_disputes : [];
      const contactDisclosure = resolveBookingContactDisclosure({
        status: b.status,
        counterpartyPhone: b.worker_profile?.profile?.phone || null,
      });
      const pricing = resolveBookingPaymentSummary({
        estimatedCost: b.estimated_cost,
        finalCost: b.final_cost,
        status: b.status,
        paymentStatus: b.payment_status,
        disputeStatus: b.dispute_status,
      });

      // Strip raw profile.phone before returning serialized object
      return {
        ...b,
        platform_commission_amount: ZERO_COMMISSION_INR,
        worker_profile: {
          id: b.worker_profile?.id || b.worker_profile_id,
          full_name: b.worker_profile?.profile?.full_name || "Assigned Professional",
          headline: b.worker_profile?.headline || b.service_title,
          slug: b.worker_profile?.slug || b.worker_profile_id,
          registry_id: b.worker_profile?.registry_id || "IN-KS-PENDING",
          city: b.worker_profile?.city || b.location_city,
          state: b.worker_profile?.state || null,
          kaamscore: b.worker_profile?.kaamscore ?? null,
          avatar_url: b.worker_profile?.profile?.avatar_url ?? null,
        },
        contact_disclosure: contactDisclosure,
        pricing,
        review_state: {
          eligible: b.status === "completed" && !existingReview,
          has_review: Boolean(existingReview),
          review: existingReview,
        },
        disputes,
      };
    });
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return buildLocalEnriched();
    }
    throw new AppError(
      "Could not load your booking history right now. Please retry shortly.",
      503,
      "DATABASE_UNAVAILABLE"
    );
  }
}

/**
 * Fetch bookings assigned to a worker profile.
 */
export async function getWorkerBookings(workerProfileId: string): Promise<Booking[]> {
  assertBookingDbAvailable();
  if (!workerProfileId) return [];
  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Worker bookings database is unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return localDemoStore.getWorkerBookings(workerProfileId);
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("bookings")
      .select("*")
      .eq("worker_profile_id", workerProfileId)
      .order("scheduled_start", { ascending: true });

    if (error) throw error;
    return data || [];
  } catch (err: unknown) {
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return localDemoStore.getWorkerBookings(workerProfileId);
    }
    throw new AppError("Could not load worker bookings.", 503, "DATABASE_UNAVAILABLE");
  }
}

/**
 * Legacy status updater retained for backward compatibility.
 */
export async function updateBookingStatus(
  bookingId: string,
  status: BookingStatus,
  cancellationReason?: string
): Promise<Booking> {
  assertBookingDbAvailable();
  if (!isConfigured.supabase) {
    if (isDemoPersistenceAllowed()) {
      const updated = localDemoStore.updateBookingStatus(bookingId, status, cancellationReason);
      if (updated) return updated;
    }
    throw new AppError("Booking not found.", 404, "NOT_FOUND");
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("bookings")
    .update({
      status,
      cancellation_reason: cancellationReason || null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", bookingId)
    .select("*")
    .single();

  if (error) {
    if (
      !isStrictLiveProduction() &&
      isDemoPersistenceAllowed() &&
      (isNetworkOrConnectivityError(error) ||
        error.code === "PGRST205" ||
        error.message.includes("schema cache") ||
        error.message.includes("does not exist"))
    ) {
      const updated = localDemoStore.updateBookingStatus(bookingId, status, cancellationReason);
      if (updated) return updated;
    }
    throw error;
  }

  return data;
}

/**
 * Create a booking dispute or support ticket (strictly participant-authorized).
 */
export async function createBookingDispute(params: {
  bookingId: string;
  actorUserId: string;
  actorRole: string;
  actorWorkerProfileId?: string | null;
  category: DemoBookingDisputeRecord["category"];
  reason: string;
}): Promise<DemoBookingDisputeRecord> {
  assertBookingDbAvailable();

  const runLocalDispute = (): DemoBookingDisputeRecord => {
    const booking = localDemoStore.getBookingById(params.bookingId);
    if (!booking) {
      throw new AppError("Booking record not found.", 404, "NOT_FOUND");
    }
    const localWp = localDemoStore.findWorkerProfileBySlugOrId(booking.worker_profile_id);
    const isCustomer = booking.customer_id === params.actorUserId;
    const isWorker =
      localWp?.user_id === params.actorUserId ||
      (Boolean(params.actorWorkerProfileId) && booking.worker_profile_id === params.actorWorkerProfileId);
    if (!isCustomer && !isWorker && params.actorRole !== "admin") {
      throw new AppError(
        "Forbidden: Only participants of this booking can raise a dispute or support request.",
        403,
        "FORBIDDEN"
      );
    }

    const activeExisting = localDemoStore.findActiveDisputeByBookingAndRaiser(
      booking.id,
      params.actorUserId
    );
    if (activeExisting) {
      throw new AppError(
        "An active support or dispute ticket is already open for this booking.",
        409,
        "ACTIVE_DISPUTE_EXISTS",
        { disputeId: activeExisting.id }
      );
    }

    const nowIso = new Date().toISOString();
    const dispute: DemoBookingDisputeRecord = {
      id: `disp-${crypto.randomUUID().slice(0, 12)}`,
      booking_id: booking.id,
      raised_by_user_id: params.actorUserId,
      raised_by_role:
        params.actorRole === "admin"
          ? "admin"
          : isWorker
          ? "worker"
          : params.actorRole === "contractor"
          ? "contractor"
          : "customer",
      category: params.category,
      reason: params.reason.trim(),
      status: "open",
      resolution_notes: null,
      created_at: nowIso,
      updated_at: nowIso,
    };

    localDemoStore.saveBookingDispute(dispute);
    localDemoStore.markBookingDisputed(booking.id, "open");

    const counterpartyId = isCustomer ? localWp?.user_id || null : booking.customer_id;
    if (counterpartyId) {
      localDemoStore.createNotification({
        user_id: counterpartyId,
        booking_id: booking.id,
        type: "booking_dispute_opened",
        title: `Support ticket opened: ${booking.service_title}`,
        body: `A ${params.category.replace(/_/g, " ")} inquiry was logged on booking ${booking.booking_reference}.`,
        action_url: isCustomer ? "/dashboard" : "/customer/bookings",
      });
    }

    return dispute;
  };

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Support and dispute service is unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return runLocalDispute();
  }

  try {
    const admin = createAdminClient();
    const { data: booking, error: fetchErr } = await admin
      .from("bookings")
      .select("id, booking_reference, service_title, customer_id, worker_profile_id, worker_profile:worker_profiles(user_id)")
      .eq("id", params.bookingId)
      .maybeSingle();

    if (fetchErr) throw fetchErr;
    if (!booking) {
      throw new AppError("Booking record not found.", 404, "NOT_FOUND");
    }

    const workerUserId = (booking as unknown as { worker_profile?: { user_id?: string | null } }).worker_profile?.user_id || null;
    const isCustomer = booking.customer_id === params.actorUserId;
    const isWorker = workerUserId === params.actorUserId;
    if (!isCustomer && !isWorker && params.actorRole !== "admin") {
      throw new AppError("Forbidden: Only booking participants can file disputes.", 403, "FORBIDDEN");
    }

    const { data: created, error: insErr } = await admin
      .from("booking_disputes")
      .insert({
        booking_id: booking.id,
        raised_by_user_id: params.actorUserId,
        raised_by_role:
          params.actorRole === "admin"
            ? "admin"
            : isWorker
            ? "worker"
            : params.actorRole === "contractor"
            ? "contractor"
            : "customer",
        category: params.category,
        reason: params.reason.trim(),
        status: "open",
      })
      .select("*")
      .single();

    if (insErr) {
      if (insErr.code === "23505") {
        throw new AppError(
          "An active support or dispute ticket is already open for this booking.",
          409,
          "ACTIVE_DISPUTE_EXISTS"
        );
      }
      throw insErr;
    }

    await admin
      .from("bookings")
      .update({ dispute_status: "open", payment_status: "disputed", updated_at: new Date().toISOString() })
      .eq("id", booking.id);

    const counterpartyId = isCustomer ? workerUserId : booking.customer_id;
    if (counterpartyId) {
      await admin.from("user_notifications").insert({
        user_id: counterpartyId,
        booking_id: booking.id,
        type: "booking_dispute_opened",
        title: `Support ticket opened: ${booking.service_title}`,
        body: `A ${params.category.replace(/_/g, " ")} inquiry was logged on booking ${booking.booking_reference}.`,
        action_url: isCustomer ? "/dashboard" : "/customer/bookings",
      });
    }

    return created as DemoBookingDisputeRecord;
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return runLocalDispute();
    }
    throw new AppError("Could not submit support request right now.", 503, "DATABASE_UNAVAILABLE");
  }
}

/**
 * List disputes for a specific booking (participant-authorized).
 */
export async function listBookingDisputes(params: {
  bookingId: string;
  actorUserId: string;
  actorRole: string;
  actorWorkerProfileId?: string | null;
}): Promise<DemoBookingDisputeRecord[]> {
  assertBookingDbAvailable();

  const runLocal = (): DemoBookingDisputeRecord[] => {
    const booking = localDemoStore.getBookingById(params.bookingId);
    if (!booking) throw new AppError("Booking record not found.", 404, "NOT_FOUND");
    const localWp = localDemoStore.findWorkerProfileBySlugOrId(booking.worker_profile_id);
    const isCustomer = booking.customer_id === params.actorUserId;
    const isWorker =
      localWp?.user_id === params.actorUserId ||
      (Boolean(params.actorWorkerProfileId) && booking.worker_profile_id === params.actorWorkerProfileId);
    if (!isCustomer && !isWorker && params.actorRole !== "admin") {
      throw new AppError("Forbidden: You are not a participant on this booking.", 403, "FORBIDDEN");
    }
    return localDemoStore.getDisputesByBookingId(booking.id);
  };

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Dispute service is unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return runLocal();
  }

  try {
    const admin = createAdminClient();
    const { data: booking, error: fetchErr } = await admin
      .from("bookings")
      .select("id, customer_id, worker_profile_id, worker_profile:worker_profiles(user_id)")
      .eq("id", params.bookingId)
      .maybeSingle();

    if (fetchErr) throw fetchErr;
    if (!booking) throw new AppError("Booking record not found.", 404, "NOT_FOUND");

    const workerUserId = (booking as unknown as { worker_profile?: { user_id?: string | null } }).worker_profile?.user_id || null;
    if (
      booking.customer_id !== params.actorUserId &&
      workerUserId !== params.actorUserId &&
      params.actorRole !== "admin"
    ) {
      throw new AppError("Forbidden: You are not a participant on this booking.", 403, "FORBIDDEN");
    }

    const { data: disputes, error: dispErr } = await admin
      .from("booking_disputes")
      .select("*")
      .eq("booking_id", booking.id)
      .order("created_at", { ascending: false });

    if (dispErr) throw dispErr;
    return (disputes as DemoBookingDisputeRecord[]) || [];
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return runLocal();
    }
    throw new AppError("Could not load disputes right now.", 503, "DATABASE_UNAVAILABLE");
  }
}

/**
 * Fetch owner-scoped notifications and unread count.
 */
export async function getUserNotifications(userId: string): Promise<{
  notifications: DemoNotificationRecord[];
  unreadCount: number;
}> {
  assertBookingDbAvailable();
  if (!userId) return { notifications: [], unreadCount: 0 };

  const runLocal = () => {
    const list = localDemoStore.getUserNotifications(userId);
    return {
      notifications: list,
      unreadCount: list.filter((n) => !n.is_read).length,
    };
  };

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Notifications service is unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return runLocal();
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("user_notifications")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) throw error;
    const list = (data as DemoNotificationRecord[]) || [];
    if (list.length === 0 && isDemoPersistenceAllowed()) {
      const local = runLocal();
      if (local.notifications.length > 0) return local;
    }
    return {
      notifications: list,
      unreadCount: list.filter((n) => !n.is_read).length,
    };
  } catch (err: unknown) {
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return runLocal();
    }
    throw new AppError("Could not load notifications right now.", 503, "DATABASE_UNAVAILABLE");
  }
}

/**
 * Mark a single notification or all user notifications as read (strictly owner-scoped).
 */
export async function markUserNotificationsRead(
  userId: string,
  options: { notificationId?: string; markAllRead?: boolean }
): Promise<{ updatedCount: number; unreadCount: number }> {
  assertBookingDbAvailable();

  const runLocal = () => {
    const updatedCount = localDemoStore.markNotificationsRead(userId, options);
    const list = localDemoStore.getUserNotifications(userId);
    return { updatedCount, unreadCount: list.filter((n) => !n.is_read).length };
  };

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Notifications service is unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return runLocal();
  }

  try {
    const supabase = await createServerSupabaseClient();
    const nowIso = new Date().toISOString();
    let query = supabase
      .from("user_notifications")
      .update({ is_read: true, read_at: nowIso })
      .eq("user_id", userId)
      .eq("is_read", false);

    if (!options.markAllRead && options.notificationId) {
      query = query.eq("id", options.notificationId);
    }

    const { data: updatedRows, error } = await query.select("id");
    if (error) throw error;

    const { count } = await supabase
      .from("user_notifications")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("is_read", false);

    return {
      updatedCount: updatedRows?.length || 0,
      unreadCount: count ?? 0,
    };
  } catch (err: unknown) {
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return runLocal();
    }
    throw new AppError("Could not update notification read state.", 503, "DATABASE_UNAVAILABLE");
  }
}
