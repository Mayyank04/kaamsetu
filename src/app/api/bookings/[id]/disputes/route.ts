import { NextRequest, NextResponse } from "next/server";
import { BookingService } from "@/server/services/booking.service";
import { createBookingDisputeSchema } from "@/schemas/booking.schema";
import { requireAuthenticatedUser } from "@/lib/auth/server";
import { handleApiError, createSuccessResponse } from "@/lib/error/handler";
import { AppError } from "@/lib/errors/app-error";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthenticatedUser();
    const { id } = await context.params;

    const disputes = await BookingService.listDisputes({
      bookingId: id,
      actorUserId: user.id,
      actorRole: user.role,
      actorWorkerProfileId: user.workerProfileId,
    });

    return createSuccessResponse(disputes, {
      bookingId: id,
      total: disputes.length,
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

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthenticatedUser();
    const { id } = await context.params;
    const json = await request.json();
    const data = createBookingDisputeSchema.parse(json);

    const dispute = await BookingService.openDispute({
      bookingId: id,
      actorUserId: user.id,
      actorRole: user.role,
      actorWorkerProfileId: user.workerProfileId,
      category: data.category,
      reason: data.reason,
    });

    return createSuccessResponse(dispute, {
      message: "Support / dispute case logged and counterparty notified.",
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
