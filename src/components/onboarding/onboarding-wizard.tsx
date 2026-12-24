"use client";

import * as React from "react";
import {
  SupportedLanguageCode,
  OnboardingExtractedProfile,
  ApprovedProfileSubmission,
} from "@/schemas/onboarding.schema";
import { ONBOARDING_I18N } from "@/lib/i18n/onboarding";
import { LanguageSelector } from "@/components/onboarding/language-selector";
import { AudioRecorder } from "@/components/onboarding/audio-recorder";
import { ExtractionEditor } from "@/components/onboarding/extraction-editor";
import { Guided12StepWizard } from "@/components/onboarding/guided-12-step-wizard";
import {
  SovereignSuccessCard,
  SovereignCardData,
} from "@/components/onboarding/sovereign-success-card";
import Link from "next/link";
import { cn } from "@/lib/utils";
import {
  ShieldCheck,
  ChevronLeft,
  RotateCcw,
  Mic,
  AlertCircle,
  RefreshCw,
  Check,
  Smartphone,
  Lock,
  ArrowRight,
  X,
  Clock,
  Copy,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  UserCheck,
  FlaskConical,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth/use-auth";
import { normalizePhoneNumber } from "@/lib/utilities/phone";

const COUNTRY_CODES = [
  { code: "+91", label: "India (+91)" },
  { code: "+977", label: "Nepal (+977)" },
  { code: "+880", label: "Bangladesh (+880)" },
  { code: "+971", label: "UAE (+971)" },
  { code: "+65", label: "Singapore (+65)" },
  { code: "+44", label: "UK (+44)" },
  { code: "+1", label: "US/Canada (+1)" },
];

type Step = 1 | 2 | 3 | 4;

const STORAGE_DRAFT_KEY = "kaamsetu_onboarding_draft";
const STORAGE_PENDING_SUBMISSION_KEY = "kaamsetu_onboarding_pending_submission";

export function OnboardingWizard() {
  const { user, isAuthenticated, refreshSession } = useAuth();

  const [currentStep, setCurrentStep] = React.useState<Step>(1);
  const [workflowStyle, setWorkflowStyle] = React.useState<"guided_12_step" | "voice_attestation">("guided_12_step");
  const [language, setLanguage] = React.useState<SupportedLanguageCode>("hi");
  const [inputMode, setInputMode] = React.useState<"voice" | "text">("voice");
  const [transcript, setTranscript] = React.useState<string>("");

  // Extracted data state
  const [extractedProfile, setExtractedProfile] =
    React.useState<OnboardingExtractedProfile | null>(null);

  // Minted Sovereign Card data state
  const [sovereignCard, setSovereignCard] =
    React.useState<SovereignCardData | null>(null);

  // Loading & Error states
  const [isAnalyzing, setIsAnalyzing] = React.useState(false);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [analysisError, setAnalysisError] = React.useState<string | null>(null);
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [draftRestored, setDraftRestored] = React.useState(false);

  // Direct Account Creation Modal for unauthenticated artisans
  const [showDirectAuthModal, setShowDirectAuthModal] = React.useState(false);
  const [authModalMode, setAuthModalMode] = React.useState<"register" | "login">("register");
  const [pendingSubmission, setPendingSubmission] = React.useState<ApprovedProfileSubmission | null>(null);

  // Direct Auth Form State
  const [authFullName, setAuthFullName] = React.useState("");
  const [authCountryCode, setAuthCountryCode] = React.useState("+91");
  const [authPhone, setAuthPhone] = React.useState("");
  const [authNormalizedPhone, setAuthNormalizedPhone] = React.useState("");
  const [authEmail, setAuthEmail] = React.useState("");
  const [authLoginIdentifier, setAuthLoginIdentifier] = React.useState("");
  const [authPassword, setAuthPassword] = React.useState("");
  const [authConfirmPassword, setAuthConfirmPassword] = React.useState("");
  const [authShowPassword, setAuthShowPassword] = React.useState(false);
  const [authTermsAccepted, setAuthTermsAccepted] = React.useState(false);
  const [authLoading, setAuthLoading] = React.useState(false);
  const [authError, setAuthError] = React.useState<string | null>(null);

  // Phone Verification Workflow State inside modal
  // "idle" | "sending_otp" | "otp_sent" | "verifying_otp" | "verified"
  const [authPhoneState, setAuthPhoneState] = React.useState<"idle" | "sending_otp" | "otp_sent" | "verifying_otp" | "verified">("idle");
  const [authVerificationProof, setAuthVerificationProof] = React.useState<string | null>(null);
  const [authIsSandbox, setAuthIsSandbox] = React.useState(false);
  const [authSandboxCode, setAuthSandboxCode] = React.useState<string | null>(null);
  const [authOtp, setAuthOtp] = React.useState("");
  const [authPhoneError, setAuthPhoneError] = React.useState<string | null>(null);
  const [authServiceError, setAuthServiceError] = React.useState<string | null>(null);
  const [authOtpError, setAuthOtpError] = React.useState<string | null>(null);
  const [authResendCooldown, setAuthResendCooldown] = React.useState(0);
  const [authCopiedOtp, setAuthCopiedOtp] = React.useState(false);

  // Countdown timer for OTP resend cooldown
  React.useEffect(() => {
    if (authResendCooldown <= 0) return;
    const timer = setInterval(() => {
      setAuthResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [authResendCooldown]);

  // Support direct test navigation to auth modal via URL query param
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const urlParams = new URLSearchParams(window.location.search);
      if (urlParams.get("auth") === "register" || urlParams.get("openAuth") === "true") {
        setShowDirectAuthModal(true);
        setAuthModalMode("register");
      } else if (urlParams.get("auth") === "login") {
        setShowDirectAuthModal(true);
        setAuthModalMode("login");
      }
    } catch {
      // Ignore
    }
  }, []);

  const i18n = ONBOARDING_I18N[language] || ONBOARDING_I18N.en;

  // 1. Restore draft from localStorage on mount
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const saved = localStorage.getItem(STORAGE_DRAFT_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.currentStep && parsed.currentStep <= 3) {
          setCurrentStep(parsed.currentStep);
          if (parsed.language) setLanguage(parsed.language);
          if (parsed.inputMode) setInputMode(parsed.inputMode);
          if (parsed.transcript) setTranscript(parsed.transcript);
          if (parsed.extractedProfile) setExtractedProfile(parsed.extractedProfile);
          setDraftRestored(true);
        }
      }
      const savedPending = localStorage.getItem(STORAGE_PENDING_SUBMISSION_KEY);
      if (savedPending) {
        const parsedPending = JSON.parse(savedPending) as ApprovedProfileSubmission;
        if (parsedPending && parsedPending.fullName && parsedPending.occupation) {
          setPendingSubmission(parsedPending);
          setAuthFullName(parsedPending.fullName);
          setDraftRestored(true);
        }
      }
    } catch {
      // Ignore corrupted localStorage
    }
  }, []);

  // 2. Persist draft state continuously
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    if (currentStep < 4) {
      try {
        localStorage.setItem(
          STORAGE_DRAFT_KEY,
          JSON.stringify({
            currentStep,
            language,
            inputMode,
            transcript,
            extractedProfile,
            savedAt: new Date().toISOString(),
          })
        );
      } catch {
        // Ignore quota limits
      }
    }
  }, [currentStep, language, inputMode, transcript, extractedProfile]);

  // Step 1: Language & Mode Selection
  const handleSelectLanguage = (lang: SupportedLanguageCode) => {
    setLanguage(lang);
  };

  const handleSelectMode = (mode: "voice" | "text") => {
    setInputMode(mode);
    setCurrentStep(2);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // Step 2: Analysis of Audio or Text Input
  const handleAnalyze = async (audioBlob?: Blob, textInput?: string) => {
    setIsAnalyzing(true);
    setAnalysisError(null);

    try {
      let response: Response;

      if (audioBlob) {
        const formData = new FormData();
        formData.append("audio", audioBlob, "recording.webm");
        formData.append("language", language);

        response = await fetch("/api/ai/extract-skill", {
          method: "POST",
          body: formData,
        });
      } else if (textInput) {
        response = await fetch("/api/ai/extract-skill", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: textInput, language }),
        });
      } else {
        throw new Error("No input provided for analysis.");
      }

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error?.message ||
            result.message ||
            "Unable to analyze testimony. Please try again."
        );
      }

      setExtractedProfile(result.data);
      setCurrentStep(3);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err: unknown) {
      console.error("AI extraction error:", err);
      const message =
        err instanceof Error ? err.message : "Error analyzing testimony.";
      setAnalysisError(message);
    } finally {
      setIsAnalyzing(false);
    }
  };

  // Execute authenticated profile save to POST /api/worker/onboarding/save
  const executeSave = async (approved: ApprovedProfileSubmission) => {
    setIsSubmitting(true);
    setSubmitError(null);

    try {
      const response = await fetch("/api/worker/onboarding/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(approved),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        if (response.status === 401 || result.error?.code === "UNAUTHENTICATED") {
          setPendingSubmission(approved);
          setAuthFullName(approved.fullName || "");
          setShowDirectAuthModal(true);
          return;
        }
        throw new Error(
          result.error?.message ||
            result.message ||
            result.error ||
            "Unable to save verified profile. Please retry."
        );
      }

      setSovereignCard(result.data);
      setCurrentStep(4);
      localStorage.removeItem(STORAGE_DRAFT_KEY);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err: unknown) {
      console.error("Profile submission error:", err);
      const message =
        err instanceof Error ? err.message : "Error saving profile.";
      setSubmitError(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Step 3: Check auth before save, persisting draft before opening registration modal if unauthenticated
  const handleApprove = async (approved: ApprovedProfileSubmission) => {
    try {
      localStorage.setItem(STORAGE_PENDING_SUBMISSION_KEY, JSON.stringify(approved));
    } catch {
      // Non-fatal storage error
    }
    if (!isAuthenticated) {
      setPendingSubmission(approved);
      setAuthFullName(approved.fullName || "");
      setShowDirectAuthModal(true);
      return;
    }

    await executeSave(approved);
    try {
      localStorage.removeItem(STORAGE_PENDING_SUBMISSION_KEY);
      setPendingSubmission(null);
    } catch {}
  };

  // Copy testing OTP to clipboard and pre-fill input (sandbox mode only)
  const handleCopyAuthOtp = () => {
    if (!authIsSandbox || !authSandboxCode) return;
    if (navigator?.clipboard) {
      navigator.clipboard.writeText(authSandboxCode).catch(() => {});
    }
    setAuthOtp(authSandboxCode);
    setAuthCopiedOtp(true);
    setTimeout(() => setAuthCopiedOtp(false), 2500);
  };

  // User clicks "Verify Phone Number" inside the modal
  const handleSendAuthOtp = async () => {
    if (authPhoneState === "sending_otp" || authPhoneState === "verifying_otp") return;
    setAuthError(null);
    setAuthPhoneError(null);
    setAuthServiceError(null);
    setAuthOtpError(null);

    const rawPhoneInput = authPhone.trim().startsWith("+") ? authPhone.trim() : `${authCountryCode}${authPhone.trim()}`;
    const phoneCheck = normalizePhoneNumber(rawPhoneInput, authCountryCode);

    if (!authPhone.trim() || !phoneCheck.valid) {
      setAuthPhoneError(phoneCheck.error || "Please enter a valid mobile number.");
      return;
    }

    setAuthPhoneState("sending_otp");
    try {
      const res = await fetch("/api/auth/otp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: phoneCheck.e164,
          role: "worker",
          fullName: authFullName.trim() || "Prospective Artisan",
          intent: "registration",
          termsAccepted: true,
          privacyAccepted: true,
        }),
      });

      const data = await res.json();

      // If an active challenge exists, seamlessly transition to OTP entry so user can enter the code
      if (data.hasActiveChallenge || data.code === "ACTIVE_CHALLENGE_EXISTS") {
        setAuthNormalizedPhone(phoneCheck.e164);
        const serverSandbox = data.isSandbox === true;
        setAuthIsSandbox(serverSandbox);
        setAuthSandboxCode(serverSandbox && data.sandboxCode ? data.sandboxCode : null);
        if (data.retryAfterSeconds && data.retryAfterSeconds > 0) {
          setAuthResendCooldown(data.retryAfterSeconds);
        }
        setAuthPhoneState("otp_sent");
        setAuthOtp("");
        return;
      }

      if (!res.ok || !data.success) {
        if (data.retryAfterSeconds && data.retryAfterSeconds > 0) {
          setAuthResendCooldown(data.retryAfterSeconds);
        }
        const isInfra =
          res.status >= 500 ||
          Boolean(data.isInfrastructureError) ||
          data.code === "SMS_GATEWAY_UNAVAILABLE" ||
          data.code === "DATABASE_UNAVAILABLE" ||
          data.code === "AUTH_CONFIGURATION_ERROR";
        if (isInfra) {
          setAuthPhoneState("idle");
          setAuthServiceError(
            data.message ||
              "Verification service is temporarily unavailable. Your profile draft is safely saved on this device."
          );
          return;
        }
        throw new Error(data.message || "Failed to send verification code. Please check your number.");
      }

      setAuthNormalizedPhone(phoneCheck.e164);
      const serverSandbox = data.isSandbox === true;
      setAuthIsSandbox(serverSandbox);
      setAuthSandboxCode(serverSandbox && data.sandboxCode ? data.sandboxCode : null);
      setAuthResendCooldown(data.retryAfterSeconds || 45);
      setAuthPhoneState("otp_sent");
      setAuthOtp("");
    } catch (err: unknown) {
      setAuthPhoneState("idle");
      const msg = err instanceof Error ? err.message : "Failed to initiate phone verification.";
      if (msg.toLowerCase().includes("fetch") || msg.toLowerCase().includes("network")) {
        setAuthServiceError("Network connection interrupted. Your profile draft is saved — please retry.");
      } else {
        setAuthPhoneError(msg);
      }
    }
  };

  // User submits OTP code inside the modal
  const handleConfirmAuthOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setAuthError(null);
    setAuthOtpError(null);

    const cleanOtp = authOtp.replace(/\D/g, "");
    if (cleanOtp.length !== 6) {
      setAuthOtpError("Please enter the 6-digit verification code.");
      return;
    }

    setAuthPhoneState("verifying_otp");
    try {
      const res = await fetch("/api/auth/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: authNormalizedPhone,
          otp: cleanOtp,
          role: "worker",
          fullName: authFullName.trim() || "Prospective Artisan",
          intent: "registration",
          deferAccountCreation: true,
          termsAccepted: true,
          privacyAccepted: true,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success || !data.verificationProof) {
        throw new Error(data.message || "Invalid verification code. Please check and try again.");
      }

      setAuthVerificationProof(data.verificationProof);
      setAuthPhoneState("verified");
    } catch (err: unknown) {
      setAuthPhoneState("otp_sent");
      setAuthOtpError(err instanceof Error ? err.message : "Verification failed. Please check the code.");
    }
  };

  // Change phone number action inside the modal
  const handleChangeAuthPhone = () => {
    setAuthPhoneState("idle");
    setAuthVerificationProof(null);
    setAuthOtp("");
    setAuthOtpError(null);
    setAuthPhoneError(null);
  };

  // Direct Auth Modal Submit (Register with Phone Verification or Sign In)
  const handleDirectAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);

    if (authModalMode === "register") {
      if (!authFullName.trim() || authFullName.trim().length < 2) {
        setAuthError("Full legal name must be at least 2 characters.");
        return;
      }
      if (authPhoneState !== "verified" || !authVerificationProof) {
        setAuthError("Please verify your mobile number before creating your account.");
        return;
      }
      const cleanOptionalEmail = authEmail.trim().toLowerCase();
      if (cleanOptionalEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanOptionalEmail)) {
        setAuthError("Please enter a valid email address, or leave this blank.");
        return;
      }
      if (!authPassword || authPassword.length < 8) {
        setAuthError("Password must be at least 8 characters long.");
        return;
      }
      if (authPassword !== authConfirmPassword) {
        setAuthError("Passwords do not match.");
        return;
      }
      if (!authTermsAccepted) {
        setAuthError("Please accept the Terms of Service and Privacy Policy to continue.");
        return;
      }

      setAuthLoading(true);
      try {
        const response = await fetch("/api/auth/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fullName: authFullName.trim(),
            phone: authNormalizedPhone,
            email: cleanOptionalEmail || undefined,
            password: authPassword,
            confirmPassword: authConfirmPassword,
            role: "worker",
            verificationProof: authVerificationProof,
            termsAccepted: true,
            privacyAccepted: true,
          }),
        });

        const result = await response.json();
        if (!response.ok || !result.success) {
          throw new Error(result.message || "Failed to create account.");
        }

        await refreshSession();
        setShowDirectAuthModal(false);

        // Immediately execute profile save now that user is authenticated
        if (pendingSubmission) {
          await executeSave(pendingSubmission);
          try {
            localStorage.removeItem(STORAGE_PENDING_SUBMISSION_KEY);
          } catch {}
          setPendingSubmission(null);
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Registration failed.";
        setAuthError(msg);
      } finally {
        setAuthLoading(false);
      }
    } else {
      // Login mode
      const identifier = authLoginIdentifier.trim() || authPhone.trim() || authEmail.trim();
      if (!identifier) {
        setAuthError("Please enter your mobile number or email.");
        return;
      }
      if (!authPassword) {
        setAuthError("Please enter your password.");
        return;
      }

      setAuthLoading(true);
      try {
        const response = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            identifier,
            password: authPassword,
          }),
        });

        const result = await response.json();
        if (!response.ok || !result.success) {
          throw new Error(result.message || "Invalid credentials.");
        }

        await refreshSession();
        setShowDirectAuthModal(false);

        // Immediately execute profile save
        if (pendingSubmission) {
          await executeSave(pendingSubmission);
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Sign in failed.";
        setAuthError(msg);
      } finally {
        setAuthLoading(false);
      }
    }
  };

  const handleReset = () => {
    setCurrentStep(1);
    setTranscript("");
    setExtractedProfile(null);
    setSovereignCard(null);
    setAnalysisError(null);
    setSubmitError(null);
    setDraftRestored(false);
    setPendingSubmission(null);
    localStorage.removeItem(STORAGE_DRAFT_KEY);
    localStorage.removeItem(STORAGE_PENDING_SUBMISSION_KEY);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // Step metadata
  const stepTitles: Record<Step, { en: string; hi: string }> = {
    1: { en: "Language & Mode", hi: "भाषा और माध्यम" },
    2: { en: "Describe Craft", hi: "काम का विवरण" },
    3: { en: "Review & Skills", hi: "हुनर और समीक्षा" },
    4: { en: "Sovereign Credential", hi: "सॉवरेन पहचान पत्र" },
  };

  return (
    <div className="w-full max-w-4xl mx-auto px-4 py-8 sm:py-12 space-y-6">
      {/* Early Account Continuity Bar (prevents surprise at final step & recovers saved submission) */}
      {currentStep < 4 && !isAuthenticated && (
        <div className="p-3.5 rounded-md bg-card border border-forest/15 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-charcoal">
            <ShieldCheck className="w-4 h-4 text-forest shrink-0 mt-0.5" />
            <div>
              {pendingSubmission ? (
                <p className="font-semibold text-forest">
                  Your skill profile draft for {pendingSubmission.fullName} is safely saved on this device.
                </p>
              ) : (
                <p>
                  <strong className="text-forest">Progress saves automatically.</strong> Sign in now if you already have an account, or create one when you finish.
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {pendingSubmission ? (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setAuthModalMode("register");
                  setShowDirectAuthModal(true);
                }}
                className="min-h-[44px] px-4 bg-forest hover:bg-forest-600 text-ivory text-xs font-semibold rounded-sm"
              >
                Finish &amp; Publish Profile
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setAuthModalMode("login");
                  setShowDirectAuthModal(true);
                }}
                className="min-h-[44px] px-4 border-forest/25 text-forest text-xs font-semibold rounded-sm"
              >
                Already have an account? Sign In
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Draft Restored Banner */}
      {draftRestored && currentStep > 1 && (
        <div className="p-3 rounded-md bg-forest/5 border border-forest/15 text-xs text-forest flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <RotateCcw className="w-4 h-4 text-forest shrink-0" />
            <span>Resumed your saved onboarding session. Previous steps are preserved.</span>
          </div>
          <button
            type="button"
            onClick={handleReset}
            className="text-[11px] font-semibold text-terracotta underline shrink-0 hover:opacity-80"
          >
            Start Fresh
          </button>
        </div>
      )}

      {/* Mode Switcher: Guided 12-Step Form vs Voice Attestation */}
      {currentStep < 4 && (
        <div className="flex items-center justify-center gap-2 border-b border-forest/10 pb-4">
          <button
            type="button"
            onClick={() => setWorkflowStyle("guided_12_step")}
            className={cn(
              "px-4 py-2 rounded-sm text-xs font-bold transition-all",
              workflowStyle === "guided_12_step"
                ? "bg-forest text-ivory shadow-xs"
                : "bg-card text-charcoal border border-forest/15 hover:bg-forest/5"
            )}
          >
            Guided 12-Step Form
          </button>
          <button
            type="button"
            onClick={() => setWorkflowStyle("voice_attestation")}
            className={cn(
              "px-4 py-2 rounded-sm text-xs font-bold transition-all flex items-center gap-1.5",
              workflowStyle === "voice_attestation"
                ? "bg-forest text-ivory shadow-xs"
                : "bg-card text-charcoal border border-forest/15 hover:bg-forest/5"
            )}
          >
            <Mic className="w-3.5 h-3.5 text-sand" />
            Voice Attestation
          </button>
        </div>
      )}

      {currentStep < 4 && workflowStyle === "guided_12_step" ? (
        <Guided12StepWizard
          initialLanguage={language}
          onComplete={handleApprove}
          isSubmitting={isSubmitting}
        />
      ) : (
        <>
          {/* Step Indicator Bar */}
          <div className="relative">
            <div className="flex items-center justify-between max-w-2xl mx-auto mb-2">
              {([1, 2, 3, 4] as Step[]).map((stepNumber) => {
                const isCompleted = currentStep > stepNumber;
                const isCurrent = currentStep === stepNumber;
                return (
                  <div key={stepNumber} className="flex flex-col items-center">
                    <button
                      type="button"
                      disabled={stepNumber > currentStep || isAnalyzing || isSubmitting}
                      onClick={() => {
                        if (stepNumber < currentStep) {
                          setCurrentStep(stepNumber);
                          window.scrollTo({ top: 0, behavior: "smooth" });
                        }
                      }}
                      className={`w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center font-bold text-xs transition-all ${
                        isCompleted
                          ? "bg-forest text-ivory ring-2 ring-forest"
                          : isCurrent
                          ? "bg-sand text-forest ring-2 ring-forest shadow-sm"
                          : "bg-surface-elevated text-charcoal-muted border border-forest/20"
                      }`}
                      aria-label={`Step ${stepNumber}: ${stepTitles[stepNumber].en}`}
                    >
                      {isCompleted ? <Check className="w-4 h-4 text-ivory" /> : stepNumber}
                    </button>
                    <span
                      className={`mt-1.5 text-[11px] font-medium hidden sm:block ${
                        isCurrent ? "text-forest font-bold" : "text-charcoal-muted"
                      }`}
                    >
                      {stepTitles[stepNumber][language === "hi" ? "hi" : "en"]}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Progress Bar Line */}
            <div className="max-w-xl mx-auto h-0.5 bg-forest/15 relative -top-7 sm:-top-9 -z-10">
              <div
                className="h-full bg-forest transition-all duration-300"
                style={{ width: `${((currentStep - 1) / 3) * 100}%` }}
              />
            </div>
          </div>

          {/* Analysis or Submission Error Alert */}
          {(analysisError || submitError) && (
            <div className="p-4 rounded-md bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-3">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-600 mt-0.5" />
              <div className="space-y-1">
                <span className="font-semibold">Unable to proceed:</span>
                <p className="text-red-700">{analysisError || submitError}</p>
              </div>
            </div>
          )}

      {/* STEP 1: Language & Input Mode Selection */}
      {currentStep === 1 && (
        <div className="space-y-6 animate-in fade-in duration-300">
          <div className="text-center space-y-2 max-w-xl mx-auto">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xs bg-forest/5 border border-forest/15 text-forest text-xs font-mono">
              <ShieldCheck className="w-3.5 h-3.5 text-forest" />
              <span>STEP 1 OF 4: VERNACULAR ONBOARDING</span>
            </div>
            <h1 className="font-serif text-2xl sm:text-3xl font-bold text-forest tracking-tight">
              {i18n.step1Title}
            </h1>
            <p className="text-forest/75 text-xs sm:text-sm leading-relaxed">
              {i18n.step1Subtitle}
            </p>
          </div>

          <LanguageSelector
            selectedLanguage={language}
            onSelectLanguage={handleSelectLanguage}
            inputMode={inputMode}
            onSelectInputMode={setInputMode}
            onContinue={() => {
              setCurrentStep(2);
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          />
        </div>
      )}

      {/* STEP 2: Audio Voice Recording or Vernacular Text Input */}
      {currentStep === 2 && (
        <div className="space-y-6 animate-in fade-in duration-300">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => {
                setCurrentStep(1);
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-forest hover:text-forest-600 transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Change Language / Mode</span>
            </button>

            <span className="text-[11px] font-mono text-charcoal-muted uppercase">
              {language.toUpperCase()} • {inputMode.toUpperCase()}
            </span>
          </div>

          <div className="text-center space-y-2 max-w-xl mx-auto">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xs bg-forest/5 border border-forest/15 text-forest text-xs font-mono">
              <Mic className="w-3.5 h-3.5 text-forest" />
              <span>STEP 2 OF 4: {inputMode === "voice" ? "VOICE ATTESTATION" : "TEXT ATTESTATION"}</span>
            </div>
            <h2 className="font-serif text-2xl sm:text-3xl font-bold text-forest tracking-tight">
              {i18n.step2Title}
            </h2>
            <p className="text-forest/75 text-xs sm:text-sm leading-relaxed">
              {i18n.step2Subtitle}
            </p>
          </div>

          <AudioRecorder
            language={language}
            transcript={transcript}
            onChangeTranscript={setTranscript}
            onAnalyze={handleAnalyze}
            isAnalyzing={isAnalyzing}
            inputMode={inputMode}
          />
        </div>
      )}

      {/* STEP 3: Interactive Review & Skills Editor */}
      {currentStep === 3 && extractedProfile && (
        <div className="animate-in fade-in duration-300">
          <ExtractionEditor
            language={language}
            extractedData={extractedProfile}
            voiceTranscript={transcript}
            onApprove={handleApprove}
            isSubmitting={isSubmitting}
          />
        </div>
      )}
        </>
      )}

      {/* STEP 4: Minted Sovereign Credential Card */}
      {currentStep === 4 && sovereignCard && (
        <div className="animate-in fade-in duration-300">
          <SovereignSuccessCard
            cardData={sovereignCard}
            language={language}
            onReset={handleReset}
          />
        </div>
      )}

      {/* UNIFIED AUTHENTICATION & PROFILE PERSISTENCE MODAL */}
      {showDirectAuthModal && (
        <div className="fixed inset-0 z-50 bg-forest-950/75 flex items-center justify-center p-3 sm:p-4 animate-in fade-in overflow-y-auto">
          <div className="bg-card w-full max-w-lg rounded-md border border-forest/20 p-4 sm:p-6 shadow-sovereign-md space-y-4 relative my-auto max-h-[calc(100dvh-2rem)] overflow-y-auto">
            <button
              type="button"
              onClick={() => {
                setShowDirectAuthModal(false);
                setAuthError(null);
                setAuthPhoneError(null);
                setAuthOtpError(null);
              }}
              className="absolute right-4 top-4 text-charcoal-muted hover:text-forest transition-colors p-1"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="space-y-1.5 text-center">
              <div className="w-11 h-11 rounded-xs bg-forest/10 border border-forest/20 text-forest mx-auto flex items-center justify-center">
                <UserCheck className="w-5 h-5" />
              </div>
              <h3 className="font-serif text-xl sm:text-2xl font-bold text-forest">
                {authModalMode === "register" ? "Save Your Skill Profile" : "Sign In to Save Profile"}
              </h3>
              <p className="text-xs text-charcoal-muted leading-relaxed max-w-sm mx-auto">
                {authModalMode === "register"
                  ? "Create an account to securely save your verified digital work profile."
                  : "Sign in with your mobile number or email and password to complete your profile registration."}
              </p>
            </div>

            {/* Mode Switcher */}
            <div className="flex border-b border-forest/15">
              <button
                type="button"
                onClick={() => {
                  setAuthModalMode("register");
                  setAuthError(null);
                  setAuthPhoneError(null);
                  setAuthServiceError(null);
                  setAuthOtpError(null);
                }}
                className={`flex-1 py-2.5 min-h-[44px] text-xs font-semibold text-center border-b-2 transition-colors ${
                  authModalMode === "register"
                    ? "border-forest text-forest"
                    : "border-transparent text-charcoal-muted hover:text-forest"
                }`}
              >
                Create Account
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthModalMode("login");
                  setAuthError(null);
                  setAuthPhoneError(null);
                  setAuthServiceError(null);
                  setAuthOtpError(null);
                  if (!authLoginIdentifier) {
                    setAuthLoginIdentifier(authPhone.trim() || authEmail.trim());
                  }
                }}
                className={`flex-1 py-2.5 min-h-[44px] text-xs font-semibold text-center border-b-2 transition-colors ${
                  authModalMode === "login"
                    ? "border-forest text-forest"
                    : "border-transparent text-charcoal-muted hover:text-forest"
                }`}
              >
                Sign In
              </button>
            </div>

            {/* 3-Step Visual Progress Strip for Create Account */}
            {authModalMode === "register" && (
              <ol aria-label="Account setup steps" className="grid grid-cols-3 gap-1.5 text-[11px] font-medium">
                {[
                  { n: 1, label: "Mobile", done: authPhoneState === "otp_sent" || authPhoneState === "verifying_otp" || authPhoneState === "verified", active: authPhoneState === "idle" || authPhoneState === "sending_otp" },
                  { n: 2, label: "Verify Code", done: authPhoneState === "verified", active: authPhoneState === "otp_sent" || authPhoneState === "verifying_otp" },
                  { n: 3, label: "Save Profile", done: false, active: authPhoneState === "verified" },
                ].map((s) => (
                  <li
                    key={s.n}
                    className={cn(
                      "px-2 py-1.5 rounded-xs border text-center flex items-center justify-center gap-1",
                      s.done
                        ? "bg-emerald-50 border-emerald-200 text-emerald-900 font-semibold"
                        : s.active
                        ? "bg-forest text-ivory border-forest font-semibold"
                        : "bg-surface border-forest/10 text-charcoal-muted"
                    )}
                  >
                    {s.done ? <Check className="w-3 h-3 shrink-0" /> : <span>{s.n}.</span>}
                    <span>{s.label}</span>
                  </li>
                ))}
              </ol>
            )}

            {/* Service / Infrastructure Error Banner (distinct from form validation) */}
            {authServiceError && (
              <div role="alert" className="p-3 rounded-xs bg-amber-50 border border-amber-300 text-xs text-amber-950 flex items-start justify-between gap-2 animate-in fade-in">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-amber-700 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-semibold">Verification service unavailable</p>
                    <p className="text-[11px] leading-relaxed">{authServiceError}</p>
                    <p className="text-[11px] text-amber-900">Your profile draft is saved on this device.</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleSendAuthOtp}
                  className="shrink-0 px-2.5 py-1.5 text-[11px] font-semibold bg-white border border-amber-300 rounded-xs text-amber-950 hover:bg-amber-100"
                >
                  Retry
                </button>
              </div>
            )}

            {/* Error Banner */}
            {authError && (
              <div className="p-3 rounded-xs bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2 animate-in fade-in">
                <AlertCircle className="w-4 h-4 shrink-0 text-red-600 mt-0.5" />
                <span className="flex-1 text-[12px]">{authError}</span>
              </div>
            )}

            <form onSubmit={handleDirectAuthSubmit} className="space-y-3.5 text-left">
              {authModalMode === "register" ? (
                <>
                  {/* 1. Full Legal Name (Required) */}
                  <div className="space-y-1">
                    <label htmlFor="onboarding-auth-name" className="text-xs font-semibold text-charcoal block">
                      Full Legal Name <span className="text-red-500">*</span>
                    </label>
                    <input
                      id="onboarding-auth-name"
                      type="text"
                      required
                      value={authFullName}
                      onChange={(e) => setAuthFullName(e.target.value)}
                      placeholder="e.g. Ramesh Sharma"
                      className="w-full h-10 px-3 text-xs bg-surface border border-forest/20 rounded-xs text-charcoal focus:outline-none focus:ring-2 focus:ring-forest"
                    />
                  </div>

                  {/* 2. Mobile Number (Required) */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label htmlFor="onboarding-auth-phone" className="text-xs font-semibold text-charcoal block">
                        Mobile Number <span className="text-red-500">*</span>
                      </label>
                      {authPhoneState === "verified" && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-xs border border-emerald-200">
                          <Check className="w-3 h-3 text-emerald-600" />
                          <span>✓ Phone number verified</span>
                        </span>
                      )}
                    </div>

                    <div className="flex gap-2">
                      <select
                        aria-label="Country calling code"
                        disabled={authPhoneState === "verified"}
                        value={authCountryCode}
                        onChange={(e) => setAuthCountryCode(e.target.value)}
                        className="w-28 sm:w-32 h-10 px-2 text-xs font-mono bg-surface border border-forest/20 rounded-xs text-charcoal focus:outline-none focus:ring-2 focus:ring-forest shrink-0 disabled:opacity-75 disabled:bg-surface/50"
                      >
                        {COUNTRY_CODES.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.label}
                          </option>
                        ))}
                      </select>

                      <div className="relative flex-1">
                        <input
                          id="onboarding-auth-phone"
                          type="tel"
                          disabled={authPhoneState === "verified"}
                          value={authPhone}
                          onChange={(e) => {
                            setAuthPhone(e.target.value);
                            setAuthPhoneError(null);
                            if (authPhoneState === "otp_sent") {
                              setAuthPhoneState("idle");
                              setAuthOtp("");
                              setAuthOtpError(null);
                              setAuthVerificationProof(null);
                            }
                          }}
                          placeholder="98765 43210"
                          maxLength={14}
                          className="w-full h-10 px-3 text-xs font-mono bg-surface border border-forest/20 rounded-xs text-charcoal focus:outline-none focus:ring-2 focus:ring-forest disabled:opacity-75 disabled:bg-surface/50"
                        />
                        {authPhoneState === "verified" && (
                          <Lock className="w-3.5 h-3.5 text-forest absolute right-3 top-3 pointer-events-none" />
                        )}
                      </div>
                    </div>

                    {authPhoneError && (
                      <p className="text-[11px] text-red-600 font-medium">{authPhoneError}</p>
                    )}

                    {/* 3. Verify Phone Number Button (Directly below mobile field) */}
                    {authPhoneState === "idle" && (
                      <Button
                        type="button"
                        onClick={handleSendAuthOtp}
                        className="w-full h-10 text-xs font-semibold bg-forest hover:bg-forest-600 text-ivory rounded-xs transition-colors shadow-xs"
                      >
                        Verify Phone Number
                      </Button>
                    )}

                    {authPhoneState === "sending_otp" && (
                      <Button
                        type="button"
                        disabled
                        className="w-full h-10 text-xs font-semibold bg-forest/80 text-ivory rounded-xs flex items-center justify-center gap-1.5"
                      >
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Sending verification code...</span>
                      </Button>
                    )}

                    {authPhoneState === "verified" && (
                      <div className="flex items-center justify-between text-xs pt-0.5">
                        <span className="text-[11px] text-emerald-700">Mobile number locked for identity verification.</span>
                        <button
                          type="button"
                          onClick={handleChangeAuthPhone}
                          className="text-[11px] font-medium text-forest hover:underline"
                        >
                          Change number
                        </button>
                      </div>
                    )}
                  </div>

                  {/* 4 & 5. Inline OTP Input Section (Appears INSIDE THIS SAME FORM only after requesting OTP) */}
                  {(authPhoneState === "otp_sent" || authPhoneState === "verifying_otp") && (
                    <div className="p-3 bg-forest/5 border border-forest/20 rounded-xs space-y-2.5 animate-in fade-in duration-200">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-forest">
                          <ShieldCheck className="w-4 h-4 text-forest" />
                          <span>Verify your phone number</span>
                        </div>
                        {authIsSandbox ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-mono font-medium text-amber-900 bg-amber-100/90 px-2 py-0.5 rounded-xs border border-amber-300">
                            <FlaskConical className="w-3 h-3 text-amber-700" />
                            <span>Sandbox testing mode</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] font-mono font-medium text-emerald-900 bg-emerald-50 px-2 py-0.5 rounded-xs border border-emerald-200">
                            <ShieldCheck className="w-3 h-3 text-emerald-700" />
                            <span>SMS verification</span>
                          </span>
                        )}
                      </div>

                      <p className="text-[11px] text-charcoal-muted leading-tight">
                        {authIsSandbox
                          ? <>Enter the 6-digit test code for <span className="font-mono font-semibold text-charcoal">{authNormalizedPhone || authPhone}</span>.</>
                          : <>Enter the 6-digit SMS verification code sent to <span className="font-mono font-semibold text-charcoal">{authNormalizedPhone || authPhone}</span>.</>}
                      </p>

                      {/* Sandbox Testing Code Callout (only shown when server explicitly returned a sandboxCode) */}
                      {authIsSandbox && authSandboxCode && (
                        <div className="flex items-center justify-between p-2 rounded-xs bg-amber-50 border border-amber-200 text-xs text-amber-950">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] font-medium">Test verification code:</span>
                            <span className="font-mono font-bold text-forest text-sm tracking-wider">
                              {authSandboxCode}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={handleCopyAuthOtp}
                            className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold bg-white border border-amber-300 rounded-xs text-amber-900 hover:bg-amber-100 transition-colors"
                          >
                            {authCopiedOtp ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-600" />
                                <span>Copied!</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3 text-amber-800" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        </div>
                      )}

                      {/* 6-Digit OTP Field */}
                      <div className="space-y-1">
                        <input
                          id="onboarding-auth-otp"
                          type="text"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          maxLength={6}
                          value={authOtp}
                          onChange={(e) => {
                            setAuthOtp(e.target.value.replace(/\D/g, "").slice(0, 6));
                            setAuthOtpError(null);
                          }}
                          placeholder="123456"
                          className="w-full h-10 text-center font-mono text-base tracking-widest bg-surface border border-forest/30 rounded-xs text-charcoal focus:outline-none focus:ring-2 focus:ring-forest"
                        />
                        {authOtpError && (
                          <p className="text-[11px] text-red-600 font-medium">{authOtpError}</p>
                        )}
                      </div>

                      {/* Verify OTP Button */}
                      <Button
                        type="button"
                        onClick={handleConfirmAuthOtp}
                        disabled={authPhoneState === "verifying_otp" || authOtp.replace(/\D/g, "").length !== 6}
                        className="w-full h-10 text-xs font-semibold bg-forest hover:bg-forest-600 text-ivory rounded-xs transition-colors shadow-xs flex items-center justify-center gap-1.5"
                      >
                        {authPhoneState === "verifying_otp" ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Verifying OTP...</span>
                          </>
                        ) : (
                          <span>Verify OTP</span>
                        )}
                      </Button>

                      {/* Secondary Actions: Resend & Change Phone */}
                      <div className="flex items-center justify-between text-xs pt-0.5">
                        <button
                          type="button"
                          disabled={authResendCooldown > 0 || authPhoneState === "verifying_otp"}
                          onClick={handleSendAuthOtp}
                          className="text-[11px] text-forest hover:underline disabled:text-charcoal-muted disabled:no-underline flex items-center gap-1"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>
                            {authResendCooldown > 0
                              ? `Resend code in ${authResendCooldown}s`
                              : "Resend OTP"}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={handleChangeAuthPhone}
                          className="text-[11px] text-charcoal-muted hover:text-forest hover:underline"
                        >
                          Change phone
                        </button>
                      </div>
                    </div>
                  )}

                  {/* 6. Email Address (Optional) */}
                  <div className="space-y-1">
                    <label htmlFor="onboarding-auth-email" className="text-xs font-semibold text-charcoal block">
                      Email Address (Optional)
                    </label>
                    <input
                      id="onboarding-auth-email"
                      type="email"
                      value={authEmail}
                      onChange={(e) => setAuthEmail(e.target.value)}
                      placeholder="Enter your email address"
                      className="w-full h-10 px-3 text-xs bg-surface border border-forest/20 rounded-xs text-charcoal focus:outline-none focus:ring-2 focus:ring-forest"
                    />
                    <p className="text-[11px] text-charcoal-muted leading-tight">
                      Add an email for account recovery and notifications. You can skip this.
                    </p>
                  </div>

                  {/* 7. Password (min 8 characters) */}
                  <div className="space-y-1">
                    <label htmlFor="onboarding-auth-password" className="text-xs font-semibold text-charcoal block">
                      Password (min 8 characters) <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                      <input
                        id="onboarding-auth-password"
                        type={authShowPassword ? "text" : "password"}
                        required
                        value={authPassword}
                        onChange={(e) => setAuthPassword(e.target.value)}
                        placeholder="Choose a secure password"
                        className="w-full h-10 px-3 pr-9 text-xs bg-surface border border-forest/20 rounded-xs text-charcoal focus:outline-none focus:ring-2 focus:ring-forest"
                      />
                      <button
                        type="button"
                        onClick={() => setAuthShowPassword(!authShowPassword)}
                        className="absolute right-2.5 top-2.5 text-charcoal-muted hover:text-forest"
                        tabIndex={-1}
                        aria-label={authShowPassword ? "Hide password" : "Show password"}
                      >
                        {authShowPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>

                  {/* 8. Confirm Password */}
                  <div className="space-y-1">
                    <label htmlFor="onboarding-auth-confirm" className="text-xs font-semibold text-charcoal block">
                      Confirm Password <span className="text-red-500">*</span>
                    </label>
                    <input
                      id="onboarding-auth-confirm"
                      type={authShowPassword ? "text" : "password"}
                      required
                      value={authConfirmPassword}
                      onChange={(e) => setAuthConfirmPassword(e.target.value)}
                      placeholder="Re-enter password"
                      className="w-full h-10 px-3 text-xs bg-surface border border-forest/20 rounded-xs text-charcoal focus:outline-none focus:ring-2 focus:ring-forest"
                    />
                  </div>

                  {/* 9. Consent */}
                  <div className="pt-1 text-left space-y-1">
                    <div className="flex items-start gap-2">
                      <input
                        type="checkbox"
                        id="onboarding-modal-consent"
                        name="termsAccepted"
                        required
                        checked={authTermsAccepted}
                        onChange={(e) => setAuthTermsAccepted(e.target.checked)}
                        className="mt-0.5 w-4 h-4 rounded-xs border-forest/30 text-forest focus:ring-forest cursor-pointer"
                      />
                      <label htmlFor="onboarding-modal-consent" className="text-[11px] text-charcoal-muted leading-relaxed cursor-pointer select-none">
                        I agree to the{" "}
                        <Link href="/terms" target="_blank" onClick={(e) => e.stopPropagation()} className="font-semibold text-forest underline">
                          Terms of Service
                        </Link>{" "}
                        and{" "}
                        <Link href="/privacy" target="_blank" onClick={(e) => e.stopPropagation()} className="font-semibold text-forest underline">
                          Privacy Policy
                        </Link>
                        .
                      </label>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  {/* Login Form */}
                  <div className="space-y-1 text-left">
                    <label htmlFor="onboarding-login-identifier" className="text-xs font-semibold text-charcoal block">
                      Mobile Number or Email <span className="text-red-500">*</span>
                    </label>
                    <input
                      id="onboarding-login-identifier"
                      type="text"
                      required
                      value={authLoginIdentifier}
                      onChange={(e) => setAuthLoginIdentifier(e.target.value)}
                      placeholder="ramesh@example.com or 9876543210"
                      className="w-full h-10 px-3 text-xs bg-surface border border-forest/20 rounded-xs text-charcoal focus:outline-none focus:ring-2 focus:ring-forest"
                    />
                  </div>

                  <div className="space-y-1 text-left">
                    <div className="flex items-center justify-between">
                      <label htmlFor="onboarding-login-password" className="text-xs font-semibold text-charcoal block">
                        Password <span className="text-red-500">*</span>
                      </label>
                      <Link href="/auth/forgot-password" target="_blank" className="text-[11px] text-forest hover:underline">
                        Forgot password?
                      </Link>
                    </div>
                    <div className="relative">
                      <input
                        id="onboarding-login-password"
                        type={authShowPassword ? "text" : "password"}
                        required
                        value={authPassword}
                        onChange={(e) => setAuthPassword(e.target.value)}
                        placeholder="Enter password"
                        className="w-full h-10 px-3 pr-9 text-xs bg-surface border border-forest/20 rounded-xs text-charcoal focus:outline-none focus:ring-2 focus:ring-forest"
                      />
                      <button
                        type="button"
                        onClick={() => setAuthShowPassword(!authShowPassword)}
                        className="absolute right-2.5 top-2.5 text-charcoal-muted hover:text-forest"
                        tabIndex={-1}
                        aria-label={authShowPassword ? "Hide password" : "Show password"}
                      >
                        {authShowPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                </>
              )}

              {/* 10. Submission Button */}
              <Button
                type="submit"
                disabled={authLoading}
                className="w-full h-11 bg-forest hover:bg-forest-600 text-ivory text-xs font-semibold rounded-xs shadow-xs transition-colors flex items-center justify-center gap-2 mt-2"
              >
                {authLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{authModalMode === "register" ? "Creating & Saving..." : "Signing In..."}</span>
                  </>
                ) : (
                  <>
                    <span>{authModalMode === "register" ? "Create Account & Save Profile" : "Sign In & Save Profile"}</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </Button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
