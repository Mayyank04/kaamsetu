import { NextRequest } from "next/server";
import { getCustomerBookings } from "@/lib/supabase/db/bookings";
import { handleApiError, createSuccessResponse } from "@/lib/error/handler";
import { requireCustomerOrContractor } from "@/lib/auth/server";
import {
  DEMO_BOOKINGS_COOKIE,
  isDemoPersistenceAllowed,
  localDemoStore,
  verifyDemoCookiePayload,
} from "@/lib/demo/local-demo-store";
import type { Booking } from "@/types/database.types";

export async function GET(request: NextRequest) {
  try {
    const user = await requireCustomerOrContractor();

    if (isDemoPersistenceAllowed()) {
      const cookieBookings =
        verifyDemoCookiePayload<Booking[]>(
          "bookings",
          request.cookies.get(DEMO_BOOKINGS_COOKIE)?.value
        ) || [];
      for (const bk of cookieBookings) {
        if (bk.customer_id === user.id && !localDemoStore.getBookingById(bk.id)) {
          localDemoStore.saveBooking(bk);
        }
      }
    }

    const bookings = await getCustomerBookings(user.id);

    return createSuccessResponse(bookings, {
      customerId: user.id,
      total: bookings.length,
      isDemo: user.isDemo,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
