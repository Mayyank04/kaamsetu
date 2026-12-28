import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAuthenticatedSession, getDashboardPathForRole } from "@/lib/auth/server";
import { resolveContractorAccess } from "@/lib/supabase/db/contractors";
import {
  getFinancialReconciliationReport,
  getOrganizationBillingHistory,
  getPaymentGatewayStatus,
} from "@/lib/billing/payment-service";
import { ContractorBillingConsole } from "@/components/billing/billing-console";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Billing, GST Invoices & Financial Reconciliation | KAAMSETU",
  description:
    "Manage contractor subscriptions, GST tax invoices, refunds, and financial ledger reconciliation on KAAMSETU. Permanent 0% commission on worker wages.",
};

export default async function ContractorBillingPage() {
  const { user } = await getAuthenticatedSession();
  if (!user) {
    redirect("/login?redirect=/contractor/billing");
  }
  if (user.role !== "contractor" && user.role !== "admin") {
    redirect(getDashboardPathForRole(user.role));
  }
  if (user.role !== "admin" && user.onboardingCompleted === false) {
    redirect("/onboarding");
  }

  const access = await resolveContractorAccess(user.id).catch(() => null);
  const gatewayStatus = getPaymentGatewayStatus();

  const [orders, reconciliation] = access
    ? await Promise.all([
        getOrganizationBillingHistory(access.organization.id).catch(() => []),
        getFinancialReconciliationReport({
          organizationId: access.organization.id,
          persistFindings: false,
          actorUserId: user.id,
          actorRole: user.role,
        }).catch(() => null),
      ])
    : [[], null];

  return (
    <div className="min-h-screen bg-background text-foreground">
      <ContractorBillingConsole
        userRole={user.role}
        userFullName={user.fullName}
        memberRole={access?.memberRole || (user.role === "admin" ? "owner" : null)}
        initialOrganization={access?.organization || null}
        initialEntitlements={access?.entitlements || null}
        initialOrders={orders}
        initialGatewayStatus={gatewayStatus}
        initialReconciliation={reconciliation}
      />
    </div>
  );
}
