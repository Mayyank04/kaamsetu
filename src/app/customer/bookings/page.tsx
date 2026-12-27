import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAuthenticatedSession } from "@/lib/auth/server";
import { getCustomerBookings } from "@/lib/supabase/db/bookings";
import { CustomerBookingsContainer } from "@/components/customer/customer-bookings-container";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "My Service Bookings | KAAMSETU",
  description:
    "Track your service requests, view booking statuses, and connect directly with skilled professionals.",
};

export default async function CustomerBookingsPage() {
  const { user } = await getAuthenticatedSession();

  if (!user) {
    redirect("/login?redirect=/customer/bookings");
  }
  if (user.role !== "admin" && user.onboardingCompleted === false) {
    redirect("/onboarding");
  }

  const initialBookings = await getCustomerBookings(user.id);

  return (
    <div className="min-h-screen bg-background">
      <CustomerBookingsContainer initialBookings={initialBookings} />
    </div>
  );
}
