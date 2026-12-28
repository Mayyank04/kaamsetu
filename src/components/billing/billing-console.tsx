"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ExternalLink, RefreshCw, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EmptyState } from "@/components/ui/empty-state";
import {
  BillingCycle,
  calculateBillingBreakdown,
  PRICING_PLANS,
  SubscriptionTier,
} from "@/lib/config/pricing-plans";
import {
  formatInrFromPaise,
  resolveIndianGstStateCode,
  rupeesToPaise,
} from "@/lib/billing/currency-math";
import type {
  ContractorOrganization,
  FinancialAuditEvent,
  FinancialReconciliationException,
  SubscriptionOrder,
} from "@/types/database.types";

interface EntitlementSnapshot {
  effectiveTier: SubscriptionTier;
  isPaidActive: boolean;
  isExpired: boolean;
  maxRosterWorkers: number;
  maxActiveProjects: number;
  maxTeamMembers: number;
  statusNote: string;
}

interface GatewayStatusView {
  deploymentMode: "live_production" | "isolated_demo" | "local_development";
  livePaymentsAuthorized: boolean;
  liveGatewayConfigured: boolean;
  sandboxAvailable: boolean;
  activeDefaultGateway: string;
  activeTransactionMode: string;
  companyGstinConfigured: boolean;
  platformStateCode: string;
  platformStateName: string;
  sacCode: string;
  gstRatePercent: number;
  workerCommissionRatePercent: 0;
}

interface SegregatedTotalsView {
  orderCount: number;
  capturedCount: number;
  pendingCount: number;
  failedCount: number;
  refundedCount: number;
  partiallyRefundedCount: number;
  grossCapturedPaise: number;
  netBaseRevenuePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalGstPaise: number;
  refundedPaise: number;
  netCollectedAfterRefundsPaise: number;
  workerCommissionPaise: 0;
}

interface ReconciliationView {
  summary: {
    reconciliationType: string;
    bankDirectFeedConnected: false;
    currency: "INR";
    live: SegregatedTotalsView;
    test: SegregatedTotalsView;
    findings: Array<{
      orderReference: string | null;
      invoiceNumber: string | null;
      exceptionType: string;
      amountPaise: number;
      isTestMode: boolean;
      reason: string;
    }>;
    isFullyReconciled: boolean;
    workerZeroCommissionVerified: true;
  };
  gatewayStatus: GatewayStatusView;
  ordersCount: number;
  gstInvoicesCount: number;
  openExceptions: FinancialReconciliationException[];
  recentAuditEvents: FinancialAuditEvent[];
}

export interface ContractorBillingConsoleProps {
  userRole: string;
  userFullName: string;
  memberRole: string | null;
  initialOrganization: ContractorOrganization | null;
  initialEntitlements: EntitlementSnapshot | null;
  initialOrders: SubscriptionOrder[];
  initialGatewayStatus: GatewayStatusView;
  initialReconciliation: ReconciliationView | null;
}

function getOrderTotalPaise(order: SubscriptionOrder): number {
  if (typeof order.total_amount_paise === "number" && order.total_amount_paise > 0) {
    return order.total_amount_paise;
  }
  return rupeesToPaise(Number(order.total_amount || 0));
}

function statusBadgeVariant(status: string): "verified" | "provisional" | "destructive" | "outline" | "info" {
  if (status === "captured") return "verified";
  if (status === "failed") return "destructive";
  if (status === "refunded" || status === "partially_refunded") return "provisional";
  if (status === "pending" || status === "authorized") return "info";
  return "outline";
}

export function ContractorBillingConsole({
  userRole,
  memberRole,
  initialOrganization,
  initialEntitlements,
  initialOrders,
  initialGatewayStatus,
  initialReconciliation,
}: ContractorBillingConsoleProps) {
  const [org, setOrg] = useState<ContractorOrganization | null>(initialOrganization);
  const [entitlements, setEntitlements] = useState<EntitlementSnapshot | null>(initialEntitlements);
  const [orders, setOrders] = useState<SubscriptionOrder[]>(initialOrders);
  const [reconciliation, setReconciliation] = useState<ReconciliationView | null>(
    initialReconciliation
  );
  const [selectedTier, setSelectedTier] = useState<"pro" | "business">("pro");
  const [selectedCycle, setSelectedCycle] = useState<BillingCycle>("monthly");
  const [consentAgreed, setConsentAgreed] = useState(false);
  const [pendingOrder, setPendingOrder] = useState<SubscriptionOrder | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  const canManageBilling = memberRole === "owner" || userRole === "admin";
  const buyerStateCode = useMemo(
    () =>
      resolveIndianGstStateCode({
        gstin: org?.gstin,
        stateName: org?.operating_state,
      }),
    [org?.gstin, org?.operating_state]
  );

  const breakdown = useMemo(
    () => calculateBillingBreakdown(selectedTier, selectedCycle, buyerStateCode),
    [selectedTier, selectedCycle, buyerStateCode]
  );

  async function refreshAllData() {
    const [subRes, histRes, recRes] = await Promise.all([
      fetch("/api/contractor/subscription", { cache: "no-store" }),
      fetch("/api/contractor/billing/history", { cache: "no-store" }),
      fetch("/api/billing/reconciliation", { cache: "no-store" }),
    ]);

    if (subRes.ok) {
      const subJson = await subRes.json();
      const d = subJson?.data;
      if (d) {
        setEntitlements(d.entitlements || {
          effectiveTier: d.effectiveTier,
          isPaidActive: d.isPaidActive,
          isExpired: d.isExpired,
          maxRosterWorkers: d.maxRosterWorkers,
          maxActiveProjects: d.maxActiveProjects,
          maxTeamMembers: d.maxTeamMembers,
          statusNote: d.statusNote,
        });
        setOrg((prev) =>
          prev
            ? {
                ...prev,
                subscription_tier: d.currentTier ?? prev.subscription_tier,
                subscription_status: d.status ?? prev.subscription_status,
                max_roster_workers: d.maxRosterWorkers ?? prev.max_roster_workers,
                subscription_expires_at: d.expiresAt ?? null,
              }
            : prev
        );
      }
    }

    if (histRes.ok) {
      const histJson = await histRes.json();
      if (Array.isArray(histJson?.data)) {
        setOrders(histJson.data);
      }
    }

    if (recRes.ok) {
      const recJson = await recRes.json();
      if (recJson?.data) {
        setReconciliation(recJson.data);
      }
    }
  }

  async function handleCreateOrder() {
    setStatusMessage(null);
    if (!consentAgreed) {
      setStatusMessage({
        tone: "error",
        text: "Please accept the subscription billing and GST terms before creating an order.",
      });
      return;
    }

    setBusyAction("create_order");
    try {
      const idempotencyKey = `ui-${org?.id?.slice(0, 8) || "org"}-${selectedTier}-${selectedCycle}-${Date.now()}`;
      const res = await fetch("/api/contractor/billing/order", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({
          tier: selectedTier,
          cycle: selectedCycle,
          contractorStateCode: buyerStateCode,
          idempotencyKey,
          customerConsentAgreed: true,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setStatusMessage({
          tone: "error",
          text: json?.error?.message || json?.error || "Could not create billing order.",
        });
        return;
      }

      const created: SubscriptionOrder = json.data.order;
      setPendingOrder(created);
      setStatusMessage({
        tone: "success",
        text: `Order ${created.order_reference} created for ${formatInrFromPaise(getOrderTotalPaise(created))}. Verify payment below to activate entitlements.`,
      });
      await refreshAllData();
    } catch {
      setStatusMessage({
        tone: "error",
        text: "Network error while creating subscription order. Please retry.",
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSandboxVerify(simulateFailure: boolean) {
    if (!pendingOrder) return;
    setStatusMessage(null);
    setBusyAction(simulateFailure ? "simulate_fail" : "simulate_capture");

    try {
      const paymentId = `pay_sbx_${Date.now().toString(36)}`;
      const res = await fetch("/api/contractor/billing/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderReference: pendingOrder.order_reference,
          gatewayOrderId: pendingOrder.gateway_order_id || `sandbox_ord_${pendingOrder.order_reference}`,
          gatewayPaymentId: paymentId,
          amountPaise: getOrderTotalPaise(pendingOrder),
          currency: "INR",
          sandboxSimulateCapture: !simulateFailure,
          sandboxSimulateFailure: simulateFailure,
        }),
      });
      const json = await res.json();

      if (!res.ok) {
        setPendingOrder(null);
        setStatusMessage({
          tone: "error",
          text:
            json?.error?.message ||
            json?.error ||
            "Payment was declined. Your subscription plan remains unchanged.",
        });
        await refreshAllData();
        return;
      }

      setPendingOrder(null);
      setConsentAgreed(false);
      setStatusMessage({
        tone: "success",
        text: `Payment verified and captured (${json.data?.invoiceNumber || pendingOrder.order_reference}). Subscription entitlements updated.`,
      });
      await refreshAllData();
    } catch {
      setStatusMessage({
        tone: "error",
        text: "Network error while verifying payment.",
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCancelSubscription() {
    setStatusMessage(null);
    setBusyAction("cancel_sub");
    try {
      const res = await fetch("/api/contractor/billing/cancel", { method: "POST" });
      const json = await res.json();
      if (!res.ok) {
        setStatusMessage({
          tone: "error",
          text: json?.error?.message || "Could not cancel subscription.",
        });
        return;
      }
      setStatusMessage({
        tone: "success",
        text: "Subscription cancelled and reverted to Starter limits. Worker identity cards remain permanently free.",
      });
      await refreshAllData();
    } catch {
      setStatusMessage({
        tone: "error",
        text: "Network error while cancelling subscription.",
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSandboxRefund(orderReference: string) {
    setStatusMessage(null);
    setBusyAction(`refund_${orderReference}`);
    try {
      const res = await fetch("/api/contractor/billing/refund", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderReference,
          reason: "Full sandbox test refund initiated from contractor billing ledger",
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setStatusMessage({
          tone: "error",
          text: json?.error?.message || "Could not process refund.",
        });
        return;
      }
      setStatusMessage({
        tone: "success",
        text:
          json?.meta?.message ||
          `Refund processed (${json.data?.creditNoteNumber}). Paid entitlements reverted to Starter.`,
      });
      await refreshAllData();
    } catch {
      setStatusMessage({
        tone: "error",
        text: "Network error while issuing refund.",
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRunReconciliation() {
    setStatusMessage(null);
    setBusyAction("reconcile");
    try {
      const res = await fetch("/api/billing/reconciliation", { method: "POST" });
      const json = await res.json();
      if (!res.ok) {
        setStatusMessage({
          tone: "error",
          text: json?.error?.message || "Reconciliation run failed.",
        });
        return;
      }
      if (json?.data) {
        setReconciliation(json.data);
      }
      setStatusMessage({
        tone: "success",
        text:
          json?.meta?.message ||
          "Financial ledger reconciliation completed cleanly.",
      });
    } catch {
      setStatusMessage({
        tone: "error",
        text: "Network error during reconciliation run.",
      });
    } finally {
      setBusyAction(null);
    }
  }

  const effectiveTier = entitlements?.effectiveTier || org?.subscription_tier || "starter";
  const effectivePlan = PRICING_PLANS[effectiveTier as SubscriptionTier] || PRICING_PLANS.starter;
  const gateway = reconciliation?.gatewayStatus || initialGatewayStatus;

  return (
    <div className="container mx-auto max-w-6xl px-4 sm:px-6 py-8 sm:py-10 space-y-8">
      {/* Top Breadcrumb & Page Heading */}
      <div className="flex flex-col gap-4 border-b border-border pb-6">
        <div>
          <Link
            href="/contractor/dashboard"
            className="inline-flex items-center gap-1.5 min-h-[44px] text-sm font-medium text-brand-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xs"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to Contractor Workspace
          </Link>
        </div>

        <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
          <div className="space-y-1.5">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-brand-ink">
              Billing, GST Invoices &amp; Financial Ledger
            </h1>
            <p className="text-sm sm:text-base text-muted-foreground max-w-2xl">
              Manage enterprise roster subscriptions, inspect exact paise GST tax invoices, and verify ledger reconciliation. Worker skill cards and artisan wages carry ₹0.00 platform commission permanently.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {gateway.sandboxAvailable ? (
              <Badge variant="provisional">
                Sandbox Test Mode ({gateway.activeTransactionMode})
              </Badge>
            ) : gateway.liveGatewayConfigured ? (
              <Badge variant="verified">Live Billing Active</Badge>
            ) : (
              <Badge variant="destructive">Live Gateway Pending Credentials</Badge>
            )}
            <Badge variant="verified">Worker Commission: ₹0.00 (0%)</Badge>
          </div>
        </div>
      </div>

      {/* Environment & Tax Disclosure Strip */}
      <div
        role="note"
        className="rounded-md border border-border bg-surface-elevated p-4 text-sm text-foreground flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
      >
        <div className="space-y-1">
          <p className="font-semibold text-brand-ink">
            {gateway.sandboxAvailable
              ? "Isolated Sandbox Mode Active — Test Payments Only"
              : gateway.liveGatewayConfigured
              ? "Live Razorpay Production Billing Active"
              : "Live Financial Gateway Disabled (Fail-Closed)"}
          </p>
          <p className="text-muted-foreground text-xs sm:text-sm">
            {gateway.sandboxAvailable
              ? "Orders created here are tagged as non-production sandbox transactions and segregated from live books. No real money is charged."
              : "Live subscription charges require explicit owner authorization and verified Razorpay credentials."}
            {" "}
            GST rate: {gateway.gstRatePercent}% (SAC {gateway.sacCode}, Supplier State: {gateway.platformStateName} {gateway.platformStateCode}).{" "}
            {gateway.companyGstinConfigured
              ? "Supplier GSTIN configured."
              : "Supplier GSTIN pending owner registration configuration (provisional test invoices only)."}
          </p>
        </div>
      </div>

      {/* Live Status Feedback */}
      {statusMessage && (
        <div
          role={statusMessage.tone === "error" ? "alert" : "status"}
          aria-live="polite"
          className={
            statusMessage.tone === "error"
              ? "rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive"
              : "rounded-md border border-status-success/40 bg-status-success-bg px-4 py-3 text-sm font-medium text-status-success"
          }
        >
          {statusMessage.text}
        </div>
      )}

      {!org ? (
        <EmptyState
          title="No contractor organization found"
          description="Create your contractor organization from the Contractor Workspace before managing subscriptions or GST tax invoices."
          action={
            <Button asChild>
              <Link href="/contractor/dashboard">Open Contractor Workspace</Link>
            </Button>
          }
        />
      ) : (
        <>
          {/* Current Subscription Summary Strip */}
          <section aria-labelledby="subscription-overview-heading" className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <Card className="lg:col-span-2">
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle id="subscription-overview-heading" className="text-lg">
                      {org.company_name}
                    </CardTitle>
                    <CardDescription>
                      {org.operating_city}, {org.operating_state} · GST State Code {buyerStateCode}
                      {org.gstin ? ` · GSTIN ${org.gstin}` : " · Buyer GSTIN not provided"}
                    </CardDescription>
                  </div>
                  <Badge variant={effectiveTier === "starter" ? "outline" : "sovereign"}>
                    {effectivePlan.name}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                  <div className="rounded-sm border border-border bg-surface-elevated p-3">
                    <div className="text-xs text-muted-foreground">Effective Tier</div>
                    <div className="mt-1 text-base font-bold text-brand-ink capitalize">
                      {effectiveTier}
                    </div>
                  </div>
                  <div className="rounded-sm border border-border bg-surface-elevated p-3">
                    <div className="text-xs text-muted-foreground">Status</div>
                    <div className="mt-1 text-base font-bold text-foreground capitalize">
                      {org.subscription_status}
                    </div>
                  </div>
                  <div className="rounded-sm border border-border bg-surface-elevated p-3">
                    <div className="text-xs text-muted-foreground">Roster Limit</div>
                    <div className="mt-1 text-base font-bold text-foreground tabular-nums">
                      {entitlements?.maxRosterWorkers ?? org.max_roster_workers} workers
                    </div>
                  </div>
                  <div className="rounded-sm border border-border bg-surface-elevated p-3">
                    <div className="text-xs text-muted-foreground">Valid Until</div>
                    <div className="mt-1 text-sm font-semibold text-foreground tabular-nums">
                      {org.subscription_expires_at
                        ? new Date(org.subscription_expires_at).toISOString().slice(0, 10)
                        : "Free Starter"}
                    </div>
                  </div>
                </div>

                {entitlements?.statusNote && (
                  <p className="text-xs text-muted-foreground">{entitlements.statusNote}</p>
                )}

                {canManageBilling && effectiveTier !== "starter" && (
                  <div className="pt-1 flex flex-wrap gap-3">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleCancelSubscription}
                      disabled={busyAction !== null}
                    >
                      {busyAction === "cancel_sub" ? "Cancelling..." : "Cancel Subscription (Revert to Starter)"}
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Constitutional Zero-Commission Guarantee Card */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-lg">Fair Labor Ledger Rule</CardTitle>
                <CardDescription>Enforced at database and API layers</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="flex items-baseline justify-between gap-3 border-b border-divider pb-2">
                  <span className="text-muted-foreground">Artisan wage commission</span>
                  <span className="font-mono font-bold text-status-success tabular-nums whitespace-nowrap">₹0.00 (0%)</span>
                </div>
                <div className="flex items-baseline justify-between gap-3 border-b border-divider pb-2">
                  <span className="text-muted-foreground">Worker identity cards</span>
                  <span className="font-semibold text-foreground whitespace-nowrap">Free forever</span>
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-muted-foreground">Billing currency</span>
                  <span className="font-mono font-semibold text-foreground whitespace-nowrap">INR (exact paise)</span>
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed pt-1">
                  Cancelling or refunding a contractor subscription never locks or deletes any worker&apos;s skill card or work history.
                </p>
              </CardContent>
            </Card>
          </section>

          {/* Plan Upgrade & Verified Checkout Panel */}
          {canManageBilling && (
            <section aria-labelledby="checkout-heading">
              <Card>
                <CardHeader>
                  <CardTitle id="checkout-heading" className="text-xl">
                    Upgrade or Renew Contractor Plan
                  </CardTitle>
                  <CardDescription>
                    Entitlements activate strictly after server-side signature, amount, and currency verification.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {(["pro", "business"] as const).map((tierKey) => {
                      const plan = PRICING_PLANS[tierKey];
                      const active = selectedTier === tierKey;
                      const tierBreak = calculateBillingBreakdown(tierKey, selectedCycle, buyerStateCode);
                      return (
                        <button
                          key={tierKey}
                          type="button"
                          onClick={() => setSelectedTier(tierKey)}
                          aria-pressed={active}
                          className={`text-left rounded-md border p-4 min-h-[44px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                            active
                              ? "border-brand-ink bg-surface-subtle"
                              : "border-border bg-card hover:border-border-strong"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-base font-bold text-brand-ink">{plan.name}</span>
                            <Badge variant={active ? "default" : "outline"}>
                              Up to {plan.maxRosterWorkers} workers
                            </Badge>
                          </div>
                          <div className="mt-2 flex items-baseline gap-2">
                            <span className="text-xl font-bold text-foreground tabular-nums">
                              {formatInrFromPaise(tierBreak.baseAmountPaise)}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              / {selectedCycle === "annual" ? "year" : "month"} + 18% GST
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                            Total payable: {formatInrFromPaise(tierBreak.totalAmountPaise)}
                          </p>
                        </button>
                      );
                    })}
                  </div>

                  {/* Billing Cycle Toggle + Exact Paise Tax Breakdown */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
                    <div className="space-y-4">
                      <div className="flex flex-wrap gap-2" role="group" aria-label="Billing cycle">
                        <Button
                          type="button"
                          variant={selectedCycle === "monthly" ? "default" : "outline"}
                          onClick={() => setSelectedCycle("monthly")}
                        >
                          Monthly (30 days)
                        </Button>
                        <Button
                          type="button"
                          variant={selectedCycle === "annual" ? "default" : "outline"}
                          onClick={() => setSelectedCycle("annual")}
                        >
                          Annual (365 days — Save 2 months)
                        </Button>
                      </div>

                      <label className="flex items-start gap-3 min-h-[44px] cursor-pointer rounded-sm border border-border bg-surface-elevated p-3">
                        <input
                          type="checkbox"
                          checked={consentAgreed}
                          onChange={(e) => setConsentAgreed(e.target.checked)}
                          className="mt-1 h-4 w-4 accent-forest"
                        />
                        <span className="text-xs sm:text-sm text-foreground leading-relaxed">
                          I agree to the subscription billing terms, 18% GST tax invoice breakdown, and acknowledge that paid entitlements activate only after verified capture.
                        </span>
                      </label>

                      <div className="flex flex-wrap items-center gap-3">
                        <Button
                          type="button"
                          onClick={handleCreateOrder}
                          disabled={busyAction !== null || !consentAgreed}
                        >
                          {busyAction === "create_order"
                            ? "Generating Order..."
                            : `Create Order (${formatInrFromPaise(breakdown.totalAmountPaise)})`}
                        </Button>
                      </div>
                    </div>

                    {/* Exact Minor-Unit Tax Summary */}
                    <div className="rounded-md border border-border bg-surface-elevated p-4 space-y-2 text-sm">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-brand-ink">Exact Minor-Unit GST Breakdown</span>
                        <span className="text-xs font-mono text-muted-foreground">SAC {breakdown.sacCode}</span>
                      </div>
                      <div className="flex justify-between pt-1">
                        <span className="text-muted-foreground">Taxable Base Amount</span>
                        <span className="font-mono tabular-nums">{formatInrFromPaise(breakdown.baseAmountPaise)}</span>
                      </div>
                      {breakdown.isInterstate ? (
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">
                            IGST @ 18% (State {breakdown.platformStateCode} → {breakdown.contractorStateCode})
                          </span>
                          <span className="font-mono tabular-nums">{formatInrFromPaise(breakdown.igstPaise)}</span>
                        </div>
                      ) : (
                        <>
                          <div className="flex justify-between">
                            <span className="text-muted-foreground">CGST @ 9% (Assam Intra-state)</span>
                            <span className="font-mono tabular-nums">{formatInrFromPaise(breakdown.cgstPaise)}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-muted-foreground">SGST @ 9% (Assam Intra-state)</span>
                            <span className="font-mono tabular-nums">{formatInrFromPaise(breakdown.sgstPaise)}</span>
                          </div>
                        </>
                      )}
                      <div className="flex justify-between border-t border-border pt-2 font-bold text-foreground">
                        <span>Total Payable (INR)</span>
                        <span className="font-mono tabular-nums">{formatInrFromPaise(breakdown.totalAmountPaise)}</span>
                      </div>
                    </div>
                  </div>

                  {/* Pending Order Verification Step */}
                  {pendingOrder && (
                    <div className="rounded-md border border-border-strong bg-surface-subtle p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-bold text-brand-ink">
                            Pending Order Ready for Server Verification: {pendingOrder.order_reference}
                          </h3>
                          <p className="text-xs text-muted-foreground font-mono">
                            Gateway Order: {pendingOrder.gateway_order_id} · Amount: {formatInrFromPaise(getOrderTotalPaise(pendingOrder))} ({getOrderTotalPaise(pendingOrder)} paise)
                          </p>
                        </div>
                        <Badge variant="provisional">
                          {pendingOrder.is_test_mode === false ? "LIVE ORDER" : "SANDBOX TEST ORDER"}
                        </Badge>
                      </div>

                      {gateway.sandboxAvailable ? (
                        <div className="flex flex-wrap gap-3">
                          <Button
                            type="button"
                            onClick={() => handleSandboxVerify(false)}
                            disabled={busyAction !== null}
                          >
                            {busyAction === "simulate_capture"
                              ? "Verifying Capture..."
                              : "Complete Sandbox Payment"}
                          </Button>
                          <Button
                            type="button"
                            variant="destructive"
                            onClick={() => handleSandboxVerify(true)}
                            disabled={busyAction !== null}
                          >
                            {busyAction === "simulate_fail"
                              ? "Simulating Decline..."
                              : "Simulate Payment Decline"}
                          </Button>
                        </div>
                      ) : (
                        <p className="text-xs text-muted-foreground">
                          Complete payment via your live gateway checkout flow. Sandbox simulation is disabled in live production.
                        </p>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            </section>
          )}

          {/* Billing Orders & GST Tax Invoices Ledger */}
          <section aria-labelledby="orders-ledger-heading" className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h2 id="orders-ledger-heading" className="text-xl font-bold text-brand-ink">
                  Orders &amp; GST Invoices
                </h2>
                <p className="text-sm text-muted-foreground">
                  Every order explicitly distinguishes test/sandbox transactions from live charges.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={refreshAllData}
                disabled={busyAction !== null}
              >
                <RefreshCw className="h-4 w-4 mr-1.5" aria-hidden="true" />
                Refresh Ledger
              </Button>
            </div>

            {orders.length === 0 ? (
              <EmptyState
                compact
                title="No billing orders recorded yet"
                description="When you upgrade to Contractor Pro or Business, every order, GST tax invoice, and credit note will appear here."
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Order / Invoice</TableHead>
                    <TableHead>Plan</TableHead>
                    <TableHead>Mode</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Total (INR)</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {orders.map((order) => {
                    const totalPaise = getOrderTotalPaise(order);
                    const isTest = order.is_test_mode !== false;
                    const invoiceReady =
                      order.status === "captured" ||
                      order.status === "partially_refunded" ||
                      order.status === "refunded";
                    const canSandboxRefund =
                      canManageBilling &&
                      gateway.sandboxAvailable &&
                      isTest &&
                      (order.status === "captured" || order.status === "partially_refunded");

                    return (
                      <TableRow key={order.order_reference}>
                        <TableCell>
                          <div className="font-mono text-xs font-semibold text-foreground">
                            {order.order_reference}
                          </div>
                          {order.invoice_number && (
                            <div className="font-mono text-xs text-muted-foreground">
                              Inv: {order.invoice_number}
                            </div>
                          )}
                          {order.credit_note_number && (
                            <div className="font-mono text-xs text-destructive">
                              CN: {order.credit_note_number}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="capitalize">
                          <div className="font-medium">{order.plan_tier}</div>
                          <div className="text-xs text-muted-foreground">{order.billing_cycle}</div>
                        </TableCell>
                        <TableCell>
                          <Badge variant={isTest ? "provisional" : "verified"}>
                            {isTest ? "TEST" : "LIVE"}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <Badge variant={statusBadgeVariant(order.status)}>
                            {order.status.replace("_", " ")}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums">
                          <div>{formatInrFromPaise(totalPaise)}</div>
                          {Number(order.refunded_amount_paise || 0) > 0 && (
                            <div className="text-xs text-destructive">
                              Refunded: -{formatInrFromPaise(Number(order.refunded_amount_paise))}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-2">
                            {invoiceReady ? (
                              <Button asChild size="sm" variant="outline" className="min-h-[44px]">
                                <a
                                  href={`/api/contractor/billing/invoice/${encodeURIComponent(order.order_reference)}?format=html`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  Invoice
                                  <ExternalLink className="h-3.5 w-3.5 ml-1.5" aria-hidden="true" />
                                </a>
                              </Button>
                            ) : (
                              <span className="text-xs text-muted-foreground">Unpaid</span>
                            )}
                            {canSandboxRefund && (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="min-h-[44px] text-destructive hover:text-destructive"
                                onClick={() => handleSandboxRefund(order.order_reference)}
                                disabled={busyAction !== null}
                              >
                                <RotateCcw className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                                {busyAction === `refund_${order.order_reference}` ? "Refunding..." : "Refund"}
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </section>

          {/* Financial Reconciliation & Segregated Live vs Test Books */}
          {reconciliation && (
            <section aria-labelledby="reconciliation-heading" className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h2 id="reconciliation-heading" className="text-xl font-bold text-brand-ink">
                    Reconciliation &amp; Audit Summary
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    Application ledger reconciliation segregating live production books from sandbox test runs.
                  </p>
                </div>
                {canManageBilling && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleRunReconciliation}
                    disabled={busyAction !== null}
                  >
                    {busyAction === "reconcile" ? "Reconciling..." : "Run Reconciliation Check"}
                  </Button>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {/* Live Books */}
                <Card>
                  <CardHeader className="pb-3">
                    <div className="flex items-center justify-between">
                      <CardTitle className="text-base">Live Production Ledger</CardTitle>
                      <Badge variant="verified">LIVE ONLY</Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-2 text-sm">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Gross Captured</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {formatInrFromPaise(reconciliation.summary.live.grossCapturedPaise)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">GST Collected (18%)</span>
                      <span className="font-mono tabular-nums">
                        {formatInrFromPaise(reconciliation.summary.live.totalGstPaise)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Refunds Issued</span>
                      <span className="font-mono tabular-nums">
                        {formatInrFromPaise(reconciliation.summary.live.refundedPaise)}
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-divider pt-2 font-semibold">
                      <span>Worker Wage Commission</span>
                      <span className="font-mono text-status-success tabular-nums">₹0.00</span>
                    </div>
                  </CardContent>
                </Card>

                {/* Sandbox / Test Books */}
                <Card>
                  <CardHeader className="pb-3">
                    <div className="flex items-center justify-between">
                      <CardTitle className="text-base">Sandbox / Test Ledger</CardTitle>
                      <Badge variant="provisional">TEST SEGREGATED</Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-2 text-sm">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Test Gross Captured</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {formatInrFromPaise(reconciliation.summary.test.grossCapturedPaise)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Test GST Computed (18%)</span>
                      <span className="font-mono tabular-nums">
                        {formatInrFromPaise(reconciliation.summary.test.totalGstPaise)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Test Refunds Issued</span>
                      <span className="font-mono tabular-nums">
                        {formatInrFromPaise(reconciliation.summary.test.refundedPaise)}
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-divider pt-2 font-semibold">
                      <span>Reconciliation Status</span>
                      <span
                        className={
                          reconciliation.summary.isFullyReconciled
                            ? "text-status-success"
                            : "text-destructive"
                        }
                      >
                        {reconciliation.summary.isFullyReconciled
                          ? "Balanced (0 discrepancies)"
                          : `${reconciliation.summary.findings.length} open discrepancy`}
                      </span>
                    </div>
                  </CardContent>
                </Card>
              </div>

              {/* Immutable Financial Audit Timeline */}
              {reconciliation.recentAuditEvents.length > 0 && (
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base">Recent Financial Audit Events (Append-Only)</CardTitle>
                    <CardDescription>
                      Server-recorded events for orders, captures, refunds, and cancellations.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <ul className="divide-y divide-divider text-sm">
                      {reconciliation.recentAuditEvents.slice(0, 10).map((evt) => (
                        <li
                          key={evt.id}
                          className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                        >
                          <div className="space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-xs font-semibold text-brand-ink">
                                {evt.event_type}
                              </span>
                              <Badge variant={evt.is_test_mode ? "provisional" : "verified"}>
                                {evt.is_test_mode ? "TEST" : "LIVE"}
                              </Badge>
                            </div>
                            <p className="text-foreground">{evt.summary}</p>
                          </div>
                          <div className="text-xs font-mono text-muted-foreground tabular-nums shrink-0 text-left sm:text-right">
                            <div>{formatInrFromPaise(evt.amount_paise)}</div>
                            <div>{new Date(evt.created_at).toISOString().slice(0, 19).replace("T", " ")} UTC</div>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </CardContent>
                </Card>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
