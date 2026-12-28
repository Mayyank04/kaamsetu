import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAuthenticatedSession, getDashboardPathForRole } from "@/lib/auth/server";
import { getAdminSystemOverview } from "@/server/services/admin-governance.service";
import { AdminGovernanceConsole } from "@/components/admin/admin-governance-console";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Operational Administration & Governance Console | KAAMSETU",
  description:
    "Restricted MFA-enforced operational governance console for moderation, support, dual approvals, regional rollout, financial exceptions, and immutable audit trails.",
  robots: { index: false, follow: false },
};

export default async function AdminDashboardPage() {
  const { user } = await getAuthenticatedSession();
  if (!user) {
    redirect("/login?redirect=/admin/dashboard");
  }
  if (user.role !== "admin") {
    redirect(getDashboardPathForRole(user.role));
  }

  const mfaReady = Boolean(user.mfaEnabled && user.mfaVerified);
  let initialOverview = null;

  if (mfaReady) {
    try {
      initialOverview = await getAdminSystemOverview();
    } catch {
      initialOverview = null;
    }
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <AdminGovernanceConsole
        adminUser={{
          id: user.id,
          fullName: user.fullName,
          mfaEnabled: Boolean(user.mfaEnabled),
          mfaVerified: Boolean(user.mfaVerified),
        }}
        initialOverview={initialOverview}
      />
    </div>
  );
}
