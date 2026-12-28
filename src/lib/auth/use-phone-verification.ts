"use client";

import * as React from "react";
import { normalizePhoneNumber } from "@/lib/utilities/phone";

export type PhoneVerificationState =
  | "idle"
  | "sending_otp"
  | "otp_sent"
  | "verifying_otp"
  | "verified";

export interface UsePhoneVerificationOptions {
  intent: "registration" | "password_reset" | "reauth";
  role?: string;
  getFullName?: () => string;
}

export const AUTH_COUNTRY_CODES = [
  { code: "+91", label: "India (+91)" },
  { code: "+977", label: "Nepal (+977)" },
  { code: "+880", label: "Bangladesh (+880)" },
  { code: "+971", label: "UAE (+971)" },
  { code: "+65", label: "Singapore (+65)" },
  { code: "+44", label: "UK (+44)" },
  { code: "+1", label: "US/Canada (+1)" },
] as const;

/**
 * Canonical client phone-OTP verification hook shared across:
 * - /signup & /auth/register
 * - Onboarding "Save Your Skill Profile" registration modal
 * - /auth/forgot-password recovery flow
 */
export function usePhoneVerification(options: UsePhoneVerificationOptions) {
  const { intent, role = "worker", getFullName } = options;

  const [countryCode, setCountryCodeState] = React.useState("+91");
  const [phone, setPhoneValue] = React.useState("");
  const [normalizedPhone, setNormalizedPhone] = React.useState("");
  const [phoneState, setPhoneState] = React.useState<PhoneVerificationState>("idle");
  const [verificationProof, setVerificationProof] = React.useState<string | null>(null);
  const [verificationStatus, setVerificationStatus] = React.useState<string | null>(null);
  const [isSandbox, setIsSandbox] = React.useState(false);
  const [sandboxCode, setSandboxCode] = React.useState<string | null>(null);
  const [otp, setOtpState] = React.useState("");
  const [resendCooldown, setResendCooldown] = React.useState(0);
  const [copiedOtp, setCopiedOtp] = React.useState(false);
  const [phoneError, setPhoneError] = React.useState<string | null>(null);
  const [otpError, setOtpError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  const resetVerification = React.useCallback(() => {
    setPhoneState("idle");
    setVerificationProof(null);
    setVerificationStatus(null);
    setOtpState("");
    setOtpError(null);
    setPhoneError(null);
  }, []);

  const setCountryCode = React.useCallback(
    (code: string) => {
      setCountryCodeState(code);
      if (phoneState !== "idle") resetVerification();
    },
    [phoneState, resetVerification]
  );

  const setPhone = React.useCallback(
    (val: string) => {
      setPhoneValue(val);
      if (phoneError) setPhoneError(null);
      if (phoneState === "otp_sent") {
        setPhoneState("idle");
        setOtpState("");
        setOtpError(null);
        setVerificationProof(null);
      }
    },
    [phoneError, phoneState]
  );

  const setOtp = React.useCallback(
    (val: string) => {
      setOtpState(val.replace(/\D/g, "").slice(0, 6));
      if (otpError) setOtpError(null);
    },
    [otpError]
  );

  const copySandboxOtp = React.useCallback(() => {
    if (!isSandbox || !sandboxCode) return;
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(sandboxCode).catch(() => {});
    }
    setOtpState(sandboxCode);
    setOtpError(null);
    setCopiedOtp(true);
    setTimeout(() => setCopiedOtp(false), 2500);
  }, [isSandbox, sandboxCode]);

  const maskDisplayPhone = React.useCallback(
    (raw?: string) => {
      const src = raw || normalizedPhone || phone;
      const digits = src.replace(/\D/g, "");
      if (digits.length >= 10) {
        const last10 = digits.slice(-10);
        return `${countryCode} ${last10.slice(0, 2)}****${last10.slice(6)}`;
      }
      return src;
    },
    [countryCode, normalizedPhone, phone]
  );

  const sendOtp = React.useCallback(async (): Promise<boolean> => {
    if (phoneState === "sending_otp" || phoneState === "verifying_otp") return false;
    setPhoneError(null);
    setOtpError(null);

    const rawInput = phone.trim().startsWith("+") ? phone.trim() : `${countryCode}${phone.trim()}`;
    const phoneCheck = normalizePhoneNumber(rawInput, countryCode);
    if (!phone.trim() || !phoneCheck.valid) {
      setPhoneError(phoneCheck.error || "Please enter a valid mobile number.");
      return false;
    }

    setPhoneState("sending_otp");
    try {
      const res = await fetch("/api/auth/otp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: phoneCheck.e164,
          role,
          fullName: getFullName?.()?.trim() || undefined,
          intent,
          termsAccepted: true,
          privacyAccepted: true,
        }),
      });
      const data = await res.json();

      if (data.hasActiveChallenge || data.code === "ACTIVE_CHALLENGE_EXISTS") {
        setNormalizedPhone(phoneCheck.e164);
        const serverSandbox = data.isSandbox === true;
        setIsSandbox(serverSandbox);
        setSandboxCode(serverSandbox && data.sandboxCode ? data.sandboxCode : null);
        if (typeof data.retryAfterSeconds === "number" && data.retryAfterSeconds > 0) {
          setResendCooldown(data.retryAfterSeconds);
        }
        setPhoneState("otp_sent");
        setOtpState("");
        return true;
      }

      if (!res.ok || !data.success) {
        if (typeof data.retryAfterSeconds === "number" && data.retryAfterSeconds > 0) {
          setResendCooldown(data.retryAfterSeconds);
        }
        throw new Error(
          data.message ||
            data.error?.message ||
            "Failed to send verification code. Please check your number."
        );
      }

      setNormalizedPhone(phoneCheck.e164);
      const serverSandbox = data.isSandbox === true;
      setIsSandbox(serverSandbox);
      setSandboxCode(serverSandbox && data.sandboxCode ? data.sandboxCode : null);
      setResendCooldown(data.retryAfterSeconds || 45);
      setPhoneState("otp_sent");
      setOtpState("");
      return true;
    } catch (err: unknown) {
      setPhoneState("idle");
      setPhoneError(err instanceof Error ? err.message : "Failed to initiate phone verification.");
      return false;
    }
  }, [countryCode, getFullName, intent, phone, phoneState, role]);

  const verifyOtp = React.useCallback(async (): Promise<string | null> => {
    if (phoneState === "verifying_otp") return null;
    setOtpError(null);

    const cleanOtp = otp.replace(/\D/g, "");
    if (cleanOtp.length !== 6) {
      setOtpError("Please enter the 6-digit verification code.");
      return null;
    }

    setPhoneState("verifying_otp");
    try {
      const res = await fetch("/api/auth/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: normalizedPhone,
          otp: cleanOtp,
          role,
          fullName: getFullName?.()?.trim() || undefined,
          intent,
          deferAccountCreation: true,
          termsAccepted: true,
          privacyAccepted: true,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.verificationProof) {
        throw new Error(
          data.message ||
            data.error?.message ||
            "Invalid verification code. Please check and try again."
        );
      }

      setVerificationProof(data.verificationProof);
      const serverSandbox = data.isSandbox === true || data.verificationMethod === "sandbox";
      setIsSandbox(serverSandbox);
      setVerificationStatus(
        data.phoneVerificationStatus || (serverSandbox ? "sandbox_verified" : "sms_verified")
      );
      setPhoneState("verified");
      return data.verificationProof;
    } catch (err: unknown) {
      setPhoneState("otp_sent");
      setOtpError(err instanceof Error ? err.message : "Verification failed. Please check the code.");
      return null;
    }
  }, [getFullName, intent, normalizedPhone, otp, phoneState, role]);

  return {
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
    setPhoneError,
    otpError,
    setOtpError,
    maskDisplayPhone,
    copySandboxOtp,
    sendOtp,
    verifyOtp,
    resetVerification,
  };
}
