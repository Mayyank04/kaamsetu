import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAuthenticatedSession, getDashboardPathForRole } from "@/lib/auth/server";
import { VendorService } from "@/server/services/vendor.service";
import { VendorDashboardView } from "@/components/vendor/vendor-dashboard-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Vendor & Small-Business Dashboard | KAAMSETU",
  description:
    "Manage your local business profile, services, service areas, customer enquiries, storefront photos, and privacy controls on KAAMSETU with ₹0.00 platform commission.",
};

export default async function VendorDashboardPage() {
  const { user } = await getAuthenticatedSession();
  if (!user) {
    redirect("/login?redirect=/vendor/dashboard");
  }
  if (user.role !== "vendor" && user.role !== "admin") {
    redirect(getDashboardPathForRole(user.role));
  }
  if (user.role !== "admin" && user.onboardingCompleted === false) {
    redirect("/onboarding");
  }

  let initialData = null;
  try {
    initialData = await VendorService.getDashboardSnapshot(user);
  } catch {
    initialData = null;
  }

  return (
    <div className="min-h-screen bg-background">
      <VendorDashboardView initialData={initialData} />
    </div>
  );
}
