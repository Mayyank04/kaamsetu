import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAuthenticatedSession, getDashboardPathForRole } from "@/lib/auth/server";
import { getWorkerDashboardData } from "@/lib/supabase/db/dashboard";
import { WorkerDashboardContainer } from "@/components/dashboard/worker-dashboard-container";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Worker Self-Sovereign Dashboard | KAAMSETU Digital Identity",
  description:
    "Manage your verified digital identity, upload portfolio evidence to Supabase Storage, review job requests, manage skills, and control public visibility.",
};

export default async function DashboardPage() {
  const { user } = await getAuthenticatedSession();
  if (!user) {
    redirect("/login?redirect=/dashboard");
  }
  if (user.role !== "worker" && user.role !== "admin") {
    redirect(getDashboardPathForRole(user.role));
  }
  if (user.role !== "admin" && user.onboardingCompleted === false) {
    redirect("/onboarding");
  }

  const dashboardData = await getWorkerDashboardData(user.slug || undefined);

  return (
    <div className="min-h-screen bg-background">
      <WorkerDashboardContainer initialData={dashboardData} />
    </div>
  );
}
