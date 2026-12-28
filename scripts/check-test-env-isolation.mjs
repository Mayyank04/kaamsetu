#!/usr/bin/env node
/**
 * KAAMSETU — Test Environment Production-Data Isolation Guard (Phase 21)
 *
 * Ensures automated unit, integration, security, and E2E test runs CANNOT
 * connect to production Supabase/PostgreSQL databases or trigger live paid
 * external providers (Twilio SMS, Razorpay live billing, Gemini live quota).
 */

import fs from "node:fs";
import path from "node:path";

const REPORT_DIR = path.join(process.cwd(), "reports", "qa");
const ALLOWED_LOCAL_HOSTS = new Set([
  "localhost",
  "127.0.0.1",
  "::1",
  "postgres",
  "db",
  "placeholder.supabase.co",
  "test.supabase.local",
]);

function isAllowedTestUrl(rawUrl) {
  if (!rawUrl || !rawUrl.trim()) return true;
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    if (ALLOWED_LOCAL_HOSTS.has(host)) return true;
    if (host.endsWith(".local") || host.endsWith(".test") || host.endsWith(".internal")) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * @param {Record<string, string | undefined>} [env]
 */
export function evaluateTestEnvIsolation(env = process.env) {
  const violations = [];

  if ((env.KAAMSETU_DEPLOYMENT_ENV || "").toLowerCase() === "production") {
    violations.push("KAAMSETU_DEPLOYMENT_ENV must not be 'production' during automated QA runs.");
  }
  if ((env.VERCEL_ENV || "").toLowerCase() === "production") {
    violations.push("VERCEL_ENV must not be 'production' during automated QA runs.");
  }

  for (const key of ["DATABASE_URL", "DIRECT_URL", "KAAMSETU_TEST_POSTGRES_URL"]) {
    if (env[key] && !isAllowedTestUrl(env[key])) {
      violations.push(`${key} points to a non-isolated host; automated tests may only target disposable local/container PostgreSQL.`);
    }
  }

  if (env.NEXT_PUBLIC_SUPABASE_URL && !isAllowedTestUrl(env.NEXT_PUBLIC_SUPABASE_URL)) {
    violations.push(
      `NEXT_PUBLIC_SUPABASE_URL (${new URL(env.NEXT_PUBLIC_SUPABASE_URL).hostname}) points to a live/remote Supabase project; use an isolated placeholder or local Supabase URL in tests.`
    );
  }

  const otpMode = (env.PHONE_OTP_MODE || env.AUTH_VERIFICATION_MODE || "sandbox").toLowerCase();
  if (
    env.TWILIO_ACCOUNT_SID &&
    /^AC[0-9a-fA-F]{32}$/.test(env.TWILIO_ACCOUNT_SID) &&
    !env.TWILIO_ACCOUNT_SID.toLowerCase().includes("00000000") &&
    otpMode !== "sandbox"
  ) {
    violations.push("Live Twilio Account SID detected while PHONE_OTP_MODE is not 'sandbox'.");
  }

  if (env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_ID.startsWith("rzp_live_")) {
    violations.push("Live Razorpay key (rzp_live_*) is forbidden inside automated test environments.");
  }

  if (env.STRIPE_SECRET_KEY && env.STRIPE_SECRET_KEY.startsWith("sk_live_")) {
    violations.push("Live Stripe key (sk_live_*) is forbidden inside automated test environments.");
  }

  if (env.GEMINI_API_KEY && /^AIza[0-9A-Za-z_-]{30,}$/.test(env.GEMINI_API_KEY)) {
    violations.push("Live Gemini API key detected in automated test environment; unset or stub for isolated QA.");
  }

  return {
    passed: violations.length === 0,
    checkedAt: new Date().toISOString(),
    deploymentEnv: env.KAAMSETU_DEPLOYMENT_ENV || "unset",
    nodeEnv: env.NODE_ENV || "unset",
    violations,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const result = evaluateTestEnvIsolation(process.env);
  fs.mkdirSync(REPORT_DIR, { recursive: true });
  fs.writeFileSync(
    path.join(REPORT_DIR, "test-env-isolation.json"),
    JSON.stringify(result, null, 2)
  );

  if (!result.passed) {
    console.error("✗ [TEST ENV ISOLATION FAILED] Refusing to run QA against non-isolated/production environment:");
    for (const v of result.violations) console.error("  -", v);
    process.exit(1);
  }
  console.log("✓ [TEST ENV ISOLATION] Automated test environment is strictly isolated from production data and live paid providers.");
}
