"use client";

/**
 * Shared client-side registration validation & interrupted-registration draft helpers.
 * Security rule: NEVER persist passwords, OTP codes, or verification proof tokens in web storage.
 */

export type PublicRegistrationRole =
  | "worker"
  | "vendor"
  | "contractor"
  | "customer"
  | "institution";

export interface NonSensitiveRegistrationDraft {
  role: PublicRegistrationRole;
  fullName: string;
  countryCode: string;
  phone: string;
  email: string;
  savedAt: string;
}

const REG_DRAFT_STORAGE_KEY = "kaamsetu_registration_draft_v1";
const REG_DRAFT_TTL_MS = 30 * 60 * 1000; // 30 minutes
const ALLOWED_ROLES: readonly PublicRegistrationRole[] = [
  "worker",
  "vendor",
  "contractor",
  "customer",
  "institution",
];

export function loadRegistrationDraft(): NonSensitiveRegistrationDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(REG_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<NonSensitiveRegistrationDraft>;
    if (!parsed.savedAt) return null;
    const ageMs = Date.now() - Date.parse(parsed.savedAt);
    if (Number.isNaN(ageMs) || ageMs > REG_DRAFT_TTL_MS) {
      window.sessionStorage.removeItem(REG_DRAFT_STORAGE_KEY);
      return null;
    }
    const role = ALLOWED_ROLES.includes(parsed.role as PublicRegistrationRole)
      ? (parsed.role as PublicRegistrationRole)
      : "worker";
    const fullName = typeof parsed.fullName === "string" ? parsed.fullName : "";
    const phone = typeof parsed.phone === "string" ? parsed.phone : "";
    const email = typeof parsed.email === "string" ? parsed.email : "";
    const countryCode = typeof parsed.countryCode === "string" ? parsed.countryCode : "+91";

    if (!fullName && !phone && !email) return null;

    return {
      role,
      fullName,
      countryCode,
      phone,
      email,
      savedAt: parsed.savedAt,
    };
  } catch {
    return null;
  }
}

export function saveRegistrationDraft(draft: Omit<NonSensitiveRegistrationDraft, "savedAt">): void {
  if (typeof window === "undefined") return;
  try {
    if (!draft.fullName.trim() && !draft.phone.trim() && !draft.email.trim()) {
      window.sessionStorage.removeItem(REG_DRAFT_STORAGE_KEY);
      return;
    }
    const sanitized: NonSensitiveRegistrationDraft = {
      role: draft.role,
      fullName: draft.fullName.slice(0, 120),
      countryCode: draft.countryCode,
      phone: draft.phone.slice(0, 20),
      email: draft.email.slice(0, 160),
      savedAt: new Date().toISOString(),
    };
    window.sessionStorage.setItem(REG_DRAFT_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota errors in private browsing
  }
}

export function clearRegistrationDraft(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(REG_DRAFT_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export function validateRegistrationFullName(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return "Please enter your full name.";
  if (trimmed.length < 2) return "Full name must be at least 2 characters.";
  if (trimmed.length > 120) return "Full name must be under 120 characters.";
  return null;
}

export function validateOptionalEmailAddress(email: string): string | null {
  const trimmed = email.trim();
  if (!trimmed) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return "Enter a valid email address, or leave this field blank.";
  }
  return null;
}

export function validateRegistrationPassword(password: string): string | null {
  if (!password) return "Please create a password.";
  if (password.length < 8) return "Password must be at least 8 characters long.";
  return null;
}

export function validateRegistrationConfirmPassword(
  password: string,
  confirmPassword: string
): string | null {
  if (!confirmPassword) return "Please confirm your password.";
  if (password !== confirmPassword) return "Passwords do not match.";
  return null;
}
