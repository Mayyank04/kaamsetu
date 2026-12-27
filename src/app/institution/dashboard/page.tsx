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
        <div className="max-w-md w-full rounded-lg border border-forest/15 bg-white p-8 text-center">
          <h1 className="text-xl font-semibold text-forest">Institution Profile Pending</h1>
          <p className="mt-2 text-sm text-charcoal/70">
            Your institutional account is not yet linked to an approved training partner record.
            Contact KAAMSETU partner onboarding to complete institution provisioning.
          </p>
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
