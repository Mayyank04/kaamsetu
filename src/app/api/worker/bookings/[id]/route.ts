import { NextRequest, NextResponse } from "next/server";
import { BookingService } from "@/server/services/booking.service";
import { handleApiError, createSuccessResponse } from "@/lib/error/handler";
import { AppError } from "@/lib/errors/app-error";
import { requireWorker } from "@/lib/auth/server";
import { z } from "zod";

const workerBookingStatusSchema = z.object({
  status: z.enum(["confirmed", "in_progress", "completed", "cancelled"]),
  cancellation_reason: z.string().trim().max(500).optional(),
  final_cost: z.number().nonnegative().max(5_000_000).optional(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireWorker();
    const { id } = await context.params;
    const json = await request.json();
    const { status, cancellation_reason, final_cost } =
      workerBookingStatusSchema.parse(json);

    const updated = await BookingService.transitionStatus(id, status, {
      userId: user.id,
      actorRole: user.role,
      actorWorkerProfileId: user.workerProfileId,
      cancellationReason: cancellation_reason,
      finalCost: final_cost,
    });

    return createSuccessResponse(updated, {
      message: `Booking status updated to ${status}.`,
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
