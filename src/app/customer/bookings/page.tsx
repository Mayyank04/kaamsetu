import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAuthenticatedSession } from "@/lib/auth/server";
import { getCustomerBookings, getUserNotifications } from "@/lib/supabase/db/bookings";
import { CustomerBookingsContainer } from "@/components/customer/customer-bookings-container";
import type { EnrichedCustomerBooking } from "@/lib/supabase/db/bookings";
import type { DemoNotificationRecord } from "@/lib/demo/local-demo-store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "My Service Bookings | KAAMSETU",
  description:
    "Track your service requests, reschedule or cancel bookings, confirm job completion, and leave verified reviews with zero platform commission.",
};

export default async function CustomerBookingsPage() {
  const { user } = await getAuthenticatedSession();

  if (!user) {
    redirect("/login?redirect=/customer/bookings");
  }
  if (user.role !== "admin" && user.onboardingCompleted === false) {
    redirect("/onboarding");
  }

  let initialBookings: EnrichedCustomerBooking[] = [];
  let initialNotifications: DemoNotificationRecord[] = [];
  let initialUnreadCount = 0;
  let initialError: string | null = null;

  try {
    const [bookings, notifState] = await Promise.all([
      getCustomerBookings(user.id),
      getUserNotifications(user.id),
    ]);
    initialBookings = bookings;
    initialNotifications = notifState.notifications;
    initialUnreadCount = notifState.unreadCount;
  } catch (err: unknown) {
    initialError =
      err instanceof Error
        ? err.message
        : "Booking history is temporarily unavailable. Please retry shortly.";
  }

  return (
    <div className="min-h-screen bg-background">
      <CustomerBookingsContainer
        initialBookings={initialBookings}
        initialNotifications={initialNotifications}
        initialUnreadCount={initialUnreadCount}
        initialError={initialError}
      />
    </div>
  );
}
