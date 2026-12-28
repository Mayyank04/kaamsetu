import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAuthenticatedSession, getDashboardPathForRole } from "@/lib/auth/server";
import { getInstitutionDashboardData } from "@/lib/supabase/db/institutions";
import { InstitutionDashboardView } from "@/components/dashboard/institution-dashboard-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Institution Credential & Verification Dashboard | KAAMSETU",
  description:
    "Manage vocational cohorts, skill assessments, restricted evidence review, multi-party approvals, and cryptographically signed credentials on KAAMSETU.",
};

export default async function InstitutionDashboardPage() {
  const { user } = await getAuthenticatedSession();
  if (!user) {
    redirect("/login?redirect=/institution/dashboard");
  }
  if (user.role !== "institution" && user.role !== "admin") {
    redirect(getDashboardPathForRole(user.role));
  }
  if (user.role !== "admin" && user.onboardingCompleted === false) {
    redirect("/onboarding");
  }

  let initialData = null;
  try {
    initialData = await getInstitutionDashboardData(user.id);
  } catch {
    initialData = null;
  }

  return (
    <div className="min-h-screen bg-background">
      <InstitutionDashboardView
        initialData={initialData}
        userFullName={user.fullName}
        currentUserId={user.id}
      />
    </div>
  );
}
