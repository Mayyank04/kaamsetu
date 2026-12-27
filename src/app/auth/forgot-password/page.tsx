"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ShieldCheck,
  AlertCircle,
  Check,
  Copy,
  Eye,
  EyeOff,
  FlaskConical,
  Loader2,
  RefreshCw,
  ArrowLeft,
  KeyRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { AUTH_COUNTRY_CODES, usePhoneVerification } from "@/lib/auth/use-phone-verification";

export default function ForgotPasswordPage() {
  const router = useRouter();
  const phoneVerify = usePhoneVerification({ intent: "password_reset" });

  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [successMessage, setSuccessMessage] = React.useState<string | null>(null);

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (phoneVerify.phoneState !== "verified" || !phoneVerify.verificationProof) {
      setErrorMessage("Verify your mobile number before choosing a new password.");
      return;
    }
    if (newPassword.length < 8) {
      setErrorMessage("New password must be at least 8 characters long.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMessage("Passwords do not match.");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch("/api/auth/password/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: phoneVerify.normalizedPhone,
          verificationProof: phoneVerify.verificationProof,
          newPassword,
          confirmPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || "Unable to reset password. Please try again.");
      }
      setSuccessMessage(
        data.message ||
          "Password updated and all active sessions signed out. Redirecting to sign in..."
      );
      setTimeout(() => router.push("/login"), 1800);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : "Password reset failed.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-background py-12 px-4 sm:px-6 lg:px-8 flex items-center justify-center">
      <div className="max-w-md w-full space-y-6">
        <div className="text-center space-y-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-xs bg-forest/5 border border-forest/15 text-forest text-xs font-mono">
            <KeyRound className="w-3.5 h-3.5 text-forest" />
            <span>Account Recovery</span>
          </div>
          <h1 className="font-serif text-3xl font-bold tracking-tight text-forest">
            Reset Your Password
          </h1>
          <p className="text-xs text-charcoal-muted max-w-sm mx-auto leading-relaxed">
            Verify your registered mobile number to set a new password. Resetting your password signs out all existing devices.
          </p>
        </div>

        {errorMessage && (
          <div
            role="alert"
            aria-live="assertive"
            className="p-3.5 rounded-sm bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2.5"
          >
            <AlertCircle className="w-4 h-4 shrink-0 text-red-600 mt-0.5" aria-hidden="true" />
            <div className="flex-1 text-[13px] leading-relaxed">{errorMessage}</div>
          </div>
        )}

        {successMessage && (
          <div
            role="status"
            aria-live="polite"
            className="p-3.5 rounded-sm bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-start gap-2.5"
          >
            <Check className="w-4 h-4 shrink-0 text-emerald-700 mt-0.5" aria-hidden="true" />
            <div className="flex-1 text-[13px] leading-relaxed">{successMessage}</div>
          </div>
        )}

        <div className="bg-card rounded-md border border-forest/15 p-4 sm:p-7 shadow-sovereign-sm space-y-5">
          <form onSubmit={handleResetPassword} className="space-y-4">
            {/* Step 1: Registered Mobile Number */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label htmlFor="reset-phone" className="text-xs font-semibold text-charcoal block">
                  Registered mobile number
                </label>
                {phoneVerify.phoneState === "verified" && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-xs border border-emerald-200">
                    <Check className="w-3 h-3 text-emerald-600" />
                    <span>
                      {phoneVerify.verificationStatus === "sms_verified"
                        ? "Phone verified"
                        : "Phone verified — Sandbox"}
                    </span>
                  </span>
                )}
              </div>

              <div className="flex gap-2">
                <select
                  aria-label="Country calling code"
                  disabled={phoneVerify.phoneState === "verified"}
                  value={phoneVerify.countryCode}
                  onChange={(e) => phoneVerify.setCountryCode(e.target.value)}
                  className="w-28 sm:w-36 h-11 px-2.5 text-xs font-mono bg-surface border border-forest/20 rounded-xs text-charcoal focus:outline-none focus:ring-2 focus:ring-forest shrink-0 disabled:opacity-75"
                >
                  {AUTH_COUNTRY_CODES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.label}
                    </option>
                  ))}
                </select>
                <input
                  id="reset-phone"
                  type="tel"
                  inputMode="tel"
                  required
                  disabled={phoneVerify.phoneState === "verified"}
                  value={phoneVerify.phone}
                  onChange={(e) => phoneVerify.setPhone(e.target.value)}
                  placeholder="9876543210"
                  className="flex-1 h-11 px-3 text-sm font-mono bg-surface border border-forest/20 rounded-xs text-charcoal placeholder:text-charcoal-muted focus:outline-none focus:ring-2 focus:ring-forest disabled:opacity-75"
                />
              </div>

              {phoneVerify.phoneError && (
                <p role="alert" className="text-xs text-red-700 font-medium">
                  {phoneVerify.phoneError}
                </p>
              )}

              {phoneVerify.phoneState === "idle" && (
                <Button
                  type="button"
                  onClick={() => {
                    setErrorMessage(null);
                    phoneVerify.sendOtp();
                  }}
                  className="w-full h-11 text-xs font-semibold bg-forest hover:bg-forest-600 text-ivory rounded-xs flex items-center justify-center gap-2"
                >
                  <ShieldCheck className="w-4 h-4 text-sand" />
                  <span>Send recovery code</span>
                </Button>
              )}

              {phoneVerify.phoneState === "sending_otp" && (
                <Button
                  type="button"
                  disabled
                  className="w-full h-11 text-xs font-semibold bg-forest/80 text-ivory rounded-xs flex items-center justify-center gap-2"
                >
                  <Loader2 className="w-4 h-4 animate-spin text-sand" />
                  <span>Sending code...</span>
                </Button>
              )}

              {(phoneVerify.phoneState === "otp_sent" || phoneVerify.phoneState === "verifying_otp") && (
                <div className="p-4 bg-forest/5 border border-forest/20 rounded-xs space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    {phoneVerify.isSandbox ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xs bg-amber-100 text-amber-900 border border-amber-300 text-[11px] font-semibold">
                        <FlaskConical className="w-3.5 h-3.5 text-amber-700" />
                        <span>Sandbox testing mode</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xs bg-emerald-50 text-emerald-900 border border-emerald-200 text-[11px] font-semibold">
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                        <span>SMS verification</span>
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={phoneVerify.resetVerification}
                      className="text-xs text-forest font-semibold hover:underline"
                    >
                      Change number
                    </button>
                  </div>

                  {phoneVerify.isSandbox && phoneVerify.sandboxCode && (
                    <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xs flex items-center justify-between text-xs gap-2">
                      <span className="font-mono font-bold text-forest">
                        Test code: {phoneVerify.sandboxCode}
                      </span>
                      <button
                        type="button"
                        onClick={phoneVerify.copySandboxOtp}
                        className="px-2.5 py-1 min-h-[36px] text-xs font-semibold bg-forest text-ivory rounded-xs hover:bg-forest-600 inline-flex items-center gap-1"
                      >
                        <Copy className="w-3.5 h-3.5 text-sand" />
                        <span>{phoneVerify.copiedOtp ? "Filled" : `Use ${phoneVerify.sandboxCode}`}</span>
                      </button>
                    </div>
                  )}

                  <div className="space-y-1">
                    <label htmlFor="reset-otp" className="text-xs font-semibold text-forest block">
                      6-digit recovery code
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="reset-otp"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        value={phoneVerify.otp}
                        onChange={(e) => phoneVerify.setOtp(e.target.value)}
                        placeholder="000000"
                        className="flex-1 h-11 px-3 text-center font-mono text-base tracking-[0.35em] bg-surface border border-forest/25 rounded-xs text-charcoal focus:outline-none focus:ring-2 focus:ring-forest"
                      />
                      <Button
                        type="button"
                        disabled={phoneVerify.otp.length !== 6 || phoneVerify.phoneState === "verifying_otp"}
                        onClick={() => phoneVerify.verifyOtp()}
                        className="h-11 px-4 text-xs font-semibold bg-forest hover:bg-forest-600 text-ivory rounded-xs shrink-0"
                      >
                        {phoneVerify.phoneState === "verifying_otp" ? "Verifying..." : "Verify"}
                      </Button>
                    </div>
                  </div>

                  {phoneVerify.otpError && (
                    <p role="alert" className="text-xs text-red-700 font-medium">
                      {phoneVerify.otpError}
                    </p>
                  )}

                  <div className="flex items-center justify-between text-xs pt-1 border-t border-forest/10">
                    <span className="text-charcoal-muted">Didn&apos;t get a code?</span>
                    <button
                      type="button"
                      disabled={phoneVerify.resendCooldown > 0}
                      onClick={() => phoneVerify.sendOtp()}
                      className="inline-flex items-center gap-1 font-medium text-forest disabled:text-charcoal-muted hover:underline"
                    >
                      <RefreshCw className="w-3 h-3" />
                      {phoneVerify.resendCooldown > 0
                        ? `Resend in ${phoneVerify.resendCooldown}s`
                        : "Resend code"}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Step 2: New Password (shown once phone is verified) */}
            {phoneVerify.phoneState === "verified" && (
              <div className="space-y-3 pt-2 border-t border-forest/10">
                <div className="space-y-1">
                  <label htmlFor="reset-new-password" className="text-xs font-medium text-charcoal block">
                    New password (min 8 characters, letter + number/symbol)
                  </label>
                  <div className="relative">
                    <input
                      id="reset-new-password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      required
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Choose a new password"
                      className="w-full h-11 px-3 pr-10 text-sm bg-surface border border-forest/20 rounded-xs text-charcoal focus:outline-none focus:ring-2 focus:ring-forest"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center text-charcoal-muted hover:text-forest"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <label htmlFor="reset-confirm-password" className="text-xs font-medium text-charcoal block">
                    Confirm new password
                  </label>
                  <input
                    id="reset-confirm-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter new password"
                    className="w-full h-11 px-3 text-sm bg-surface border border-forest/20 rounded-xs text-charcoal focus:outline-none focus:ring-2 focus:ring-forest"
                  />
                </div>

                <Button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full h-11 bg-forest hover:bg-forest-600 text-ivory text-sm font-semibold rounded-xs flex items-center justify-center gap-2"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Updating Password...</span>
                    </>
                  ) : (
                    <span>Reset Password &amp; Sign Out All Devices</span>
                  )}
                </Button>
              </div>
            )}
          </form>

          <div className="pt-2 text-center border-t border-forest/10">
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-forest hover:underline"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Sign In</span>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
