"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ShieldCheck,
  Eye,
  EyeOff,
  AlertCircle,
  ArrowRight,
  Loader2,
  KeyRound,
  ArrowLeft,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth/use-auth";
import { sanitizeRedirectUrl } from "@/lib/security/redirect";

function LoginPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectTarget = searchParams.get("redirect") || "";

  const { refreshSession } = useAuth();

  const [identifier, setIdentifier] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);

  // MFA step-up challenge state
  const [mfaChallengeToken, setMfaChallengeToken] = React.useState<string | null>(null);
  const [mfaCode, setMfaCode] = React.useState("");
  const [useRecoveryCode, setUseRecoveryCode] = React.useState(false);

  const [isLoading, setIsLoading] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [retryCooldown, setRetryCooldown] = React.useState(0);

  React.useEffect(() => {
    if (retryCooldown <= 0) return;
    const t = setInterval(() => {
      setRetryCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [retryCooldown]);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!identifier.trim()) {
      setErrorMessage("Please enter your email or mobile number.");
      return;
    }

    if (!password) {
      setErrorMessage("Please enter your password.");
      return;
    }

    setIsLoading(true);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: identifier.trim(),
          password,
        }),
      });

      const result = await response.json();

      if (response.status === 429 && typeof result.retryAfterSeconds === "number") {
        setRetryCooldown(result.retryAfterSeconds);
      }

      if (!response.ok || !result.success) {
        throw new Error(result.message || "Invalid credentials. Please try again.");
      }

      if (result.mfaRequired && result.mfaChallengeToken) {
        setMfaChallengeToken(result.mfaChallengeToken);
        setMfaCode("");
        setUseRecoveryCode(false);
        return;
      }

      await refreshSession();

      const target = result.mfaSetupRequired
        ? result.redirectUrl || "/account/security?setupMfa=1"
        : redirectTarget || result.redirectUrl || "/dashboard";
      const destination = sanitizeRedirectUrl(target, "/dashboard");
      router.push(destination);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Sign in failed.";
      setErrorMessage(message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleMfaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!mfaChallengeToken) return;
    const cleanCode = mfaCode.trim();
    if (!cleanCode) {
      setErrorMessage(
        useRecoveryCode
          ? "Enter one of your single-use recovery codes."
          : "Enter the 6-digit code from your authenticator app."
      );
      return;
    }

    setIsLoading(true);
    try {
      const response = await fetch("/api/auth/mfa/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mfaChallengeToken,
          code: cleanCode,
          useRecoveryCode,
        }),
      });

      const result = await response.json();

      if (response.status === 429 && typeof result.retryAfterSeconds === "number") {
        setRetryCooldown(result.retryAfterSeconds);
      }

      if (!response.ok || !result.success) {
        throw new Error(result.message || "Verification code was not accepted.");
      }

      await refreshSession();
      const target = redirectTarget || result.redirectUrl || "/dashboard";
      router.push(sanitizeRedirectUrl(target, "/dashboard"));
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : "MFA verification failed.");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-background py-12 px-4 sm:px-6 lg:px-8 flex items-center justify-center">
      <div className="max-w-md w-full space-y-6">
        {/* Header */}
        <div className="text-center space-y-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-xs bg-forest/5 border border-forest/15 text-forest text-xs font-mono">
            <ShieldCheck className="w-3.5 h-3.5 text-forest" />
            <span>KAAMSETU Account Sign In</span>
          </div>
          <h1 className="font-serif text-3xl font-bold tracking-tight text-forest">
            {mfaChallengeToken ? "Two-Factor Verification" : "Sign In to KAAMSETU"}
          </h1>
          <p className="text-xs text-charcoal-muted max-w-sm mx-auto leading-relaxed">
            {mfaChallengeToken
              ? "Confirm your sign-in using your authenticator app or a saved recovery code."
              : "Sign in to view your skill card, manage bookings, or update your profile."}
          </p>
        </div>

        {/* Accessible Global Error / Rate-Limit Banner */}
        {errorMessage && (
          <div
            role="alert"
            aria-live="assertive"
            className="p-3.5 rounded-sm bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2.5 animate-in fade-in"
          >
            <AlertCircle className="w-4 h-4 shrink-0 text-red-600 mt-0.5" aria-hidden="true" />
            <div className="flex-1 text-[13px] leading-relaxed space-y-1">
              <p>{errorMessage}</p>
              {retryCooldown > 0 && (
                <p className="font-mono text-xs text-red-700">
                  Please wait {retryCooldown}s before trying again.
                </p>
              )}
            </div>
          </div>
        )}

        {/* Login / MFA Card */}
        <div className="bg-card rounded-md border border-forest/15 p-4 sm:p-7 shadow-sovereign-sm space-y-5">
          {!mfaChallengeToken ? (
            <form onSubmit={handlePasswordSubmit} className="space-y-4">
              {/* Identifier (Email or Phone) */}
              <div className="space-y-1">
                <label htmlFor="login-id" className="text-xs font-medium text-charcoal block">
                  Email Address or Mobile Number
                </label>
                <input
                  id="login-id"
                  type="text"
                  autoComplete="username"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="ramesh@example.com or 9876543210"
                  className="w-full h-11 px-3 text-sm bg-surface border border-forest/20 rounded-xs text-charcoal placeholder:text-charcoal-muted focus:outline-none focus:ring-2 focus:ring-forest transition-colors"
                />
              </div>

              {/* Password */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label htmlFor="login-password" className="text-xs font-medium text-charcoal block">
                    Password
                  </label>
                  <Link
                    href="/auth/forgot-password"
                    className="text-xs font-medium text-forest hover:text-forest-600 underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest rounded-xs"
                  >
                    Forgot password?
                  </Link>
                </div>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full h-11 px-3 pr-10 text-sm bg-surface border border-forest/20 rounded-xs text-charcoal placeholder:text-charcoal-muted focus:outline-none focus:ring-2 focus:ring-forest transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center text-charcoal-muted hover:text-forest focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest rounded-xs"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {/* Submit Button */}
              <Button
                type="submit"
                disabled={isLoading || retryCooldown > 0}
                className="w-full h-11 bg-forest hover:bg-forest-600 text-ivory text-sm font-semibold rounded-xs shadow-xs transition-colors flex items-center justify-center gap-2"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Signing In...</span>
                  </>
                ) : retryCooldown > 0 ? (
                  <span>Wait {retryCooldown}s</span>
                ) : (
                  <>
                    <span>Sign In</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </Button>
            </form>
          ) : (
            <form onSubmit={handleMfaSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="login-mfa-code" className="text-xs font-semibold text-charcoal block">
                  {useRecoveryCode ? "Single-use recovery code" : "6-digit authenticator code"}
                </label>
                <input
                  id="login-mfa-code"
                  type="text"
                  inputMode={useRecoveryCode ? "text" : "numeric"}
                  autoComplete="one-time-code"
                  autoFocus
                  required
                  value={mfaCode}
                  onChange={(e) =>
                    setMfaCode(
                      useRecoveryCode
                        ? e.target.value.toUpperCase().slice(0, 14)
                        : e.target.value.replace(/\D/g, "").slice(0, 6)
                    )
                  }
                  placeholder={useRecoveryCode ? "XXXXX-XXXXX" : "000000"}
                  className="w-full h-11 px-3 text-center font-mono text-base tracking-[0.25em] bg-surface border border-forest/25 rounded-xs text-charcoal placeholder:tracking-normal focus:outline-none focus:ring-2 focus:ring-forest"
                />
              </div>

              <Button
                type="submit"
                disabled={isLoading || retryCooldown > 0}
                className="w-full h-11 bg-forest hover:bg-forest-600 text-ivory text-sm font-semibold rounded-xs shadow-xs flex items-center justify-center gap-2"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Verifying...</span>
                  </>
                ) : (
                  <>
                    <KeyRound className="w-4 h-4 text-sand" />
                    <span>Verify &amp; Sign In</span>
                  </>
                )}
              </Button>

              <div className="flex items-center justify-between pt-1 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setUseRecoveryCode((prev) => !prev);
                    setMfaCode("");
                    setErrorMessage(null);
                  }}
                  className="text-forest font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest rounded-xs"
                >
                  {useRecoveryCode ? "Use authenticator app code" : "Use a recovery code"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMfaChallengeToken(null);
                    setMfaCode("");
                    setErrorMessage(null);
                  }}
                  className="inline-flex items-center gap-1 text-charcoal-muted hover:text-forest focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest rounded-xs"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back</span>
                </button>
              </div>
            </form>
          )}

          {/* Create Account Link */}
          <div className="pt-2 text-center border-t border-forest/10">
            <p className="text-xs text-charcoal-muted">
              Don&apos;t have an account?{" "}
              <Link href="/signup" className="font-semibold text-forest hover:text-forest-600 underline">
                Create Account
              </Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <React.Suspense
      fallback={
        <div className="min-h-screen bg-background flex items-center justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-forest" />
        </div>
      }
    >
      <LoginPageContent />
    </React.Suspense>
  );
}
