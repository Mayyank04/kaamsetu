import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { Review, Database } from "@/types/database.types";
import { isConfigured, isIsolatedDemoEnvironment } from "@/lib/env";
import {
  isDemoPersistenceAllowed,
  isNetworkOrConnectivityError,
  localDemoStore,
} from "@/lib/demo/local-demo-store";
import { AppError } from "@/lib/errors/app-error";
import * as crypto from "crypto";

export type InsertReview = Database["public"]["Tables"]["reviews"]["Insert"];

function isStrictLiveProduction(): boolean {
  return process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();
}

/**
 * Checks whether a customer is eligible to submit a verified review for a worker.
 * Rule: Customer must have at least one completed booking with the worker
 * that has not already been reviewed. Never fabricates eligibility.
 */
export async function checkReviewEligibility(
  customerId: string,
  workerProfileId: string,
  specificBookingId?: string
): Promise<{ eligible: boolean; eligibleBookingId: string | null; message: string }> {
  const checkLocal = () => {
    const bookings = localDemoStore
      .getCustomerBookings(customerId)
      .filter(
        (b) =>
          b.worker_profile_id === workerProfileId &&
          b.status === "completed" &&
          (!specificBookingId || b.id === specificBookingId)
      );

    if (bookings.length === 0) {
      return {
        eligible: false,
        eligibleBookingId: null,
        message: "You can only review a completed booking with this professional.",
      };
    }

    const unreviewed = bookings.find((b) => !localDemoStore.findReviewByBookingId(b.id));
    if (!unreviewed) {
      return {
        eligible: false,
        eligibleBookingId: null,
        message: "A verified review has already been submitted for this completed booking.",
      };
    }

    return {
      eligible: true,
      eligibleBookingId: unreviewed.id,
      message: "Eligible to submit a verified customer review.",
    };
  };

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Review eligibility database is unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return checkLocal();
  }

  try {
    const supabase = await createServerSupabaseClient();
    let bookingQuery = supabase
      .from("bookings")
      .select("id")
      .eq("customer_id", customerId)
      .eq("worker_profile_id", workerProfileId)
      .eq("status", "completed");

    if (specificBookingId) {
      bookingQuery = bookingQuery.eq("id", specificBookingId);
    }

    const { data: completedBookings, error: bookingErr } = await bookingQuery;
    if (bookingErr) throw bookingErr;

    if (!completedBookings || completedBookings.length === 0) {
      return {
        eligible: false,
        eligibleBookingId: null,
        message: "You can only review a completed booking with this professional.",
      };
    }

    const bookingIds = completedBookings.map((b) => b.id);
    const { data: existingReviews, error: revErr } = await supabase
      .from("reviews")
      .select("booking_id")
      .in("booking_id", bookingIds);
    if (revErr) throw revErr;

    const reviewedBookingIds = new Set((existingReviews || []).map((r) => r.booking_id));
    const unreviewedBooking = completedBookings.find((b) => !reviewedBookingIds.has(b.id));

    if (!unreviewedBooking) {
      return {
        eligible: false,
        eligibleBookingId: null,
        message: "A verified review has already been submitted for this completed booking.",
      };
    }

    return {
      eligible: true,
      eligibleBookingId: unreviewedBooking.id,
      message: "Eligible to review.",
    };
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return checkLocal();
    }
    throw new AppError("Could not verify review eligibility right now.", 503, "DATABASE_UNAVAILABLE");
  }
}

/**
 * Create a verified review tied to a completed booking.
 * Enforces single review per booking (409 DUPLICATE_REVIEW) and notifies the worker.
 */
export async function createReview(input: InsertReview): Promise<Review> {
  const createLocal = (): Review => {
    const booking = localDemoStore.getBookingById(input.booking_id);
    if (!booking) {
      throw new AppError("Associated booking was not found.", 404, "NOT_FOUND");
    }
    if (booking.customer_id !== input.customer_id) {
      throw new AppError("Forbidden: You can only review bookings you created.", 403, "FORBIDDEN");
    }
    if (booking.worker_profile_id !== input.worker_profile_id) {
      throw new AppError("Mismatch between booking and reviewed professional.", 400, "BOOKING_WORKER_MISMATCH");
    }
    if (booking.status !== "completed") {
      throw new AppError(
        "Reviews can only be submitted after the booking is completed.",
        400,
        "BOOKING_NOT_COMPLETED"
      );
    }

    const existing = localDemoStore.findReviewByBookingId(input.booking_id);
    if (existing) {
      throw new AppError(
        "A verified review has already been submitted for this booking.",
        409,
        "DUPLICATE_REVIEW"
      );
    }

    const nowIso = new Date().toISOString();
    const record: Review = {
      id: `rev-${crypto.randomUUID().slice(0, 12)}`,
      booking_id: input.booking_id,
      customer_id: input.customer_id,
      worker_profile_id: input.worker_profile_id,
      rating: input.rating,
      quality_rating: input.quality_rating ?? input.rating,
      punctuality_rating: input.punctuality_rating ?? input.rating,
      comment: input.comment,
      contractor_signed: Boolean(input.contractor_signed),
      created_at: nowIso,
      updated_at: nowIso,
    };

    const saved = localDemoStore.saveReview(record);
    const localWp = localDemoStore.findWorkerProfileBySlugOrId(input.worker_profile_id);
    if (localWp?.user_id) {
      localDemoStore.createNotification({
        user_id: localWp.user_id,
        booking_id: booking.id,
        type: "review_received",
        title: `New ${saved.rating}-star verified review received`,
        body: `Customer left a verified review on completed booking ${booking.booking_reference}.`,
        action_url: "/dashboard",
      });
    }

    return saved;
  };

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Review persistence database is unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return createLocal();
  }

  try {
    const supabase = await createServerSupabaseClient();
    const eligibility = await checkReviewEligibility(
      input.customer_id,
      input.worker_profile_id,
      input.booking_id
    );
    if (!eligibility.eligible) {
      const isDup = eligibility.message.toLowerCase().includes("already been submitted");
      throw new AppError(
        eligibility.message,
        isDup ? 409 : 400,
        isDup ? "DUPLICATE_REVIEW" : "REVIEW_INELIGIBLE"
      );
    }

    const { data, error } = await supabase
      .from("reviews")
      .insert(input)
      .select("*")
      .single();

    if (error) {
      if (error.code === "23505") {
        throw new AppError(
          "A verified review has already been submitted for this booking.",
          409,
          "DUPLICATE_REVIEW"
        );
      }
      throw error;
    }

    // Notify assigned worker via service role
    try {
      const admin = createAdminClient();
      const { data: wp } = await admin
        .from("worker_profiles")
        .select("user_id")
        .eq("id", input.worker_profile_id)
        .maybeSingle();
      if (wp?.user_id) {
        await admin.from("user_notifications").insert({
          user_id: wp.user_id,
          booking_id: input.booking_id,
          type: "review_received",
          title: `New ${input.rating}-star verified review received`,
          body: "A customer submitted a verified review on your completed service booking.",
          action_url: "/dashboard",
        });
      }
    } catch {
      // Non-fatal if notification delivery fails after review commit
    }

    return data;
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return createLocal();
    }
    throw new AppError("Could not publish review right now. Please try again.", 503, "DATABASE_UNAVAILABLE");
  }
}

export const addReview = createReview;

/**
 * Fetch real public reviews for a worker profile. Never returns hardcoded fake reviews.
 */
export async function getWorkerReviews(workerProfileId: string): Promise<Review[]> {
  if (!workerProfileId) return [];

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Review database is unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return localDemoStore.getWorkerReviews(workerProfileId);
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("reviews")
      .select(`
        *,
        customer:profiles(full_name, avatar_url)
      `)
      .eq("worker_profile_id", workerProfileId)
      .order("created_at", { ascending: false });

    if (error) throw error;
    return (data as unknown as Review[]) || [];
  } catch (err: unknown) {
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return localDemoStore.getWorkerReviews(workerProfileId);
    }
    throw new AppError("Could not load worker reviews.", 503, "DATABASE_UNAVAILABLE");
  }
}
