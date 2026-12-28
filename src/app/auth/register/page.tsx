"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ShieldCheck,
  HardHat,
  Building2,
  Users,
  GraduationCap,
  Store,
  Eye,
  EyeOff,
  AlertCircle,
  ArrowRight,
  Loader2,
  RefreshCw,
  FlaskConical,
  Check,
  Copy,
  Lock,
  RotateCcw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth/use-auth";
import { sanitizeRedirectUrl } from "@/lib/security/redirect";
import { AUTH_COUNTRY_CODES, usePhoneVerification } from "@/lib/auth/use-phone-verification";
import {
  PublicRegistrationRole,
  loadRegistrationDraft,
  saveRegistrationDraft,
  clearRegistrationDraft,
  validateRegistrationFullName,
  validateOptionalEmailAddress,
  validateRegistrationPassword,
  validateRegistrationConfirmPassword,
} from "@/lib/auth/registration-draft";

const COUNTRY_CODES = AUTH_COUNTRY_CODES;

const ROLE_OPTIONS: Array<{
  id: PublicRegistrationRole;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "worker", label: "Artisan / Worker", hint: "Skill card & jobs", icon: HardHat },
  { id: "vendor", label: "Local Vendor", hint: "Shop or stall", icon: Store },
  { id: "contractor", label: "Contractor", hint: "Crews & sites", icon: Building2 },
  { id: "customer", label: "Customer", hint: "Hire trades", icon: Users },
  { id: "institution", label: "Institution", hint: "ITI & cohorts", icon: GraduationCap },
];

export default function RegisterPage() {
  const router = useRouter();
  const { refreshSession } = useAuth();

  // Primary Form State
  const [role, setRoleState] = React.useState<PublicRegistrationRole>("worker");
  const [fullName, setFullName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [termsAccepted, setTermsAccepted] = React.useState(false);
  const [draftRestored, setDraftRestored] = React.useState(false);
  const [draftHydrated, setDraftHydrated] = React.useState(false);

  // Shared Canonical Phone Verification Hook (binds proof to phone, intent & role)
  const phoneVerify = usePhoneVerification({
    intent: "registration",
    role,
    getFullName: () => fullName || "Prospective User",
  });
  const {
    countryCode,
    setCountryCode,
    phone,
    setPhone,
    normalizedPhone,
    phoneState,
    verificationProof,
    verificationStatus,
    isSandbox,
    sandboxCode,
    otp,
    setOtp,
    resendCooldown,
    copiedOtp,
    phoneError,
    otpError,
    maskDisplayPhone,
    copySandboxOtp: handleCopyOtp,
    resetVerification: handleChangePhone,
  } = phoneVerify;

  // Restore interrupted non-sensitive registration draft or URL ?role= parameter on mount
  React.useEffect(() => {
    const validRoles = ROLE_OPTIONS.map((r) => r.id);
    const params = new URLSearchParams(window.location.search);
    const queryRole = params.get("role") as PublicRegistrationRole | null;

    const draft = loadRegistrationDraft();
    if (draft) {
      setRoleState(queryRole && validRoles.includes(queryRole) ? queryRole : draft.role);
      if (draft.fullName) setFullName(draft.fullName);
      if (draft.countryCode) setCountryCode(draft.countryCode);
      if (draft.phone) setPhone(draft.phone);
      if (draft.email) setEmail(draft.email);
      setDraftRestored(true);
    } else if (queryRole && validRoles.includes(queryRole)) {
      setRoleState(queryRole);
    }
    setDraftHydrated(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Continuously save non-sensitive registration progress (never passwords/OTPs/proofs)
  React.useEffect(() => {
    if (!draftHydrated) return;
    saveRegistrationDraft({
      role,
      fullName,
      countryCode,
      phone,
      email,
    });
  }, [draftHydrated, role, fullName, countryCode, phone, email]);

  const setRole = (nextRole: PublicRegistrationRole) => {
    setRoleState(nextRole);
    // Verification proofs are bound to the selected role; reset verification if role changes post-verify
    if (phoneState === "verified" || phoneState === "otp_sent") {
      phoneVerify.resetVerification();
    }
  };

  // Loading & Error States
  const [isRegistering, setIsRegistering] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});

  const updateFieldError = (field: string, msg: string | null) => {
    setFieldErrors((prev) => {
      if (!msg) {
        if (!prev[field]) return prev;
        const next = { ...prev };
        delete next[field];
        return next;
      }
      return { ...prev, [field]: msg };
    });
  };

  const handleClearDraft = () => {
    clearRegistrationDraft();
    setRoleState("worker");
    setFullName("");
    setCountryCode("+91");
    setPhone("");
    setEmail("");
    setPassword("");
    setConfirmPassword("");
    setTermsAccepted(false);
    setFieldErrors({});
    setErrorMessage(null);
    setDraftRestored(false);
    handleChangePhone();
  };

  const handleSendOtp = async () => {
    setErrorMessage(null);
    updateFieldError("phone", null);
    await phoneVerify.sendOtp();
  };

  const handleVerifyOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setErrorMessage(null);
    await phoneVerify.verifyOtp();
  };

  // Final Registration Submission
  const handleFinalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isRegistering) return;
    setErrorMessage(null);

    const errors: Record<string, string> = {};
    const nameErr = validateRegistrationFullName(fullName);
    if (nameErr) errors.fullName = nameErr;

    if (phoneState !== "verified" || !verificationProof) {
      errors.phone = "Please verify your mobile number before creating your account.";
    }

    const emailErr = validateOptionalEmailAddress(email);
    if (emailErr) errors.email = emailErr;

    const passErr = validateRegistrationPassword(password);
    if (passErr) errors.password = passErr;

    const confirmErr = validateRegistrationConfirmPassword(password, confirmPassword);
    if (confirmErr) errors.confirmPassword = confirmErr;

    if (!termsAccepted) {
      errors.termsAccepted = "Please accept the Terms of Service and Privacy Policy to continue.";
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setErrorMessage(
        errors.phone || errors.termsAccepted || "Please correct the highlighted errors in the form."
      );
      return;
    }

    setFieldErrors({});
    setIsRegistering(true);
    const cleanOptionalEmail = email.trim().toLowerCase();

    try {
      const regRes = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: fullName.trim(),
          phone: normalizedPhone,
          verificationProof,
          email: cleanOptionalEmail || undefined,
          password,
          confirmPassword,
          role,
          termsAccepted: true,
          privacyAccepted: true,
        }),
      });

      const regJson = await regRes.json();
      if (!regRes.ok || !regJson.success) {
        throw new Error(regJson.message || "Failed to create account. Please try again.");
      }

      clearRegistrationDraft();
      await refreshSession();

      // Route newly registered accounts into their mandatory role-specific onboarding flow
      const targetUrl = regJson.onboardingRequired
        ? "/onboarding"
        : sanitizeRedirectUrl(regJson.redirectUrl, "/onboarding");
      router.push(targetUrl);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : "Registration failed. Please try again.");
    } finally {
      setIsRegistering(false);
    }
  };

  return (
    <div className="min-h-screen bg-background py-10 px-4 sm:px-6 lg:px-8 flex items-center justify-center">
      <div className="max-w-lg w-full space-y-6">
        {/* Header */}
        <div className="text-center space-y-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-xs bg-surface-subtle border border-border text-brand-ink text-xs font-mono">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Digital Workforce Identity</span>
          </div>
          <h1 className="font-serif text-3xl font-bold tracking-tight text-brand-ink">
            Create Your Account
          </h1>
          <p className="text-sm text-muted-foreground max-w-sm mx-auto leading-relaxed">
            Every skill deserves to be seen, even without a degree. Verify your phone number once, then complete your role profile.
          </p>
        </div>

        {/* Interrupted Registration Draft Notice */}
        {draftRestored && (
          <div className="p-3 rounded-sm bg-surface-elevated border border-border text-xs text-brand-ink flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <RotateCcw className="w-4 h-4 shrink-0" />
              <span>Restored your details from earlier. Passwords and codes are never stored.</span>
            </div>
            <button
              type="button"
              onClick={handleClearDraft}
              className="text-xs font-semibold text-destructive underline shrink-0 min-h-[36px] px-2"
            >
              Clear
            </button>
          </div>
        )}

        {/* Global Error Banner */}
        {errorMessage && (
          <div
            role="alert"
            aria-live="assertive"
            className="p-3.5 rounded-sm bg-destructive/10 border border-destructive/30 text-xs text-destructive flex items-start gap-2.5 animate-in fade-in"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="flex-1 text-[13px] leading-relaxed">{errorMessage}</div>
          </div>
        )}

        {/* Registration Card */}
        <div className="bg-card rounded-md border border-border p-4 sm:p-7 shadow-sovereign-sm space-y-5">
          {/* Role Selector Tabs */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-brand-ink block">
              I am registering as:
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2" role="radiogroup" aria-label="Account role">
              {ROLE_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = role === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setRole(opt.id)}
                    className={`min-h-[48px] p-2.5 rounded-sm border text-left flex items-center gap-2 transition-colors ${
                      active
                        ? "bg-primary text-primary-foreground border-primary font-semibold"
                        : "bg-surface-elevated border-border text-foreground hover:border-border-strong"
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="min-w-0">
                      <span className="text-xs block truncate">{opt.label}</span>
                      <span
                        className={`text-[11px] block truncate ${
                          active ? "opacity-85" : "text-muted-foreground"
                        }`}
                      >
                        {opt.hint}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <form onSubmit={handleFinalSubmit} noValidate className="space-y-4">
            {/* Full Legal Name */}
            <div className="space-y-1">
              <label htmlFor="reg-name" className="text-xs font-semibold text-foreground block">
                Full Legal Name <span className="text-destructive">*</span>
              </label>
              <input
                id="reg-name"
                type="text"
                required
                value={fullName}
                onChange={(e) => {
                  setFullName(e.target.value);
                  if (fieldErrors.fullName) {
                    updateFieldError("fullName", validateRegistrationFullName(e.target.value));
                  }
                }}
                onBlur={() => updateFieldError("fullName", validateRegistrationFullName(fullName))}
                placeholder="e.g. Ramesh Sharma"
                aria-invalid={Boolean(fieldErrors.fullName)}
                className={`w-full h-11 px-3 text-sm bg-background border rounded-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring transition-colors ${
                  fieldErrors.fullName ? "border-destructive" : "border-border-strong"
                }`}
              />
              {fieldErrors.fullName && (
                <p role="alert" className="text-xs text-destructive font-medium">
                  {fieldErrors.fullName}
                </p>
              )}
            </div>

            {/* Mandatory Mobile Number with Country Code & Verification Workflow */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <label htmlFor="reg-phone" className="text-xs font-semibold text-foreground block">
                  Mobile number <span className="text-destructive">*</span>
                </label>
                {phoneState === "verified" && (
                  <span
                    className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-xs border ${
                      verificationStatus === "sms_verified"
                        ? "text-status-success bg-status-success-bg border-status-success/30"
                        : "text-status-warning bg-status-warning-bg border-status-warning/30"
                    }`}
                  >
                    {verificationStatus === "sms_verified" ? (
                      <Check className="w-3 h-3" />
                    ) : (
                      <FlaskConical className="w-3 h-3" />
                    )}
                    <span>
                      {verificationStatus === "sms_verified"
                        ? "Phone verified"
                        : "Phone verified — Sandbox mode"}
                    </span>
                  </span>
                )}
              </div>

              {/* Phone Input Row: Country Code + Phone Number */}
              <div className="flex gap-2">
                <select
                  aria-label="Country calling code"
                  disabled={phoneState === "verified"}
                  value={countryCode}
                  onChange={(e) => {
                    setCountryCode(e.target.value);
                    if (phoneState !== "idle") handleChangePhone();
                  }}
                  className="w-28 sm:w-36 h-11 px-2.5 text-xs font-mono bg-background border border-border-strong rounded-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring shrink-0 disabled:opacity-75"
                >
                  {COUNTRY_CODES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.label}
                    </option>
                  ))}
                </select>

                <div className="relative flex-1">
                  <input
                    id="reg-phone"
                    type="tel"
                    inputMode="tel"
                    required
                    disabled={phoneState === "verified"}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder={countryCode === "+91" ? "9876543210" : "Mobile number"}
                    maxLength={16}
                    aria-invalid={Boolean(phoneError || fieldErrors.phone)}
                    className={`w-full h-11 px-3 text-sm font-mono bg-background border rounded-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring transition-colors disabled:opacity-75 ${
                      phoneError || fieldErrors.phone ? "border-destructive" : "border-border-strong"
                    }`}
                  />
                  {phoneState === "verified" && (
                    <Lock className="w-3.5 h-3.5 text-brand-ink absolute right-3 top-3.5 pointer-events-none" />
                  )}
                </div>
              </div>

              {phoneError && (
                <p role="alert" className="text-xs text-destructive font-medium">
                  {phoneError}
                </p>
              )}
              {fieldErrors.phone && !phoneError && (
                <p role="alert" className="text-xs text-destructive font-medium">
                  {fieldErrors.phone}
                </p>
              )}

              {/* Primary Action Button: Immediately below the phone field */}
              {phoneState === "idle" && (
                <Button
                  type="button"
                  onClick={handleSendOtp}
                  className="w-full h-11 text-xs font-semibold flex items-center justify-center gap-2"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>Verify phone number</span>
                </Button>
              )}

              {phoneState === "sending_otp" && (
                <Button
                  type="button"
                  disabled
                  className="w-full h-11 text-xs font-semibold flex items-center justify-center gap-2"
                >
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Sending verification code...</span>
                </Button>
              )}

              {/* Verified Status Banner */}
              {phoneState === "verified" && (
                <div
                  className={`p-3 rounded-sm border flex items-center justify-between text-xs animate-in fade-in ${
                    verificationStatus === "sms_verified"
                      ? "bg-status-success-bg border-status-success/30 text-status-success"
                      : "bg-status-warning-bg border-status-warning/30 text-status-warning"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {verificationStatus === "sms_verified" ? (
                      <Check className="w-4 h-4 shrink-0" />
                    ) : (
                      <FlaskConical className="w-4 h-4 shrink-0" />
                    )}
                    <div>
                      <p className="font-semibold">
                        {verificationStatus === "sms_verified"
                          ? "Phone verified"
                          : "Phone verified — Sandbox mode"}
                      </p>
                      <p className="text-xs opacity-90 font-mono">
                        Mobile: {maskDisplayPhone(normalizedPhone || phone)}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleChangePhone}
                    className="text-xs font-semibold underline min-h-[44px] px-2"
                  >
                    Change
                  </button>
                </div>
              )}

              {/* IN-PLACE OTP VERIFICATION SECTION */}
              {(phoneState === "otp_sent" || phoneState === "verifying_otp") && (
                <div className="mt-3 p-4 bg-surface-elevated border border-border-strong rounded-sm space-y-3.5 animate-in fade-in">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {isSandbox ? (
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xs bg-status-warning-bg text-status-warning border border-status-warning/30 text-xs font-semibold">
                        <FlaskConical className="w-3.5 h-3.5 shrink-0" />
                        <span>Sandbox testing mode</span>
                      </div>
                    ) : (
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xs bg-status-success-bg text-status-success border border-status-success/30 text-xs font-semibold">
                        <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                        <span>SMS verification</span>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={handleChangePhone}
                      className="text-xs text-brand-ink font-semibold hover:underline min-h-[36px]"
                    >
                      Change phone number
                    </button>
                  </div>

                  <div>
                    <h3 className="text-xs font-bold text-brand-ink">Enter your verification code</h3>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {isSandbox ? (
                        <>
                          Enter the 6-digit sandbox test code for{" "}
                          <span className="font-mono font-semibold text-foreground">
                            {maskDisplayPhone(normalizedPhone)}
                          </span>
                          .
                        </>
                      ) : (
                        <>
                          We sent a 6-digit SMS code to{" "}
                          <span className="font-mono font-semibold text-foreground">
                            {maskDisplayPhone(normalizedPhone)}
                          </span>
                          .
                        </>
                      )}
                    </p>
                  </div>

                  {/* Sandbox OTP Callout (shown only when server returns sandboxCode) */}
                  {isSandbox && sandboxCode && (
                    <div className="p-3 bg-status-warning-bg border border-status-warning/30 rounded-sm flex flex-wrap items-center justify-between text-xs gap-2">
                      <div className="flex items-center gap-2 whitespace-nowrap text-status-warning">
                        <span className="font-semibold">Demo test code:</span>
                        <span className="font-mono text-base tracking-wider font-bold bg-card px-2.5 py-0.5 border border-status-warning/40 rounded-xs text-foreground">
                          {sandboxCode}
                        </span>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        onClick={handleCopyOtp}
                        className="min-h-[40px] px-3 text-xs font-semibold flex items-center gap-1.5 shrink-0"
                      >
                        {copiedOtp ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>Filled!</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Use {sandboxCode}</span>
                          </>
                        )}
                      </Button>
                    </div>
                  )}

                  {/* 6-Digit OTP Entry */}
                  <div className="space-y-1.5">
                    <label htmlFor="signup-otp" className="text-xs font-semibold text-brand-ink block">
                      6-digit verification code
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="signup-otp"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        autoFocus
                        value={otp}
                        onPaste={(e) => {
                          const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
                          if (pasted) {
                            e.preventDefault();
                            setOtp(pasted);
                          }
                        }}
                        onChange={(e) => setOtp(e.target.value)}
                        placeholder="000000"
                        className="flex-1 h-11 px-3 text-center text-base tracking-[0.35em] font-mono bg-background border border-border-strong rounded-sm text-foreground placeholder:text-muted-foreground placeholder:tracking-normal focus:outline-none focus:ring-2 focus:ring-ring transition-colors"
                      />
                      <Button
                        type="button"
                        disabled={otp.length !== 6 || phoneState === "verifying_otp"}
                        onClick={() => handleVerifyOtp()}
                        className="h-11 px-4 text-xs font-semibold shrink-0 flex items-center gap-1.5"
                      >
                        {phoneState === "verifying_otp" ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Verifying...</span>
                          </>
                        ) : (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>Verify OTP</span>
                          </>
                        )}
                      </Button>
                    </div>
                  </div>

                  {otpError && (
                    <p role="alert" className="text-xs text-destructive font-medium">
                      {otpError}
                    </p>
                  )}

                  {/* Resend Cooldown & Helper Row */}
                  <div className="flex items-center justify-between text-xs pt-1.5 border-t border-divider">
                    <span className="text-muted-foreground">Didn&apos;t receive the code?</span>
                    <button
                      type="button"
                      disabled={resendCooldown > 0 || phoneState === "verifying_otp"}
                      onClick={handleSendOtp}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-brand-ink disabled:text-muted-foreground hover:underline min-h-[36px]"
                    >
                      <RefreshCw className="w-3 h-3" />
                      {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : "Resend OTP"}
                    </button>
                  </div>
                </div>
              )}

              <p className="text-xs text-muted-foreground leading-relaxed">
                OTP confirms access to your mobile number (one account per phone). It does not replace government ID or trade certification.
              </p>
            </div>

            {/* Email Address (Optional) */}
            <div className="space-y-1">
              <label htmlFor="reg-email" className="text-xs font-semibold text-foreground block">
                Email address (optional)
              </label>
              <input
                id="reg-email"
                type="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (fieldErrors.email) {
                    updateFieldError("email", validateOptionalEmailAddress(e.target.value));
                  }
                }}
                onBlur={() => updateFieldError("email", validateOptionalEmailAddress(email))}
                placeholder="Enter your email address"
                aria-invalid={Boolean(fieldErrors.email)}
                className={`w-full h-11 px-3 text-sm bg-background border rounded-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring transition-colors ${
                  fieldErrors.email ? "border-destructive" : "border-border-strong"
                }`}
              />
              {fieldErrors.email && (
                <p role="alert" className="text-xs text-destructive font-medium">
                  {fieldErrors.email}
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                Optional. Add an email for account recovery and important updates, or skip this step.
              </p>
            </div>

            {/* Password */}
            <div className="space-y-1">
              <label htmlFor="reg-password" className="text-xs font-semibold text-foreground block">
                Password <span className="text-destructive">*</span>
              </label>
              <div className="relative">
                <input
                  id="reg-password"
                  type={showPassword ? "text" : "password"}
                  required
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (fieldErrors.password) {
                      updateFieldError("password", validateRegistrationPassword(e.target.value));
                    }
                  }}
                  onBlur={() => updateFieldError("password", validateRegistrationPassword(password))}
                  placeholder="Minimum 8 characters"
                  aria-invalid={Boolean(fieldErrors.password)}
                  className={`w-full h-11 px-3 pr-11 text-sm bg-background border rounded-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring transition-colors ${
                    fieldErrors.password ? "border-destructive" : "border-border-strong"
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-0 top-0 h-11 w-11 flex items-center justify-center text-muted-foreground hover:text-brand-ink"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {fieldErrors.password && (
                <p role="alert" className="text-xs text-destructive font-medium">
                  {fieldErrors.password}
                </p>
              )}
            </div>

            {/* Confirm Password */}
            <div className="space-y-1">
              <label htmlFor="reg-confirm" className="text-xs font-semibold text-foreground block">
                Confirm Password <span className="text-destructive">*</span>
              </label>
              <input
                id="reg-confirm"
                type={showPassword ? "text" : "password"}
                required
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  if (fieldErrors.confirmPassword) {
                    updateFieldError(
                      "confirmPassword",
                      validateRegistrationConfirmPassword(password, e.target.value)
                    );
                  }
                }}
                onBlur={() =>
                  updateFieldError(
                    "confirmPassword",
                    validateRegistrationConfirmPassword(password, confirmPassword)
                  )
                }
                placeholder="Re-enter password"
                aria-invalid={Boolean(fieldErrors.confirmPassword)}
                className={`w-full h-11 px-3 text-sm bg-background border rounded-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring transition-colors ${
                  fieldErrors.confirmPassword ? "border-destructive" : "border-border-strong"
                }`}
              />
              {fieldErrors.confirmPassword && (
                <p role="alert" className="text-xs text-destructive font-medium">
                  {fieldErrors.confirmPassword}
                </p>
              )}
            </div>

            {/* Consent Checkbox */}
            <div className="pt-1">
              <label className="flex items-start gap-2.5 cursor-pointer select-none min-h-[44px]">
                <input
                  type="checkbox"
                  required
                  checked={termsAccepted}
                  onChange={(e) => {
                    setTermsAccepted(e.target.checked);
                    if (e.target.checked) updateFieldError("termsAccepted", null);
                  }}
                  className="mt-1 w-4 h-4 rounded-xs border-border-strong cursor-pointer"
                />
                <span className="text-xs text-muted-foreground leading-relaxed">
                  I agree to the{" "}
                  <Link
                    href="/terms"
                    target="_blank"
                    className="font-semibold text-brand-ink underline"
                  >
                    Terms of Service
                  </Link>{" "}
                  and{" "}
                  <Link
                    href="/privacy"
                    target="_blank"
                    className="font-semibold text-brand-ink underline"
                  >
                    Privacy Policy
                  </Link>
                  .
                </span>
              </label>
              {fieldErrors.termsAccepted && (
                <p role="alert" className="text-xs text-destructive font-medium mt-1">
                  {fieldErrors.termsAccepted}
                </p>
              )}
            </div>

            {/* Account Creation Button: Unlocked strictly when phoneState === "verified" */}
            <div className="pt-2 space-y-1.5">
              <Button
                type="submit"
                disabled={isRegistering || phoneState !== "verified"}
                className="w-full h-11 text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isRegistering ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Creating Your Account...</span>
                  </>
                ) : (
                  <>
                    <span>Create Account</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </Button>
              {phoneState !== "verified" && (
                <p className="text-xs text-center text-muted-foreground">
                  Verify your mobile number above to unlock account creation.
                </p>
              )}
            </div>
          </form>

          {/* Sign In Link */}
          <div className="pt-3 text-center border-t border-divider">
            <p className="text-xs text-muted-foreground">
              Already have an account?{" "}
              <Link href="/login" prefetch={false} className="font-semibold text-brand-ink underline">
                Sign In
              </Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
