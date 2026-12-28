import { z } from "zod";
import { assertCryptographicKeyQuality } from "./crypto/key-validator";
import { SITE_CONFIG, getCanonicalAppUrl } from "./config/site";

export { getCanonicalAppUrl };

/**
 * Normalizes blank environment strings ("") to undefined so optional URL/secret fields
 * do not fail Zod validation when hosting platforms inject empty placeholders.
 */
export function emptyToUndefined(value: unknown): unknown {
  if (typeof value === "string" && value.trim().length === 0) {
    return undefined;
  }
  return value;
}

const optionalUrl = (message?: string) =>
  z.preprocess(emptyToUndefined, z.string().url(message).optional());

const optionalNonEmptyString = (message?: string) =>
  z.preprocess(emptyToUndefined, z.string().min(1, message).optional());

const envSchema = z.object({
  // Supabase Configuration
  NEXT_PUBLIC_SUPABASE_URL: optionalUrl("NEXT_PUBLIC_SUPABASE_URL must be a valid URL"),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: optionalNonEmptyString("NEXT_PUBLIC_SUPABASE_ANON_KEY is required"),
  SUPABASE_SERVICE_ROLE_KEY: optionalNonEmptyString(),

  // Google Gemini API Configuration
  GEMINI_API_KEY: optionalNonEmptyString("GEMINI_API_KEY is required for voice and skill extraction"),
  GEMINI_MODEL: z.preprocess(
    emptyToUndefined,
    z.string().min(1).optional().default(SITE_CONFIG.defaultGeminiModel)
  ),

  // Deployment Environment Isolation: local | demo | production
  KAAMSETU_DEPLOYMENT_ENV: z
    .enum(["local", "demo", "production"])
    .optional()
    .default(process.env.NODE_ENV === "production" ? "production" : "local"),

  // Authentication Verification Mode: fail-closed 'sms' in production, 'sandbox' in dev/test or isolated demo
  PHONE_OTP_MODE: z
    .enum(["sandbox", "sms", "real"])
    .optional()
    .default(
      process.env.NODE_ENV === "production" && process.env.KAAMSETU_DEPLOYMENT_ENV !== "demo"
        ? "sms"
        : process.env.PHONE_OTP_MODE === "sandbox" || process.env.AUTH_VERIFICATION_MODE === "sandbox"
        ? "sandbox"
        : process.env.NODE_ENV === "production"
        ? "sms"
        : "sandbox"
    ),
  AUTH_VERIFICATION_MODE: z
    .enum(["sandbox", "sms", "real"])
    .default(
      process.env.NODE_ENV === "production" && process.env.KAAMSETU_DEPLOYMENT_ENV !== "demo"
        ? "sms"
        : process.env.PHONE_OTP_MODE === "sandbox" || process.env.AUTH_VERIFICATION_MODE === "sandbox"
        ? "sandbox"
        : process.env.NODE_ENV === "production"
        ? "sms"
        : "sandbox"
    ),

  // Optional server-configured sandbox verification code for controlled evaluation
  SANDBOX_OTP_CODE: z.string().optional().default("123456"),

  // Cryptographic Credential Signing
  CREDENTIAL_SIGNING_KEY: z.string().optional(),
  ACTIVE_SIGNING_KEY_VERSION: z.string().default("v1"),
  REVOKED_SIGNING_KEY_VERSIONS: z.string().default(""),

  // Rate Limiting Privacy & Key Material
  RATE_LIMIT_HMAC_SECRET: z.string().optional(),
  RATE_LIMIT_HMAC_SECRET_PREVIOUS: z.string().optional(),
  ENABLE_IN_MEMORY_RATE_LIMIT_MOCK: z.string().optional(),

  // Application
  NEXT_PUBLIC_APP_URL: z.preprocess(
    emptyToUndefined,
    z.string().url().default("http://localhost:3000")
  ),
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),
  // Demo Mode Flags (Deprecated & permanently disabled)
  ENABLE_DEMO_AUTH: z.string().optional().default("false"),
  NEXT_PUBLIC_ENABLE_DEMO_AUTH: z.string().optional().default("false"),
});

// Parse process.env with runtime safety
export function parseEnvironmentConfig(rawEnv: Record<string, string | undefined> = process.env) {
  const isProd = rawEnv.NODE_ENV === "production";
  const isDemo = rawEnv.KAAMSETU_DEPLOYMENT_ENV === "demo";
  const parsed = envSchema.safeParse({
    NEXT_PUBLIC_SUPABASE_URL: rawEnv.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: rawEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    SUPABASE_SERVICE_ROLE_KEY: rawEnv.SUPABASE_SERVICE_ROLE_KEY,
    GEMINI_API_KEY: rawEnv.GEMINI_API_KEY,
    GEMINI_MODEL: rawEnv.GEMINI_MODEL || SITE_CONFIG.defaultGeminiModel,
    KAAMSETU_DEPLOYMENT_ENV:
      rawEnv.KAAMSETU_DEPLOYMENT_ENV || (isProd ? "production" : "local"),
    PHONE_OTP_MODE:
      isProd && !isDemo
        ? "sms"
        : rawEnv.PHONE_OTP_MODE ||
          rawEnv.AUTH_VERIFICATION_MODE ||
          (isProd ? "sms" : "sandbox"),
    AUTH_VERIFICATION_MODE:
      isProd && !isDemo
        ? "sms"
        : rawEnv.PHONE_OTP_MODE ||
          rawEnv.AUTH_VERIFICATION_MODE ||
          (isProd ? "sms" : "sandbox"),
    SANDBOX_OTP_CODE: rawEnv.SANDBOX_OTP_CODE || "123456",
    CREDENTIAL_SIGNING_KEY: rawEnv.CREDENTIAL_SIGNING_KEY,
    ACTIVE_SIGNING_KEY_VERSION: rawEnv.ACTIVE_SIGNING_KEY_VERSION,
    REVOKED_SIGNING_KEY_VERSIONS: rawEnv.REVOKED_SIGNING_KEY_VERSIONS,
    RATE_LIMIT_HMAC_SECRET: rawEnv.RATE_LIMIT_HMAC_SECRET,
    RATE_LIMIT_HMAC_SECRET_PREVIOUS: rawEnv.RATE_LIMIT_HMAC_SECRET_PREVIOUS,
    ENABLE_IN_MEMORY_RATE_LIMIT_MOCK: rawEnv.ENABLE_IN_MEMORY_RATE_LIMIT_MOCK,
    NEXT_PUBLIC_APP_URL: rawEnv.NEXT_PUBLIC_APP_URL,
    NODE_ENV: rawEnv.NODE_ENV,
    ENABLE_DEMO_AUTH: "false",
    NEXT_PUBLIC_ENABLE_DEMO_AUTH: "false",
  });

  if (!parsed.success) {
    console.error(
      "❌ Invalid environment variables configuration:\n",
      JSON.stringify(parsed.error.format(), null, 2)
    );
    // Don't throw fatal error during build time if placeholders can serve as stubs
    if (isProd && !rawEnv.NEXT_PHASE) {
      throw new Error("Invalid environment configuration for production.");
    }
  }

  return parsed.success ? parsed.data : envSchema.parse({});
}

export const env = parseEnvironmentConfig();

/**
 * Validates that production environments never have insecure demo flags or stub keys enabled.
 */
export function validateEnvironmentSafety(): void {
  if (process.env.NODE_ENV === "production") {
    // Check that placeholder Supabase credentials are not masquerading as production
    if (
      process.env.NEXT_PUBLIC_SUPABASE_URL?.includes("placeholder") ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.includes("placeholder")
    ) {
      throw new Error(
        "FATAL SECURITY VIOLATION: Placeholder Supabase credentials cannot be used in production."
      );
    }

    // Validate Credential Signing Key Quality
    const activeVersion = process.env.ACTIVE_SIGNING_KEY_VERSION || "v1";
    const signingKey =
      process.env[`CREDENTIAL_SIGNING_KEY_${activeVersion.toUpperCase()}`] ||
      process.env.CREDENTIAL_SIGNING_KEY;
    assertCryptographicKeyQuality(signingKey, `CREDENTIAL_SIGNING_KEY (${activeVersion})`);

    // Validate Rate Limiting HMAC Secret Quality
    const rateLimitSecret = process.env.RATE_LIMIT_HMAC_SECRET;
    assertCryptographicKeyQuality(rateLimitSecret, "RATE_LIMIT_HMAC_SECRET");

    // Validate Payment Gateway Secret Quality if live payments enabled
    if (process.env.ENABLE_LIVE_PAYMENTS === "true") {
      const paymentSecret = process.env.PAYMENT_GATEWAY_SECRET || process.env.RAZORPAY_KEY_SECRET;
      assertCryptographicKeyQuality(paymentSecret, "PAYMENT_GATEWAY_SECRET");
    }

    if (
      process.env.ALLOW_INSECURE_SANDBOX_IN_PRODUCTION === "true" ||
      process.env.ENABLE_DEMO_AUTH === "true" ||
      process.env.NEXT_PUBLIC_ENABLE_DEMO_AUTH === "true"
    ) {
      throw new Error(
        "FATAL SECURITY VIOLATION: Sandbox or demo auth bypass flags cannot be enabled in production."
      );
    }
  }
}

/**
 * Explicitly distinguishes the three isolated operating environments:
 * - "local": Local development / automated tests (NODE_ENV !== "production")
 * - "demo": Isolated demonstration / staging deployment (KAAMSETU_DEPLOYMENT_ENV === "demo")
 * - "production": Live public production (strict fail-closed, no sandbox OTP ever)
 */
export function getDeploymentEnvironment(): "local" | "demo" | "production" {
  if (process.env.KAAMSETU_DEPLOYMENT_ENV === "demo") {
    return "demo";
  }
  if (process.env.NODE_ENV === "production") {
    return "production";
  }
  return "local";
}

export function isIsolatedDemoEnvironment(): boolean {
  return getDeploymentEnvironment() === "demo";
}

/**
 * Returns true ONLY when sandbox OTP testing is explicitly permitted by runtime policy.
 * Always returns false in live production (even if PHONE_OTP_MODE=sandbox is misconfigured).
 */
export function isSandboxOtpAllowed(): boolean {
  const deployEnv = getDeploymentEnvironment();
  if (deployEnv === "production") {
    return false;
  }
  const configuredMode =
    process.env.PHONE_OTP_MODE ||
    process.env.AUTH_VERIFICATION_MODE ||
    "sandbox";
  return configuredMode === "sandbox";
}

/**
 * Helper to check if actual production credentials are wired up
 */
export const isConfigured = {
  supabase:
    Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL) &&
    !process.env.NEXT_PUBLIC_SUPABASE_URL?.includes("placeholder") &&
    Boolean(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) &&
    !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.includes("placeholder"),
  get gemini(): boolean {
    const key = process.env.GEMINI_API_KEY?.trim();
    return Boolean(key && !key.includes("placeholder"));
  },
  twilio:
    Boolean(process.env.TWILIO_ACCOUNT_SID) &&
    !process.env.TWILIO_ACCOUNT_SID?.includes("placeholder") &&
    Boolean(process.env.TWILIO_AUTH_TOKEN) &&
    !process.env.TWILIO_AUTH_TOKEN?.includes("placeholder") &&
    Boolean(process.env.TWILIO_PHONE_NUMBER),
  sandboxAuth: isSandboxOtpAllowed(),
  demoAuth: false,
  demoAllowed: isIsolatedDemoEnvironment(),
};

export type EnvironmentProfile = "local" | "demo" | "production";

export interface BuildEnvValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  publicConfig: {
    appUrlValid: boolean;
    supabaseUrlValid: boolean;
    supabaseAnonKeyPresent: boolean;
    appRelease: string;
  };
}

export interface RuntimeEnvValidationResult {
  profile: EnvironmentProfile;
  valid: boolean;
  errors: string[];
  warnings: string[];
  providers: {
    supabase: boolean;
    smsTwilio: boolean;
    indiaDltConfigured: boolean;
    gemini: boolean;
    razorpayLive: boolean;
    email: boolean;
    opsAlertWebhook: boolean;
  };
}

function isNonPlaceholder(value?: string): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  return !/placeholder|your-|replace-with|generate-at-least/i.test(trimmed);
}

/**
 * Validates ONLY build-time public configuration required for `next build`
 * without requiring server-only runtime secrets during container/CI builds.
 */
export function validateBuildEnvironment(
  rawEnv: Record<string, string | undefined> = process.env
): BuildEnvValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  let appUrlValid = false;
  const rawAppUrl = rawEnv.NEXT_PUBLIC_APP_URL?.trim() || "https://www.kaamsetu.cv";
  try {
    const u = new URL(rawAppUrl);
    appUrlValid = u.protocol === "https:" || u.hostname === "localhost" || u.hostname === "127.0.0.1";
    if (!appUrlValid) errors.push("NEXT_PUBLIC_APP_URL must use https:// (or http://localhost in development).");
  } catch {
    errors.push("NEXT_PUBLIC_APP_URL is not a valid URL.");
  }

  let supabaseUrlValid = false;
  if (rawEnv.NEXT_PUBLIC_SUPABASE_URL?.trim()) {
    try {
      const su = new URL(rawEnv.NEXT_PUBLIC_SUPABASE_URL.trim());
      supabaseUrlValid = su.protocol === "https:" || su.hostname === "localhost" || su.hostname === "127.0.0.1";
      if (!supabaseUrlValid) errors.push("NEXT_PUBLIC_SUPABASE_URL must use https:// or local loopback.");
    } catch {
      errors.push("NEXT_PUBLIC_SUPABASE_URL is not a valid URL.");
    }
  } else {
    warnings.push("NEXT_PUBLIC_SUPABASE_URL is unset at build time (expected if injected strictly at runtime).");
  }

  const supabaseAnonKeyPresent = Boolean(rawEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim());
  if (!supabaseAnonKeyPresent) {
    warnings.push("NEXT_PUBLIC_SUPABASE_ANON_KEY is unset at build time.");
  }

  if (rawEnv.NEXT_PUBLIC_ENABLE_DEMO_AUTH === "true") {
    errors.push("NEXT_PUBLIC_ENABLE_DEMO_AUTH=true is forbidden.");
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    publicConfig: {
      appUrlValid,
      supabaseUrlValid,
      supabaseAnonKeyPresent,
      appRelease:
        rawEnv.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) ||
        rawEnv.NEXT_PUBLIC_APP_RELEASE ||
        "local-build",
    },
  };
}

/**
 * Validates server-side runtime configuration separately from build-time config.
 * Never returns or logs raw secret values.
 */
export function validateRuntimeEnvironment(
  profile?: EnvironmentProfile,
  rawEnv: Record<string, string | undefined> = process.env
): RuntimeEnvValidationResult {
  const resolvedProfile: EnvironmentProfile =
    profile ||
    (rawEnv.KAAMSETU_DEPLOYMENT_ENV === "demo"
      ? "demo"
      : rawEnv.KAAMSETU_DEPLOYMENT_ENV === "production" || rawEnv.NODE_ENV === "production"
      ? "production"
      : "local");

  const errors: string[] = [];
  const warnings: string[] = [];

  const supabaseConfigured =
    isNonPlaceholder(rawEnv.NEXT_PUBLIC_SUPABASE_URL) &&
    isNonPlaceholder(rawEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY) &&
    isNonPlaceholder(rawEnv.SUPABASE_SERVICE_ROLE_KEY);

  const smsTwilio =
    isNonPlaceholder(rawEnv.TWILIO_ACCOUNT_SID) &&
    isNonPlaceholder(rawEnv.TWILIO_AUTH_TOKEN) &&
    isNonPlaceholder(rawEnv.TWILIO_PHONE_NUMBER);

  const indiaDltConfigured =
    isNonPlaceholder(rawEnv.TWILIO_DLT_ENTITY_ID) &&
    isNonPlaceholder(rawEnv.TWILIO_DLT_TEMPLATE_ID);

  const gemini = isNonPlaceholder(rawEnv.GEMINI_API_KEY);
  const razorpayLive =
    rawEnv.ENABLE_LIVE_PAYMENTS === "true" &&
    isNonPlaceholder(rawEnv.RAZORPAY_KEY_ID) &&
    isNonPlaceholder(rawEnv.RAZORPAY_KEY_SECRET) &&
    isNonPlaceholder(rawEnv.RAZORPAY_WEBHOOK_SECRET);
  const email = isNonPlaceholder(rawEnv.SMTP_HOST) || isNonPlaceholder(rawEnv.RESEND_API_KEY);
  const opsAlertWebhook = isNonPlaceholder(rawEnv.OPS_ALERT_WEBHOOK_URL);

  // Validate cryptographic signing secrets on demo & production
  if (resolvedProfile === "demo" || resolvedProfile === "production") {
    try {
      assertCryptographicKeyQuality(rawEnv.RATE_LIMIT_HMAC_SECRET, "RATE_LIMIT_HMAC_SECRET");
    } catch (e) {
      errors.push(e instanceof Error ? e.message : "RATE_LIMIT_HMAC_SECRET failed quality validation.");
    }
    const activeVersion = rawEnv.ACTIVE_SIGNING_KEY_VERSION || "v1";
    const signingKey =
      rawEnv[`CREDENTIAL_SIGNING_KEY_${activeVersion.toUpperCase()}`] ||
      rawEnv.CREDENTIAL_SIGNING_KEY;
    try {
      assertCryptographicKeyQuality(signingKey, `CREDENTIAL_SIGNING_KEY (${activeVersion})`);
    } catch (e) {
      errors.push(e instanceof Error ? e.message : "CREDENTIAL_SIGNING_KEY failed quality validation.");
    }
  }

  if (resolvedProfile === "production") {
    if (!supabaseConfigured) {
      errors.push(
        "Production runtime requires non-placeholder NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY."
      );
    }
    if (rawEnv.ENABLE_IN_MEMORY_RATE_LIMIT_MOCK === "true") {
      errors.push("ENABLE_IN_MEMORY_RATE_LIMIT_MOCK=true is forbidden in production (must use durable PostgreSQL rate limiting).");
    }
    if (
      rawEnv.ALLOW_INSECURE_SANDBOX_IN_PRODUCTION === "true" ||
      rawEnv.ENABLE_DEMO_AUTH === "true" ||
      rawEnv.NEXT_PUBLIC_ENABLE_DEMO_AUTH === "true"
    ) {
      errors.push("Demo or sandbox bypass flags are strictly forbidden in production.");
    }
    if (
      rawEnv.PHONE_OTP_MODE === "sandbox" ||
      rawEnv.AUTH_VERIFICATION_MODE === "sandbox"
    ) {
      errors.push("Production must not set PHONE_OTP_MODE=sandbox or AUTH_VERIFICATION_MODE=sandbox.");
    }
    if (!smsTwilio) {
      errors.push(
        "Production SMS OTP requires TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_PHONE_NUMBER."
      );
    }
    if (rawEnv.INDIA_DLT_REQUIRED !== "false" && !indiaDltConfigured) {
      errors.push(
        "India TRAI DLT compliance requires TWILIO_DLT_ENTITY_ID and TWILIO_DLT_TEMPLATE_ID before production SMS delivery."
      );
    }
    if (rawEnv.ENABLE_LIVE_PAYMENTS === "true" && !razorpayLive) {
      errors.push(
        "ENABLE_LIVE_PAYMENTS=true requires RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, and RAZORPAY_WEBHOOK_SECRET."
      );
    }
    if (!opsAlertWebhook) {
      warnings.push("OPS_ALERT_WEBHOOK_URL is not configured; critical production alerts will only be emitted to structured logs.");
    }
    if (!email) {
      warnings.push("No outbound email provider (SMTP_HOST or RESEND_API_KEY) configured for optional email notifications.");
    }
  } else {
    if (!supabaseConfigured) {
      warnings.push(`Supabase live project is not configured in ${resolvedProfile} mode.`);
    }
  }

  return {
    profile: resolvedProfile,
    valid: errors.length === 0,
    errors,
    warnings,
    providers: {
      supabase: supabaseConfigured,
      smsTwilio,
      indiaDltConfigured,
      gemini,
      razorpayLive,
      email,
      opsAlertWebhook,
    },
  };
}
