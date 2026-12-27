import { NextRequest, NextResponse } from "next/server";
import { updateBookingStatus } from "@/lib/supabase/db/bookings";
import { BookingStatus } from "@/types/database.types";
import { validateBookingTransition } from "@/server/domain/booking-rules";
import { handleApiError, createSuccessResponse, NotFoundError } from "@/lib/error/handler";
import { requireWorker, AuthError } from "@/lib/auth/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isConfigured } from "@/lib/env";
import {
  isDemoPersistenceAllowed,
  isNetworkOrConnectivityError,
  localDemoStore,
} from "@/lib/demo/local-demo-store";
import { z } from "zod";

const bookingStatusSchema = z.object({
  status: z.enum(["confirmed", "in_progress", "completed", "cancelled"]),
  cancellation_reason: z.string().optional(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireWorker();
    const { id } = await context.params;
    const json = await request.json();
    const { status, cancellation_reason } = bookingStatusSchema.parse(json);

    let bookingRecord: {
      status: BookingStatus;
      assignedUserId: string | null;
      workerProfileId: string | null;
    } | null = null;

    if (isConfigured.supabase) {
      const supabase = await createServerSupabaseClient();
      const { data: booking, error: fetchErr } = await supabase
        .from("bookings")
        .select(`
          id,
          status,
          worker_profile_id,
          worker_profile:worker_profiles(user_id)
        `)
        .eq("id", id)
        .maybeSingle();

      if (!fetchErr && booking) {
        bookingRecord = {
          status: booking.status as BookingStatus,
          assignedUserId: (booking as any)?.worker_profile?.user_id || null,
          workerProfileId: booking.worker_profile_id || null,
        };
      } else if (isDemoPersistenceAllowed() && (!booking || isNetworkOrConnectivityError(fetchErr))) {
        const localBk = localDemoStore.getBookingById(id);
        if (localBk) {
          const localWp = localDemoStore.findWorkerProfileBySlugOrId(localBk.worker_profile_id);
          bookingRecord = {
            status: localBk.status as BookingStatus,
            assignedUserId: localWp?.user_id || null,
            workerProfileId: localBk.worker_profile_id,
          };
        }
      } else if (fetchErr) {
        throw fetchErr;
      }
    } else if (isDemoPersistenceAllowed()) {
      const localBk = localDemoStore.getBookingById(id);
      if (localBk) {
        const localWp = localDemoStore.findWorkerProfileBySlugOrId(localBk.worker_profile_id);
        bookingRecord = {
          status: localBk.status as BookingStatus,
          assignedUserId: localWp?.user_id || null,
          workerProfileId: localBk.worker_profile_id,
        };
      }
    }

    if (!bookingRecord) {
      throw new NotFoundError("Booking record not found.");
    }

    const isAssignedWorker =
      bookingRecord.assignedUserId === user.id ||
      (Boolean(user.workerProfileId) && bookingRecord.workerProfileId === user.workerProfileId);

    if (!isAssignedWorker && user.role !== "admin") {
      throw new AuthError("Forbidden: You are not the assigned worker for this booking.", 403);
    }

    const transitionCheck = validateBookingTransition(
      bookingRecord.status,
      status as BookingStatus
    );
    if (!transitionCheck.allowed) {
      return NextResponse.json(
        { success: false, message: transitionCheck.reason || "Invalid booking status transition." },
        { status: 400 }
      );
    }

    const updated = await updateBookingStatus(
      id,
      status as BookingStatus,
      cancellation_reason
    );

    return createSuccessResponse(updated, {
      message: `Booking status updated to ${status}.`,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
