import { NextRequest, NextResponse } from "next/server";
import { BookingService } from "@/server/services/booking.service";
import { markNotificationsReadSchema } from "@/schemas/booking.schema";
import { requireAuthenticatedUser } from "@/lib/auth/server";
import { handleApiError, createSuccessResponse } from "@/lib/error/handler";
import { AppError } from "@/lib/errors/app-error";

export async function GET() {
  try {
    const user = await requireAuthenticatedUser();
    const result = await BookingService.getNotifications(user.id);

    return createSuccessResponse(result.notifications, {
      unreadCount: result.unreadCount,
      total: result.notifications.length,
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

export async function PATCH(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser();
    const json = await request.json();
    const data = markNotificationsReadSchema.parse(json);

    if (!data.markAllRead && !data.notificationId) {
      return NextResponse.json(
        {
          success: false,
          code: "INVALID_INPUT",
          message: "Provide notificationId or markAllRead: true.",
        },
        { status: 400 }
      );
    }

    const result = await BookingService.markNotificationsRead(user.id, {
      notificationId: data.notificationId,
      markAllRead: data.markAllRead,
    });

    return createSuccessResponse(result, {
      message: data.markAllRead
        ? "All notifications marked as read."
        : "Notification marked as read.",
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
