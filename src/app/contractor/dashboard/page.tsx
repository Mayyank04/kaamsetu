import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAuthenticatedSession, getDashboardPathForRole } from "@/lib/auth/server";
import { getContractorDashboardData } from "@/lib/supabase/db/contractors";
import { ContractorDashboardView } from "@/components/dashboard/contractor-dashboard-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Contractor Workforce Dashboard | KAAMSETU",
  description:
    "Manage consented workforce rosters, project deployments, staffing opportunities, team roles, and verified subscription billing on KAAMSETU.",
};

export default async function ContractorDashboardPage() {
  const { user } = await getAuthenticatedSession();
  if (!user) {
    redirect("/login?redirect=/contractor/dashboard");
  }
  if (user.role !== "contractor" && user.role !== "admin") {
    redirect(getDashboardPathForRole(user.role));
  }
  if (user.role !== "admin" && user.onboardingCompleted === false) {
    redirect("/onboarding");
  }

  let dashboardData = null;
  try {
    dashboardData = await getContractorDashboardData(user.id);
  } catch {
    dashboardData = null;
  }

  return (
    <div className="min-h-screen bg-background">
      <ContractorDashboardView
        initialData={dashboardData}
        userFullName={user.fullName}
      />
    </div>
  );
}
