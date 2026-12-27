"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Download, RefreshCw, ShieldAlert, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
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

type AdminTab =
  | "overview"
  | "users"
  | "moderation"
  | "support"
  | "finance"
  | "governance"
  | "audit";

interface AdminOverviewData {
  dataSource: string;
  containsSimulatedData: false;
  rolloutClassification: string;
  authorizedPilotRegions: string[];
  constitutionalCommissionRate: string;
  counts: {
    usersTotal: number;
    suspendedUsers: number;
    workersTotal: number;
    publishedWorkers: number;
    contractorOrgs: number;
    vendors: number;
    institutions: number;
    openAbuseReports: number;
    openBookingDisputes: number;
    activeSecurityIncidents: number;
    openFinancialExceptions: number;
    pendingDualApprovals: number;
    auditEntriesTotal: number;
  };
  systemHealth: {
    databaseConfigured: boolean;
    deploymentMode: string;
    otpMode: string;
    smsCarrierConfigured: boolean;
    aiProviderConfigured: boolean;
    livePaymentsConfigured: boolean;
    livePaymentsAuthorized: boolean;
    companyGstinConfigured: boolean;
    checkedAt: string;
  };
}

export interface AdminGovernanceConsoleProps {
  adminUser: {
    id: string;
    fullName: string;
    mfaEnabled: boolean;
    mfaVerified: boolean;
  };
  initialOverview: AdminOverviewData | null;
}

const TAB_ITEMS: Array<{ id: AdminTab; label: string }> = [
  { id: "overview", label: "Overview & Health" },
  { id: "users", label: "Users & Orgs" },
  { id: "moderation", label: "Moderation" },
  { id: "support", label: "Support & Incidents" },
  { id: "finance", label: "Financial Exceptions" },
  { id: "governance", label: "Rollout, Flags & Dual Approval" },
  { id: "audit", label: "Audit Log & Exports" },
];

export function AdminGovernanceConsole({
  adminUser,
  initialOverview,
}: AdminGovernanceConsoleProps) {
  const [mfaVerified, setMfaVerified] = useState(
    Boolean(adminUser.mfaEnabled && adminUser.mfaVerified)
  );
  const [activeTab, setActiveTab] = useState<AdminTab>("overview");
  const [overview, setOverview] = useState<AdminOverviewData | null>(initialOverview);
  const [directory, setDirectory] = useState<{ users: any[]; organizations: any[] }>({
    users: [],
    organizations: [],
  });
  const [moderation, setModeration] = useState<{
    workers: any[];
    credentials: any[];
    institutionalCredentials: any[];
  }>({ workers: [], credentials: [], institutionalCredentials: [] });
  const [support, setSupport] = useState<{
    abuseReports: any[];
    bookingDisputes: any[];
    workerDisputes: any[];
    securityIncidents: any[];
  }>({ abuseReports: [], bookingDisputes: [], workerDisputes: [], securityIncidents: [] });
  const [financeExceptions, setFinanceExceptions] = useState<any[]>([]);
  const [governance, setGovernance] = useState<{
    regions: any[];
    featureFlags: any[];
    dualApprovals: any[];
    evidenceRecords: any[];
  }>({ regions: [], featureFlags: [], dualApprovals: [], evidenceRecords: [] });
  const [auditData, setAuditData] = useState<{
    logs: any[];
    totalCount: number;
    chainIntegrity: { valid: boolean; checkedCount: number; brokenAtId: string | null };
  }>({ logs: [], totalCount: 0, chainIntegrity: { valid: true, checkedCount: 0, brokenAtId: null } });

  // Mandatory written justification & filter inputs
  const [actionReason, setActionReason] = useState("");
  const [userSearch, setUserSearch] = useState("");
  const [auditFilterQuery, setAuditFilterQuery] = useState("");
  const [auditFilterAction, setAuditFilterAction] = useState("");
  const [incidentTitle, setIncidentTitle] = useState("");
  const [incidentSeverity, setIncidentSeverity] = useState<"low" | "medium" | "high" | "critical">("high");
  const [evidenceClaimId, setEvidenceClaimId] = useState("");
  const [evidenceClaimDesc, setEvidenceClaimDesc] = useState("");
  const [exportDataset, setExportDataset] = useState("audit_logs");
  const [exportReason, setExportReason] = useState("");

  // Inline MFA enrollment state for unenrolled admins
  const [enrollSecret, setEnrollSecret] = useState<string | null>(null);
  const [enrollQr, setEnrollQr] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState("");
  const [mfaNotice, setMfaNotice] = useState<string | null>(null);

  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const loadAllOperationalData = useCallback(async () => {
    if (!mfaVerified) return;
    setBusy("refresh");
    try {
      const [ovRes, usrRes, modRes, supRes, finRes, govRes, audRes] = await Promise.all([
        fetch("/api/admin/overview", { cache: "no-store" }),
        fetch(`/api/admin/users${userSearch ? `?q=${encodeURIComponent(userSearch)}` : ""}`, {
          cache: "no-store",
        }),
        fetch("/api/admin/moderation", { cache: "no-store" }),
        fetch("/api/admin/support", { cache: "no-store" }),
        fetch("/api/billing/exceptions", { cache: "no-store" }),
        fetch("/api/admin/governance", { cache: "no-store" }),
        fetch(
          `/api/admin/audit?q=${encodeURIComponent(auditFilterQuery)}&action=${encodeURIComponent(auditFilterAction)}`,
          { cache: "no-store" }
        ),
      ]);

      if (ovRes.ok) {
        const j = await ovRes.json();
        if (j?.data) setOverview(j.data);
      }
      if (usrRes.ok) {
        const j = await usrRes.json();
        if (j?.data) setDirectory(j.data);
      }
      if (modRes.ok) {
        const j = await modRes.json();
        if (j?.data) setModeration(j.data);
      }
      if (supRes.ok) {
        const j = await supRes.json();
        if (j?.data) setSupport(j.data);
      }
      if (finRes.ok) {
        const j = await finRes.json();
        setFinanceExceptions(j?.exceptions || j?.data?.exceptions || []);
      }
      if (govRes.ok) {
        const j = await govRes.json();
        if (j?.data) setGovernance(j.data);
      }
      if (audRes.ok) {
        const j = await audRes.json();
        if (j?.data) setAuditData(j.data);
      }
    } finally {
      setBusy(null);
    }
  }, [mfaVerified, userSearch, auditFilterQuery, auditFilterAction]);

  useEffect(() => {
    if (mfaVerified) {
      void loadAllOperationalData();
    }
  }, [mfaVerified, loadAllOperationalData]);

  function requireReasonInput(): string | null {
    const clean = actionReason.trim();
    if (clean.length < 10) {
      setFeedback({
        tone: "error",
        text: "Enter an operational justification of at least 10 characters in the Mandatory Audit Reason box before executing administrative actions.",
      });
      return null;
    }
    return clean;
  }

  async function runAdminPost(
    endpoint: string,
    payload: Record<string, unknown>,
    method: "POST" | "PATCH" = "POST"
  ) {
    setFeedback(null);
    setBusy(endpoint);
    try {
      const res = await fetch(endpoint, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        setFeedback({
          tone: "error",
          text: json?.error?.message || json?.error || json?.message || "Administrative action rejected.",
        });
        return false;
      }
      setFeedback({
        tone: "success",
        text: json?.meta?.message || json?.data?.message || "Action recorded in immutable admin audit ledger.",
      });
      await loadAllOperationalData();
      return true;
    } catch {
      setFeedback({
        tone: "error",
        text: "Network error communicating with governance endpoint.",
      });
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function handleStartMfaEnroll() {
    setMfaNotice(null);
    setBusy("mfa_enroll");
    try {
      const res = await fetch("/api/auth/mfa/enroll", { method: "POST" });
      const json = await res.json();
      if (!res.ok) {
        setMfaNotice(json?.message || json?.error || "Could not start MFA enrollment.");
        return;
      }
      setEnrollSecret(json.secret || json.data?.secret || null);
      setEnrollQr(json.qrCodeDataUrl || json.data?.qrCodeDataUrl || null);
    } finally {
      setBusy(null);
    }
  }

  async function handleConfirmMfaEnroll() {
    setMfaNotice(null);
    setBusy("mfa_confirm");
    try {
      const res = await fetch("/api/auth/mfa/enable", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: totpCode.trim() }),
      });
      const json = await res.json();
      if (!res.ok) {
        setMfaNotice(json?.message || json?.error || "Invalid 6-digit authenticator code.");
        return;
      }
      setMfaVerified(true);
      window.location.reload();
    } finally {
      setBusy(null);
    }
  }

  async function handleExport(format: "json" | "csv") {
    setFeedback(null);
    const reason = exportReason.trim() || actionReason.trim();
    if (reason.length < 10) {
      setFeedback({
        tone: "error",
        text: "Provide a written export justification (at least 10 characters) before downloading redacted records.",
      });
      return;
    }
    const url = `/api/admin/exports?dataset=${encodeURIComponent(exportDataset)}&format=${format}&reason=${encodeURIComponent(reason)}`;
    setBusy(`export_${format}`);
    try {
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        setFeedback({
          tone: "error",
          text: errJson?.error?.message || errJson?.error || "Redacted export rejected.",
        });
        return;
      }
      const blob = await res.blob();
      const dlUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = dlUrl;
      a.download = `kaamsetu-${exportDataset}-redacted.${format}`;
      a.click();
      URL.revokeObjectURL(dlUrl);
      setFeedback({
        tone: "success",
        text: `Redacted ${format.toUpperCase()} export for '${exportDataset}' downloaded and logged to the audit chain.`,
      });
      await loadAllOperationalData();
    } finally {
      setBusy(null);
    }
  }

  // Strict MFA Gate: locks operational console until admin holds an MFA-verified session
  if (!mfaVerified) {
    return (
      <div className="container mx-auto max-w-2xl px-4 py-12">
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-destructive" aria-hidden="true" />
              <CardTitle>Administrator Multi-Factor Authentication Required</CardTitle>
            </div>
            <CardDescription>
              Operational governance, account moderation, dual approvals, and redacted data exports require an enrolled and verified TOTP MFA session.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {mfaNotice && (
              <div
                role="alert"
                className="rounded-sm border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
              >
                {mfaNotice}
              </div>
            )}

            {!adminUser.mfaEnabled ? (
              <div className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  Signed in as <strong>{adminUser.fullName}</strong> (Admin). Enroll an RFC 6238 authenticator app (Google Authenticator, Authy, or 1Password) to unlock administrative controls.
                </p>

                {!enrollSecret ? (
                  <div className="flex flex-wrap gap-3">
                    <Button
                      type="button"
                      onClick={handleStartMfaEnroll}
                      disabled={busy !== null}
                    >
                      {busy === "mfa_enroll" ? "Generating Secret..." : "Start TOTP MFA Enrollment"}
                    </Button>
                    <Button asChild variant="outline">
                      <Link href="/account/security">Open Account Security</Link>
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-4 rounded-md border border-border bg-surface-elevated p-4">
                    {enrollQr && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={enrollQr}
                        alt="TOTP Authenticator QR Code"
                        width={180}
                        height={180}
                        className="rounded-sm border border-border bg-white p-2"
                      />
                    )}
                    <div className="space-y-1">
                      <div className="text-xs font-semibold text-muted-foreground uppercase">
                        Manual Setup Key
                      </div>
                      <code className="block rounded-xs bg-surface-subtle px-3 py-2 font-mono text-xs break-all">
                        {enrollSecret}
                      </code>
                    </div>
                    <div className="flex flex-col sm:flex-row gap-3">
                      <Input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={totpCode}
                        onChange={(e) => setTotpCode(e.target.value)}
                        placeholder="Enter 6-digit TOTP code"
                        aria-label="6-digit TOTP authenticator code"
                      />
                      <Button
                        type="button"
                        onClick={handleConfirmMfaEnroll}
                        disabled={busy !== null || totpCode.trim().length < 6}
                      >
                        {busy === "mfa_confirm" ? "Verifying..." : "Verify & Unlock Console"}
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  MFA is enrolled on your administrator account, but this session has not completed second-factor verification. Sign in again with your TOTP code to unlock governance access.
                </p>
                <Button asChild>
                  <Link href="/login?redirect=/admin/dashboard">Verify Session via Sign In</Link>
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="container mx-auto max-w-7xl px-4 sm:px-6 py-8 space-y-6">
      {/* Header Bar */}
      <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4 border-b border-border pb-6">
        <div className="space-y-1.5">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-brand-ink">
            Operational Administration &amp; Governance
          </h1>
          <p className="text-sm sm:text-base text-muted-foreground max-w-3xl">
            Restricted control plane for account lifecycle, worker &amp; credential moderation, support safety queues, dual-approved rollouts, and tamper-evident audit trails.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="verified">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Admin MFA Verified
          </Badge>
          <Badge variant="outline">
            {overview?.rolloutClassification || "CLASS_B_CONTROLLED_ROLLOUT"}
          </Badge>
          <Badge variant="verified">Worker Commission: 0.00%</Badge>
        </div>
      </div>

      {/* Mandatory Audit Justification Strip (Always Visible for Governance Actions) */}
      <div className="rounded-md border border-border bg-surface-elevated p-4 space-y-2">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <label
            htmlFor="admin-mandatory-reason"
            className="text-sm font-semibold text-brand-ink"
          >
            Mandatory Audit Reason (required for all sensitive admin actions, min 10 chars)
          </label>
          <span className="text-xs font-mono text-muted-foreground tabular-nums">
            {actionReason.trim().length}/10+ chars · Operator: {adminUser.fullName}
          </span>
        </div>
        <div className="flex flex-col sm:flex-row gap-3">
          <Input
            id="admin-mandatory-reason"
            value={actionReason}
            onChange={(e) => setActionReason(e.target.value)}
            placeholder="Example: Ticket #402 verified policy violation — suspending account pending review"
          />
          <Button
            type="button"
            variant="outline"
            onClick={loadAllOperationalData}
            disabled={busy !== null}
            className="shrink-0"
          >
            <RefreshCw className="h-4 w-4 mr-1.5" aria-hidden="true" />
            Refresh State
          </Button>
        </div>
      </div>

      {/* Status Alert */}
      {feedback && (
        <div
          role={feedback.tone === "error" ? "alert" : "status"}
          aria-live="polite"
          className={
            feedback.tone === "error"
              ? "rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive"
              : "rounded-md border border-status-success/40 bg-status-success-bg px-4 py-3 text-sm font-medium text-status-success"
          }
        >
          {feedback.text}
        </div>
      )}

      {/* Keyboard-Accessible Section Navigation */}
      <nav
        aria-label="Admin governance sections"
        className="flex flex-wrap gap-2 border-b border-border pb-3"
      >
        {TAB_ITEMS.map((tab) => {
          const isCurrent = activeTab === tab.id;
          return (
            <Button
              key={tab.id}
              type="button"
              variant={isCurrent ? "default" : "outline"}
              onClick={() => setActiveTab(tab.id)}
              aria-current={isCurrent ? "page" : undefined}
              className="min-h-[44px]"
            >
              {tab.label}
            </Button>
          );
        })}
      </nav>

      {/* TAB 1: OVERVIEW & SYSTEM HEALTH */}
      {activeTab === "overview" && (
        <section aria-labelledby="overview-heading" className="space-y-6">
          <h2 id="overview-heading" className="text-xl font-bold text-brand-ink">
            Authoritative System Health &amp; Live Operational Queues
          </h2>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {[
              { label: "Total Accounts", value: overview?.counts.usersTotal ?? 0, sub: `${overview?.counts.suspendedUsers ?? 0} suspended` },
              { label: "Workers (Published)", value: overview?.counts.publishedWorkers ?? 0, sub: `of ${overview?.counts.workersTotal ?? 0} total` },
              { label: "Open Safety Reports", value: overview?.counts.openAbuseReports ?? 0, sub: `${overview?.counts.openBookingDisputes ?? 0} booking disputes` },
              { label: "Pending Dual Approvals", value: overview?.counts.pendingDualApprovals ?? 0, sub: `${overview?.counts.activeSecurityIncidents ?? 0} active incidents` },
            ].map((stat) => (
              <Card key={stat.label}>
                <CardContent className="p-4 space-y-1">
                  <div className="text-xs font-medium text-muted-foreground">{stat.label}</div>
                  <div className="text-2xl font-bold text-brand-ink tabular-nums">{stat.value}</div>
                  <div className="text-xs text-muted-foreground">{stat.sub}</div>
                </CardContent>
              </Card>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Runtime Configuration &amp; Provider Health</CardTitle>
                <CardDescription>
                  Measured strictly from runtime configuration (zero simulated latency benchmarks).
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2.5 text-sm">
                <div className="flex justify-between gap-2 border-b border-divider pb-2">
                  <span className="text-muted-foreground">Data Source</span>
                  <span className="font-mono font-semibold">{overview?.dataSource || "loading"}</span>
                </div>
                <div className="flex justify-between gap-2 border-b border-divider pb-2">
                  <span className="text-muted-foreground">OTP Verification Mode</span>
                  <span className="font-mono font-semibold">{overview?.systemHealth.otpMode || "unknown"}</span>
                </div>
                <div className="flex justify-between gap-2 border-b border-divider pb-2">
                  <span className="text-muted-foreground">Gemini AI / Voice Provider</span>
                  <Badge variant={overview?.systemHealth.aiProviderConfigured ? "verified" : "provisional"}>
                    {overview?.systemHealth.aiProviderConfigured ? "Configured" : "Not Configured"}
                  </Badge>
                </div>
                <div className="flex justify-between gap-2 border-b border-divider pb-2">
                  <span className="text-muted-foreground">Live Payment Gateway</span>
                  <Badge variant={overview?.systemHealth.livePaymentsConfigured ? "verified" : "provisional"}>
                    {overview?.systemHealth.livePaymentsConfigured ? "Live Active" : "Disabled (Sandbox Only)"}
                  </Badge>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Audit Chain Entries</span>
                  <span className="font-mono tabular-nums font-semibold">
                    {overview?.counts.auditEntriesTotal ?? 0}
                  </span>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Constitutional &amp; Rollout Guardrails</CardTitle>
                <CardDescription>Enforced by PostgreSQL constraints and dual approval</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2.5 text-sm">
                <div className="flex justify-between gap-2 border-b border-divider pb-2">
                  <span className="text-muted-foreground">Artisan Wage Commission</span>
                  <span className="font-mono font-bold text-status-success">0.00% (Permanent)</span>
                </div>
                <div className="flex justify-between gap-2 border-b border-divider pb-2">
                  <span className="text-muted-foreground">Authorized Pilot Zones</span>
                  <span className="font-medium text-right">Guwahati &amp; Shillong</span>
                </div>
                <div className="flex justify-between gap-2 border-b border-divider pb-2">
                  <span className="text-muted-foreground">Open Financial Exceptions</span>
                  <span className="font-mono tabular-nums font-semibold">
                    {overview?.counts.openFinancialExceptions ?? 0}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Audit Chain Integrity</span>
                  <Badge variant={auditData.chainIntegrity.valid ? "verified" : "destructive"}>
                    {auditData.chainIntegrity.valid ? "SHA-256 Verified" : "Integrity Alert"}
                  </Badge>
                </div>
              </CardContent>
            </Card>
          </div>
        </section>
      )}

      {/* TAB 2: USERS & ORGANIZATIONS */}
      {activeTab === "users" && (
        <section aria-labelledby="users-heading" className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <h2 id="users-heading" className="text-xl font-bold text-brand-ink">
              Account &amp; Organization Lifecycle
            </h2>
            <div className="flex gap-2 w-full sm:w-80">
              <Input
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search name, role, or status"
                aria-label="Search accounts and organizations"
              />
              <Button type="button" variant="outline" onClick={loadAllOperationalData}>
                Search
              </Button>
            </div>
          </div>

          {directory.users.length === 0 ? (
            <EmptyState
              compact
              title="No matching accounts found"
              description="Try clearing the search query or refreshing the operational directory."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Account</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Masked Contact</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Lifecycle Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {directory.users.map((u) => (
                  <TableRow key={u.id}>
                    <TableCell>
                      <div className="font-semibold text-foreground">{u.fullName}</div>
                      <div className="font-mono text-xs text-muted-foreground">{u.id}</div>
                    </TableCell>
                    <TableCell className="capitalize">{u.role}</TableCell>
                    <TableCell className="font-mono text-xs">
                      <div>{u.maskedPhone || "—"}</div>
                      {u.maskedEmail && <div className="text-muted-foreground">{u.maskedEmail}</div>}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          u.accountStatus === "active"
                            ? "verified"
                            : u.accountStatus === "suspended"
                            ? "provisional"
                            : "destructive"
                        }
                      >
                        {u.accountStatus}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-2">
                        {u.id !== adminUser.id && u.accountStatus === "active" && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="min-h-[44px]"
                            disabled={busy !== null}
                            onClick={() => {
                              const reason = requireReasonInput();
                              if (reason) {
                                void runAdminPost("/api/admin/users", {
                                  targetType: "user",
                                  targetId: u.id,
                                  action: "suspend",
                                  reason,
                                });
                              }
                            }}
                          >
                            Suspend
                          </Button>
                        )}
                        {u.id !== adminUser.id && u.accountStatus === "suspended" && (
                          <Button
                            type="button"
                            size="sm"
                            variant="default"
                            className="min-h-[44px]"
                            disabled={busy !== null}
                            onClick={() => {
                              const reason = requireReasonInput();
                              if (reason) {
                                void runAdminPost("/api/admin/users", {
                                  targetType: "user",
                                  targetId: u.id,
                                  action: "reinstate",
                                  reason,
                                });
                              }
                            }}
                          >
                            Reinstate
                          </Button>
                        )}
                        {u.id !== adminUser.id && u.accountStatus !== "deleted" && (
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            className="min-h-[44px]"
                            disabled={busy !== null}
                            onClick={() => {
                              const reason = requireReasonInput();
                              if (reason) {
                                void runAdminPost("/api/admin/users", {
                                  targetType: "user",
                                  targetId: u.id,
                                  action: "request_deletion",
                                  reason,
                                });
                              }
                            }}
                          >
                            Request Deletion (Dual)
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}

          {directory.organizations.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-lg font-bold text-brand-ink">Organizations (Contractors, Vendors &amp; Institutions)</h3>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Organization</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Location</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Controls</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {directory.organizations.map((org) => (
                    <TableRow key={`${org.type}-${org.id}`}>
                      <TableCell className="font-semibold">{org.name}</TableCell>
                      <TableCell className="font-mono text-xs">{org.type}</TableCell>
                      <TableCell>{org.city}, {org.state}</TableCell>
                      <TableCell><Badge variant="outline">{org.status}</Badge></TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="min-h-[44px]"
                            onClick={() => {
                              const reason = requireReasonInput();
                              if (reason) {
                                void runAdminPost("/api/admin/users", {
                                  targetType: org.type,
                                  targetId: org.id,
                                  action: "verify_org",
                                  reason,
                                });
                              }
                            }}
                          >
                            Verify / Activate
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="min-h-[44px] text-destructive"
                            onClick={() => {
                              const reason = requireReasonInput();
                              if (reason) {
                                void runAdminPost("/api/admin/users", {
                                  targetType: org.type,
                                  targetId: org.id,
                                  action: "suspend_org",
                                  reason,
                                });
                              }
                            }}
                          >
                            Suspend Org
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </section>
      )}

      {/* TAB 3: WORKER & CREDENTIAL MODERATION */}
      {activeTab === "moderation" && (
        <section aria-labelledby="moderation-heading" className="space-y-6">
          <h2 id="moderation-heading" className="text-xl font-bold text-brand-ink">
            Worker Profile &amp; Skill Credential Moderation
          </h2>

          {moderation.workers.length === 0 ? (
            <EmptyState
              compact
              title="No worker profiles queued"
              description="Registered worker profiles will appear here for public discovery and credential moderation."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Worker / Registry ID</TableHead>
                  <TableHead>Location</TableHead>
                  <TableHead>Directory Status</TableHead>
                  <TableHead className="text-right">Moderation</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {moderation.workers.map((w) => (
                  <TableRow key={w.id}>
                    <TableCell>
                      <div className="font-semibold">{w.fullName}</div>
                      <div className="font-mono text-xs text-muted-foreground">{w.registryId}</div>
                    </TableCell>
                    <TableCell>{w.city}, {w.state}</TableCell>
                    <TableCell>
                      <Badge variant={w.isPublished ? "verified" : "provisional"}>
                        {w.isPublished ? "Published" : "Unpublished"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="min-h-[44px]"
                        disabled={busy !== null}
                        onClick={() => {
                          const reason = requireReasonInput();
                          if (reason) {
                            void runAdminPost("/api/admin/moderation", {
                              targetType: "worker_profile",
                              targetId: w.id,
                              action: w.isPublished ? "unpublish" : "republish",
                              reason,
                            });
                          }
                        }}
                      >
                        {w.isPublished ? "Unpublish Profile" : "Republish Profile"}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}

          {moderation.credentials.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-lg font-bold text-brand-ink">Digital Skill Identity Credentials</h3>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Registry ID</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Reason</TableHead>
                    <TableHead className="text-right">Credential Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {moderation.credentials.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell className="font-mono text-xs font-semibold">{c.id}</TableCell>
                      <TableCell>
                        <Badge variant={c.status === "active" ? "verified" : c.status === "revoked" ? "destructive" : "provisional"}>
                          {c.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">{c.statusReason || "—"}</TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-2">
                          {c.status === "active" && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="min-h-[44px]"
                              onClick={() => {
                                const reason = requireReasonInput();
                                if (reason) {
                                  void runAdminPost("/api/admin/moderation", {
                                    targetType: "worker_credential",
                                    targetId: c.id,
                                    action: "suspend",
                                    reason,
                                  });
                                }
                              }}
                            >
                              Suspend Card
                            </Button>
                          )}
                          {c.status !== "revoked" && (
                            <Button
                              type="button"
                              size="sm"
                              variant="destructive"
                              className="min-h-[44px]"
                              onClick={() => {
                                const reason = requireReasonInput();
                                if (reason) {
                                  void runAdminPost("/api/admin/moderation", {
                                    targetType: "worker_credential",
                                    targetId: c.id,
                                    action: "revoke",
                                    reason,
                                  });
                                }
                              }}
                            >
                              Revoke Card
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </section>
      )}

      {/* TAB 4: SUPPORT, ABUSE REPORTS, DISPUTES & SECURITY INCIDENTS */}
      {activeTab === "support" && (
        <section aria-labelledby="support-heading" className="space-y-6">
          <h2 id="support-heading" className="text-xl font-bold text-brand-ink">
            Abuse Reports, Booking Disputes &amp; Security Incident Response
          </h2>

          {/* Open Security Incident Form */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Log New Security or Operational Incident</CardTitle>
              <CardDescription>
                Initiates a tracked 7-stage response record (detected → triaged → contained → investigated → remediated → recovered → reviewed).
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col sm:flex-row gap-3">
              <Input
                value={incidentTitle}
                onChange={(e) => setIncidentTitle(e.target.value)}
                placeholder="Incident title (e.g. Credential stuffing spike on /api/auth/login)"
                aria-label="Security incident title"
              />
              <select
                value={incidentSeverity}
                onChange={(e) => setIncidentSeverity(e.target.value as any)}
                aria-label="Incident severity"
                className="min-h-[44px] rounded-sm border border-border-strong bg-card px-3 text-sm text-foreground"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
              <Button
                type="button"
                disabled={busy !== null || incidentTitle.trim().length < 4}
                onClick={async () => {
                  const reason = requireReasonInput();
                  if (!reason) return;
                  const ok = await runAdminPost("/api/admin/support", {
                    queueType: "security_incident_create",
                    title: incidentTitle.trim(),
                    incidentType: "credential_fraud",
                    severity: incidentSeverity,
                    notificationRequired: incidentSeverity === "critical",
                    reason,
                  });
                  if (ok) setIncidentTitle("");
                }}
              >
                Log Incident
              </Button>
            </CardContent>
          </Card>

          {/* Security Incidents Table */}
          {support.securityIncidents.length > 0 && (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Incident</TableHead>
                  <TableHead>Severity</TableHead>
                  <TableHead>Stage</TableHead>
                  <TableHead className="text-right">Advance Stage</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {support.securityIncidents.map((inc) => {
                  const nextMap: Record<string, string> = {
                    detected: "triaged",
                    triaged: "contained",
                    contained: "investigated",
                    investigated: "remediated",
                    remediated: "recovered",
                    recovered: "reviewed",
                  };
                  const nextStage = nextMap[inc.current_stage];
                  return (
                    <TableRow key={inc.id}>
                      <TableCell>
                        <div className="font-semibold">{inc.title || inc.incident_id}</div>
                        <div className="font-mono text-xs text-muted-foreground">{inc.incident_reference || inc.id}</div>
                      </TableCell>
                      <TableCell>
                        <Badge variant={inc.severity === "critical" || inc.severity === "high" ? "destructive" : "provisional"}>
                          {inc.severity || "tracked"}
                        </Badge>
                      </TableCell>
                      <TableCell><Badge variant="info">{inc.current_stage}</Badge></TableCell>
                      <TableCell className="text-right">
                        {nextStage ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="min-h-[44px]"
                            onClick={() => {
                              const reason = requireReasonInput();
                              if (reason) {
                                void runAdminPost("/api/admin/support", {
                                  queueType: "security_incident_progress",
                                  incidentId: inc.id,
                                  toStage: nextStage,
                                  containmentSteps: reason,
                                  reason,
                                });
                              }
                            }}
                          >
                            Advance to {nextStage}
                          </Button>
                        ) : (
                          <span className="text-xs text-muted-foreground">Reviewed</span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}

          {/* Abuse Reports Table */}
          <div className="space-y-3">
            <h3 className="text-lg font-bold text-brand-ink">Abuse &amp; Trust Reports</h3>
            {support.abuseReports.length === 0 ? (
              <EmptyState
                compact
                title="No abuse reports pending"
                description="User-submitted trust and safety reports will appear here for investigation."
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Target</TableHead>
                    <TableHead>Reported Reason</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {support.abuseReports.map((rep) => (
                    <TableRow key={rep.id}>
                      <TableCell className="font-mono text-xs">{rep.target_type}:{rep.target_id}</TableCell>
                      <TableCell>{rep.reason}</TableCell>
                      <TableCell><Badge variant={rep.status === "resolved" ? "verified" : "provisional"}>{rep.status}</Badge></TableCell>
                      <TableCell className="text-right">
                        {rep.status !== "resolved" && rep.status !== "dismissed" && (
                          <div className="flex justify-end gap-2">
                            <Button
                              type="button"
                              size="sm"
                              className="min-h-[44px]"
                              onClick={() => {
                                const reason = requireReasonInput();
                                if (reason) {
                                  void runAdminPost("/api/admin/support", {
                                    queueType: "abuse_report",
                                    reportId: rep.id,
                                    status: "resolved",
                                    reason,
                                  });
                                }
                              }}
                            >
                              Resolve Report
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="min-h-[44px]"
                              onClick={() => {
                                const reason = requireReasonInput();
                                if (reason) {
                                  void runAdminPost("/api/admin/support", {
                                    queueType: "abuse_report",
                                    reportId: rep.id,
                                    status: "dismissed",
                                    reason,
                                  });
                                }
                              }}
                            >
                              Dismiss
                            </Button>
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>

          {/* Booking Disputes Table */}
          {support.bookingDisputes.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-lg font-bold text-brand-ink">Booking Incident &amp; Dispute Queue</h3>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Booking ID</TableHead>
                    <TableHead>Category &amp; Details</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {support.bookingDisputes.map((d) => (
                    <TableRow key={d.id}>
                      <TableCell className="font-mono text-xs">{d.booking_id}</TableCell>
                      <TableCell>{d.reason_category}: {d.description}</TableCell>
                      <TableCell><Badge variant={d.status === "resolved" ? "verified" : "provisional"}>{d.status}</Badge></TableCell>
                      <TableCell className="text-right">
                        {d.status !== "resolved" && (
                          <Button
                            type="button"
                            size="sm"
                            className="min-h-[44px]"
                            onClick={() => {
                              const reason = requireReasonInput();
                              if (reason) {
                                void runAdminPost("/api/admin/support", {
                                  queueType: "booking_dispute",
                                  disputeId: d.id,
                                  status: "resolved",
                                  reason,
                                });
                              }
                            }}
                          >
                            Resolve Dispute
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </section>
      )}

      {/* TAB 5: FINANCIAL EXCEPTIONS */}
      {activeTab === "finance" && (
        <section aria-labelledby="finance-heading" className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 id="finance-heading" className="text-xl font-bold text-brand-ink">
                Financial Reconciliation Exceptions
              </h2>
              <p className="text-sm text-muted-foreground">
                Review and resolve gateway anomalies, refunds, or ledger discrepancies while preserving 0.00% worker commission.
              </p>
            </div>
            <Button asChild variant="outline">
              <Link href="/contractor/billing">Open Billing &amp; GST Ledger</Link>
            </Button>
          </div>

          {financeExceptions.length === 0 ? (
            <EmptyState
              compact
              title="No open financial exceptions"
              description="Any payment mismatches, duplicate webhook attempts, or refund reconciliation exceptions will surface here."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Type / Order</TableHead>
                  <TableHead>Mode</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Amount (INR)</TableHead>
                  <TableHead className="text-right">Resolution</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {financeExceptions.map((exc) => (
                  <TableRow key={exc.id}>
                    <TableCell>
                      <div className="font-mono text-xs font-semibold">{exc.exception_type}</div>
                      <div className="text-xs text-muted-foreground">{exc.order_reference || exc.invoice_number || exc.id}</div>
                    </TableCell>
                    <TableCell>
                      <Badge variant={exc.is_test_mode !== false ? "provisional" : "verified"}>
                        {exc.is_test_mode !== false ? "TEST" : "LIVE"}
                      </Badge>
                    </TableCell>
                    <TableCell><Badge variant={exc.status.startsWith("resolved") ? "verified" : "provisional"}>{exc.status}</Badge></TableCell>
                    <TableCell className="text-right font-mono tabular-nums">₹{Number(exc.amount || 0).toFixed(2)}</TableCell>
                    <TableCell className="text-right">
                      {exc.status === "open" || exc.status === "investigating" ? (
                        <Button
                          type="button"
                          size="sm"
                          className="min-h-[44px]"
                          onClick={() => {
                            const reason = requireReasonInput();
                            if (reason) {
                              void runAdminPost(
                                "/api/billing/exceptions",
                                {
                                  exceptionId: exc.id,
                                  status: "resolved_adjusted",
                                  resolutionNotes: reason,
                                },
                                "PATCH"
                              );
                            }
                          }}
                        >
                          Mark Resolved
                        </Button>
                      ) : (
                        <span className="text-xs text-muted-foreground">Closed</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </section>
      )}

      {/* TAB 6: REGIONAL ROLLOUT, FEATURE FLAGS, DUAL APPROVALS & EVIDENCE */}
      {activeTab === "governance" && (
        <section aria-labelledby="governance-heading" className="space-y-6">
          <h2 id="governance-heading" className="text-xl font-bold text-brand-ink">
            Regional Rollout Controls, Feature Flags &amp; Dual Approvals
          </h2>

          {/* Feature Flags Table */}
          <div className="space-y-3">
            <h3 className="text-lg font-bold text-brand-ink">Platform Feature Flags</h3>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Flag</TableHead>
                  <TableHead>Gate</TableHead>
                  <TableHead>State</TableHead>
                  <TableHead className="text-right">Control</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {governance.featureFlags.map((flag) => (
                  <TableRow key={flag.flag_key}>
                    <TableCell>
                      <div className="font-semibold">{flag.display_name}</div>
                      <div className="text-xs text-muted-foreground">{flag.description}</div>
                    </TableCell>
                    <TableCell>
                      <Badge variant={flag.requires_dual_approval ? "destructive" : "outline"}>
                        {flag.requires_dual_approval ? "Dual Approval" : "Single MFA Admin"}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant={flag.is_enabled ? "verified" : "provisional"}>
                        {flag.is_enabled ? "Enabled" : "Disabled"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="min-h-[44px]"
                        disabled={busy !== null}
                        onClick={() => {
                          const reason = requireReasonInput();
                          if (reason) {
                            void runAdminPost("/api/admin/governance", {
                              kind: "feature_flag",
                              flagKey: flag.flag_key,
                              isEnabled: !flag.is_enabled,
                              reason,
                            });
                          }
                        }}
                      >
                        {flag.requires_dual_approval
                          ? flag.is_enabled
                            ? "Request Disable (Dual)"
                            : "Request Enable (Dual)"
                          : flag.is_enabled
                          ? "Disable"
                          : "Enable"}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {/* Pending & Historical Dual-Approval Queue */}
          <div className="space-y-3">
            <h3 className="text-lg font-bold text-brand-ink">Dual-Approval Queue (Independent Second Admin Required)</h3>
            {governance.dualApprovals.length === 0 ? (
              <EmptyState
                compact
                title="No dual-approval requests queued"
                description="High-impact changes (regional expansion/suspension, critical feature flags, permanent account deletion) appear here for secondary administrator review."
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Operation / Target</TableHead>
                    <TableHead>Initiated Reason</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Secondary Review</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {governance.dualApprovals.map((req) => {
                    const isSelf = req.primary_admin_id === adminUser.id;
                    return (
                      <TableRow key={req.id}>
                        <TableCell>
                          <div className="font-mono text-xs font-semibold">{req.operation_type}</div>
                          <div className="text-xs text-muted-foreground">{req.target_type}:{req.target_id}</div>
                        </TableCell>
                        <TableCell className="text-sm">{req.reason}</TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              req.status === "executed" || req.status === "approved"
                                ? "verified"
                                : req.status === "rejected"
                                ? "destructive"
                                : "provisional"
                            }
                          >
                            {req.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          {req.status === "pending_secondary" ? (
                            isSelf ? (
                              <span className="text-xs text-muted-foreground">
                                Awaiting distinct 2nd admin
                              </span>
                            ) : (
                              <div className="flex justify-end gap-2">
                                <Button
                                  type="button"
                                  size="sm"
                                  className="min-h-[44px]"
                                  onClick={() => {
                                    const reason = requireReasonInput();
                                    if (reason) {
                                      void runAdminPost("/api/admin/governance", {
                                        kind: "dual_approval_decide",
                                        approvalId: req.id,
                                        decision: "approved",
                                        reason,
                                      });
                                    }
                                  }}
                                >
                                  Approve &amp; Execute
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="destructive"
                                  className="min-h-[44px]"
                                  onClick={() => {
                                    const reason = requireReasonInput();
                                    if (reason) {
                                      void runAdminPost("/api/admin/governance", {
                                        kind: "dual_approval_decide",
                                        approvalId: req.id,
                                        decision: "rejected",
                                        reason,
                                      });
                                    }
                                  }}
                                >
                                  Reject
                                </Button>
                              </div>
                            )
                          ) : (
                            <span className="text-xs text-muted-foreground">Finalized</span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </div>

          {/* Regional Rollout Controls */}
          {governance.regions.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-lg font-bold text-brand-ink">Regional Rollout Controls</h3>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Region</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Readiness</TableHead>
                    <TableHead className="text-right">Dual-Approved Control</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {governance.regions.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell>
                        <div className="font-semibold">{r.region_name || r.name}</div>
                        <div className="font-mono text-xs text-muted-foreground">{r.region_code}</div>
                      </TableCell>
                      <TableCell><Badge variant="info">{r.status}</Badge></TableCell>
                      <TableCell className="font-mono tabular-nums">{r.readiness_score ?? "—"}</TableCell>
                      <TableCell className="text-right">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="min-h-[44px]"
                          onClick={() => {
                            const reason = requireReasonInput();
                            if (reason) {
                              void runAdminPost("/api/admin/governance", {
                                kind: "region_control",
                                regionId: r.id,
                                targetStatus: r.status === "suspended" ? "controlled_pilot" : "suspended",
                                reason,
                              });
                            }
                          }}
                        >
                          {r.status === "suspended" ? "Request Reactivation (Dual)" : "Request Suspension (Dual)"}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          {/* Evidence & Attestation Registration */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Evidence &amp; Attestation Ledger</CardTitle>
              <CardDescription>
                Register or verify compliance evidence claims backed by authenticated administrator session attribution.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-col sm:flex-row gap-3">
                <Input
                  value={evidenceClaimId}
                  onChange={(e) => setEvidenceClaimId(e.target.value)}
                  placeholder="Claim ID (e.g. CLAIM-AS-MOU-2026)"
                  aria-label="Evidence claim ID"
                />
                <Input
                  value={evidenceClaimDesc}
                  onChange={(e) => setEvidenceClaimDesc(e.target.value)}
                  placeholder="Evidence description"
                  aria-label="Evidence description"
                />
                <Button
                  type="button"
                  disabled={busy !== null || evidenceClaimId.trim().length < 2}
                  onClick={async () => {
                    const reason = requireReasonInput();
                    if (!reason) return;
                    const ok = await runAdminPost("/api/admin/governance", {
                      kind: "evidence_attest",
                      claimId: evidenceClaimId.trim(),
                      claimDescription: evidenceClaimDesc.trim() || evidenceClaimId.trim(),
                      category: "security_audit",
                      action: "verify",
                      reason,
                    });
                    if (ok) {
                      setEvidenceClaimId("");
                      setEvidenceClaimDesc("");
                    }
                  }}
                >
                  Record Attestation
                </Button>
              </div>
              {governance.evidenceRecords.length > 0 && (
                <ul className="divide-y divide-divider text-sm">
                  {governance.evidenceRecords.slice(0, 8).map((ev) => (
                    <li key={ev.id} className="py-2.5 flex items-center justify-between gap-2">
                      <div>
                        <span className="font-mono text-xs font-semibold text-brand-ink">{ev.claim_id}</span>
                        <p className="text-xs text-muted-foreground">{ev.claim_description}</p>
                      </div>
                      <Badge variant={ev.status === "independently_verified" ? "verified" : "outline"}>
                        {ev.status}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </section>
      )}

      {/* TAB 7: SEARCHABLE AUDIT LOG & REDACTED EXPORTS */}
      {activeTab === "audit" && (
        <section aria-labelledby="audit-heading" className="space-y-6">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div>
              <h2 id="audit-heading" className="text-xl font-bold text-brand-ink">
                Tamper-Evident Admin Audit Ledger &amp; Redacted Exports
              </h2>
              <p className="text-sm text-muted-foreground">
                Append-only SHA-256 hash-chained records. Every export redacts raw phones, emails, passwords, MFA secrets, and tokens.
              </p>
            </div>
            <Badge variant={auditData.chainIntegrity.valid ? "verified" : "destructive"}>
              {auditData.chainIntegrity.valid
                ? `Hash Chain Verified (${auditData.chainIntegrity.checkedCount} entries)`
                : `Chain Integrity Broken at ${auditData.chainIntegrity.brokenAtId}`}
            </Badge>
          </div>

          {/* Redacted Export Panel */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Redacted Administrative Data Export</CardTitle>
              <CardDescription>
                Requires written justification (min 10 chars) and logs an immutable export audit event.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col md:flex-row gap-3">
              <select
                value={exportDataset}
                onChange={(e) => setExportDataset(e.target.value)}
                aria-label="Export dataset"
                className="min-h-[44px] rounded-sm border border-border-strong bg-card px-3 text-sm text-foreground"
              >
                <option value="audit_logs">Audit Logs</option>
                <option value="users">Users (PII Masked)</option>
                <option value="abuse_reports">Abuse Reports</option>
                <option value="disputes">Disputes</option>
                <option value="incidents">Security Incidents</option>
                <option value="financial_exceptions">Financial Exceptions</option>
              </select>
              <Input
                value={exportReason}
                onChange={(e) => setExportReason(e.target.value)}
                placeholder="Export justification (or leave blank to use Mandatory Audit Reason above)"
                aria-label="Export justification"
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => handleExport("json")}
                disabled={busy !== null}
              >
                <Download className="h-4 w-4 mr-1.5" aria-hidden="true" />
                Export JSON
              </Button>
              <Button
                type="button"
                onClick={() => handleExport("csv")}
                disabled={busy !== null}
              >
                <Download className="h-4 w-4 mr-1.5" aria-hidden="true" />
                Export CSV
              </Button>
            </CardContent>
          </Card>

          {/* Audit Search & Filter Bar */}
          <div className="flex flex-col sm:flex-row gap-3">
            <Input
              value={auditFilterQuery}
              onChange={(e) => setAuditFilterQuery(e.target.value)}
              placeholder="Search audit reason, target ID, or actor..."
              aria-label="Search audit log entries"
            />
            <Input
              value={auditFilterAction}
              onChange={(e) => setAuditFilterAction(e.target.value)}
              placeholder="Exact action filter (e.g. account_suspended)"
              aria-label="Filter by audit action"
              className="sm:w-72"
            />
            <Button type="button" variant="outline" onClick={loadAllOperationalData}>
              Filter
            </Button>
          </div>

          {auditData.logs.length === 0 ? (
            <EmptyState
              compact
              title="No audit events match this filter"
              description="Administrative actions executed in this console are recorded here immutably."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Timestamp (UTC)</TableHead>
                  <TableHead>Action &amp; Target</TableHead>
                  <TableHead>Mandatory Reason</TableHead>
                  <TableHead>SHA-256 Digest</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {auditData.logs.map((entry) => (
                  <TableRow key={entry.id}>
                    <TableCell className="font-mono text-xs tabular-nums whitespace-nowrap">
                      {new Date(entry.created_at).toISOString().slice(0, 19).replace("T", " ")}
                    </TableCell>
                    <TableCell>
                      <div className="font-mono text-xs font-semibold text-brand-ink">{entry.action}</div>
                      <div className="font-mono text-xs text-muted-foreground">
                        {entry.target_type}:{entry.target_id}
                      </div>
                    </TableCell>
                    <TableCell className="text-sm">{entry.reason}</TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">
                      {String(entry.entry_digest || "").slice(0, 14)}…
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </section>
      )}
    </div>
  );
}
