import { NextRequest, NextResponse } from "next/server";
import { BookingService } from "@/server/services/booking.service";
import { normalizeBookingStatus } from "@/server/domain/booking-rules";
import { bookingStatusTransitionSchema } from "@/schemas/booking.schema";
import { handleApiError, createSuccessResponse } from "@/lib/error/handler";
import { AppError } from "@/lib/errors/app-error";
import { requireAuthenticatedUser } from "@/lib/auth/server";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthenticatedUser();
    const { id } = await context.params;
    const json = await request.json();
    const { status, cancellation_reason, final_cost } =
      bookingStatusTransitionSchema.parse(json);

    const targetStatus = normalizeBookingStatus(status);

    const updated = await BookingService.transitionStatus(id, targetStatus, {
      userId: user.id,
      actorRole: user.role,
      actorWorkerProfileId: user.workerProfileId,
      cancellationReason: cancellation_reason,
      finalCost: final_cost,
    });

    return createSuccessResponse(updated, {
      message: `Booking ${id} transitioned to state: ${targetStatus}.`,
      transition: targetStatus,
    });
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json(
        {
          success: false,
          code: error.code,
          message: error.message,
          error: error.message,
        },
        { status: error.statusCode }
      );
    }
    return handleApiError(error);
  }
}
