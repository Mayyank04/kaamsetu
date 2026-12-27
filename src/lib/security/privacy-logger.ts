/**
 * KAAMSETU Privacy Logger & Diagnostic Masking Utility
 *
 * Ensures PII (phone numbers, email addresses, names) and secret material
 * (signing keys, service keys, OTPs) are NEVER exposed in application logs or test output.
 */

/**
 * Masks a phone number showing only the last 4 digits.
 * Example: "+919876543210" -> "******3210"
 */
export function maskPhone(phone?: string | null): string {
  if (!phone) return "[NO_PHONE]";
  const digits = phone.replace(/\D/g, "");
  if (digits.length <= 4) return "******";
  const last4 = digits.slice(-4);
  return `******${last4}`;
}

/**
 * Masks an email address showing only the initial character and domain.
 * Example: "artisan@kaamsetu.in" -> "a***@kaamsetu.in"
 */
export function maskEmail(email?: string | null): string {
  if (!email) return "[NO_EMAIL]";
  const parts = email.split("@");
  if (parts.length !== 2 || !parts[0]) return "***@***";
  const firstChar = parts[0].charAt(0);
  return `${firstChar}***@${parts[1]}`;
}

/**
 * Masks sensitive secret keys, OTPs, or auth tokens.
 */
export function maskSecret(secret?: string | null): string {
  if (!secret) return "[NOT_SET]";
  return "[REDACTED_SECRET]";
}

/**
 * Redacts PII (Indian/E.164 phone numbers, emails) and secret material (Bearer tokens, JWTs,
 * 6-digit OTPs, API keys) embedded inside free-form error strings or diagnostic messages.
 */
export function redactSensitiveString(input: string): string {
  if (!input || typeof input !== "string") return "";
  return input
    // Redact JWTs (three base64url segments starting with eyJ)
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, "[REDACTED_JWT]")
    // Redact Bearer / Basic authorization values
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, "$1 [REDACTED_TOKEN]")
    // Redact email addresses
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, (m) => maskEmail(m))
    // Redact E.164 or 10-digit Indian phone numbers
    .replace(/(?:\+91[\s-]?)?[6-9]\d{9}\b/g, (m) => maskPhone(m))
    // Redact labeled otp/code/token/secret query/KV pairs
    .replace(/\b(otp|code|token|secret|password|proof|api[_-]?key)\s*[:=]\s*["']?[^\s"',;}{]+["']?/gi, "$1=[REDACTED]");
}

const SENSITIVE_KEY_SUBSTRINGS = [
  "secret",
  "key",
  "token",
  "otp",
  "password",
  "authorization",
  "cookie",
  "proof",
  "signature",
  "aadhaar",
  "credential",
  "session",
  "recovery",
];

/**
 * Sanitizes an object or string by recursively masking known sensitive keys and patterns.
 */
export function sanitizeLogData(data: unknown): unknown {
  if (data === null || data === undefined) return data;
  if (typeof data === "string") return redactSensitiveString(data);
  if (data instanceof Error) {
    return {
      name: data.name,
      message: redactSensitiveString(data.message),
    };
  }
  if (typeof data !== "object") return data;

  if (Array.isArray(data)) {
    return data.map((item) => sanitizeLogData(item));
  }

  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
    const lowerKey = key.toLowerCase();
    if (lowerKey.includes("phone") || lowerKey.includes("mobile")) {
      sanitized[key] = typeof value === "string" ? maskPhone(value) : "[MASKED_PHONE]";
    } else if (lowerKey.includes("email")) {
      sanitized[key] = typeof value === "string" ? maskEmail(value) : "[MASKED_EMAIL]";
    } else if (SENSITIVE_KEY_SUBSTRINGS.some((sub) => lowerKey.includes(sub))) {
      sanitized[key] = maskSecret(typeof value === "string" ? value : "[OBJECT]");
    } else if (typeof value === "string") {
      sanitized[key] = redactSensitiveString(value);
    } else if (typeof value === "object" && value !== null) {
      sanitized[key] = sanitizeLogData(value);
    } else {
      sanitized[key] = value;
    }
  }

  return sanitized;
}

export const logger = {
  info(message: string, data?: unknown) {
    if (process.env.NODE_ENV !== "test") {
      console.log(
        JSON.stringify({
          level: "info",
          message: redactSensitiveString(message),
          ...(data !== undefined ? { data: sanitizeLogData(data) } : {}),
        })
      );
    }
  },
  warn(message: string, data?: unknown) {
    console.warn(
      JSON.stringify({
        level: "warn",
        message: redactSensitiveString(message),
        ...(data !== undefined ? { data: sanitizeLogData(data) } : {}),
      })
    );
  },
  error(message: string, data?: unknown) {
    console.error(
      JSON.stringify({
        level: "error",
        message: redactSensitiveString(message),
        ...(data !== undefined ? { data: sanitizeLogData(data) } : {}),
      })
    );
  },
};
