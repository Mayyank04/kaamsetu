import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAuthenticatedSession, getDashboardPathForRole } from "@/lib/auth/server";
import { getContractorDashboardData } from "@/lib/supabase/db/contractors";
import { ContractorDashboardView } from "@/components/dashboard/contractor-dashboard-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Contractor Pro SaaS Dashboard | KAAMSETU Digital Identity",
  description:
    "Manage verified workforce rosters, project deployments, site compliance dossiers, and subscription plans on KAAMSETU.",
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

  const dashboardData = await getContractorDashboardData(user.id);
  if (!dashboardData) {
    redirect("/login?redirect=/contractor/dashboard");
  }

  return (
    <div className="min-h-screen bg-background">
      <ContractorDashboardView initialData={dashboardData} />
    </div>
  );
}
