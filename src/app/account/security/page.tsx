"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ShieldCheck,
  KeyRound,
  Mail,
  Laptop,
  AlertCircle,
  Check,
  Loader2,
  LogOut,
  Lock,
  Trash2,
  Copy,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth/use-auth";

interface ActiveSession {
  id: string;
  deviceLabel: string;
  ipMasked: string | null;
  mfaVerified: boolean;
  createdAt: string;
  lastSeenAt: string;
  isCurrent: boolean;
}

function SecuritySettingsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const setupMfaPrompt = searchParams.get("setupMfa") === "1";
  const { user, isAuthenticated, isLoading: authLoading, refreshSession, logout } = useAuth();

  // Reauthentication gate state
  const [reauthPassword, setReauthPassword] = React.useState("");
  const [reauthProof, setReauthProof] = React.useState<string | null>(null);
  const [reauthLoading, setReauthLoading] = React.useState(false);

  // MFA state
  const [mfaEnabled, setMfaEnabled] = React.useState(false);
  const [mandatoryForRole, setMandatoryForRole] = React.useState(false);
  const [recommendedForRole, setRecommendedForRole] = React.useState(false);
  const [unusedRecoveryCodes, setUnusedRecoveryCodes] = React.useState(0);
  const [enrollmentData, setEnrollmentData] = React.useState<{
    secret: string;
    otpauthUrl: string;
    qrCodeDataUrl: string;
  } | null>(null);
  const [totpConfirmCode, setTotpConfirmCode] = React.useState("");
  const [revealedRecoveryCodes, setRevealedRecoveryCodes] = React.useState<string[] | null>(null);
  const [copiedRecovery, setCopiedRecovery] = React.useState(false);

  // Password change state
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmNewPassword, setConfirmNewPassword] = React.useState("");

  // Verified email change state
  const [newEmail, setNewEmail] = React.useState("");
  const [emailChangeRequested, setEmailChangeRequested] = React.useState(false);
  const [emailSandboxCode, setEmailSandboxCode] = React.useState<string | null>(null);
  const [emailVerifyCode, setEmailVerifyCode] = React.useState("");

  // Active sessions state
  const [sessions, setSessions] = React.useState<ActiveSession[]>([]);
  const [busyAction, setBusyAction] = React.useState<string | null>(null);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [statusMsg, setStatusMsg] = React.useState<string | null>(null);

  const loadSecurityState = React.useCallback(async () => {
    try {
      const [mfaRes, sessRes] = await Promise.all([
        fetch("/api/auth/mfa/enroll"),
        fetch("/api/auth/sessions"),
      ]);
      if (mfaRes.ok) {
        const mfaData = await mfaRes.json();
        if (mfaData.success) {
          setMfaEnabled(Boolean(mfaData.mfaEnabled));
          setMandatoryForRole(Boolean(mfaData.mandatoryForRole));
          setRecommendedForRole(Boolean(mfaData.recommendedForRole));
          setUnusedRecoveryCodes(mfaData.unusedRecoveryCodes || 0);
        }
      }
      if (sessRes.ok) {
        const sessData = await sessRes.json();
        if (sessData.success && Array.isArray(sessData.sessions)) {
          setSessions(sessData.sessions);
        }
      }
    } catch {
      // Handled silently on initial load
    }
  }, []);

  React.useEffect(() => {
    if (isAuthenticated) {
      loadSecurityState();
    }
  }, [isAuthenticated, loadSecurityState]);

  const handleReauthenticate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    if (!reauthPassword) {
      setErrorMsg("Enter your current password before making sensitive security changes.");
      return;
    }
    setReauthLoading(true);
    try {
      const res = await fetch("/api/auth/reauthenticate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ purpose: "any_sensitive", password: reauthPassword }),
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.reauthProof) {
        throw new Error(data.message || "Current password was not accepted.");
      }
      setReauthProof(data.reauthProof);
      setReauthPassword("");
      setStatusMsg("Identity confirmed for the next 10 minutes.");
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Reauthentication failed.");
    } finally {
      setReauthLoading(false);
    }
  };

  const handleStartMfaEnroll = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyAction("mfa_enroll");
    try {
      const res = await fetch("/api/auth/mfa/enroll", { method: "POST" });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || "Unable to start MFA setup.");
      setEnrollmentData({
        secret: data.secret,
        otpauthUrl: data.otpauthUrl,
        qrCodeDataUrl: data.qrCodeDataUrl,
      });
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "MFA setup failed.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleEnableMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyAction("mfa_enable");
    try {
      const res = await fetch("/api/auth/mfa/enable", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: totpConfirmCode.trim() }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || "Invalid 6-digit code.");
      setMfaEnabled(true);
      setEnrollmentData(null);
      setTotpConfirmCode("");
      setRevealedRecoveryCodes(data.recoveryCodes || []);
      setStatusMsg(data.message || "Two-factor authentication is now enabled.");
      await refreshSession();
      await loadSecurityState();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Could not enable MFA.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleRegenerateRecoveryCodes = async () => {
    if (!reauthProof) {
      setErrorMsg("Confirm your current password below before regenerating recovery codes.");
      return;
    }
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyAction("mfa_regen");
    try {
      const res = await fetch("/api/auth/mfa/recovery-codes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reauthProof }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || "Unable to regenerate recovery codes.");
      setRevealedRecoveryCodes(data.recoveryCodes || []);
      setStatusMsg("New recovery codes generated. Previous unused codes are now invalid.");
      await loadSecurityState();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to regenerate codes.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleDisableMfa = async () => {
    if (!reauthProof) {
      setErrorMsg("Confirm your current password below before disabling MFA.");
      return;
    }
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyAction("mfa_disable");
    try {
      const res = await fetch("/api/auth/mfa/disable", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reauthProof }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || "Unable to disable MFA.");
      setMfaEnabled(false);
      setRevealedRecoveryCodes(null);
      setStatusMsg(data.message);
      await refreshSession();
      await loadSecurityState();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to disable MFA.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reauthProof) {
      setErrorMsg("Confirm your current password first to change your password.");
      return;
    }
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyAction("pw_change");
    try {
      const res = await fetch("/api/auth/password/change", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reauthProof,
          newPassword,
          confirmPassword: confirmNewPassword,
          signOutOtherDevices: true,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || "Password change failed.");
      setNewPassword("");
      setConfirmNewPassword("");
      setStatusMsg(data.message);
      await loadSecurityState();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Unable to update password.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleRequestEmailChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reauthProof) {
      setErrorMsg("Confirm your current password first to change your email address.");
      return;
    }
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyAction("email_req");
    try {
      const res = await fetch("/api/auth/email/change/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reauthProof, newEmail }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || "Email verification request failed.");
      setEmailChangeRequested(true);
      setEmailSandboxCode(data.isSandbox && data.sandboxCode ? data.sandboxCode : null);
      setStatusMsg(data.message);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Could not request email verification.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmEmailChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyAction("email_confirm");
    try {
      const res = await fetch("/api/auth/email/change/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: emailVerifyCode.trim() }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || "Invalid email code.");
      setEmailChangeRequested(false);
      setEmailVerifyCode("");
      setEmailSandboxCode(null);
      setNewEmail("");
      setStatusMsg(data.message);
      await refreshSession();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Could not confirm email change.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    setErrorMsg(null);
    setBusyAction(`revoke_${sessionId}`);
    try {
      const res = await fetch(`/api/auth/sessions/${encodeURIComponent(sessionId)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || "Could not sign out device.");
      if (data.revokedCurrent) {
        await refreshSession();
        router.push("/login");
        return;
      }
      setStatusMsg("Device session signed out.");
      await loadSecurityState();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to revoke session.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleSignOutAllDevices = async () => {
    setErrorMsg(null);
    setBusyAction("logout_all");
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ allDevices: true }),
      });
      await refreshSession();
      router.push("/login");
    } finally {
      setBusyAction(null);
    }
  };

  const handleAccountStatusAction = async (action: "suspend" | "delete") => {
    if (!reauthProof) {
      setErrorMsg(`Confirm your current password first to ${action} your account.`);
      return;
    }
    setErrorMsg(null);
    setBusyAction(`account_${action}`);
    try {
      const res = await fetch("/api/auth/account/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, reauthProof }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || "Account action failed.");
      await refreshSession();
      router.push("/login");
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Account status update failed.");
    } finally {
      setBusyAction(null);
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-forest" />
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return (
      <div className="max-w-lg mx-auto py-16 px-4 text-center space-y-4">
        <h1 className="font-serif text-2xl font-bold text-forest">Sign in to manage account security</h1>
        <p className="text-sm text-charcoal-muted">
          You need to be signed in to configure two-factor authentication, review active sessions, or update your email and password.
        </p>
        <Button asChild className="bg-forest text-ivory hover:bg-forest-600 h-11 px-6 rounded-xs">
          <Link href="/login?redirect=/account/security">Sign In</Link>
        </Button>
      </div>
    );
  }

  return (
    <main className="max-w-4xl mx-auto px-4 py-8 sm:py-12 space-y-8">
      <header className="space-y-2 border-b border-forest/15 pb-6">
        <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-xs bg-forest/5 border border-forest/15 text-forest text-xs font-mono">
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>Account Security &amp; Access Controls</span>
        </div>
        <h1 className="font-serif text-2xl sm:text-3xl font-bold text-forest tracking-tight">
          Security Settings
        </h1>
        <p className="text-sm text-charcoal-muted">
          Signed in as <span className="font-semibold text-charcoal">{user.fullName}</span>{" "}
          (<span className="font-mono">{user.phone || user.email}</span>, role:{" "}
          <span className="capitalize font-medium">{user.role}</span>).
        </p>
      </header>

      {(setupMfaPrompt || (mandatoryForRole && !mfaEnabled)) && (
        <div role="alert" className="p-4 rounded-sm bg-amber-50 border border-amber-300 text-xs text-amber-950 space-y-1">
          <p className="font-semibold">Two-factor authentication is required for your role.</p>
          <p>Set up an authenticator app below before performing privileged administrative actions.</p>
        </div>
      )}

      {errorMsg && (
        <div role="alert" aria-live="assertive" className="p-3.5 rounded-sm bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-red-600 mt-0.5" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {statusMsg && (
        <div role="status" aria-live="polite" className="p-3.5 rounded-sm bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-start gap-2">
          <Check className="w-4 h-4 shrink-0 text-emerald-700 mt-0.5" aria-hidden="true" />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* 1. Sensitive Action Reauthentication Bar */}
      <section className="bg-card rounded-md border border-forest/15 p-5 sm:p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-forest" />
            <h2 className="text-base font-bold text-forest">Confirm Identity for Sensitive Changes</h2>
          </div>
          {reauthProof && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-xs">
              <Check className="w-3.5 h-3.5" />
              <span>Reauthenticated (10 min)</span>
            </span>
          )}
        </div>
        <p className="text-xs text-charcoal-muted">
          Password changes, email verification updates, MFA recovery regeneration, and account closure require confirming your current password.
        </p>
        <form onSubmit={handleReauthenticate} className="flex flex-col sm:flex-row gap-2.5">
          <label htmlFor="sec-reauth-password" className="sr-only">Current password</label>
          <input
            id="sec-reauth-password"
            type="password"
            autoComplete="current-password"
            value={reauthPassword}
            onChange={(e) => setReauthPassword(e.target.value)}
            placeholder="Enter your current password"
            className="flex-1 h-11 px-3 text-sm bg-surface border border-forest/20 rounded-xs text-charcoal focus:outline-none focus:ring-2 focus:ring-forest"
          />
          <Button
            type="submit"
            disabled={reauthLoading}
            className="h-11 px-5 bg-forest hover:bg-forest-600 text-ivory text-xs font-semibold rounded-xs shrink-0"
          >
            {reauthLoading ? "Checking..." : "Confirm Password"}
          </Button>
        </form>
      </section>

      {/* 2. Two-Factor Authentication (TOTP MFA + Single-Use Recovery Codes) */}
      <section className="bg-card rounded-md border border-forest/15 p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-forest" />
            <h2 className="text-base font-bold text-forest">Two-Factor Authentication (Authenticator App)</h2>
          </div>
          <span
            className={`text-xs font-semibold px-2.5 py-0.5 rounded-xs border ${
              mfaEnabled
                ? "bg-emerald-50 text-emerald-900 border-emerald-200"
                : "bg-surface text-charcoal-muted border-forest/15"
            }`}
          >
            {mfaEnabled ? `Enabled (${unusedRecoveryCodes} recovery codes left)` : "Not enabled"}
          </span>
        </div>

        <p className="text-xs text-charcoal-muted leading-relaxed">
          {recommendedForRole
            ? "Recommended for contractors, institutions, and required for administrators. Adds a 6-digit TOTP code from Google Authenticator, Authy, or any RFC 6238 app."
            : "Optional extra protection for your KAAMSETU account using any standard TOTP authenticator app."}
        </p>

        {!mfaEnabled && !enrollmentData && (
          <Button
            type="button"
            disabled={busyAction === "mfa_enroll"}
            onClick={handleStartMfaEnroll}
            className="h-11 px-5 bg-forest hover:bg-forest-600 text-ivory text-xs font-semibold rounded-xs"
          >
            {busyAction === "mfa_enroll" ? "Preparing QR..." : "Set Up Authenticator App"}
          </Button>
        )}

        {enrollmentData && (
          <div className="p-4 bg-forest/5 border border-forest/15 rounded-sm space-y-4">
            <div className="flex flex-col sm:flex-row gap-4 items-start">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={enrollmentData.qrCodeDataUrl}
                alt="Authenticator QR code"
                width={180}
                height={180}
                className="border border-forest/20 bg-white p-2 rounded-xs shrink-0"
              />
              <div className="space-y-2 text-xs flex-1">
                <p className="font-semibold text-forest">1. Scan the QR code or enter the setup key manually:</p>
                <div className="p-2.5 bg-white border border-forest/20 rounded-xs font-mono text-xs break-all text-charcoal">
                  {enrollmentData.secret}
                </div>
                <p className="text-charcoal-muted">
                  2. Enter the 6-digit code shown in your authenticator app to confirm enrollment.
                </p>
                <form onSubmit={handleEnableMfa} className="flex flex-col sm:flex-row gap-2 pt-1">
                  <input
                    id="mfa-confirm-code"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={totpConfirmCode}
                    onChange={(e) => setTotpConfirmCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="6-digit code"
                    className="h-11 px-3 font-mono text-center tracking-widest bg-white border border-forest/25 rounded-xs text-sm"
                  />
                  <Button
                    type="submit"
                    disabled={busyAction === "mfa_enable" || totpConfirmCode.length !== 6}
                    className="h-11 px-4 bg-forest hover:bg-forest-600 text-ivory text-xs font-semibold rounded-xs"
                  >
                    {busyAction === "mfa_enable" ? "Activating..." : "Activate MFA"}
                  </Button>
                </form>
              </div>
            </div>
          </div>
        )}

        {revealedRecoveryCodes && revealedRecoveryCodes.length > 0 && (
          <div className="p-4 bg-amber-50 border border-amber-300 rounded-sm space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-amber-950">
                Save your single-use recovery codes now (shown once):
              </p>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(revealedRecoveryCodes.join("\n")).catch(() => {});
                  setCopiedRecovery(true);
                  setTimeout(() => setCopiedRecovery(false), 2000);
                }}
                className="inline-flex items-center gap-1 text-xs font-semibold text-forest underline"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{copiedRecovery ? "Copied" : "Copy all"}</span>
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {revealedRecoveryCodes.map((code) => (
                <div
                  key={code}
                  className="font-mono text-xs font-bold text-center bg-white border border-amber-200 rounded-xs py-1.5 px-2 text-charcoal"
                >
                  {code}
                </div>
              ))}
            </div>
          </div>
        )}

        {mfaEnabled && (
          <div className="flex flex-wrap gap-2.5 pt-1">
            <Button
              type="button"
              variant="outline"
              disabled={busyAction === "mfa_regen"}
              onClick={handleRegenerateRecoveryCodes}
              className="h-10 text-xs border-forest/25 text-forest hover:bg-forest/5 rounded-xs"
            >
              <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
              Regenerate Recovery Codes
            </Button>
            {!mandatoryForRole && (
              <Button
                type="button"
                variant="outline"
                disabled={busyAction === "mfa_disable"}
                onClick={handleDisableMfa}
                className="h-10 text-xs border-red-300 text-red-700 hover:bg-red-50 rounded-xs"
              >
                Disable MFA
              </Button>
            )}
          </div>
        )}
      </section>

      {/* 3. Verified Email Address */}
      <section className="bg-card rounded-md border border-forest/15 p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Mail className="w-4 h-4 text-forest" />
            <h2 className="text-base font-bold text-forest">Email Address (Optional)</h2>
          </div>
          <span className="text-xs font-mono text-charcoal-muted">
            {user.email
              ? `${user.email} (${user.emailVerified ? "Verified" : "Unverified"})`
              : "No email linked"}
          </span>
        </div>

        {!emailChangeRequested ? (
          <form onSubmit={handleRequestEmailChange} className="flex flex-col sm:flex-row gap-2.5">
            <label htmlFor="sec-new-email" className="sr-only">New email address</label>
            <input
              id="sec-new-email"
              type="email"
              required
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="Enter new email address to verify"
              className="flex-1 h-11 px-3 text-sm bg-surface border border-forest/20 rounded-xs text-charcoal focus:outline-none focus:ring-2 focus:ring-forest"
            />
            <Button
              type="submit"
              disabled={busyAction === "email_req"}
              className="h-11 px-5 bg-forest hover:bg-forest-600 text-ivory text-xs font-semibold rounded-xs shrink-0"
            >
              {busyAction === "email_req" ? "Sending..." : "Send Verification Code"}
            </Button>
          </form>
        ) : (
          <form onSubmit={handleConfirmEmailChange} className="space-y-3">
            {emailSandboxCode && (
              <p className="text-xs font-mono bg-amber-50 border border-amber-200 px-3 py-2 rounded-xs text-amber-950">
                Sandbox email code: <strong>{emailSandboxCode}</strong>
              </p>
            )}
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                id="sec-email-code"
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={emailVerifyCode}
                onChange={(e) => setEmailVerifyCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="6-digit email verification code"
                className="flex-1 h-11 px-3 font-mono text-sm bg-surface border border-forest/20 rounded-xs"
              />
              <Button
                type="submit"
                disabled={busyAction === "email_confirm" || emailVerifyCode.length !== 6}
                className="h-11 px-5 bg-forest hover:bg-forest-600 text-ivory text-xs font-semibold rounded-xs"
              >
                Confirm Email
              </Button>
            </div>
          </form>
        )}
      </section>

      {/* 4. Change Password */}
      <section className="bg-card rounded-md border border-forest/15 p-5 sm:p-6 space-y-4">
        <h2 className="text-base font-bold text-forest">Change Password</h2>
        <form onSubmit={handleChangePassword} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            id="sec-new-password"
            type="password"
            autoComplete="new-password"
            required
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="New password (min 8 characters)"
            className="h-11 px-3 text-sm bg-surface border border-forest/20 rounded-xs text-charcoal focus:outline-none focus:ring-2 focus:ring-forest"
          />
          <input
            id="sec-confirm-password"
            type="password"
            autoComplete="new-password"
            required
            value={confirmNewPassword}
            onChange={(e) => setConfirmNewPassword(e.target.value)}
            placeholder="Confirm new password"
            className="h-11 px-3 text-sm bg-surface border border-forest/20 rounded-xs text-charcoal focus:outline-none focus:ring-2 focus:ring-forest"
          />
          <div className="sm:col-span-2">
            <Button
              type="submit"
              disabled={busyAction === "pw_change"}
              className="h-11 px-5 bg-forest hover:bg-forest-600 text-ivory text-xs font-semibold rounded-xs"
            >
              {busyAction === "pw_change" ? "Updating..." : "Update Password & Sign Out Other Devices"}
            </Button>
          </div>
        </form>
      </section>

      {/* 5. Active Sessions & Devices */}
      <section className="bg-card rounded-md border border-forest/15 p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Laptop className="w-4 h-4 text-forest" />
            <h2 className="text-base font-bold text-forest">Active Sessions &amp; Devices</h2>
          </div>
          <Button
            type="button"
            variant="outline"
            disabled={busyAction === "logout_all"}
            onClick={handleSignOutAllDevices}
            className="h-10 text-xs border-forest/25 text-forest hover:bg-forest/5 rounded-xs"
          >
            <LogOut className="w-3.5 h-3.5 mr-1.5" />
            Sign Out of All Devices
          </Button>
        </div>

        {sessions.length === 0 ? (
          <p className="text-xs text-charcoal-muted">Only this current browser session is active.</p>
        ) : (
          <ul className="divide-y divide-forest/10 border border-forest/10 rounded-xs">
            {sessions.map((s) => (
              <li key={s.id} className="p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="space-y-0.5">
                  <div className="font-semibold text-charcoal flex items-center gap-2">
                    <span>{s.deviceLabel}</span>
                    {s.isCurrent && (
                      <span className="px-2 py-0.5 rounded-xs bg-forest/10 text-forest text-[11px] font-semibold">
                        Current device
                      </span>
                    )}
                    {s.mfaVerified && (
                      <span className="px-2 py-0.5 rounded-xs bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px]">
                        MFA verified
                      </span>
                    )}
                  </div>
                  <div className="text-charcoal-muted font-mono text-[11px]">
                    IP: {s.ipMasked || "redacted"} · Signed in {new Date(s.createdAt).toLocaleString()}
                  </div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busyAction === `revoke_${s.id}`}
                  onClick={() => handleRevokeSession(s.id)}
                  className="h-9 px-3 text-xs border-forest/20 text-charcoal hover:bg-red-50 hover:text-red-700 hover:border-red-200 rounded-xs"
                >
                  {s.isCurrent ? "Sign Out" : "Revoke"}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 6. Account Suspension & Closure */}
      <section className="bg-card rounded-md border border-red-200 p-5 sm:p-6 space-y-3">
        <div className="flex items-center gap-2 text-red-900">
          <Trash2 className="w-4 h-4" />
          <h2 className="text-base font-bold">Suspend or Close Account</h2>
        </div>
        <p className="text-xs text-charcoal-muted leading-relaxed">
          Suspending or closing your account immediately signs out every active session across all devices and blocks future sign-ins. Confirm your current password above first.
        </p>
        <div className="flex flex-wrap gap-2.5 pt-1">
          <Button
            type="button"
            variant="outline"
            disabled={busyAction === "account_suspend"}
            onClick={() => handleAccountStatusAction("suspend")}
            className="h-10 text-xs border-amber-400 text-amber-900 hover:bg-amber-50 rounded-xs"
          >
            Suspend Account
          </Button>
          <Button
            type="button"
            disabled={busyAction === "account_delete"}
            onClick={() => handleAccountStatusAction("delete")}
            className="h-10 text-xs bg-red-700 hover:bg-red-800 text-white rounded-xs"
          >
            Close Account Permanently
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={logout}
            className="h-10 text-xs text-charcoal-muted hover:text-forest rounded-xs"
          >
            Sign Out Here
          </Button>
        </div>
      </section>
    </main>
  );
}

export default function AccountSecurityPage() {
  return (
    <React.Suspense
      fallback={
        <div className="min-h-[60vh] flex items-center justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-forest" />
        </div>
      }
    >
      <SecuritySettingsContent />
    </React.Suspense>
  );
}
