"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ShieldCheck,
  Download,
  Trash2,
  AlertCircle,
  Check,
  Lock,
  Loader2,
  EyeOff,
  HardDrive,
  FileText,
  ArrowLeft,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/lib/auth/use-auth";

interface ConsentItem {
  code:
    | "terms_and_privacy_core"
    | "public_directory_listing"
    | "voice_ai_processing"
    | "browser_geolocation_discovery"
    | "optional_email_notifications";
  title: string;
  description: string;
  requiredForAccount: boolean;
  granted: boolean;
  lastUpdatedAt: string | null;
  policyVersion: string;
  withdrawalConsequence: string;
  applicableToUser: boolean;
}

interface ConsentAuditEntry {
  id: string;
  consentType: string;
  action: "granted" | "withdrawn";
  granted: boolean;
  policyVersion: string;
  sourceSurface: string;
  timestamp: string;
}

interface PrivacyRequestEntry {
  id: string;
  requestType: "data_export" | "account_deletion" | "consent_withdrawal";
  status: string;
  exportFormat: string | null;
  exportSha256: string | null;
  retentionBasis: string | null;
  requestedAt: string;
  completedAt: string | null;
}

interface PrivacyOverview {
  policyVersion: string;
  accountSummary: {
    userId: string;
    fullName: string;
    role: string;
    phoneMasked: string | null;
    phoneVerificationStatus: string;
    email: string | null;
    emailVerified: boolean;
    hasPublishedWorkerProfile: boolean;
    hasPublishedVendorProfile: boolean;
    activeSessionCount: number;
  };
  consents: ConsentItem[];
  consentHistory: ConsentAuditEntry[];
  recentRequests: PrivacyRequestEntry[];
  complianceNotice: string;
}

const OPTIONAL_LOCAL_KEYS = [
  "kaamsetu_recent_searches",
  "kaamsetu_translation_history",
  "kaamsetu_onboarding_draft",
  "kaamsetu_guided_onboarding_draft",
  "kaamsetu_vendor_draft_v1",
];

export function PrivacyRightsConsole() {
  const router = useRouter();
  const { user, isAuthenticated, isLoading: authLoading, refreshSession } = useAuth();

  const [overview, setOverview] = React.useState<PrivacyOverview | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [busyKey, setBusyKey] = React.useState<string | null>(null);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [statusMsg, setStatusMsg] = React.useState<string | null>(null);
  const [lastExportSha, setLastExportSha] = React.useState<string | null>(null);

  // Reauthentication & deletion controls
  const [reauthPassword, setReauthPassword] = React.useState("");
  const [reauthProof, setReauthProof] = React.useState<string | null>(null);
  const [deletePhrase, setDeletePhrase] = React.useState("");
  const [deleteReason, setDeleteReason] = React.useState("");

  const loadOverview = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/privacy/consents", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || "Unable to load privacy controls.");
      }
      setOverview(json.data as PrivacyOverview);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load privacy settings.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    if (isAuthenticated) {
      loadOverview();
    } else if (!authLoading) {
      setLoading(false);
    }
  }, [isAuthenticated, authLoading, loadOverview]);

  const handleToggleConsent = async (item: ConsentItem, nextGranted: boolean) => {
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyKey(`consent_${item.code}`);
    try {
      const res = await fetch("/api/privacy/consents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          consentType: item.code,
          action: nextGranted ? "granted" : "withdrawn",
          sourceSurface: "privacy_center",
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || "Could not record consent change.");
      }
      setStatusMsg(json.message || "Consent preference updated.");
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Consent update failed.");
    } finally {
      setBusyKey(null);
    }
  };

  const handleDownloadDataExport = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyKey("export");
    try {
      const res = await fetch("/api/privacy/export", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.success || !json.data) {
        throw new Error(json.message || "Could not generate personal data archive.");
      }
      const { sha256, requestId, archive } = json.data as {
        sha256: string;
        requestId: string;
        archive: Record<string, unknown>;
      };
      setLastExportSha(sha256);

      const blob = new Blob([JSON.stringify({ sha256, ...archive }, null, 2)], {
        type: "application/json;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `kaamsetu-personal-data-${String(requestId).slice(0, 8)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      setStatusMsg("Personal data archive downloaded with SHA-256 integrity checksum.");
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Data export failed.");
    } finally {
      setBusyKey(null);
    }
  };

  const handleClearBrowserHistory = () => {
    setErrorMsg(null);
    try {
      let cleared = 0;
      for (const key of OPTIONAL_LOCAL_KEYS) {
        if (window.localStorage.getItem(key) !== null) {
          window.localStorage.removeItem(key);
          cleared += 1;
        }
      }
      for (let i = window.localStorage.length - 1; i >= 0; i -= 1) {
        const key = window.localStorage.key(i);
        if (key && key.startsWith("kaamsetu_role_onboarding_draft_")) {
          window.localStorage.removeItem(key);
          cleared += 1;
        }
      }
      setStatusMsg(
        cleared > 0
          ? `Cleared ${cleared} local search, translation, or draft item(s) from this browser.`
          : "No optional local search, translation, or draft items were stored on this browser."
      );
    } catch {
      setErrorMsg("Browser storage could not be cleared in this environment.");
    }
  };

  const handleReauthenticate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    if (!reauthPassword) {
      setErrorMsg("Enter your current password to unlock permanent account deletion.");
      return;
    }
    setBusyKey("reauth");
    try {
      const res = await fetch("/api/auth/reauthenticate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ purpose: "account_status", password: reauthPassword }),
      });
      const json = await res.json();
      if (!res.ok || !json.success || !json.reauthProof) {
        throw new Error(json.message || "Current password was not accepted.");
      }
      setReauthProof(json.reauthProof);
      setReauthPassword("");
      setStatusMsg("Identity confirmed for account deletion (valid for 10 minutes).");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Reauthentication failed.");
    } finally {
      setBusyKey(null);
    }
  };

  const handleExecuteDeletion = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    if (!reauthProof) {
      setErrorMsg("Confirm your current password first before requesting account deletion.");
      return;
    }
    setBusyKey("delete");
    try {
      const res = await fetch("/api/privacy/deletion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reauthProof,
          confirmationPhrase: deletePhrase,
          reason: deleteReason.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || "Could not complete account deletion.");
      }
      await refreshSession();
      router.push("/login?deleted=1");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Account deletion failed.");
    } finally {
      setBusyKey(null);
    }
  };

  if (authLoading || loading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center p-6" role="status" aria-live="polite">
        <Loader2 className="w-6 h-6 animate-spin text-brand-ink mr-2" aria-hidden="true" />
        <span className="text-sm text-muted-foreground">Loading privacy controls...</span>
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return (
      <div className="max-w-xl mx-auto py-16 px-4 text-center space-y-4">
        <div className="w-12 h-12 rounded-sm bg-surface-subtle border border-border text-brand-ink mx-auto flex items-center justify-center">
          <Lock className="w-5 h-5" aria-hidden="true" />
        </div>
        <h1 className="text-2xl sm:text-3xl font-bold text-brand-ink">
          Sign in to manage your privacy &amp; data rights
        </h1>
        <p className="text-sm text-muted-foreground leading-relaxed">
          Review consents, withdraw public directory visibility, download a copy of your records, or close your account from one place.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <Button asChild className="min-h-[44px] px-6">
            <Link href="/login?redirect=/account/privacy">Sign In</Link>
          </Button>
          <Button asChild variant="outline" className="min-h-[44px] px-5">
            <Link href="/privacy">Read Privacy Policy</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-8">
      <div>
        <Button variant="ghost" size="sm" asChild className="min-h-[44px]">
          <Link href="/account/security" className="inline-flex items-center gap-1.5 text-xs font-semibold">
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Account Security &amp; MFA</span>
          </Link>
        </Button>
      </div>

      <header className="space-y-3 border-b border-border pb-6">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-xs bg-surface-subtle border border-border text-brand-ink text-xs font-mono font-semibold">
          <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>PRIVACY &amp; DATA RIGHTS CENTER</span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-brand-ink">
          Your Personal Data &amp; Consent Controls
        </h1>
        <p className="text-sm text-muted-foreground leading-relaxed">
          Signed in as <strong className="text-foreground">{user.fullName}</strong> (
          <span className="font-mono">{overview?.accountSummary.phoneMasked || "Protected"}</span> ·{" "}
          <span className="capitalize">{user.role}</span>). Manage explicit consents, export your records, clear local browser data, or request permanent account closure.
        </p>
      </header>

      {errorMsg && (
        <div
          role="alert"
          aria-live="assertive"
          className="p-3.5 rounded-sm bg-destructive/10 border border-destructive/35 text-xs text-destructive flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {statusMsg && (
        <div
          role="status"
          aria-live="polite"
          className="p-3.5 rounded-sm bg-status-success-bg border border-status-success/30 text-xs text-status-success flex items-start gap-2"
        >
          <Check className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* 1. Account Data Summary */}
      {overview && (
        <section aria-labelledby="privacy-summary-heading" className="rounded-md bg-card border border-border p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="privacy-summary-heading" className="text-lg font-bold text-brand-ink">
              What KAAMSETU Holds for Your Account
            </h2>
            <Badge variant="outline" className="font-mono text-[11px]">
              Policy {overview.policyVersion}
            </Badge>
          </div>
          <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded-sm bg-surface-elevated border border-border space-y-1">
              <dt className="text-muted-foreground font-medium">Mobile Identity</dt>
              <dd className="font-mono font-bold text-foreground">
                {overview.accountSummary.phoneMasked || "Not linked"}
              </dd>
              <dd className="text-[11px] text-muted-foreground">
                Status: {overview.accountSummary.phoneVerificationStatus.replace(/_/g, " ")}
              </dd>
            </div>
            <div className="p-3 rounded-sm bg-surface-elevated border border-border space-y-1">
              <dt className="text-muted-foreground font-medium">Optional Email</dt>
              <dd className="font-mono font-semibold text-foreground truncate">
                {overview.accountSummary.email || "None saved"}
              </dd>
              <dd className="text-[11px] text-muted-foreground">
                {overview.accountSummary.email
                  ? overview.accountSummary.emailVerified
                    ? "Verified"
                    : "Unverified"
                  : "Optional"}
              </dd>
            </div>
            <div className="p-3 rounded-sm bg-surface-elevated border border-border space-y-1">
              <dt className="text-muted-foreground font-medium">Public Directory</dt>
              <dd className="font-bold text-brand-ink">
                {overview.accountSummary.hasPublishedWorkerProfile ||
                overview.accountSummary.hasPublishedVendorProfile
                  ? "Publicly Listed"
                  : "Private / Not Listed"}
              </dd>
              <dd className="text-[11px] text-muted-foreground">
                Phone number is never public on worker profiles
              </dd>
            </div>
            <div className="p-3 rounded-sm bg-surface-elevated border border-border space-y-1">
              <dt className="text-muted-foreground font-medium">Active Sessions</dt>
              <dd className="font-mono font-bold text-foreground tabular-nums">
                {overview.accountSummary.activeSessionCount}
              </dd>
              <dd className="text-[11px] text-muted-foreground">
                <Link href="/account/security" className="text-brand-ink underline">
                  Manage devices &amp; MFA
                </Link>
              </dd>
            </div>
          </dl>
        </section>
      )}

      {/* 2. Explicit Consent Management & Instant Withdrawal */}
      {overview && (
        <section aria-labelledby="privacy-consents-heading" className="rounded-md bg-card border border-border p-5 sm:p-6 space-y-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <EyeOff className="w-4 h-4 text-brand-ink" aria-hidden="true" />
              <h2 id="privacy-consents-heading" className="text-lg font-bold text-brand-ink">
                Consent Controls &amp; Withdrawal
              </h2>
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Every change is appended to your immutable consent ledger. Withdrawing public directory consent immediately hides your worker or vendor listing from search and QR lookup.
            </p>
          </div>

          <div className="divide-y divide-divider border border-border rounded-sm">
            {overview.consents
              .filter((c) => c.applicableToUser)
              .map((item) => {
                const isBusy = busyKey === `consent_${item.code}`;
                return (
                  <div
                    key={item.code}
                    className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4"
                    data-testid={`consent-row-${item.code}`}
                  >
                    <div className="space-y-1.5 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-bold text-foreground">{item.title}</h3>
                        <Badge
                          variant={item.requiredForAccount ? "info" : item.granted ? "verified" : "outline"}
                          className="text-[10px] font-mono"
                        >
                          {item.requiredForAccount
                            ? "Required"
                            : item.granted
                              ? "Granted"
                              : "Withdrawn / Off"}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        {item.description}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        <strong className="text-foreground">If withdrawn:</strong>{" "}
                        {item.withdrawalConsequence}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 sm:pt-1">
                      <Switch
                        checked={item.granted}
                        disabled={item.requiredForAccount || isBusy}
                        onCheckedChange={(checked) => handleToggleConsent(item, checked)}
                        aria-label={`${item.title} consent toggle`}
                        data-testid={`consent-toggle-${item.code}`}
                      />
                    </div>
                  </div>
                );
              })}
          </div>
        </section>
      )}

      {/* 3. Portable Personal Data Export & Local Browser Storage */}
      <section aria-labelledby="privacy-export-heading" className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="rounded-md bg-card border border-border p-5 sm:p-6 space-y-4 flex flex-col justify-between">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Download className="w-4 h-4 text-brand-ink" aria-hidden="true" />
              <h2 id="privacy-export-heading" className="text-base font-bold text-brand-ink">
                Export Your Personal Data
              </h2>
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Download a portable JSON archive of your account details, profiles, skills, bookings, reviews, consents, and retention schedule, sealed with a SHA-256 digest.
            </p>
            {lastExportSha && (
              <p className="text-[11px] font-mono bg-surface-subtle border border-border p-2.5 rounded-xs break-all text-foreground">
                SHA-256: {lastExportSha}
              </p>
            )}
          </div>
          <Button
            type="button"
            disabled={busyKey === "export"}
            onClick={handleDownloadDataExport}
            data-testid="btn-export-personal-data"
            className="w-full min-h-[44px] text-xs font-semibold"
          >
            {busyKey === "export" ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" aria-hidden="true" />
                Preparing Archive...
              </>
            ) : (
              <>
                <Download className="w-4 h-4 mr-2" aria-hidden="true" />
                Download Personal Data Archive (JSON)
              </>
            )}
          </Button>
        </div>

        <div className="rounded-md bg-card border border-border p-5 sm:p-6 space-y-4 flex flex-col justify-between">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-brand-ink" aria-hidden="true" />
              <h2 className="text-base font-bold text-brand-ink">
                Device &amp; Browser Storage
              </h2>
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              KAAMSETU uses zero third-party advertising cookies. Optional browser items (recent searches, non-private translation history, and saved onboarding drafts) stay only on this device.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={handleClearBrowserHistory}
            data-testid="btn-clear-browser-storage"
            className="w-full min-h-[44px] text-xs font-semibold"
          >
            Clear Optional Local Browser Data
          </Button>
        </div>
      </section>

      {/* 4. Consent Ledger & Recent Privacy Requests */}
      {overview && (
        <section aria-labelledby="privacy-ledger-heading" className="rounded-md bg-card border border-border p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-brand-ink" aria-hidden="true" />
            <h2 id="privacy-ledger-heading" className="text-base font-bold text-brand-ink">
              Recent Consent &amp; Data Request History
            </h2>
          </div>

          {overview.consentHistory.length === 0 && overview.recentRequests.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No consent changes or data export requests recorded yet.
            </p>
          ) : (
            <div className="space-y-3">
              {overview.consentHistory.slice(0, 6).map((evt) => (
                <div
                  key={evt.id}
                  className="p-3 rounded-sm bg-surface-elevated border border-border flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <span className="font-mono font-semibold text-foreground">{evt.consentType}</span>
                    <span className="text-muted-foreground ml-2">({evt.sourceSurface})</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={evt.action === "granted" ? "verified" : "provisional"} className="text-[10px]">
                      {evt.action}
                    </Badge>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {new Date(evt.timestamp).toLocaleString()}
                    </span>
                  </div>
                </div>
              ))}
              {overview.recentRequests.slice(0, 5).map((req) => (
                <div
                  key={req.id}
                  className="p-3 rounded-sm bg-surface-subtle border border-border flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <span className="font-semibold text-brand-ink">
                      {req.requestType.replace(/_/g, " ")}
                    </span>
                    {req.exportSha256 && (
                      <span className="font-mono text-[11px] text-muted-foreground ml-2">
                        SHA-256 {req.exportSha256.slice(0, 12)}…
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className="text-[10px] font-mono">
                      {req.status}
                    </Badge>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {new Date(req.requestedAt).toLocaleString()}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 5. Self-Service Account Erasure & Permanent Closure */}
      <section
        aria-labelledby="privacy-delete-heading"
        className="rounded-md bg-card border border-destructive/35 p-5 sm:p-6 space-y-5"
      >
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-destructive">
            <Trash2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <h2 id="privacy-delete-heading" className="text-base font-bold">
              Permanent Account Deletion &amp; Data Erasure
            </h2>
          </div>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Deleting your account immediately unpublishes your profile, scrubs your personal name, email, and contact fields, and signs out all active devices. Anonymized GST/tax ledger rows (if any) and append-only consent/security audit digests are retained strictly for statutory Indian tax (8 years) and legal-audit compliance.
          </p>
        </div>

        {/* Step A: Reauthenticate */}
        <form onSubmit={handleReauthenticate} className="space-y-2">
          <label htmlFor="privacy-reauth-password" className="block text-xs font-semibold text-foreground">
            Step 1: Confirm your current password
          </label>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              id="privacy-reauth-password"
              type="password"
              autoComplete="current-password"
              value={reauthPassword}
              onChange={(e) => setReauthPassword(e.target.value)}
              placeholder="Enter current password"
              className="flex-1 min-h-[44px] px-3 text-sm bg-background border border-border-strong rounded-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <Button
              type="submit"
              variant="outline"
              disabled={busyKey === "reauth"}
              data-testid="btn-privacy-reauth"
              className="min-h-[44px] px-5 text-xs font-semibold shrink-0"
            >
              {busyKey === "reauth" ? "Checking..." : reauthProof ? "Password Confirmed" : "Confirm Password"}
            </Button>
          </div>
        </form>

        {/* Step B: Confirm Phrase & Submit */}
        <form onSubmit={handleExecuteDeletion} className="space-y-3 pt-3 border-t border-divider">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="privacy-delete-phrase" className="block text-xs font-semibold text-foreground">
                Step 2: Type <code className="font-mono text-destructive">DELETE MY ACCOUNT</code>
              </label>
              <input
                id="privacy-delete-phrase"
                type="text"
                value={deletePhrase}
                onChange={(e) => setDeletePhrase(e.target.value)}
                placeholder="DELETE MY ACCOUNT"
                className="w-full min-h-[44px] px-3 text-sm font-mono bg-background border border-border-strong rounded-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="privacy-delete-reason" className="block text-xs font-semibold text-foreground">
                Optional reason (for privacy records)
              </label>
              <input
                id="privacy-delete-reason"
                type="text"
                maxLength={300}
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
                placeholder="e.g. No longer using the platform"
                className="w-full min-h-[44px] px-3 text-sm bg-background border border-border-strong rounded-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
          </div>

          <Button
            type="submit"
            variant="destructive"
            disabled={busyKey === "delete" || !reauthProof || deletePhrase.trim().toUpperCase() !== "DELETE MY ACCOUNT"}
            data-testid="btn-execute-account-deletion"
            className="min-h-[44px] px-5 text-xs font-semibold"
          >
            {busyKey === "delete" ? "Closing Account..." : "Permanently Delete Account & Erase Personal Data"}
          </Button>
        </form>
      </section>

      {/* Honest Legal Notice */}
      <div className="p-4 rounded-sm bg-surface-elevated border border-border text-xs text-muted-foreground flex items-start gap-3">
        <AlertCircle className="w-4 h-4 text-brand-ink shrink-0 mt-0.5" aria-hidden="true" />
        <p className="leading-relaxed">
          {overview?.complianceNotice}{" "}
          <Link href="/privacy" className="text-brand-ink underline font-medium">
            Read the full Privacy Policy &amp; Retention Schedule
          </Link>
          .
        </p>
      </div>
    </div>
  );
}
