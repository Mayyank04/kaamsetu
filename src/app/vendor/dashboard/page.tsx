import type { Metadata } from "next";
import { VendorDashboardView } from "@/components/vendor/vendor-dashboard-view";
import { getAuthenticatedSession, getDashboardPathForRole } from "@/lib/auth/server";
import { VendorService } from "@/server/services/vendor.service";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Vendor Hub & Business Dashboard | KAAMSETU",
  description:
    "Manage your local shop, stall, service listings, produce catalog, operating hours, and customer inquiries with 0% platform commission.",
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

  let initialVendor = null;
  try {
    const result = await VendorService.getProfileForUser(user.id);
    initialVendor = result.vendor;
  } catch {
    initialVendor = null;
  }

  return (
    <div className="min-h-screen bg-background">
      <VendorDashboardView initialVendor={initialVendor} />
    </div>
  );
}
