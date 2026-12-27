import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAuthenticatedSession, getDashboardPathForRole } from "@/lib/auth/server";
import {
  getInstitutions,
  getInstitutionById,
  getInstitutionCohorts,
  getInstitutionalAggregateMetrics,
} from "@/lib/supabase/db/institutions";
import { InstitutionDashboardView } from "@/components/dashboard/institution-dashboard-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Institutional Partnerships & Vocational Cohorts | KAAMSETU Digital Identity",
  description:
    "Institutional training cohorts, outcome verification, trainee progress tracking, and privacy-preserving consent management for ASDM and vocational ITIs.",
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

  const [ownedInstitution, aggregateMetrics] = await Promise.all([
    user.institutionId
      ? getInstitutionById(user.institutionId)
      : user.role === "admin"
        ? getInstitutions().then((list) => list[0] ?? null)
        : Promise.resolve(null),
    getInstitutionalAggregateMetrics(),
  ]);

  if (!ownedInstitution) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-md border border-border bg-card p-8 text-center space-y-4">
          <h1 className="text-xl font-semibold text-brand-ink">Institution Profile Pending</h1>
          <p className="text-sm text-muted-foreground">
            Your institutional account is not yet linked to a training partner record.
            Complete your institutional onboarding profile to get started.
          </p>
          <a
            href="/onboarding"
            className="inline-flex h-11 items-center justify-center rounded-sm bg-primary px-5 text-sm font-semibold text-primary-foreground"
          >
            Complete Institution Onboarding
          </a>
        </div>
      </div>
    );
  }

  const cohorts = await getInstitutionCohorts(ownedInstitution.id);

  return (
    <div className="min-h-screen bg-background">
      <InstitutionDashboardView
        institution={ownedInstitution}
        cohorts={cohorts}
        aggregateMetrics={aggregateMetrics}
      />
    </div>
  );
}
