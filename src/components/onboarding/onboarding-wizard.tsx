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
import { RoleOnboardingFlow } from "@/components/onboarding/role-onboarding-flow";
import {
  SovereignSuccessCard,
  SovereignCardData,
} from "@/components/onboarding/sovereign-success-card";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { useModalFocusTrap } from "@/lib/a11y/use-modal-focus";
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
import { usePhoneVerification } from "@/lib/auth/use-phone-verification";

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

interface OnboardingWizardProps {
  initialWorkflowStyle?: "guided_12_step" | "voice_attestation";
}

export function OnboardingWizard({
  initialWorkflowStyle = "guided_12_step",
}: OnboardingWizardProps = {}) {
  const { user, isAuthenticated, isLoading: authSessionLoading, refreshSession } = useAuth();

  const [currentStep, setCurrentStep] = React.useState<Step>(1);
  const [workflowStyle, setWorkflowStyle] = React.useState<"guided_12_step" | "voice_attestation">(
    initialWorkflowStyle
  );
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
  const directAuthModalRef = useModalFocusTrap<HTMLDivElement>(showDirectAuthModal, () => {
    setShowDirectAuthModal(false);
    setAuthError(null);
    setAuthPhoneError(null);
    setAuthOtpError(null);
  });
  const [authModalMode, setAuthModalMode] = React.useState<"register" | "login">("register");
  const [pendingSubmission, setPendingSubmission] = React.useState<ApprovedProfileSubmission | null>(null);

  // Direct Auth Form State
  const [authFullName, setAuthFullName] = React.useState("");
  const [authEmail, setAuthEmail] = React.useState("");
  const [authLoginIdentifier, setAuthLoginIdentifier] = React.useState("");
  const [authPassword, setAuthPassword] = React.useState("");
  const [authConfirmPassword, setAuthConfirmPassword] = React.useState("");
  const [authShowPassword, setAuthShowPassword] = React.useState(false);
  const [authTermsAccepted, setAuthTermsAccepted] = React.useState(false);
  const [authLoading, setAuthLoading] = React.useState(false);
  const [authError, setAuthError] = React.useState<string | null>(null);
  const [authMfaChallengeToken, setAuthMfaChallengeToken] = React.useState<string | null>(null);
  const [authMfaCode, setAuthMfaCode] = React.useState("");

  // Shared canonical phone verification hook
  const modalPhoneVerify = usePhoneVerification({
    intent: "registration",
    role: "worker",
    getFullName: () => authFullName || "Prospective Artisan",
  });
  const {
    countryCode: authCountryCode,
    setCountryCode: setAuthCountryCode,
    phone: authPhone,
    setPhone: setAuthPhone,
    normalizedPhone: authNormalizedPhone,
    phoneState: authPhoneState,
    verificationProof: authVerificationProof,
    isSandbox: authIsSandbox,
    sandboxCode: authSandboxCode,
    otp: authOtp,
    setOtp: setAuthOtp,
    phoneError: authPhoneError,
    setPhoneError: setAuthPhoneError,
    otpError: authOtpError,
    setOtpError: setAuthOtpError,
    resendCooldown: authResendCooldown,
    copiedOtp: authCopiedOtp,
    copySandboxOtp: handleCopyAuthOtp,
    resetVerification: handleChangeAuthPhone,
  } = modalPhoneVerify;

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

  // 1. Restore draft from authenticated server draft first, then localStorage
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    let cancelled = false;

    async function hydrateDraft() {
      let restoredFromServer = false;
      if (isAuthenticated && user?.role === "worker") {
        try {
          const res = await fetch("/api/onboarding/draft");
          if (res.ok) {
            const json = await res.json();
            if (!cancelled && json.success && json.draft && json.draft.role === "worker") {
              const p = (json.draft.payload || {}) as Record<string, unknown>;
              if (json.draft.workflowStyle === "voice_attestation") {
                setWorkflowStyle("voice_attestation");
                if (typeof json.draft.currentStep === "number" && json.draft.currentStep <= 3) {
                  setCurrentStep(json.draft.currentStep as Step);
                }
                if (typeof json.draft.language === "string") {
                  setLanguage(json.draft.language as SupportedLanguageCode);
                }
                if (p.inputMode === "voice" || p.inputMode === "text") setInputMode(p.inputMode);
                if (typeof p.transcript === "string") setTranscript(p.transcript);
                if (p.extractedProfile) {
                  setExtractedProfile(p.extractedProfile as OnboardingExtractedProfile);
                }
                setDraftRestored(true);
                restoredFromServer = true;
              }
            }
          }
        } catch {
          // Offline fallback handled below
        }
      }

      if (!restoredFromServer && !cancelled) {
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
        } catch {
          // Ignore corrupted localStorage
        }
      }
    }

    void hydrateDraft();
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, user?.role]);

  // 2. Persist draft state continuously (localStorage + debounced server sync for authenticated workers)
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    if (currentStep < 4 && (currentStep > 1 || transcript.trim().length > 0 || extractedProfile)) {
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

      if (isAuthenticated && user?.role === "worker" && workflowStyle === "voice_attestation") {
        const timer = setTimeout(() => {
          void fetch("/api/onboarding/draft", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              workflowStyle: "voice_attestation",
              language,
              currentStep,
              payload: {
                inputMode,
                transcript,
                extractedProfile,
              },
            }),
          }).catch(() => { });
        }, 900);
        return () => clearTimeout(timer);
      }
    }
  }, [
    currentStep,
    language,
    inputMode,
    transcript,
    extractedProfile,
    isAuthenticated,
    user?.role,
    workflowStyle,
  ]);

  // Step 1: Language & Mode Selection
  const handleSelectLanguage = (lang: SupportedLanguageCode) => {
    setLanguage(lang);
  };

  const handleSelectMode = (mode: "voice" | "text") => {
    setInputMode(mode);
    setCurrentStep(2);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // Step 2: Canonical Transcript/Voice Extraction via POST /api/worker/onboarding/extract
  const extractAbortRef = React.useRef<AbortController | null>(null);

  React.useEffect(() => {
    return () => {
      extractAbortRef.current?.abort();
    };
  }, []);

  const handleAnalyze = async () => {
    const cleanTranscript = transcript.trim();
    if (cleanTranscript.length < 10) {
      setAnalysisError("Please speak or type at least 10 characters describing your trade and experience.");
      return;
    }

    extractAbortRef.current?.abort();
    const controller = new AbortController();
    extractAbortRef.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort(), 15000);

    setIsAnalyzing(true);
    setAnalysisError(null);

    try {
      const response = await fetch("/api/worker/onboarding/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transcript: cleanTranscript,
          language,
          inputMode,
        }),
        signal: controller.signal,
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error?.message ||
          result.message ||
          "Unable to analyze your craft testimony. Your text is preserved — please retry."
        );
      }

      setExtractedProfile(result.data);
      setCurrentStep(3);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err: unknown) {
      const isAbort = (err as { name?: string })?.name === "AbortError";
      const message = isAbort
        ? "Analysis timed out or was cancelled. Your text is preserved — please retry."
        : err instanceof Error
        ? err.message
        : "Error analyzing testimony. Your input is safely preserved.";
      setAnalysisError(message);
    } finally {
      window.clearTimeout(timeoutId);
      if (extractAbortRef.current === controller) {
        extractAbortRef.current = null;
      }
      setIsAnalyzing(false);
    }
  };

  // Execute authenticated profile save to POST /api/worker/onboarding/save
  const executeSave = async (approved: ApprovedProfileSubmission) => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setSubmitError(null);
    setPendingSubmission(approved);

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
          "Unable to save your profile right now. Your details are preserved — please retry."
        );
      }

      setSovereignCard(result.data);
      setPendingSubmission(null);
      setCurrentStep(4);
      try {
        localStorage.removeItem(STORAGE_DRAFT_KEY);
        localStorage.removeItem("kaamsetu_guided_onboarding_draft");
      } catch {
        // Ignore
      }
      await refreshSession();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err: unknown) {
      console.error("Profile submission error:", err);
      const message =
        err instanceof Error
          ? err.message
          : "Network error while saving profile. Your form details are preserved — click Retry.";
      setSubmitError(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Step 3: Check auth before save, opening direct registration modal if unauthenticated
  const handleApprove = async (approved: ApprovedProfileSubmission) => {
    if (!isAuthenticated) {
      setPendingSubmission(approved);
      setAuthFullName(approved.fullName || "");
      setShowDirectAuthModal(true);
      return;
    }

    await executeSave(approved);
  };

  // User clicks "Verify Phone Number" inside the modal
  const handleSendAuthOtp = async () => {
    setAuthError(null);
    await modalPhoneVerify.sendOtp();
  };

  // User submits OTP code inside the modal
  const handleConfirmAuthOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setAuthError(null);
    await modalPhoneVerify.verifyOtp();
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
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Registration failed.";
        setAuthError(msg);
      } finally {
        setAuthLoading(false);
      }
    } else {
      // Login mode (supports inline MFA step-up if enabled on the account)
      if (authMfaChallengeToken) {
        if (!authMfaCode.trim()) {
          setAuthError("Enter your 6-digit authenticator code or recovery code.");
          return;
        }
        setAuthLoading(true);
        try {
          const response = await fetch("/api/auth/mfa/verify", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              mfaChallengeToken: authMfaChallengeToken,
              code: authMfaCode.trim(),
              useRecoveryCode: authMfaCode.includes("-") || authMfaCode.length > 6,
            }),
          });
          const result = await response.json();
          if (!response.ok || !result.success) {
            throw new Error(result.message || "Invalid verification code.");
          }
          setAuthMfaChallengeToken(null);
          setAuthMfaCode("");
          await refreshSession();
          setShowDirectAuthModal(false);
          if (pendingSubmission) {
            await executeSave(pendingSubmission);
          }
        } catch (err: unknown) {
          setAuthError(err instanceof Error ? err.message : "MFA verification failed.");
        } finally {
          setAuthLoading(false);
        }
        return;
      }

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

        if (result.mfaRequired && result.mfaChallengeToken) {
          setAuthMfaChallengeToken(result.mfaChallengeToken);
          setAuthMfaCode("");
          return;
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
    setPendingSubmission(null);
    setDraftRestored(false);
    try {
      localStorage.removeItem(STORAGE_DRAFT_KEY);
      localStorage.removeItem("kaamsetu_guided_onboarding_draft");
    } catch {
      // Ignore
    }
    if (isAuthenticated) {
      void fetch("/api/onboarding/draft", { method: "DELETE" }).catch(() => { });
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // Multi-persona routing: render tailored role onboarding for vendor, contractor, customer, and institution
  if (
    !authSessionLoading &&
    isAuthenticated &&
    user &&
    (user.role === "vendor" ||
      user.role === "contractor" ||
      user.role === "customer" ||
      user.role === "institution")
  ) {
    return <RoleOnboardingFlow user={user} />;
  }

  // Step metadata
  const stepTitles: Record<Step, { en: string; hi: string }> = {
    1: { en: "Language & Mode", hi: "भाषा और माध्यम" },
    2: { en: "Describe Craft", hi: "काम का विवरण" },
    3: { en: "Review & Skills", hi: "हुनर और समीक्षा" },
    4: { en: "Sovereign Credential", hi: "सॉवरेन पहचान पत्र" },
  };

  return (
    <div className="w-full max-w-4xl mx-auto px-4 py-8 sm:py-12 space-y-8">
      {/* Existing Completed Worker Profile Notice */}
      {isAuthenticated && user?.role === "worker" && user.onboardingCompleted && currentStep < 4 && (
        <div className="p-3.5 rounded-sm bg-status-success-bg border border-status-success/30 text-xs text-status-success flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>Your skill profile is already active. Updating below keeps your existing Registry ID without creating a duplicate profile.</span>
          </div>
          <Link href="/dashboard" className="font-semibold underline whitespace-nowrap">
            Open Worker Dashboard
          </Link>
        </div>
      )}

      {/* Draft Restored Banner */}
      {draftRestored && currentStep > 1 && (
        <div className="p-3 rounded-md bg-surface-elevated border border-border text-xs text-brand-ink flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <RotateCcw className="w-4 h-4 shrink-0" />
            <span>Resumed your saved onboarding session. Previous steps are preserved.</span>
          </div>
          <button
            type="button"
            onClick={handleReset}
            className="text-xs font-semibold text-destructive underline shrink-0 hover:opacity-80 min-h-[36px] px-2"
          >
            Start Fresh
          </button>
        </div>
      )}

      {/* Mode Switcher: Guided 12-Step Form vs Voice Attestation */}
      {currentStep < 4 && (
        <div className="flex flex-wrap items-center justify-center gap-2 border-b border-divider pb-4">
          <button
            type="button"
            onClick={() => setWorkflowStyle("guided_12_step")}
            className={cn(
              "min-h-[44px] px-4 py-2 rounded-sm text-xs font-bold transition-all",
              workflowStyle === "guided_12_step"
                ? "bg-primary text-primary-foreground shadow-xs"
                : "bg-card text-foreground border border-border hover:bg-surface-subtle"
            )}
          >
            Guided 12-Step Form
          </button>
          <button
            type="button"
            onClick={() => setWorkflowStyle("voice_attestation")}
            className={cn(
              "min-h-[44px] px-4 py-2 rounded-sm text-xs font-bold transition-all flex items-center gap-1.5",
              workflowStyle === "voice_attestation"
                ? "bg-primary text-primary-foreground shadow-xs"
                : "bg-card text-foreground border border-border hover:bg-surface-subtle"
            )}
          >
            <Mic className="w-3.5 h-3.5" />
            Voice Attestation
          </button>
        </div>
      )}

      {/* Global Submission Error with Recoverable Retry (Visible in BOTH Guided and Voice modes) */}
      {submitError && currentStep < 4 && (
        <div
          role="alert"
          className="p-4 rounded-md bg-destructive/10 border border-destructive/30 text-xs text-destructive space-y-2.5"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <span className="font-semibold block">Unable to save profile right now:</span>
              <p>{submitError}</p>
            </div>
          </div>
          {pendingSubmission && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isSubmitting}
              onClick={() => void executeSave(pendingSubmission)}
              className="border-destructive/40 text-destructive"
            >
              <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
              Retry Saving Profile
            </Button>
          )}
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
                      className={`w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center font-bold text-xs transition-all ${isCompleted
                        ? "bg-primary text-primary-foreground ring-2 ring-primary"
                        : isCurrent
                          ? "bg-sand text-forest ring-2 ring-primary shadow-sm"
                          : "bg-surface-elevated text-muted-foreground border border-border-strong"
                        }`}
                      aria-label={`Step ${stepNumber}: ${stepTitles[stepNumber].en}`}
                    >
                      {isCompleted ? <Check className="w-4 h-4" /> : stepNumber}
                    </button>
                    <span
                      className={`mt-1.5 text-xs font-medium hidden sm:block ${isCurrent ? "text-brand-ink font-bold" : "text-muted-foreground"
                        }`}
                    >
                      {stepTitles[stepNumber][language === "hi" ? "hi" : "en"]}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Progress Bar Line */}
            <div className="max-w-xl mx-auto h-0.5 bg-border relative -top-7 sm:-top-9 -z-10">
              <div
                className="h-full bg-primary transition-all duration-300"
                style={{ width: `${((currentStep - 1) / 3) * 100}%` }}
              />
            </div>
          </div>

          {/* Analysis Error Alert */}
          {analysisError && (
            <div
              role="alert"
              className="p-4 rounded-md bg-destructive/10 border border-destructive/30 text-xs text-destructive flex items-start gap-3"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <span className="font-semibold">Unable to analyze testimony:</span>
                <p>{analysisError}</p>
              </div>
            </div>
          )}

          {/* STEP 1: Language & Input Mode Selection */}
          {currentStep === 1 && (
            <div className="space-y-6 animate-in fade-in duration-300">
              <div className="text-center space-y-2 max-w-xl mx-auto">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xs bg-surface-subtle border border-border text-brand-ink text-xs font-mono">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>STEP 1 OF 4: VERNACULAR ONBOARDING</span>
                </div>
                <h1 className="font-serif text-2xl sm:text-3xl font-bold text-brand-ink tracking-tight">
                  {i18n.step1Title}
                </h1>
                <p className="text-muted-foreground text-xs sm:text-sm leading-relaxed">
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
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-ink hover:underline transition-colors min-h-[44px]"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Change Language / Mode</span>
                </button>

                <span className="text-xs font-mono text-muted-foreground uppercase">
                  {language.toUpperCase()} • {inputMode.toUpperCase()}
                </span>
              </div>

              <div className="text-center space-y-2 max-w-xl mx-auto">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xs bg-surface-subtle border border-border text-brand-ink text-xs font-mono">
                  <Mic className="w-3.5 h-3.5" />
                  <span>STEP 2 OF 4: {inputMode === "voice" ? "VOICE ATTESTATION" : "TEXT ATTESTATION"}</span>
                </div>
                <h2 className="font-serif text-2xl sm:text-3xl font-bold text-brand-ink tracking-tight">
                  {i18n.step2Title}
                </h2>
                <p className="text-muted-foreground text-xs sm:text-sm leading-relaxed">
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
        <div
          ref={directAuthModalRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="onboarding-auth-modal-title"
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 animate-in fade-in overflow-y-auto"
        >
          <div className="bg-card w-full max-w-lg rounded-md border border-border p-4 sm:p-6 shadow-sovereign-lg space-y-4 relative my-auto max-h-[calc(100dvh-2rem)] overflow-y-auto">
            <button
              type="button"
              onClick={() => {
                setShowDirectAuthModal(false);
                setAuthError(null);
                setAuthPhoneError(null);
                setAuthOtpError(null);
              }}
              className="absolute right-3 top-3 text-muted-foreground hover:text-brand-ink transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center rounded-sm"
              aria-label="Close registration modal"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>

            <div className="space-y-1.5 text-center">
              <div className="w-11 h-11 rounded-sm bg-surface-subtle border border-border text-brand-ink mx-auto flex items-center justify-center">
                <UserCheck className="w-5 h-5" aria-hidden="true" />
              </div>
              <h3 id="onboarding-auth-modal-title" className="font-serif text-xl sm:text-2xl font-bold text-brand-ink">
                {authModalMode === "register" ? "Save Your Skill Profile" : "Sign In to Save Profile"}
              </h3>
              <p className="text-xs text-muted-foreground leading-relaxed max-w-sm mx-auto">
                {authModalMode === "register"
                  ? "Create an account to securely save your verified digital work profile."
                  : "Sign in with your mobile number or email and password to complete your profile registration."}
              </p>
            </div>

            {/* Mode Switcher */}
            <div className="flex border-b border-divider">
              <button
                type="button"
                onClick={() => {
                  setAuthModalMode("register");
                  setAuthError(null);
                  setAuthPhoneError(null);
                  setAuthOtpError(null);
                }}
                className={`flex-1 min-h-[44px] py-2 text-xs font-semibold text-center border-b-2 transition-colors ${authModalMode === "register"
                  ? "border-primary text-brand-ink"
                  : "border-transparent text-muted-foreground hover:text-brand-ink"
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
                  setAuthOtpError(null);
                  if (!authLoginIdentifier) {
                    setAuthLoginIdentifier(authPhone.trim() || authEmail.trim());
                  }
                }}
                className={`flex-1 min-h-[44px] py-2 text-xs font-semibold text-center border-b-2 transition-colors ${authModalMode === "login"
                  ? "border-primary text-brand-ink"
                  : "border-transparent text-muted-foreground hover:text-brand-ink"
                  }`}
              >
                Sign In
              </button>
            </div>

            {/* Error Banner */}
            {authError && (
              <div role="alert" className="p-3 rounded-sm bg-destructive/10 border border-destructive/30 text-xs text-destructive flex items-start gap-2 animate-in fade-in">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="flex-1 text-xs">{authError}</span>
              </div>
            )}

            <form onSubmit={handleDirectAuthSubmit} className="space-y-3.5 text-left">
              {authModalMode === "register" ? (
                <>
                  {/* 1. Full Legal Name (Required) */}
                  <div className="space-y-1">
                    <label htmlFor="onboarding-auth-name" className="text-xs font-semibold text-foreground block">
                      Full Legal Name <span className="text-destructive">*</span>
                    </label>
                    <input
                      id="onboarding-auth-name"
                      type="text"
                      required
                      value={authFullName}
                      onChange={(e) => setAuthFullName(e.target.value)}
                      placeholder="e.g. Ramesh Sharma"
                      className="w-full h-11 px-3 text-sm bg-background border border-border-strong rounded-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                  </div>

                  {/* 2. Mobile Number (Required) */}
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <label htmlFor="onboarding-auth-phone" className="text-xs font-semibold text-foreground block">
                        Mobile Number <span className="text-destructive">*</span>
                      </label>
                      {authPhoneState === "verified" && (
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-xs border ${authIsSandbox
                            ? "text-status-warning bg-status-warning-bg border-status-warning/30"
                            : "text-status-success bg-status-success-bg border-status-success/30"
                            }`}
                        >
                          <Check className="w-3 h-3" />
                          <span>
                            ✓ Phone number verified{authIsSandbox ? " — Sandbox mode" : ""}
                          </span>
                        </span>
                      )}
                    </div>

                    <div className="flex gap-2">
                      <select
                        aria-label="Country calling code"
                        disabled={authPhoneState === "verified"}
                        value={authCountryCode}
                        onChange={(e) => setAuthCountryCode(e.target.value)}
                        className="w-28 sm:w-32 h-11 px-2 text-xs font-mono bg-background border border-border-strong rounded-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring shrink-0 disabled:opacity-75"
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
                          onChange={(e) => setAuthPhone(e.target.value)}
                          placeholder="98765 43210"
                          maxLength={14}
                          className="w-full h-11 px-3 text-sm font-mono bg-background border border-border-strong rounded-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-75"
                        />
                        {authPhoneState === "verified" && (
                          <Lock className="w-3.5 h-3.5 text-brand-ink absolute right-3 top-3.5 pointer-events-none" />
                        )}
                      </div>
                    </div>

                    {authPhoneError && (
                      <p role="alert" className="text-xs text-destructive font-medium">{authPhoneError}</p>
                    )}

                    {/* 3. Verify Phone Number Button (Directly below mobile field) */}
                    {authPhoneState === "idle" && (
                      <Button
                        type="button"
                        onClick={handleSendAuthOtp}
                        className="w-full h-11 text-xs font-semibold rounded-sm transition-colors shadow-xs"
                      >
                        Verify Phone Number
                      </Button>
                    )}

                    {authPhoneState === "sending_otp" && (
                      <Button
                        type="button"
                        disabled
                        className="w-full h-11 text-xs font-semibold rounded-sm flex items-center justify-center gap-1.5"
                      >
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Sending verification code...</span>
                      </Button>
                    )}

                    {authPhoneState === "verified" && (
                      <div className="flex items-center justify-between text-xs pt-0.5">
                        <span className="text-xs text-status-success">Mobile number locked for identity verification.</span>
                        <button
                          type="button"
                          onClick={handleChangeAuthPhone}
                          className="text-xs font-semibold text-brand-ink hover:underline min-h-[36px]"
                        >
                          Change number
                        </button>
                      </div>
                    )}
                  </div>

                  {/* 4 & 5. Inline OTP Input Section (Appears INSIDE THIS SAME FORM only after requesting OTP) */}
                  {(authPhoneState === "otp_sent" || authPhoneState === "verifying_otp") && (
                    <div className="p-3.5 bg-surface-elevated border border-border-strong rounded-sm space-y-2.5 animate-in fade-in duration-200">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-brand-ink">
                          <ShieldCheck className="w-4 h-4" />
                          <span>Verify your phone number</span>
                        </div>
                        {authIsSandbox ? (
                          <span className="inline-flex items-center gap-1 text-xs font-mono font-medium text-status-warning bg-status-warning-bg px-2 py-0.5 rounded-xs border border-status-warning/30">
                            <FlaskConical className="w-3 h-3" />
                            <span>Sandbox testing mode</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-mono font-medium text-status-success bg-status-success-bg px-2 py-0.5 rounded-xs border border-status-success/30">
                            <ShieldCheck className="w-3 h-3" />
                            <span>SMS verification</span>
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-muted-foreground leading-tight">
                        {authIsSandbox
                          ? <>Enter the 6-digit test code for <span className="font-mono font-semibold text-foreground">{authNormalizedPhone || authPhone}</span>.</>
                          : <>Enter the 6-digit SMS verification code sent to <span className="font-mono font-semibold text-foreground">{authNormalizedPhone || authPhone}</span>.</>}
                      </p>

                      {/* Sandbox Testing Code Callout (only shown when server explicitly returned a sandboxCode) */}
                      {authIsSandbox && authSandboxCode && (
                        <div className="flex items-center justify-between p-2.5 rounded-sm bg-status-warning-bg border border-status-warning/30 text-xs text-status-warning">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-medium">Test verification code:</span>
                            <span className="font-mono font-bold text-foreground bg-card px-2 py-0.5 rounded-xs border border-status-warning/30 text-sm tracking-wider">
                              {authSandboxCode}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={handleCopyAuthOtp}
                            className="inline-flex items-center gap-1 px-2.5 py-1 min-h-[36px] text-xs font-semibold bg-card border border-status-warning/40 rounded-xs text-foreground hover:bg-surface-subtle transition-colors"
                          >
                            {authCopiedOtp ? (
                              <>
                                <Check className="w-3 h-3 text-status-success" />
                                <span>Copied!</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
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
                          className="w-full h-11 text-center font-mono text-base tracking-widest bg-background border border-border-strong rounded-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                        />
                        {authOtpError && (
                          <p role="alert" className="text-xs text-destructive font-medium">{authOtpError}</p>
                        )}
                      </div>

                      {/* Verify OTP Button */}
                      <Button
                        type="button"
                        onClick={handleConfirmAuthOtp}
                        disabled={authPhoneState === "verifying_otp" || authOtp.replace(/\D/g, "").length !== 6}
                        className="w-full h-11 text-xs font-semibold rounded-sm transition-colors shadow-xs flex items-center justify-center gap-1.5"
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
                          className="text-xs text-brand-ink hover:underline disabled:text-muted-foreground disabled:no-underline flex items-center gap-1 min-h-[36px]"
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
                          className="text-xs text-muted-foreground hover:text-brand-ink hover:underline min-h-[36px]"
                        >
                          Change phone
                        </button>
                      </div>
                    </div>
                  )}

                  {/* 6. Email Address (Optional) */}
                  <div className="space-y-1">
                    <label htmlFor="onboarding-auth-email" className="text-xs font-semibold text-foreground block">
                      Email Address (Optional)
                    </label>
                    <input
                      id="onboarding-auth-email"
                      type="email"
                      value={authEmail}
                      onChange={(e) => setAuthEmail(e.target.value)}
                      placeholder="Enter your email address"
                      className="w-full h-11 px-3 text-sm bg-background border border-border-strong rounded-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                    <p className="text-xs text-muted-foreground leading-tight">
                      Add an email for account recovery and notifications. You can skip this.
                    </p>
                  </div>

                  {/* 7. Password (min 8 characters) */}
                  <div className="space-y-1">
                    <label htmlFor="onboarding-auth-password" className="text-xs font-semibold text-foreground block">
                      Password (min 8 characters) <span className="text-destructive">*</span>
                    </label>
                    <div className="relative">
                      <input
                        id="onboarding-auth-password"
                        type={authShowPassword ? "text" : "password"}
                        required
                        value={authPassword}
                        onChange={(e) => setAuthPassword(e.target.value)}
                        placeholder="Choose a secure password"
                        className="w-full h-11 px-3 pr-11 text-sm bg-background border border-border-strong rounded-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                      <button
                        type="button"
                        onClick={() => setAuthShowPassword(!authShowPassword)}
                        className="absolute right-0 top-0 h-11 w-11 flex items-center justify-center text-muted-foreground hover:text-brand-ink"
                        aria-label={authShowPassword ? "Hide password" : "Show password"}
                      >
                        {authShowPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {/* 8. Confirm Password */}
                  <div className="space-y-1">
                    <label htmlFor="onboarding-auth-confirm" className="text-xs font-semibold text-foreground block">
                      Confirm Password <span className="text-destructive">*</span>
                    </label>
                    <input
                      id="onboarding-auth-confirm"
                      type={authShowPassword ? "text" : "password"}
                      required
                      value={authConfirmPassword}
                      onChange={(e) => setAuthConfirmPassword(e.target.value)}
                      placeholder="Re-enter password"
                      className="w-full h-11 px-3 text-sm bg-background border border-border-strong rounded-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                  </div>

                  {/* 9. Consent */}
                  <div className="pt-1 text-left space-y-1">
                    <div className="flex items-start gap-2.5 min-h-[44px]">
                      <input
                        type="checkbox"
                        id="onboarding-modal-consent"
                        name="termsAccepted"
                        required
                        checked={authTermsAccepted}
                        onChange={(e) => setAuthTermsAccepted(e.target.checked)}
                        className="mt-1 w-4 h-4 rounded-xs border-border-strong cursor-pointer"
                      />
                      <label htmlFor="onboarding-modal-consent" className="text-xs text-muted-foreground leading-relaxed cursor-pointer select-none">
                        I agree to the{" "}
                        <Link href="/terms" target="_blank" onClick={(e) => e.stopPropagation()} className="font-semibold text-brand-ink underline">
                          Terms of Service
                        </Link>{" "}
                        and{" "}
                        <Link href="/privacy" target="_blank" onClick={(e) => e.stopPropagation()} className="font-semibold text-brand-ink underline">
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
                  {authMfaChallengeToken ? (
                    <div className="space-y-1.5 text-left">
                      <label htmlFor="onboarding-login-mfa" className="text-xs font-semibold text-foreground block">
                        Authenticator or Recovery Code <span className="text-destructive">*</span>
                      </label>
                      <input
                        id="onboarding-login-mfa"
                        type="text"
                        autoComplete="one-time-code"
                        required
                        value={authMfaCode}
                        onChange={(e) => setAuthMfaCode(e.target.value.toUpperCase().slice(0, 14))}
                        placeholder="6-digit code or recovery code"
                        className="w-full h-11 px-3 text-center font-mono text-sm tracking-widest bg-background border border-border-strong rounded-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                    </div>
                  ) : (
                    <>
                      <div className="space-y-1 text-left">
                        <label htmlFor="onboarding-login-identifier" className="text-xs font-semibold text-foreground block">
                          Mobile Number or Email <span className="text-destructive">*</span>
                        </label>
                        <input
                          id="onboarding-login-identifier"
                          type="text"
                          required
                          value={authLoginIdentifier}
                          onChange={(e) => setAuthLoginIdentifier(e.target.value)}
                          placeholder="ramesh@example.com or 9876543210"
                          className="w-full h-11 px-3 text-sm bg-background border border-border-strong rounded-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                        />
                      </div>

                      <div className="space-y-1 text-left">
                        <div className="flex items-center justify-between">
                          <label htmlFor="onboarding-login-password" className="text-xs font-semibold text-foreground block">
                            Password <span className="text-destructive">*</span>
                          </label>
                          <Link href="/auth/forgot-password" target="_blank" className="text-xs text-brand-ink hover:underline">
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
                            className="w-full h-11 px-3 pr-11 text-sm bg-background border border-border-strong rounded-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                          />
                          <button
                            type="button"
                            onClick={() => setAuthShowPassword(!authShowPassword)}
                            className="absolute right-0 top-0 h-11 w-11 flex items-center justify-center text-muted-foreground hover:text-brand-ink"
                            aria-label={authShowPassword ? "Hide password" : "Show password"}
                          >
                            {authShowPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </>
              )}

              {/* 10. Submission Button */}
              <Button
                type="submit"
                disabled={authLoading}
                className="w-full h-11 text-xs font-semibold rounded-sm shadow-xs transition-colors flex items-center justify-center gap-2 mt-2"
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
