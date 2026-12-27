/**
 * KAAMSETU 2.0 — Phase 03 Database Integrity, Migration Reconciliation & RLS Regression Suite
 *
 * Verifies:
 * 1. Static migration ordering, PII policy guards, and TypeScript schema-drift alignment
 * 2. Live disposable PostgreSQL execution (when local Postgres binaries are available):
 *    - Empty DB: all 49 SQL migrations apply cleanly with 0 errors
 *    - Upgrade DB: pre-existing Phase-40 schema + legacy rows upgrade through Migration 49 without data loss
 *    - 100% RLS coverage (120/120 tables), 0 SECURITY DEFINER functions missing search_path,
 *      0 anon/PUBLIC EXECUTE grants on SECURITY DEFINER functions
 *    - All 10 behavioral tests: normalized E.164 phone uniqueness, nullable case-insensitive email,
 *      profiles PII lockdown, draft worker isolation, booking tenant isolation, Storage RLS on both
 *      portfolio-images & worker-avatars, atomic OTP consumption, durable verification-proof replay RPC,
 *      zero-commission + anti-self-booking + strict booking state machine, and anti-privilege-escalation
 * 3. Runtime verification-proof single-use consumption, phone binding, signature verification, and
 *    strict live production fail-closed behavior
 * 4. Database query schema reconciliation (worker opportunities & marketplace live Supabase filters)
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  findPgBin,
  runStaticMigrationAndDriftAudit,
  runLivePostgresVerification,
} from "../scripts/verify-migrations.mjs";
import {
  signPhoneVerificationProof,
  consumePhoneVerificationProofAsync,
} from "../src/lib/auth/otp-service";

const ROOT = process.cwd();

describe("Phase 03 — 1. Static Migration Ordering, PII Policy Guard & Schema-Drift Detection", () => {
  it("passes static migration integrity and TypeScript database.types.ts alignment", () => {
    const res = runStaticMigrationAndDriftAudit();
    assert.ok(res.migrationCount >= 49, `Expected >= 49 migrations, found ${res.migrationCount}`);
    assert.strictEqual(res.errors.length, 0, `Migration audit errors:\n${res.errors.join("\n")}`);
    assert.strictEqual(res.passed, true);
  });
});

interface LivePgVerificationReport {
  executedAt: string;
  emptyDb: {
    total: number;
    passed: number;
    failed: Array<{ file: string; error: string }>;
    catalog: {
      tablesTotal: number;
      tablesRlsOn: number;
      tablesRlsOff: string[];
      secdefNoSearchPath: string[];
      publicExecSecdef: string[];
      appRoles: string[];
      storageBuckets: string[];
      storagePoliciesCount: number;
      publicPoliciesCount: number;
      zeroCommissionCheckExists: boolean;
    };
  };
  upgradeDb: {
    splitIndex: number;
    seededPreserved: boolean;
    failed: Array<{ phase: string; file: string; error: string }>;
    checks: {
      profilesCount: number;
      workerNormalizedPhone: string;
      customerNormalizedPhone: string;
      bookingCommission: string;
      tablesRlsOff: string[];
    };
  };
  behavioralTests: Array<{
    name: string;
    passed: boolean;
    detail?: string;
    error?: string;
  }>;
  passed: boolean;
}

describe("Phase 03 — 2. Live Disposable PostgreSQL Empty-DB, Upgrade-DB & RLS Behavioral Suite", () => {
  it("passes full empty-DB, upgrade-DB, catalog security audit & 10 behavioral tests against real Postgres", (t) => {
    const pgBin = findPgBin();
    if (!pgBin) {
      t.skip("Local PostgreSQL binaries (initdb/pg_ctl/psql) are not installed on this runner.");
      return;
    }

    const report = runLivePostgresVerification() as unknown as LivePgVerificationReport;
    assert.strictEqual(
      report.emptyDb.failed.length,
      0,
      `Empty DB migration failures: ${JSON.stringify(report.emptyDb.failed)}`
    );
    assert.strictEqual(report.emptyDb.passed, report.emptyDb.total);
    assert.deepStrictEqual(report.emptyDb.catalog.tablesRlsOff, []);
    assert.deepStrictEqual(report.emptyDb.catalog.secdefNoSearchPath, []);
    assert.deepStrictEqual(report.emptyDb.catalog.publicExecSecdef, []);
    assert.strictEqual(report.emptyDb.catalog.zeroCommissionCheckExists, true);
    assert.deepStrictEqual(report.emptyDb.catalog.storageBuckets, ["portfolio-images", "worker-avatars"]);
    assert.ok(report.emptyDb.catalog.storagePoliciesCount >= 8);

    assert.strictEqual(
      report.upgradeDb.failed.length,
      0,
      `Upgrade DB failures: ${JSON.stringify(report.upgradeDb.failed)}`
    );
    assert.strictEqual(report.upgradeDb.seededPreserved, true);
    assert.strictEqual(report.upgradeDb.checks.workerNormalizedPhone, "+919876500001");
    assert.strictEqual(report.upgradeDb.checks.customerNormalizedPhone, "+919876500002");
    assert.strictEqual(report.upgradeDb.checks.bookingCommission, "0.00");

    assert.ok(
      report.behavioralTests.length >= 12,
      `Expected at least 12 live behavioral tests, got ${report.behavioralTests.length}`
    );
    for (const testCase of report.behavioralTests) {
      assert.strictEqual(
        testCase.passed,
        true,
        `Behavioral test failed: ${testCase.name} -> ${testCase.error || ""}`
      );
    }
    assert.strictEqual(report.passed, true);
  });
});

describe("Phase 03 — 3. Verification Proof Single-Use Replay & Strict Production Fail-Closed", () => {
  it("consumes a valid proof exactly once, blocks replay, blocks wrong phone, and blocks forged signatures", async () => {
    const phone = "+919876501234";
    const proof = signPhoneVerificationProof({
      phone,
      intent: "registration",
      verificationMethod: "sandbox",
      phoneVerified: false,
      phoneVerificationStatus: "sandbox_verified",
    });

    // Wrong phone binding must fail without consuming valid proof
    const wrongPhone = await consumePhoneVerificationProofAsync(proof, "+919876509999");
    assert.strictEqual(wrongPhone.valid, false);

    // Forged signature must fail
    const forged = await consumePhoneVerificationProofAsync(`${proof}tampered`, phone);
    assert.strictEqual(forged.valid, false);

    // Valid first consumption succeeds
    const first = await consumePhoneVerificationProofAsync(proof, phone);
    assert.strictEqual(first.valid, true);
    assert.strictEqual(first.phoneVerificationStatus, "sandbox_verified");

    // Second consumption (replay) must fail
    const replay = await consumePhoneVerificationProofAsync(proof, phone);
    assert.strictEqual(replay.valid, false);
    assert.match(replay.error || "", /already been used/i);
  });

  it("fails closed in strict live production when durable proof storage is unavailable", async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevDeployEnv = process.env.KAAMSETU_DEPLOYMENT_ENV;
    const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    try {
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";
      process.env.KAAMSETU_DEPLOYMENT_ENV = "live";
      delete process.env.NEXT_PUBLIC_SUPABASE_URL;
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;

      const phone = "+919876504321";
      const proof = signPhoneVerificationProof({
        phone,
        intent: "registration",
        verificationMethod: "sms",
        phoneVerified: true,
        phoneVerificationStatus: "sms_verified",
      });

      const res = await consumePhoneVerificationProofAsync(proof, phone);
      assert.strictEqual(res.valid, false);
      assert.match(res.error || "", /unavailable|replay/i);
    } finally {
      if (prevNodeEnv === undefined) delete (process.env as Record<string, string | undefined>).NODE_ENV;
      else (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
      if (prevDeployEnv === undefined) delete process.env.KAAMSETU_DEPLOYMENT_ENV;
      else process.env.KAAMSETU_DEPLOYMENT_ENV = prevDeployEnv;
      if (prevUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
      else process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl;
      if (prevKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      else process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey;
    }
  });
});

describe("Phase 03 — 4. Schema-to-Code Query Alignment Verification", () => {
  it("uses reconciled worker_profiles, occupations, and skills columns in /api/worker/opportunities", () => {
    const src = fs.readFileSync(
      path.join(ROOT, "src/app/api/worker/opportunities/route.ts"),
      "utf8"
    );
    assert.ok(!src.includes("operating_city"), "Obsolete column operating_city must not appear");
    assert.ok(!src.includes("experience_years"), "Obsolete column experience_years must not appear");
    assert.ok(!src.includes("title_en"), "Obsolete column title_en must not appear");
    assert.ok(!src.includes("name_en"), "Obsolete column name_en must not appear");
    assert.ok(src.includes("years_experience"));
  });

  it("applies categorySlug, subcategory, phoneVerificationStatus, and skill filters in live Supabase queries", () => {
    const src = fs.readFileSync(
      path.join(ROOT, "src/lib/supabase/db/profiles.ts"),
      "utf8"
    );
    const liveBranchIdx = src.indexOf("export async function getPublishedWorkerProfiles");
    assert.ok(liveBranchIdx !== -1, "getPublishedWorkerProfiles must exist");
    const liveBranch = src.slice(liveBranchIdx);
    assert.ok(liveBranch.includes('query.eq("category_slug", filters.categorySlug)'), "Live Supabase query must filter by category_slug");
    assert.ok(liveBranch.includes('query.contains("subcategories"'), "Live Supabase query must filter by subcategories");
    assert.ok(
      liveBranch.includes('query.in("phone_verification_status"') && liveBranch.includes('query.eq("phone_verification_status"'),
      "Live Supabase query must filter by phone_verification_status"
    );
    assert.ok(liveBranch.includes("filters.skill"), "Live Supabase query must filter by skill");
  });
});
