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
