import { NextResponse } from "next/server";
import { BookingService } from "@/server/services/booking.service";
import { handleApiError, createSuccessResponse } from "@/lib/error/handler";
import { AppError } from "@/lib/errors/app-error";
import { requireCustomerOrContractor } from "@/lib/auth/server";

export async function GET() {
  try {
    const user = await requireCustomerOrContractor();

    const [bookings, notifState] = await Promise.all([
      BookingService.getCustomerBookings(user.id),
      BookingService.getNotifications(user.id),
    ]);

    return createSuccessResponse(bookings, {
      customerId: user.id,
      total: bookings.length,
      unreadNotificationCount: notifState.unreadCount,
      isDemo: user.isDemo,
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
