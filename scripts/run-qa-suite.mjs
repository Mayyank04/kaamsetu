#!/usr/bin/env node
/**
 * KAAMSETU 2.0 — Canonical Automated QA & Coverage Runner (Phase 21)
 *
 * Enforces strict production-data isolation BEFORE running any suite,
 * consolidates unit / security / integration / coverage buckets cleanly,
 * and writes machine-readable JUnit XML + LCOV/JSON-summary artifacts
 * into `reports/qa/`.
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { evaluateTestEnvIsolation } from "./check-test-env-isolation.mjs";

const ROOT = process.cwd();
const REPORT_DIR = path.join(ROOT, "reports", "qa");
fs.mkdirSync(REPORT_DIR, { recursive: true });

const SUITES = {
  unit: [
    "test/phase-02-architecture-boundaries.test.ts",
    "test/phase-07-design-system.test.ts",
    "test/phase-08-public-website.test.ts",
    "test/phase-09-registration-onboarding.test.ts",
    "test/phase-10-worker-identity.test.ts",
    "test/phase-11-professional-marketplace.test.ts",
    "test/phase-12-customer-bookings.test.ts",
    "test/phase-13-contractor-workforce.test.ts",
    "test/phase-14-institutional-verification.test.ts",
    "test/phase-15-vendor-ecosystem.test.ts",
    "test/phase-16-ai-voice-translation.test.ts",
    "test/phase-20-performance-platform.test.ts",
    "test/phase-37-architecture-modernization.test.ts",
    "test/phase-50-production-hardening.test.ts",
    "test/phase-51-full-product-transformation.test.ts",
    "test/phase-52-independent-audit.test.ts",
    "test/phase-53-phone-verified-registration.test.ts",
    "test/phase-54-find-professionals.test.ts",
    "test/phase-54-1-onboarding-modal-registration.test.ts",
    "test/project-rebirth-recovery.test.ts",
    "test/ux-landing-header-regression.test.ts",
  ],
  security: [
    "test/phase-04-authentication-security.test.ts",
    "test/phase-05-authorization-isolation.test.ts",
    "test/phase-06-application-security.test.ts",
    "test/phase-17-financial-integrity.test.ts",
    "test/phase-18-admin-governance.test.ts",
    "test/phase-19-privacy-accessibility.test.ts",
    "test/phase-21-api-contracts-security.test.ts",
    "test/phase-22-production-infrastructure.test.ts",
    "test/phase-23-controlled-deployment.test.ts",
  ],
  integration: [
    "test/phase-03-database-integrity.test.ts",
    "test/phase-21-db-concurrency-rls-integration.test.ts",
  ],
};

function buildIsolatedTestEnv() {
  const cleanEnv = { ...process.env };
  // Strip any accidental live production or paid external credentials from developer shells
  for (const key of [
    "DATABASE_URL",
    "DIRECT_URL",
    "TWILIO_ACCOUNT_SID",
    "TWILIO_AUTH_TOKEN",
    "TWILIO_PHONE_NUMBER",
    "RAZORPAY_KEY_ID",
    "RAZORPAY_KEY_SECRET",
    "STRIPE_SECRET_KEY",
    "GEMINI_API_KEY",
    "RESEND_API_KEY",
    "SMTP_PASS",
    "VERCEL_ENV",
  ]) {
    delete cleanEnv[key];
  }

  const isolated = {
    ...cleanEnv,
    NODE_ENV: "test",
    KAAMSETU_DEPLOYMENT_ENV: "local",
    PHONE_OTP_MODE: "sandbox",
    AUTH_VERIFICATION_MODE: "sandbox",
    SANDBOX_OTP_CODE: "123456",
    ENABLE_IN_MEMORY_RATE_LIMIT_MOCK: "true",
    NEXT_PUBLIC_SUPABASE_URL: "https://placeholder.supabase.co",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "placeholder-anon-key-isolated-qa",
    SUPABASE_SERVICE_ROLE_KEY: "placeholder-service-key-isolated-qa",
    RATE_LIMIT_HMAC_SECRET:
      "4f8c1d9e2a7b6c5d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d",
    CREDENTIAL_SIGNING_KEY:
      "9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b9c8d7e6f5a4b3c2d1e0f9a8b",
    PAYMENT_GATEWAY_SECRET:
      "1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d",
  };

  const guard = evaluateTestEnvIsolation(isolated);
  if (!guard.passed) {
    console.error("✗ [QA ISOLATION GUARD] Refusing to execute suite:", guard.violations);
    process.exit(1);
  }
  return isolated;
}

function runSuiteWithJunit(name, files, env) {
  const junitPath = path.join(REPORT_DIR, `${name}-junit.xml`);
  const tsxBin = path.join(ROOT, "node_modules", ".bin", "tsx");
  const args = [
    "--test",
    "--test-reporter=spec",
    "--test-reporter-destination=stdout",
    "--test-reporter=junit",
    `--test-reporter-destination=${junitPath}`,
    ...files,
  ];
  console.log(`\n[QA:${name.toUpperCase()}] Running ${files.length} test files (JUnit -> ${path.relative(ROOT, junitPath)})...`);
  const res = spawnSync(tsxBin, args, {
    cwd: ROOT,
    env,
    stdio: "inherit",
  });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

function runCoverage(env) {
  const c8Bin = path.join(ROOT, "node_modules", ".bin", "c8");
  const tsxBin = path.join(ROOT, "node_modules", ".bin", "tsx");
  const covDir = path.join(REPORT_DIR, "coverage");
  fs.mkdirSync(covDir, { recursive: true });

  // Critical deterministic domain, security, financial, resilience & validation modules
  const criticalIncludes = [
    "src/lib/security/redirect.ts",
    "src/lib/security/csrf.ts",
    "src/lib/security/csp.ts",
    "src/lib/security/sanitize.ts",
    "src/lib/security/ssrf.ts",
    "src/lib/billing/currency-math.ts",
    "src/lib/network/resilient-mutation.ts",
    "src/lib/geo/geographic-authorization-service.ts",
    "src/lib/worker/trust-tier.ts",
    "src/lib/crypto/credential-signing.ts",
  ];

  const coverageTests = [
    "test/phase-04-authentication-security.test.ts",
    "test/phase-06-application-security.test.ts",
    "test/phase-11-professional-marketplace.test.ts",
    "test/phase-17-financial-integrity.test.ts",
    "test/phase-20-performance-platform.test.ts",
    "test/phase-21-api-contracts-security.test.ts",
  ];

  const c8Args = [
    "--reporter=text",
    "--reporter=lcov",
    "--reporter=json-summary",
    `--reports-dir=${covDir}`,
    "--all",
    "--check-coverage",
    "--lines=70",
    "--functions=75",
    "--branches=65",
    ...criticalIncludes.flatMap((inc) => ["--include", inc]),
    tsxBin,
    "--test",
    ...coverageTests,
  ];

  console.log(`\n[QA:COVERAGE] Measuring V8 coverage across ${criticalIncludes.length} critical security/financial/domain modules...`);
  const res = spawnSync(c8Bin, c8Args, {
    cwd: ROOT,
    env,
    stdio: "inherit",
  });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

function main() {
  const mode = process.argv[2];
  const env = buildIsolatedTestEnv();

  if (mode === "unit" || mode === "security" || mode === "integration") {
    runSuiteWithJunit(mode, SUITES[mode], env);
    if (mode === "security") {
      console.log("\n[QA:CRYPTO] Running 16 cryptographic credential & key-rotation scenarios...");
      const tsxBin = path.join(ROOT, "node_modules", ".bin", "tsx");
      const cryptoRes = spawnSync(tsxBin, ["test/credential-signature.test.ts"], {
        cwd: ROOT,
        env,
        stdio: "inherit",
      });
      if (cryptoRes.status !== 0) process.exit(cryptoRes.status ?? 1);
    }
    return;
  }

  if (mode === "coverage") {
    runCoverage(env);
    return;
  }

  console.error("Usage: node scripts/run-qa-suite.mjs <unit|security|integration|coverage>");
  process.exit(1);
}

main();
