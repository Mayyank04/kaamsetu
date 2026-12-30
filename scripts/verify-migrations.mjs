#!/usr/bin/env node
/**
 * KAAMSETU 2.0 — Database Migration Verifier, Schema-Drift Detector & Live PostgreSQL RLS Runner
 *
 * Modes:
 *   node scripts/verify-migrations.mjs           -> Static migration/drift audit + Live PG tests if initdb available
 *   node scripts/verify-migrations.mjs --static  -> Static migration & TypeScript schema-drift check only (CI-safe)
 *   node scripts/verify-migrations.mjs --live    -> Requires local PostgreSQL binaries (initdb/pg_ctl/psql)
 */

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const ROOT = process.cwd();
const MIGRATIONS_DIR = path.join(ROOT, "supabase/migrations");
const TYPES_FILE = path.join(ROOT, "src/types/database.types.ts");

export function findPgBin() {
  const candidates = [];

  // Dynamic scan for Linux Debian/Ubuntu versioned PostgreSQL installs (e.g., /usr/lib/postgresql/18/bin, 17, 16, 15)
  const linuxPgRoot = "/usr/lib/postgresql";
  if (fs.existsSync(linuxPgRoot)) {
    try {
      const versions = fs
        .readdirSync(linuxPgRoot)
        .filter((v) => /^\d+(\.\d+)?$/.test(v))
        .sort((a, b) => Number.parseFloat(b) - Number.parseFloat(a));
      for (const v of versions) {
        candidates.push(path.join(linuxPgRoot, v, "bin"));
      }
    } catch {
      // ignore unreadable directory
    }
  }

  // Dynamic scan for Homebrew versioned PostgreSQL installs on macOS
  const brewOpt = "/opt/homebrew/opt";
  if (fs.existsSync(brewOpt)) {
    try {
      const pgDirs = fs
        .readdirSync(brewOpt)
        .filter((d) => /^postgresql(@\d+)?$/.test(d))
        .sort()
        .reverse();
      for (const d of pgDirs) {
        candidates.push(path.join(brewOpt, d, "bin"));
      }
    } catch {
      // ignore
    }
  }

  candidates.push("/opt/homebrew/bin", "/usr/local/bin", "/usr/bin");

  if (process.env.PATH) {
    for (const dir of process.env.PATH.split(path.delimiter)) {
      if (dir) candidates.push(dir);
    }
  }

  const seen = new Set();
  for (const dir of candidates) {
    if (seen.has(dir)) continue;
    seen.add(dir);
    if (
      fs.existsSync(path.join(dir, "initdb")) &&
      fs.existsSync(path.join(dir, "pg_ctl")) &&
      fs.existsSync(path.join(dir, "psql"))
    ) {
      return dir;
    }
  }
  return null;
}

const SUPABASE_STUB_SQL = `
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supabase_admin') THEN CREATE ROLE supabase_admin NOLOGIN SUPERUSER; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticator') THEN CREATE ROLE authenticator NOLOGIN NOINHERIT; END IF;
END $$;

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO anon;

CREATE SCHEMA IF NOT EXISTS auth;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS auth.users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE,
  phone TEXT UNIQUE,
  encrypted_password TEXT,
  raw_user_meta_data JSONB DEFAULT '{}'::jsonb,
  raw_app_meta_data JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE OR REPLACE FUNCTION auth.uid()
RETURNS UUID LANGUAGE sql STABLE AS $$
  SELECT NULLIF(
    COALESCE(
      current_setting('request.jwt.claim.sub', true),
      (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
    ),
    ''
  )::uuid;
$$;

CREATE OR REPLACE FUNCTION auth.role()
RETURNS TEXT LANGUAGE sql STABLE AS $$
  SELECT COALESCE(
    NULLIF(current_setting('request.jwt.claim.role', true), ''),
    NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
    current_user
  );
$$;

CREATE OR REPLACE FUNCTION auth.jwt()
RETURNS JSONB LANGUAGE sql STABLE AS $$
  SELECT COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb);
$$;

CREATE SCHEMA IF NOT EXISTS storage;
GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS storage.buckets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  public BOOLEAN DEFAULT false,
  file_size_limit BIGINT,
  allowed_mime_types TEXT[],
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS storage.objects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket_id TEXT REFERENCES storage.buckets(id),
  name TEXT,
  owner UUID,
  metadata JSONB,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO authenticated, service_role;
GRANT SELECT ON storage.objects TO anon;
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION storage.foldername(name TEXT)
RETURNS TEXT[] LANGUAGE sql IMMUTABLE AS $$
  SELECT string_to_array(regexp_replace(name, '^/+', ''), '/');
$$;
`;

export function runStaticMigrationAndDriftAudit() {
  const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort();
  const errors = [];
  const warnings = [];

  if (files.length < 49) {
    errors.push(`Expected >= 49 migrations, found ${files.length}`);
  }

  // Check duplicate numeric prefixes
  const seenPrefixes = new Map();
  for (const f of files) {
    const prefix = f.split("_")[0];
    if (seenPrefixes.has(prefix)) {
      errors.push(`Duplicate migration timestamp prefix '${prefix}': ${seenPrefixes.get(prefix)} & ${f}`);
    }
    seenPrefixes.set(prefix, f);
  }

  // Check latest migrations do NOT re-introduce USING (true) public SELECT on public.profiles
  for (const f of files) {
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, f), "utf8");
    if (
      f >= "20261118000001" &&
      /CREATE\s+POLICY[\s\S]{0,120}?ON\s+public\.profiles\s+FOR\s+SELECT[\s\S]{0,60}?USING\s*\(\s*true\s*\)/i.test(sql)
    ) {
      errors.push(`Dangerous public.profiles SELECT USING (true) policy detected in ${f}`);
    }
  }

  // Schema-drift check against src/types/database.types.ts
  const typesSrc = fs.readFileSync(TYPES_FILE, "utf8");
  const requiredTypeTokens = [
    'AppRole = "worker" | "vendor" | "customer" | "contractor" | "admin" | "institution"',
    "email_verified",
    "phone_e164",
    "category_slug",
    "platform_commission_amount",
    "otp_challenges",
    "consumed_verification_proofs",
    "service_coverage_areas",
    "supported_languages",
    "contractor_jobs",
    "vendors",
    "phone_uniqueness_audit",
    "verify_and_consume_otp",
    "consume_verification_proof",
    "user_sessions",
    "user_mfa_factors",
    "user_mfa_recovery_codes",
    "email_change_requests",
    "revoke_user_sessions",
    "financial_audit_events",
    "total_amount_paise",
    "worker_commission_paise",
    "admin_governance_audit_logs",
    "platform_feature_flags",
    "admin_dual_approval_requests",
    "user_consents",
    "privacy_data_requests",
  ];
  const missingTypeTokens = requiredTypeTokens.filter((tok) => !typesSrc.includes(tok));
  if (missingTypeTokens.length > 0) {
    errors.push(`Schema drift detected — missing tokens in src/types/database.types.ts: ${missingTypeTokens.join(", ")}`);
  }

  return {
    migrationCount: files.length,
    latestMigration: files[files.length - 1],
    errors,
    warnings,
    passed: errors.length === 0,
  };
}

function withDisposablePostgres(port, fn) {
  const pgBin = findPgBin();
  if (!pgBin) throw new Error("PostgreSQL binaries (initdb/pg_ctl/psql) not found.");

  const dataDir = `/tmp/kaamsetu-pg-verify-${port}-${Date.now()}`;
  const logFile = `${dataDir}.log`;
  const run = (bin, args, envExtra = {}) =>
    spawnSync(path.join(pgBin, bin), args, {
      encoding: "utf8",
      env: { ...process.env, PGOPTIONS: "--client-min-messages=warning", ...envExtra },
    });

  const psql = (sql, file = null) => {
    const args = ["-h", "127.0.0.1", "-p", String(port), "-d", "kaamsetu_verify", "-v", "ON_ERROR_STOP=1", "-q", "-t", "-A"];
    if (file) {
      args.push("-f", file);
      return run("psql", args);
    }
    return spawnSync(path.join(pgBin, "psql"), args, {
      encoding: "utf8",
      input: sql,
      env: { ...process.env, PGOPTIONS: "--client-min-messages=warning" },
    });
  };

  try {
    const init = run("initdb", ["-D", dataDir, "--auth=trust", "--encoding=UTF8", "--no-locale"]);
    if (init.status !== 0) throw new Error("initdb failed: " + init.stderr);

    const start = run("pg_ctl", [
      "-D",
      dataDir,
      "-l",
      logFile,
      "-o",
      `-p ${port} -k ${dataDir} -h 127.0.0.1 -c listen_addresses=127.0.0.1`,
      "start",
    ]);
    if (start.status !== 0) throw new Error("pg_ctl start failed: " + start.stderr);

    const cdb = run("createdb", ["-h", "127.0.0.1", "-p", String(port), "kaamsetu_verify"]);
    if (cdb.status !== 0) throw new Error("createdb failed: " + cdb.stderr);

    const stubPath = path.join(dataDir, "supabase_stub.sql");
    fs.writeFileSync(stubPath, SUPABASE_STUB_SQL);
    const stubRes = psql(null, stubPath);
    if (stubRes.status !== 0) throw new Error("Supabase stub failed: " + stubRes.stderr);

    return fn({ psql, dataDir });
  } finally {
    run("pg_ctl", ["-D", dataDir, "-m", "immediate", "stop"]);
    fs.rmSync(dataDir, { recursive: true, force: true });
    fs.rmSync(logFile, { force: true });
  }
}

export function runLivePostgresVerification() {
  const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort();
  const report = {
    executedAt: new Date().toISOString(),
    emptyDb: { total: files.length, passed: 0, failed: [], catalog: {} },
    upgradeDb: { splitIndex: 36, seededPreserved: false, failed: [], checks: {} },
    behavioralTests: [],
    passed: false,
  };

  // ---------------------------------------------------------------------------
  // SUITE A: EMPTY DISPOSABLE DATABASE (ALL 49 MIGRATIONS)
  // ---------------------------------------------------------------------------
  withDisposablePostgres(55433, ({ psql }) => {
    for (const f of files) {
      const res = psql(null, path.join(MIGRATIONS_DIR, f));
      if (res.status === 0) {
        report.emptyDb.passed++;
      } else {
        report.emptyDb.failed.push({ file: f, error: (res.stderr || "").trim() });
      }
    }

    const catRes = psql(`
      SELECT json_build_object(
        'tablesTotal', (SELECT count(*) FROM pg_tables WHERE schemaname = 'public'),
        'tablesRlsOn', (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity = true),
        'tablesRlsOff', COALESCE((SELECT json_agg(c.relname) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity = false), '[]'::json),
        'secdefNoSearchPath', COALESCE((SELECT json_agg(p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.prosecdef = true AND (p.proconfig IS NULL OR NOT EXISTS (SELECT 1 FROM unnest(p.proconfig) cfg WHERE cfg LIKE 'search_path=%'))), '[]'::json),
        'publicExecSecdef', COALESCE((SELECT json_agg(p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.prosecdef = true AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('public', p.oid, 'EXECUTE'))), '[]'::json),
        'appRoles', (SELECT json_agg(e.enumlabel ORDER BY e.enumsortorder) FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid WHERE t.typname = 'app_role'),
        'storageBuckets', (SELECT json_agg(id ORDER BY id) FROM storage.buckets),
        'storagePoliciesCount', (SELECT count(*) FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'),
        'publicPoliciesCount', (SELECT count(*) FROM pg_policies WHERE schemaname = 'public'),
        'zeroCommissionCheckExists', EXISTS(SELECT 1 FROM pg_constraint WHERE conname = 'chk_bookings_zero_commission')
      )::text;
    `);
    report.emptyDb.catalog = JSON.parse(catRes.stdout.trim());

    // -------------------------------------------------------------------------
    // SUITE C: LIVE BEHAVIORAL, RLS, CROSS-TENANT, OTP, PROOF & ZERO-COMMISSION TESTS
    // -------------------------------------------------------------------------
    const seedTestFixturesSql = `
      INSERT INTO public.occupations (id, name, hindi_name, slug, nsqf_level)
      VALUES ('11111111-1111-1111-1111-111111111101', 'Electrician', 'इलेक्ट्रीशियन', 'electrician-test', 4)
      ON CONFLICT DO NOTHING;

      INSERT INTO auth.users (id, email, phone, raw_user_meta_data) VALUES
        ('33333333-3333-3333-3333-333333330001', 'phone.w1@phone.kaamsetu.internal', '+919876543210', '{"full_name":"Rameshwar Sharma","role":"worker","phone":"9876543210"}'),
        ('33333333-3333-3333-3333-333333330002', 'phone.w2@phone.kaamsetu.internal', '+919876543211', '{"full_name":"Sunita Devi","role":"worker","phone":"09876543211","optional_email":"Sunita@Example.COM"}'),
        ('44444444-4444-4444-4444-444444440001', 'phone.c1@phone.kaamsetu.internal', '+919876543212', '{"full_name":"Vikrant Customer","role":"customer","phone":"+91 98765 43212"}'),
        ('44444444-4444-4444-4444-444444440003', 'phone.c2@phone.kaamsetu.internal', '+919876543213', '{"full_name":"Pooja Customer","role":"customer","phone":"9876543213"}'),
        ('44444444-4444-4444-4444-444444440004', 'phone.con@phone.kaamsetu.internal', '+919876543214', '{"full_name":"Aarav Contractor","role":"contractor","phone":"9876543214"}')
      ON CONFLICT DO NOTHING;

      INSERT INTO public.worker_profiles (id, user_id, registry_id, slug, occupation_id, headline, city, state, pincode, is_published)
      VALUES
        ('55555555-5555-5555-5555-555555550001', '33333333-3333-3333-3333-333333330001', 'IN-AS-2026-0001-KS', 'rameshwar-guwahati', '11111111-1111-1111-1111-111111111101', 'Master Electrician', 'Guwahati', 'Assam', '781001', true),
        ('55555555-5555-5555-5555-555555550002', '33333333-3333-3333-3333-333333330002', 'IN-AS-2026-0002-KS', 'sunita-private-draft', '11111111-1111-1111-1111-111111111101', 'Weaver Draft', 'Guwahati', 'Assam', '781005', false);

      INSERT INTO public.bookings (id, customer_id, worker_profile_id, service_title, location_address, location_city, scheduled_start, estimated_cost, platform_commission_amount, status)
      VALUES
        ('66666666-6666-6666-6666-666666660001', '44444444-4444-4444-4444-444444440001', '55555555-5555-5555-5555-555555550001', 'Panel Wiring', 'GS Road Dispur', 'Guwahati', now() + interval '1 day', 1500, 0.00, 'requested');
    `;
    const seedRes = psql(seedTestFixturesSql);
    if (seedRes.status !== 0) throw new Error("Behavioral seed failed: " + seedRes.stderr);

    const runTest = (name, fn) => {
      try {
        const detail = fn();
        report.behavioralTests.push({ name, passed: true, detail });
      } catch (err) {
        report.behavioralTests.push({ name, passed: false, error: err.message });
      }
    };

    // T1: Normalized Phone Uniqueness Across Personas + Trigger Auto-Normalization
    runTest("T1: Normalized phone_e164 auto-populated & rejects duplicate formatted phone across roles", () => {
      const checkNorm = psql("SELECT phone_e164 FROM public.profiles WHERE id = '33333333-3333-3333-3333-333333330001';");
      if (checkNorm.stdout.trim() !== "+919876543210") throw new Error("Expected +919876543210, got " + checkNorm.stdout);

      const dupAttempt = psql(`
        INSERT INTO auth.users (id, email, raw_user_meta_data)
        VALUES ('99999999-9999-9999-9999-999999990001', 'dup@phone.kaamsetu.internal', '{"full_name":"Dup Customer","role":"customer","phone":"09876543210"}');
      `);
      if (dupAttempt.status === 0) throw new Error("Duplicate normalized phone across different role should have failed!");
      return "Blocked formatted duplicate '09876543210' against '+919876543210'";
    });

    // T2: Nullable email allowed for multiple users & case-insensitive unique for non-null email
    runTest("T2: Nullable email permits multiple NULL accounts & enforces case-insensitive non-null uniqueness", () => {
      const nullCount = psql("SELECT count(*) FROM public.profiles WHERE email IS NULL;");
      if (Number(nullCount.stdout.trim()) < 3) throw new Error("Expected >= 3 NULL-email accounts, got " + nullCount.stdout);

      const dupEmail = psql(`
        INSERT INTO auth.users (id, email, raw_user_meta_data)
        VALUES ('99999999-9999-9999-9999-999999990002', 'dup2@phone.kaamsetu.internal', '{"full_name":"Dup Email","role":"customer","phone":"9876549999","optional_email":"SUNITA@example.com"}');
      `);
      if (dupEmail.status === 0) throw new Error("Case-insensitive duplicate email should have failed!");
      return `${nullCount.stdout.trim()} NULL-email accounts coexist; case-insensitive duplicate blocked`;
    });

    // T3: Anonymous & Cross-User profiles PII Lockdown (Positive + Negative Controls)
    runTest("T3: RLS blocks anon & cross-user SELECT on public.profiles while allowing owner & safe public view", () => {
      const anonRes = psql("BEGIN; SET LOCAL ROLE anon; SELECT count(*) FROM public.profiles; COMMIT;");
      if (anonRes.status === 0 && Number(anonRes.stdout.trim()) !== 0) {
        throw new Error("Anon read " + anonRes.stdout.trim() + " rows from public.profiles!");
      }
      const crossRes = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '33333333-3333-3333-3333-333333330001';
        SELECT count(*) FROM public.profiles WHERE id = '33333333-3333-3333-3333-333333330002';
        COMMIT;
      `);
      if (Number(crossRes.stdout.trim()) !== 0) throw new Error("Worker A read Worker B profile!");

      const ownerRes = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '33333333-3333-3333-3333-333333330002';
        SELECT phone_e164 || '|' || email FROM public.profiles WHERE id = '33333333-3333-3333-3333-333333330002';
        COMMIT;
      `);
      if (!ownerRes.stdout.includes("+919876543211|sunita@example.com")) {
        throw new Error("Positive control failed for owner read: " + ownerRes.stdout);
      }
      return "Anon=0, Cross-User=0, Owner=1 (positive control verified)";
    });

    // T4: Private draft worker_profile isolation + cross-user write protection
    runTest("T4: Unpublished worker draft hidden from anon/other users & cross-user UPDATE blocked", () => {
      const anonPublished = psql("BEGIN; SET LOCAL ROLE anon; SELECT count(*) FROM public.worker_profiles; COMMIT;");
      if (Number(anonPublished.stdout.trim()) !== 1) throw new Error("Expected 1 published profile for anon, got " + anonPublished.stdout);

      const crossUpdate = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '33333333-3333-3333-3333-333333330001';
        WITH u AS (UPDATE public.worker_profiles SET headline = 'Hacked' WHERE id = '55555555-5555-5555-5555-555555550002' RETURNING id)
        SELECT count(*) FROM u;
        COMMIT;
      `);
      if (Number(crossUpdate.stdout.trim()) !== 0) throw new Error("Worker A updated Worker B profile!");
      return "Anon sees only published (1/2); cross-user UPDATE affected 0 rows";
    });

    // T5: Cross-tenant bookings isolation + protected internal tables + read-only reference tables
    runTest("T5: Bookings tenant isolation + service_coverage_areas/supported_languages read-only for anon", () => {
      const custB = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '44444444-4444-4444-4444-444444440003';
        SELECT count(*) FROM public.bookings;
        COMMIT;
      `);
      if (Number(custB.stdout.trim()) !== 0) throw new Error("Customer B read Customer A booking!");

      const custA = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '44444444-4444-4444-4444-444444440001';
        SELECT count(*) FROM public.bookings;
        COMMIT;
      `);
      if (Number(custA.stdout.trim()) !== 1) throw new Error("Customer A positive control failed!");

      const anonRefRead = psql("BEGIN; SET LOCAL ROLE anon; SELECT count(*) FROM public.service_coverage_areas; COMMIT;");
      if (anonRefRead.status !== 0 || Number(anonRefRead.stdout.trim()) < 2) throw new Error("Anon read of service_coverage_areas failed");

      const anonRefWrite = psql("BEGIN; SET LOCAL ROLE anon; DELETE FROM public.service_coverage_areas; COMMIT;");
      if (anonRefWrite.status === 0) throw new Error("Anon DELETE on service_coverage_areas should have failed!");

      const anonOtp = psql("BEGIN; SET LOCAL ROLE anon; SELECT count(*) FROM public.otp_challenges; COMMIT;");
      if (anonOtp.status === 0) throw new Error("Anon access to otp_challenges should be denied!");
      return "Customer B=0, Customer A=1; ref tables read-only for anon; otp_challenges denied";
    });

    // T6: Storage RLS on BOTH portfolio-images & worker-avatars
    runTest("T6: Storage RLS enforces strict folder ownership on portfolio-images & worker-avatars", () => {
      const okPortfolio = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '33333333-3333-3333-3333-333333330001';
        INSERT INTO storage.objects (bucket_id, name) VALUES ('portfolio-images', '33333333-3333-3333-3333-333333330001/work1.jpg');
        INSERT INTO storage.objects (bucket_id, name) VALUES ('worker-avatars', '33333333-3333-3333-3333-333333330001/avatar.jpg');
        COMMIT;
      `);
      if (okPortfolio.status !== 0) throw new Error("Owner storage upload failed: " + okPortfolio.stderr);

      const badPortfolio = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '33333333-3333-3333-3333-333333330001';
        INSERT INTO storage.objects (bucket_id, name) VALUES ('worker-avatars', '33333333-3333-3333-3333-333333330002/spoof.jpg');
        COMMIT;
      `);
      if (badPortfolio.status === 0) throw new Error("Cross-user avatar upload should have been blocked by RLS!");
      return "Owner uploads passed on both buckets; cross-user folder upload blocked";
    });

    // T7: Atomic Single-Use OTP Consumption + Replay Prevention + Least-Privilege Execute
    runTest("T7: verify_and_consume_otp is atomic, single-use, and denied to anon/authenticated", () => {
      const anonExec = psql("BEGIN; SET LOCAL ROLE anon; SELECT * FROM public.verify_and_consume_otp('h1', 'o1'); COMMIT;");
      if (anonExec.status === 0) throw new Error("Anon should not be able to execute verify_and_consume_otp!");

      psql(`INSERT INTO public.otp_challenges (phone_hash, otp_hash, role, expires_at) VALUES ('ph_test', 'oh_good', 'worker', now() + interval '5 minutes');`);
      const badOtp = psql("BEGIN; SET LOCAL ROLE service_role; SELECT status_code FROM public.verify_and_consume_otp('ph_test', 'oh_wrong'); COMMIT;");
      if (badOtp.stdout.trim() !== "INVALID_OTP") throw new Error("Expected INVALID_OTP, got " + badOtp.stdout);

      const goodOtp = psql("BEGIN; SET LOCAL ROLE service_role; SELECT status_code FROM public.verify_and_consume_otp('ph_test', 'oh_good'); COMMIT;");
      if (goodOtp.stdout.trim() !== "VERIFIED") throw new Error("Expected VERIFIED, got " + goodOtp.stdout);

      const replayOtp = psql("BEGIN; SET LOCAL ROLE service_role; SELECT status_code FROM public.verify_and_consume_otp('ph_test', 'oh_good'); COMMIT;");
      if (replayOtp.stdout.trim() !== "ALREADY_CONSUMED") throw new Error("Expected ALREADY_CONSUMED, got " + replayOtp.stdout);
      return "Anon denied; wrong->INVALID_OTP, right->VERIFIED, replay->ALREADY_CONSUMED";
    });

    // T8: Durable Single-Use Proof Replay Protection RPC
    runTest("T8: consume_verification_proof enforces single-use replay protection & expiry rejection", () => {
      const first = psql("BEGIN; SET LOCAL ROLE service_role; SELECT consumed || ':' || reason FROM public.consume_verification_proof('jti-001', 'ph_test', now() + interval '15 minutes'); COMMIT;");
      if (first.stdout.trim() !== "true:CONSUMED") throw new Error("Expected true:CONSUMED, got " + first.stdout);

      const replay = psql("BEGIN; SET LOCAL ROLE service_role; SELECT consumed || ':' || reason FROM public.consume_verification_proof('jti-001', 'ph_test', now() + interval '15 minutes'); COMMIT;");
      if (replay.stdout.trim() !== "false:ALREADY_CONSUMED") throw new Error("Expected false:ALREADY_CONSUMED, got " + replay.stdout);

      const expired = psql("BEGIN; SET LOCAL ROLE service_role; SELECT consumed || ':' || reason FROM public.consume_verification_proof('jti-exp', 'ph_test', now() - interval '1 minute'); COMMIT;");
      if (expired.stdout.trim() !== "false:EXPIRED") throw new Error("Expected false:EXPIRED, got " + expired.stdout);
      return "First=CONSUMED, Replay=ALREADY_CONSUMED, Expired=EXPIRED";
    });

    // T9: Zero-Commission CHECK + Anti-Self-Booking + Strict Booking State Machine
    runTest("T9: Database rejects non-zero commission, self-booking, and invalid booking state jumps", () => {
      const badComm = psql(`
        INSERT INTO public.bookings (customer_id, worker_profile_id, service_title, location_address, location_city, scheduled_start, estimated_cost, platform_commission_amount)
        VALUES ('44444444-4444-4444-4444-444444440001', '55555555-5555-5555-5555-555555550001', 'Commission Hack', 'GS Road', 'Guwahati', now() + interval '2 days', 1000, 100.00);
      `);
      if (badComm.status === 0) throw new Error("Non-zero commission insert should have been rejected!");

      const selfBook = psql(`
        INSERT INTO public.bookings (customer_id, worker_profile_id, service_title, location_address, location_city, scheduled_start, estimated_cost, platform_commission_amount)
        VALUES ('33333333-3333-3333-3333-333333330001', '55555555-5555-5555-5555-555555550001', 'Self Book', 'GS Road', 'Guwahati', now() + interval '2 days', 1000, 0.00);
      `);
      if (selfBook.status === 0) throw new Error("Self-booking insert should have been rejected!");

      const skipState = psql(`UPDATE public.bookings SET status = 'completed' WHERE id = '66666666-6666-6666-6666-666666660001';`);
      if (skipState.status === 0) throw new Error("Jumping requested -> completed should have been rejected!");

      const validFlow = psql(`
        UPDATE public.bookings SET status = 'confirmed' WHERE id = '66666666-6666-6666-6666-666666660001';
        UPDATE public.bookings SET status = 'in_progress' WHERE id = '66666666-6666-6666-6666-666666660001';
        UPDATE public.bookings SET status = 'completed', final_cost = 1500 WHERE id = '66666666-6666-6666-6666-666666660001';
      `);
      if (validFlow.status !== 0) throw new Error("Valid booking lifecycle failed: " + validFlow.stderr);

      const reopen = psql(`UPDATE public.bookings SET status = 'cancelled' WHERE id = '66666666-6666-6666-6666-666666660001';`);
      if (reopen.status === 0) throw new Error("Reopening completed booking should have failed!");
      return "Non-zero commission, self-booking, state-skip, and terminal reopen all blocked";
    });

    // T10: Anti-privilege-escalation trigger on profiles (blocks self-promotion & verification spoofing)
    runTest("T10: Trigger blocks authenticated self-promotion to admin & verification spoofing on public.profiles", () => {
      psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '33333333-3333-3333-3333-333333330001';
        UPDATE public.profiles
        SET role = 'admin', is_verified = true, phone_verified = true, phone_verification_status = 'sms_verified', email_verified = true
        WHERE id = '33333333-3333-3333-3333-333333330001';
        COMMIT;
      `);
      const after = psql(`SELECT role::text || '|' || is_verified || '|' || phone_verified || '|' || phone_verification_status || '|' || email_verified FROM public.profiles WHERE id = '33333333-3333-3333-3333-333333330001';`);
      if (after.stdout.trim() !== "worker|false|false|not_verified|false") {
        throw new Error("Privilege escalation or verification spoofing succeeded: " + after.stdout.trim());
      }
      return "Role & all verification flags stayed locked (worker|false|false|not_verified|false)";
    });

    // T11: Rate-limiter RPC schema alignment (check_and_increment_rate_limit + get_rate_limit_status + clear_rate_limit)
    runTest("T11: Rate-limiter RPCs operate atomically on auth_rate_limits.count without column drift", () => {
      const inc1 = psql("BEGIN; SET LOCAL ROLE service_role; SELECT allowed || ':' || current_count FROM public.check_and_increment_rate_limit('rl_test_k', 2, 60, 300); COMMIT;");
      if (inc1.stdout.trim() !== "true:1") throw new Error("Expected true:1, got " + inc1.stdout);

      const inc2 = psql("BEGIN; SET LOCAL ROLE service_role; SELECT allowed || ':' || current_count FROM public.check_and_increment_rate_limit('rl_test_k', 2, 60, 300); COMMIT;");
      if (inc2.stdout.trim() !== "true:2") throw new Error("Expected true:2, got " + inc2.stdout);

      const status = psql("BEGIN; SET LOCAL ROLE service_role; SELECT is_blocked || ':' || current_count || ':' || (remaining_seconds > 0) FROM public.get_rate_limit_status('rl_test_k'); COMMIT;");
      if (status.stdout.trim() !== "true:2:true") throw new Error("Expected true:2:true, got " + status.stdout);

      const cleared = psql("BEGIN; SET LOCAL ROLE service_role; SELECT public.clear_rate_limit('rl_test_k'); SELECT is_blocked || ':' || current_count FROM public.get_rate_limit_status('rl_test_k'); COMMIT;");
      if (!cleared.stdout.includes("false:0")) throw new Error("Expected false:0 after clear, got " + cleared.stdout);
      return "check_and_increment -> locked(2/2) -> get_rate_limit_status(true:2) -> clear(false:0)";
    });

    // T12: Phase 04 Sessions, MFA Factor Default-Deny & Global Session Revocation RPC
    runTest("T12: user_sessions RLS isolates devices, MFA tables deny clients, and revoke_user_sessions revokes globally", () => {
      psql(`
        INSERT INTO public.user_sessions (id, user_id, device_label, expires_at) VALUES
          ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0001', '33333333-3333-3333-3333-333333330001', 'Phone A', now() + interval '14 days'),
          ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0002', '33333333-3333-3333-3333-333333330001', 'Laptop B', now() + interval '14 days'),
          ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0003', '33333333-3333-3333-3333-333333330002', 'Other User', now() + interval '14 days');
      `);

      const ownerSess = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '33333333-3333-3333-3333-333333330001';
        SELECT count(*) FROM public.user_sessions;
        COMMIT;
      `);
      if (Number(ownerSess.stdout.trim()) !== 2) throw new Error("Owner should see only own 2 sessions, got " + ownerSess.stdout);

      const mfaDenied = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '33333333-3333-3333-3333-333333330001';
        SELECT count(*) FROM public.user_mfa_factors;
        COMMIT;
      `);
      if (mfaDenied.status === 0) throw new Error("Authenticated user should be denied direct access to user_mfa_factors!");

      const revCount = psql(`
        BEGIN;
        SET LOCAL ROLE service_role;
        SELECT public.revoke_user_sessions('33333333-3333-3333-3333-333333330001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaa0001', 'logout_others');
        COMMIT;
      `);
      if (Number(revCount.stdout.trim()) !== 1) throw new Error("Expected 1 other session revoked, got " + revCount.stdout);

      const revAll = psql(`
        BEGIN;
        SET LOCAL ROLE service_role;
        SELECT public.revoke_user_sessions('33333333-3333-3333-3333-333333330001', NULL, 'password_reset');
        COMMIT;
      `);
      if (Number(revAll.stdout.trim()) !== 1) throw new Error("Expected remaining 1 session revoked, got " + revAll.stdout);
      return "Owner=2/3 sessions; user_mfa_factors denied to clients; selective & global revocation verified";
    });

    // T13: Phase 12 atomic booking creation, idempotency, slot conflict, notifications & disputes RLS
    runTest("T13: Phase 12 atomic bookings, idempotency, slot conflict, notifications & disputes RLS", () => {
      const slotIso = "2027-02-15T10:00:00Z";
      const create1 = psql(`
        BEGIN;
        SET LOCAL ROLE service_role;
        SELECT public.create_booking_atomic(
          '44444444-4444-4444-4444-444444440001'::uuid,
          '55555555-5555-5555-5555-555555550001'::uuid,
          'Phase 12 Inverter Setup',
          'Full backup wiring',
          'GS Road, Paltan Bazaar',
          'Guwahati',
          '781001',
          '${slotIso}'::timestamptz,
          NULL,
          1800,
          'idem-p12-001'
        )::text;
        COMMIT;
      `);
      const c1 = JSON.parse(create1.stdout.trim());
      if (!c1.ok || c1.idempotent_replay !== false || Number(c1.booking.platform_commission_amount) !== 0) {
        throw new Error("Expected fresh zero-commission booking, got: " + create1.stdout);
      }

      // Replay with same idempotency key returns identical booking ID
      const replay = psql(`
        BEGIN;
        SET LOCAL ROLE service_role;
        SELECT public.create_booking_atomic(
          '44444444-4444-4444-4444-444444440001'::uuid,
          '55555555-5555-5555-5555-555555550001'::uuid,
          'Phase 12 Inverter Setup',
          'Full backup wiring',
          'GS Road, Paltan Bazaar',
          'Guwahati',
          '781001',
          '${slotIso}'::timestamptz,
          NULL,
          1800,
          'idem-p12-001'
        )::text;
        COMMIT;
      `);
      const r1 = JSON.parse(replay.stdout.trim());
      if (!r1.ok || r1.idempotent_replay !== true || r1.booking.id !== c1.booking.id) {
        throw new Error("Expected idempotent replay of same booking, got: " + replay.stdout);
      }

      // Duplicate without idempotency key returns DUPLICATE_BOOKING
      const dup = psql(`
        BEGIN;
        SET LOCAL ROLE service_role;
        SELECT public.create_booking_atomic(
          '44444444-4444-4444-4444-444444440001'::uuid,
          '55555555-5555-5555-5555-555555550001'::uuid,
          'Phase 12 Inverter Setup',
          'Full backup wiring',
          'GS Road, Paltan Bazaar',
          'Guwahati',
          '781001',
          '${slotIso}'::timestamptz,
          NULL,
          1800,
          NULL
        )::text;
        COMMIT;
      `);
      const d1 = JSON.parse(dup.stdout.trim());
      if (d1.ok || d1.code !== "DUPLICATE_BOOKING") {
        throw new Error("Expected DUPLICATE_BOOKING, got: " + dup.stdout);
      }

      // Worker confirms booking -> customer 2 overlapping request blocked with WORKER_SLOT_CONFLICT
      const accept = psql(`
        BEGIN;
        SET LOCAL ROLE service_role;
        SELECT public.transition_booking_atomic(
          '${c1.booking.id}'::uuid,
          '33333333-3333-3333-3333-333333330001'::uuid,
          'worker',
          'confirmed',
          NULL,
          NULL
        )::text;
        COMMIT;
      `);
      const a1 = JSON.parse(accept.stdout.trim());
      if (!a1.ok || a1.booking.status !== "confirmed") {
        throw new Error("Expected worker accept to confirm booking, got: " + accept.stdout);
      }

      const conflict = psql(`
        BEGIN;
        SET LOCAL ROLE service_role;
        SELECT public.create_booking_atomic(
          '44444444-4444-4444-4444-444444440003'::uuid,
          '55555555-5555-5555-5555-555555550001'::uuid,
          'Overlapping AC Repair',
          'Overlap test',
          'Zoo Road',
          'Guwahati',
          '781001',
          '2027-02-15T11:00:00Z'::timestamptz,
          NULL,
          1200,
          'idem-p12-overlap'
        )::text;
        COMMIT;
      `);
      const cf = JSON.parse(conflict.stdout.trim());
      if (cf.ok || cf.code !== "WORKER_SLOT_CONFLICT") {
        throw new Error("Expected WORKER_SLOT_CONFLICT, got: " + conflict.stdout);
      }

      // Verify notifications RLS isolates recipient vs unrelated customer
      const workerNotifCount = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '33333333-3333-3333-3333-333333330001';
        SELECT count(*) FROM public.user_notifications WHERE is_read = false;
        COMMIT;
      `);
      const otherNotifCount = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '44444444-4444-4444-4444-444444440003';
        SELECT count(*) FROM public.user_notifications;
        COMMIT;
      `);
      if (Number(workerNotifCount.stdout.trim()) < 1 || Number(otherNotifCount.stdout.trim()) !== 0) {
        throw new Error(`Notifications RLS isolation failed: worker=${workerNotifCount.stdout}, other=${otherNotifCount.stdout}`);
      }

      // Verify booking_disputes participant-only RLS
      const dispInsert = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '44444444-4444-4444-4444-444444440001';
        INSERT INTO public.booking_disputes (booking_id, raised_by_user_id, raised_by_role, category, reason)
        VALUES ('${c1.booking.id}'::uuid, '44444444-4444-4444-4444-444444440001'::uuid, 'customer', 'support_help', 'Need scheduling assistance for Guwahati site access');
        COMMIT;
      `);
      if (dispInsert.status !== 0) throw new Error("Customer participant dispute insert failed: " + dispInsert.stderr);

      const outsiderDisp = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '44444444-4444-4444-4444-444444440003';
        SELECT count(*) FROM public.booking_disputes;
        COMMIT;
      `);
      if (Number(outsiderDisp.stdout.trim()) !== 0) {
        throw new Error("Outsider saw booking disputes: " + outsiderDisp.stdout);
      }

      return "Idempotent replay, active duplicate guard, slot conflict, notifications RLS & disputes participant RLS verified";
    });

    // T14: Phase 13 contractor multi-org RLS isolation, subscription spoofing trigger & team membership revocation
    runTest("T14: Phase 13 contractor multi-org isolation, subscription spoofing defense & team RLS", () => {
      // Seed Contractor B + Orgs A & B + Projects A & B
      const seedRes = psql(`
        INSERT INTO auth.users (id, email, phone, raw_user_meta_data)
        VALUES ('44444444-4444-4444-4444-444444440005', 'phone.con2@phone.kaamsetu.internal', '+919876543215', '{"full_name":"Meera Contractor B","role":"contractor","phone":"9876543215"}')
        ON CONFLICT DO NOTHING;

        INSERT INTO public.contractor_organizations (id, owner_id, company_name, operating_city, operating_state, subscription_tier, max_roster_workers)
        VALUES
          ('cccccccc-cccc-cccc-cccc-cccccccc0001', '44444444-4444-4444-4444-444444440004', 'Brahmaputra Electricals A', 'Guwahati', 'Assam', 'starter', 5),
          ('cccccccc-cccc-cccc-cccc-cccccccc0002', '44444444-4444-4444-4444-444444440005', 'Shillong Infra Builders B', 'Shillong', 'Meghalaya', 'starter', 5)
        ON CONFLICT DO NOTHING;

        INSERT INTO public.contractor_projects (id, organization_id, title, client_name, location, status, start_date)
        VALUES
          ('dddddddd-dddd-dddd-dddd-dddddddd0001', 'cccccccc-cccc-cccc-cccc-cccccccc0001', 'Org A Solar Grid', 'APDCL', 'Guwahati', 'planning', '2027-03-01'),
          ('dddddddd-dddd-dddd-dddd-dddddddd0002', 'cccccccc-cccc-cccc-cccc-cccccccc0002', 'Org B Civic Hall', 'Meghalaya PWD', 'Shillong', 'planning', '2027-03-05')
        ON CONFLICT DO NOTHING;
      `);
      if (seedRes.status !== 0) throw new Error("T14 seed failed: " + seedRes.stderr);

      // 1. Contractor A sees only Org A & Project A (never Org B / Project B)
      const orgACount = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '44444444-4444-4444-4444-444444440004';
        SELECT count(*) || ':' || (SELECT count(*) FROM public.contractor_projects) FROM public.contractor_organizations;
        COMMIT;
      `);
      if (orgACount.stdout.trim() !== "1:1") {
        throw new Error("Contractor A cross-org isolation broken, got: " + orgACount.stdout);
      }

      // 2. Authenticated Contractor A CANNOT directly self-upgrade subscription_tier to 'business'
      const spoofUpgrade = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '44444444-4444-4444-4444-444444440004';
        UPDATE public.contractor_organizations
        SET subscription_tier = 'business', max_roster_workers = 100
        WHERE id = 'cccccccc-cccc-cccc-cccc-cccccccc0001';
        COMMIT;
      `);
      if (spoofUpgrade.status === 0) {
        throw new Error("Subscription spoofing trigger FAILED to block authenticated self-upgrade!");
      }

      // 3. Team member added -> gains read access to Org A; revoked -> immediately loses visibility
      const addMember = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '44444444-4444-4444-4444-444444440004';
        INSERT INTO public.contractor_team_members (organization_id, user_id, member_role, invited_by, status)
        VALUES ('cccccccc-cccc-cccc-cccc-cccccccc0001', '44444444-4444-4444-4444-444444440003', 'supervisor', '44444444-4444-4444-4444-444444440004', 'active');
        COMMIT;
      `);
      if (addMember.status !== 0) throw new Error("Failed adding team member: " + addMember.stderr);

      const supSeesOrgA = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '44444444-4444-4444-4444-444444440003';
        SELECT count(*) FROM public.contractor_projects;
        COMMIT;
      `);
      if (Number(supSeesOrgA.stdout.trim()) !== 1) {
        throw new Error("Active team supervisor should see Org A project, got: " + supSeesOrgA.stdout);
      }

      psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '44444444-4444-4444-4444-444444440004';
        UPDATE public.contractor_team_members
        SET status = 'revoked'
        WHERE organization_id = 'cccccccc-cccc-cccc-cccc-cccccccc0001'
          AND user_id = '44444444-4444-4444-4444-444444440003';
        COMMIT;
      `);

      const revokedSeesZero = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '44444444-4444-4444-4444-444444440003';
        SELECT count(*) FROM public.contractor_projects;
        COMMIT;
      `);
      if (Number(revokedSeesZero.stdout.trim()) !== 0) {
        throw new Error("Revoked team member still saw Org A project, got: " + revokedSeesZero.stdout);
      }

      return "Org A/B isolated (1:1); self-upgrade trigger blocked; team member active->revoked RLS verified";
    });

    // T15: Phase 14 — Institutional multi-tenant RLS, dual-approval DB constraint, anti-spoofing trigger & atomic issuance/revocation RPCs
    runTest("T15: Phase 14 institution RLS isolation, dual-approval constraint, anti-spoofing trigger & atomic RPCs", () => {
      const seedInst = psql(`
        INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
          ('44444444-4444-4444-4444-444444440010', 'instA@phone.kaamsetu.internal', '{"full_name":"Inst A Owner","role":"institution","phone":"+919864000010"}'),
          ('44444444-4444-4444-4444-444444440011', 'instB@phone.kaamsetu.internal', '{"full_name":"Inst B Owner","role":"institution","phone":"+919864000011"}'),
          ('44444444-4444-4444-4444-444444440012', 'assessorA@phone.kaamsetu.internal', '{"full_name":"Assessor A","role":"institution","phone":"+919864000012"}')
        ON CONFLICT DO NOTHING;

        INSERT INTO public.institutions (id, user_id, name, institution_type, state, district, contact_email, partner_status, verification_status) VALUES
          ('dddddddd-dddd-dddd-dddd-dddddddd0001', '44444444-4444-4444-4444-444444440010', 'ITI Guwahati Alpha', 'vocational_iti', 'Assam', 'Kamrup Metropolitan', 'alpha@iti.gov.in', 'operational', 'verified'),
          ('dddddddd-dddd-dddd-dddd-dddddddd0002', '44444444-4444-4444-4444-444444440011', 'ITI Shillong Beta', 'vocational_iti', 'Meghalaya', 'East Khasi Hills', 'beta@iti.gov.in', 'pilot_proposal', 'in_review');

        INSERT INTO public.institutional_cohorts (id, institution_id, name, trade, target_capacity, start_date, status) VALUES
          ('dddddddd-dddd-dddd-dddd-dddddddd0011', 'dddddddd-dddd-dddd-dddd-dddddddd0001', 'Solar Batch A', 'Electrical', 20, '2026-01-01', 'active');

        INSERT INTO public.institutional_assessments (
          id, institution_id, cohort_id, worker_profile_id, trade_title, nsqf_level, assessment_reference,
          is_sensitive_attestation, requires_dual_approval, evidence_origin, worker_consent_granted, status,
          primary_reviewer_id, secondary_approver_id, created_by
        ) VALUES (
          'dddddddd-dddd-dddd-dddd-dddddddd0021',
          'dddddddd-dddd-dddd-dddd-dddddddd0001',
          'dddddddd-dddd-dddd-dddd-dddddddd0011',
          '55555555-5555-5555-5555-555555550001',
          'Master Solar Electrician',
          5,
          'ASSESS-P14-01',
          true,
          true,
          'real',
          true,
          'approved',
          '44444444-4444-4444-4444-444444440012',
          '44444444-4444-4444-4444-444444440010',
          '44444444-4444-4444-4444-444444440012'
        );

        INSERT INTO public.assessment_evidence_items (
          id, assessment_id, institution_id, worker_profile_id, evidence_type, title, artifact_summary, evidence_origin, submitted_by
        ) VALUES (
          'dddddddd-dddd-dddd-dddd-dddddddd0031',
          'dddddddd-dddd-dddd-dddd-dddddddd0021',
          'dddddddd-dddd-dddd-dddd-dddddddd0001',
          '55555555-5555-5555-5555-555555550001',
          'practical_rubric',
          'Rooftop PV Panel Lab Sheet',
          'Scored 92/100 on inverter isolation and earthing checks.',
          'real',
          '44444444-4444-4444-4444-444444440012'
        );
      `);
      if (seedInst.status !== 0) throw new Error("Failed seeding T15: " + seedInst.stderr);

      // 1. Atomic credential issuance RPC writes credential + transitions assessment + logs verification history
      const issueRpc = psql(`
        SELECT (public.issue_institutional_credential_atomic(
          'dddddddd-dddd-dddd-dddd-dddddddd0001',
          'dddddddd-dddd-dddd-dddd-dddddddd0011',
          NULL,
          'dddddddd-dddd-dddd-dddd-dddddddd0021',
          '55555555-5555-5555-5555-555555550001',
          'KST-INST-5-PGVERIFY01',
          'Master Solar Electrician',
          5,
          'ASSESS-P14-01',
          '44444444-4444-4444-4444-444444440010',
          'Inst A Owner',
          'owner',
          '44444444-4444-4444-4444-444444440010',
          true,
          false,
          'real',
          now() + interval '1 year',
          'hash-p14-01',
          'sig-p14-01',
          'v1',
          'HMAC-SHA256'
        )).id;
      `);
      if (issueRpc.status !== 0) throw new Error("Atomic issuance RPC failed: " + issueRpc.stderr);
      const credId = issueRpc.stdout.trim();

      // 2. DB separation-of-duties constraint blocks same actor as primary & secondary approver
      const selfDualAttempt = psql(`
        INSERT INTO public.institutional_assessments (
          institution_id, worker_profile_id, trade_title, nsqf_level, assessment_reference,
          requires_dual_approval, primary_reviewer_id, secondary_approver_id
        ) VALUES (
          'dddddddd-dddd-dddd-dddd-dddddddd0001',
          '55555555-5555-5555-5555-555555550001',
          'Conflicting Self Approval',
          5,
          'ASSESS-CONFLICT',
          true,
          '44444444-4444-4444-4444-444444440010',
          '44444444-4444-4444-4444-444444440010'
        );
      `);
      if (selfDualAttempt.status === 0) {
        throw new Error("DB separation-of-duties CHECK failed to block same primary & secondary approver!");
      }

      // 3. Anti-spoofing trigger blocks Inst B from self-setting verification_status='verified'
      const spoofVerify = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '44444444-4444-4444-4444-444444440011';
        UPDATE public.institutions
        SET verification_status = 'verified'
        WHERE id = 'dddddddd-dddd-dddd-dddd-dddddddd0002';
        COMMIT;
      `);
      if (spoofVerify.status === 0) {
        throw new Error("Institution verification anti-spoofing trigger failed to block self-verification!");
      }

      // 4. Cross-institution RLS isolation: Inst B sees 0 of Inst A's evidence & assessments and cannot revoke Inst A's credential
      const instBSeesEvidence = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '44444444-4444-4444-4444-444444440011';
        SELECT count(*) FROM public.assessment_evidence_items;
        COMMIT;
      `);
      if (Number(instBSeesEvidence.stdout.trim()) !== 0) {
        throw new Error("Cross-institution RLS leak: Inst B saw Inst A evidence: " + instBSeesEvidence.stdout);
      }

      const instBRevokeAttempt = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '44444444-4444-4444-4444-444444440011';
        UPDATE public.institutional_credentials
        SET status = 'revoked'
        WHERE id = '${credId}';
        COMMIT;
      `);
      const stillIssued = psql(`SELECT status FROM public.institutional_credentials WHERE id = '${credId}';`);
      if (stillIssued.stdout.trim() !== "issued") {
        throw new Error("Cross-institution RLS leak: Inst B mutated Inst A credential: " + stillIssued.stdout + instBRevokeAttempt.stderr);
      }

      // 5. Active member gains evidence visibility; revoked member immediately drops to 0
      const addAssessor = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '44444444-4444-4444-4444-444444440010';
        INSERT INTO public.institution_members (institution_id, user_id, member_role, invited_by, status)
        VALUES ('dddddddd-dddd-dddd-dddd-dddddddd0001', '44444444-4444-4444-4444-444444440012', 'assessor', '44444444-4444-4444-4444-444444440010', 'active');
        COMMIT;
      `);
      if (addAssessor.status !== 0) throw new Error("Failed adding institution assessor: " + addAssessor.stderr);

      const assessorSeesEv = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '44444444-4444-4444-4444-444444440012';
        SELECT count(*) FROM public.assessment_evidence_items;
        COMMIT;
      `);
      if (Number(assessorSeesEv.stdout.trim()) !== 1) {
        throw new Error("Active institution assessor should see Inst A evidence, got: " + assessorSeesEv.stdout);
      }

      psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '44444444-4444-4444-4444-444444440010';
        UPDATE public.institution_members
        SET status = 'revoked'
        WHERE institution_id = 'dddddddd-dddd-dddd-dddd-dddddddd0001'
          AND user_id = '44444444-4444-4444-4444-444444440012';
        COMMIT;
      `);

      const revokedAssessorEv = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '44444444-4444-4444-4444-444444440012';
        SELECT count(*) FROM public.assessment_evidence_items;
        COMMIT;
      `);
      if (Number(revokedAssessorEv.stdout.trim()) !== 0) {
        throw new Error("Revoked assessor still saw Inst A evidence: " + revokedAssessorEv.stdout);
      }

      // 6. Atomic revocation RPC succeeds once and blocks terminal mutation on second call
      const revokeRpc1 = psql(`
        SELECT (public.transition_institutional_credential_atomic(
          '${credId}',
          'dddddddd-dddd-dddd-dddd-dddddddd0001',
          'revoked',
          'Audit irregularity found',
          '44444444-4444-4444-4444-444444440010',
          'Inst A Owner',
          'owner'
        )).status;
      `);
      if (revokeRpc1.status !== 0 || revokeRpc1.stdout.trim() !== "revoked") {
        throw new Error("Atomic revoke RPC failed: " + revokeRpc1.stderr);
      }

      const revokeRpc2 = psql(`
        SELECT (public.transition_institutional_credential_atomic(
          '${credId}',
          'dddddddd-dddd-dddd-dddd-dddddddd0001',
          'active',
          'Attempt reactivating terminal revoked credential',
          '44444444-4444-4444-4444-444444440010',
          'Inst A Owner',
          'owner'
        )).status;
      `);
      if (revokeRpc2.status === 0) {
        throw new Error("Atomic transition RPC failed to block reactivating a terminal revoked credential!");
      }

      return "Inst A/B isolated; dual-approval DB check enforced; anti-spoofing trigger active; member revoke & atomic RPCs verified";
    });

    // T16: Phase 15 Vendor Role Enforcement, Anti-Spoofing, Private Owner Read, Cross-Vendor Enquiries & Zero Commission
    runTest("T16: Phase 15 vendor DB role check, anti-spoofing trigger, cross-vendor RLS, zero-commission & atomic enquiries", () => {
      // Seed Vendor A, Vendor B, Worker W, and Customer C
      const seed = psql(`
        INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
          ('55555555-5555-5555-5555-555555550001', 'va@phone.kaamsetu.internal', '{"full_name":"Vendor A","role":"vendor","phone":"+919864550001"}'),
          ('55555555-5555-5555-5555-555555550002', 'vb@phone.kaamsetu.internal', '{"full_name":"Vendor B","role":"vendor","phone":"+919864550002"}'),
          ('55555555-5555-5555-5555-555555550003', 'ww@phone.kaamsetu.internal', '{"full_name":"Worker W","role":"worker","phone":"+919864550003"}'),
          ('55555555-5555-5555-5555-555555550004', 'cc@phone.kaamsetu.internal', '{"full_name":"Customer C","role":"customer","phone":"+919864550004"}')
        ON CONFLICT DO NOTHING;

        UPDATE public.profiles SET role = 'vendor' WHERE id IN ('55555555-5555-5555-5555-555555550001','55555555-5555-5555-5555-555555550002');
        UPDATE public.profiles SET role = 'worker' WHERE id = '55555555-5555-5555-5555-555555550003';
        UPDATE public.profiles SET role = 'customer' WHERE id = '55555555-5555-5555-5555-555555550004';
      `);
      if (seed.status !== 0) throw new Error("T16 seed failed: " + seed.stderr);

      // 1. Worker W (profiles.role='worker') MUST be blocked from inserting into public.vendors under RLS
      const workerInsert = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL request.jwt.claim.sub = '55555555-5555-5555-5555-555555550003';
        INSERT INTO public.vendors (user_id, business_name, display_name, state, district, city, locality, pincode)
        VALUES ('55555555-5555-5555-5555-555555550003', 'Fake Worker Shop', 'Fake Shop', 'Assam', 'Kamrup Metropolitan', 'Guwahati', 'Dispur', '781006');
        COMMIT;
      `);
      if (workerInsert.status === 0) {
        throw new Error("RLS failed to block non-vendor (worker) from inserting into public.vendors!");
      }

      // 2. Vendor A attempting to spoof verification_status='institution_verified' on INSERT must fail trigger
      const spoofInsert = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL request.jwt.claim.sub = '55555555-5555-5555-5555-555555550001';
        INSERT INTO public.vendors (user_id, business_name, display_name, state, district, city, locality, pincode, verification_status)
        VALUES ('55555555-5555-5555-5555-555555550001', 'Assam Loom House', 'Assam Loom House', 'Assam', 'Kamrup Metropolitan', 'Guwahati', 'Fancy Bazaar', '781001', 'institution_verified');
        COMMIT;
      `);
      if (spoofInsert.status === 0) {
        throw new Error("Anti-spoofing trigger failed to block self-verified vendor INSERT!");
      }

      // 3. Vendor A legitimately creates PRIVATE (is_published=false) vendor profile, reads own private row, Vendor B sees 0
      const vaInsert = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL request.jwt.claim.sub = '55555555-5555-5555-5555-555555550001';
        INSERT INTO public.vendors (id, user_id, slug, business_name, display_name, primary_category_id, subcategory, state, district, city, locality, pincode, is_published)
        VALUES ('eeeeeeee-eeee-eeee-eeee-eeeeeeee0001', '55555555-5555-5555-5555-555555550001', 'assam-loom-house-t16', 'Assam Loom House', 'Assam Loom House', 'clothing', 'tailor', 'Assam', 'Kamrup Metropolitan', 'Guwahati', 'Fancy Bazaar', '781001', false);
        COMMIT;
      `);
      if (vaInsert.status !== 0) throw new Error("Legitimate Vendor A insert failed: " + vaInsert.stderr);

      const vaReadOwnPrivate = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL request.jwt.claim.sub = '55555555-5555-5555-5555-555555550001';
        SELECT count(*) FROM public.vendors WHERE id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeee0001';
        COMMIT;
      `);
      if (vaReadOwnPrivate.status !== 0 || vaReadOwnPrivate.stdout.trim() !== "1") {
        throw new Error("Vendor A could not read own unpublished private profile: " + vaReadOwnPrivate.stdout);
      }

      const vbReadVaPrivate = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL request.jwt.claim.sub = '55555555-5555-5555-5555-555555550002';
        SELECT count(*) FROM public.vendors WHERE id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeee0001';
        COMMIT;
      `);
      if (vbReadVaPrivate.status !== 0 || vbReadVaPrivate.stdout.trim() !== "0") {
        throw new Error("Cross-vendor leak: Vendor B saw Vendor A unpublished profile!");
      }

      // 4. Vendor A attempting to spoof verification_status on UPDATE must fail trigger
      const spoofUpdate = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL request.jwt.claim.sub = '55555555-5555-5555-5555-555555550001';
        UPDATE public.vendors SET verification_status = 'physically_inspected' WHERE id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeee0001';
        COMMIT;
      `);
      if (spoofUpdate.status === 0) {
        throw new Error("Anti-spoofing trigger failed to block vendor verification_status UPDATE!");
      }

      // 5. Publish Vendor A & test non-zero commission blocked on vendor_enquiries
      const publishAndComm = psql(`
        UPDATE public.vendors SET is_published = true WHERE id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeee0001';
        INSERT INTO public.vendor_enquiries (enquiry_reference, vendor_id, customer_user_id, customer_name, service_or_item_name, message, location_city, location_pincode, platform_commission_amount)
        VALUES ('KS-VEN-BADCOMM', 'eeeeeeee-eeee-eeee-eeee-eeeeeeee0001', '55555555-5555-5555-5555-555555550004', 'Customer C', 'Tailoring', 'Need blouse alteration', 'Guwahati', '781001', 25.00);
      `);
      if (publishAndComm.status === 0) {
        throw new Error("Zero-commission CHECK constraint failed to block platform_commission_amount = 25.00!");
      }

      // 6. Customer C creates legitimate enquiry for published Vendor A; Vendor A sees 1, Vendor B sees 0
      const enqInsert = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL request.jwt.claim.sub = '55555555-5555-5555-5555-555555550004';
        INSERT INTO public.vendor_enquiries (id, enquiry_reference, vendor_id, customer_user_id, customer_name, customer_phone, enquiry_type, service_or_item_name, message, location_city, location_pincode)
        VALUES ('eeeeeeee-eeee-eeee-eeee-eeeeeeee0010', 'KS-VEN-T16-01', 'eeeeeeee-eeee-eeee-eeee-eeeeeeee0001', '55555555-5555-5555-5555-555555550004', 'Customer C', '+919864550004', 'service_booking', 'Custom Kurta Stitching', 'Need stitching before Friday', 'Guwahati', '781001');
        COMMIT;
      `);
      if (enqInsert.status !== 0) throw new Error("Customer C enquiry insert failed: " + enqInsert.stderr);

      const vaSeesEnq = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL request.jwt.claim.sub = '55555555-5555-5555-5555-555555550001';
        SELECT count(*) FROM public.vendor_enquiries WHERE id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeee0010';
        COMMIT;
      `);
      const vbSeesEnq = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL request.jwt.claim.sub = '55555555-5555-5555-5555-555555550002';
        SELECT count(*) FROM public.vendor_enquiries WHERE id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeee0010';
        COMMIT;
      `);
      if (vaSeesEnq.stdout.trim() !== "1" || vbSeesEnq.stdout.trim() !== "0") {
        throw new Error(`Cross-vendor enquiry isolation failed: va=${vaSeesEnq.stdout.trim()}, vb=${vbSeesEnq.stdout.trim()}`);
      }

      // 7. Atomic transition RPC: new -> accepted -> completed; terminal completed blocks further mutation
      const t1 = psql(`
        SELECT (public.transition_vendor_enquiry_atomic(
          'eeeeeeee-eeee-eeee-eeee-eeeeeeee0010',
          '55555555-5555-5555-5555-555555550001',
          'vendor',
          'accepted',
          'Confirmed for Thursday afternoon'
        )).status;
      `);
      const t2 = psql(`
        SELECT (public.transition_vendor_enquiry_atomic(
          'eeeeeeee-eeee-eeee-eeee-eeeeeeee0010',
          '55555555-5555-5555-5555-555555550001',
          'vendor',
          'completed',
          'Delivered and completed'
        )).status;
      `);
      if (t1.status !== 0 || t1.stdout.trim() !== "accepted" || t2.status !== 0 || t2.stdout.trim() !== "completed") {
        throw new Error(`Atomic enquiry RPC transitions failed: t1=${t1.stdout}/${t1.stderr}, t2=${t2.stdout}/${t2.stderr}`);
      }

      const illegalAfterComplete = psql(`
        SELECT (public.transition_vendor_enquiry_atomic(
          'eeeeeeee-eeee-eeee-eeee-eeeeeeee0010',
          '55555555-5555-5555-5555-555555550001',
          'vendor',
          'declined',
          'Should fail'
        )).status;
      `);
      if (illegalAfterComplete.status === 0) {
        throw new Error("Atomic enquiry RPC failed to block transition from terminal completed state!");
      }

      return "Vendor DB role check, anti-spoofing trigger, private-owner read, cross-vendor enquiry RLS, zero-commission & atomic RPC verified";
    });

    // T17: Phase 17 Minor-Unit Paise Checks, Order State Machine, Duplicate Charge/Idempotency, Immutable Audit & Zero-Commission Payouts
    runTest("T17: Phase 17 integer paise invariants, order state guard, idempotency, immutable audit & zero-commission payouts", () => {
      // Seed contractor owner & org for T17
      const seed = psql(`
        INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
          ('66666666-6666-6666-6666-666666660001', 'c17a@phone.kaamsetu.internal', '{"full_name":"Contractor 17A","role":"contractor","phone":"+919864660001"}'),
          ('66666666-6666-6666-6666-666666660002', 'c17b@phone.kaamsetu.internal', '{"full_name":"Contractor 17B","role":"contractor","phone":"+919864660002"}')
        ON CONFLICT DO NOTHING;

        UPDATE public.profiles SET role = 'contractor' WHERE id IN ('66666666-6666-6666-6666-666666660001','66666666-6666-6666-6666-666666660002');

        INSERT INTO public.contractor_organizations (id, owner_id, company_name, operating_city, subscription_tier, max_roster_workers)
        VALUES
          ('ffffffff-ffff-ffff-ffff-ffffffff0001', '66666666-6666-6666-6666-666666660001', 'Assam Power Builders', 'Guwahati', 'starter', 5),
          ('ffffffff-ffff-ffff-ffff-ffffffff0002', '66666666-6666-6666-6666-666666660002', 'Shillong Stone Works', 'Shillong', 'starter', 5)
        ON CONFLICT DO NOTHING;
      `);
      if (seed.status !== 0) throw new Error("T17 seed failed: " + seed.stderr);

      // 1. Mismatched integer paise sum MUST be rejected by CHECK constraint
      const badPaiseSum = psql(`
        INSERT INTO public.subscription_orders (
          organization_id, order_reference, plan_tier, billing_cycle,
          base_amount, gst_amount, total_amount,
          base_amount_paise, gst_amount_paise, cgst_paise, sgst_paise, igst_paise, total_amount_paise,
          currency, payment_gateway, is_test_mode, transaction_mode, status
        ) VALUES (
          'ffffffff-ffff-ffff-ffff-ffffffff0001', 'ORD-T17-BADSUM', 'pro', 'monthly',
          999.00, 179.82, 1178.82,
          99900, 17982, 8991, 8991, 0, 99999,
          'INR', 'sandbox', true, 'sandbox', 'created'
        );
      `);
      if (badPaiseSum.status === 0) {
        throw new Error("subscription_orders paise sum CHECK failed to reject corrupted total_amount_paise!");
      }

      // 2. Non-INR currency and test/live inconsistency MUST be rejected
      const badCurrency = psql(`
        INSERT INTO public.subscription_orders (
          organization_id, order_reference, plan_tier, billing_cycle,
          base_amount, gst_amount, total_amount,
          base_amount_paise, gst_amount_paise, cgst_paise, sgst_paise, igst_paise, total_amount_paise,
          currency, payment_gateway, is_test_mode, transaction_mode, status
        ) VALUES (
          'ffffffff-ffff-ffff-ffff-ffffffff0001', 'ORD-T17-USD', 'pro', 'monthly',
          999.00, 179.82, 1178.82,
          99900, 17982, 8991, 8991, 0, 117882,
          'USD', 'sandbox', true, 'sandbox', 'created'
        );
      `);
      if (badCurrency.status === 0) {
        throw new Error("subscription_orders currency CHECK failed to block USD!");
      }

      // 3. Valid exact-paise order succeeds; duplicate (org_id, idempotency_key) is blocked
      const validOrder = psql(`
        INSERT INTO public.subscription_orders (
          organization_id, order_reference, plan_tier, billing_cycle,
          base_amount, gst_amount, total_amount,
          base_amount_paise, gst_amount_paise, cgst_paise, sgst_paise, igst_paise, total_amount_paise,
          currency, payment_gateway, gateway_order_id, is_test_mode, transaction_mode, idempotency_key, status
        ) VALUES (
          'ffffffff-ffff-ffff-ffff-ffffffff0001', 'ORD-T17-001', 'pro', 'monthly',
          999.00, 179.82, 1178.82,
          99900, 17982, 8991, 8991, 0, 117882,
          'INR', 'sandbox', 'sandbox_ord_t17_1', true, 'sandbox', 'idem-t17-key-1', 'created'
        );
      `);
      if (validOrder.status !== 0) throw new Error("Valid T17 order failed: " + validOrder.stderr);

      const dupIdem = psql(`
        INSERT INTO public.subscription_orders (
          organization_id, order_reference, plan_tier, billing_cycle,
          base_amount, gst_amount, total_amount,
          base_amount_paise, gst_amount_paise, cgst_paise, sgst_paise, igst_paise, total_amount_paise,
          currency, payment_gateway, gateway_order_id, is_test_mode, transaction_mode, idempotency_key, status
        ) VALUES (
          'ffffffff-ffff-ffff-ffff-ffffffff0001', 'ORD-T17-001-DUP', 'pro', 'monthly',
          999.00, 179.82, 1178.82,
          99900, 17982, 8991, 8991, 0, 117882,
          'INR', 'sandbox', 'sandbox_ord_t17_dup', true, 'sandbox', 'idem-t17-key-1', 'created'
        );
      `);
      if (dupIdem.status === 0) {
        throw new Error("Unique idempotency index failed to block duplicate order submission!");
      }

      // 4. Order state machine: created -> captured -> partially_refunded -> refunded; refunded -> captured MUST FAIL
      const transitions = psql(`
        UPDATE public.subscription_orders SET status = 'captured', gateway_payment_id = 'pay_t17_unique_1' WHERE order_reference = 'ORD-T17-001';
        UPDATE public.subscription_orders SET status = 'partially_refunded', refunded_amount_paise = 50000 WHERE order_reference = 'ORD-T17-001';
        UPDATE public.subscription_orders SET status = 'refunded', refunded_amount_paise = 117882 WHERE order_reference = 'ORD-T17-001';
      `);
      if (transitions.status !== 0) throw new Error("Valid order lifecycle transitions failed: " + transitions.stderr);

      const illegalReactivate = psql(`
        UPDATE public.subscription_orders SET status = 'captured' WHERE order_reference = 'ORD-T17-001';
      `);
      if (illegalReactivate.status === 0) {
        throw new Error("Order state-machine trigger failed to block refunded -> captured transition!");
      }

      // 5. Reusing gateway_payment_id across a second order MUST FAIL
      const dupPayId = psql(`
        INSERT INTO public.subscription_orders (
          organization_id, order_reference, plan_tier, billing_cycle,
          base_amount, gst_amount, total_amount,
          base_amount_paise, gst_amount_paise, cgst_paise, sgst_paise, igst_paise, total_amount_paise,
          currency, payment_gateway, gateway_order_id, gateway_payment_id, is_test_mode, transaction_mode, status
        ) VALUES (
          'ffffffff-ffff-ffff-ffff-ffffffff0002', 'ORD-T17-REUSE-PAY', 'pro', 'monthly',
          999.00, 179.82, 1178.82,
          99900, 17982, 8991, 8991, 0, 117882,
          'INR', 'sandbox', 'sandbox_ord_t17_2', 'pay_t17_unique_1', true, 'sandbox', 'captured'
        );
      `);
      if (dupPayId.status === 0) {
        throw new Error("Unique gateway_payment_id index failed to block duplicate charge replay!");
      }

      // 6. Immutable append-only financial_audit_events blocks UPDATE, DELETE, non-zero worker commission & cross-org reads
      const auditIns = psql(`
        INSERT INTO public.financial_audit_events (
          id, organization_id, actor_user_id, actor_role, event_type, order_reference, amount_paise, worker_commission_paise, is_test_mode, summary
        ) VALUES (
          '17171717-1717-1717-1717-171717170001', 'ffffffff-ffff-ffff-ffff-ffffffff0001', '66666666-6666-6666-6666-666666660001', 'contractor', 'payment_captured', 'ORD-T17-001', 117882, 0, true, 'Sandbox capture verified'
        );
      `);
      if (auditIns.status !== 0) throw new Error("financial_audit_events insert failed: " + auditIns.stderr);

      const auditTamper = psql(`UPDATE public.financial_audit_events SET summary = 'tampered' WHERE id = '17171717-1717-1717-1717-171717170001';`);
      const auditDelete = psql(`DELETE FROM public.financial_audit_events WHERE id = '17171717-1717-1717-1717-171717170001';`);
      const auditBadComm = psql(`
        INSERT INTO public.financial_audit_events (actor_role, event_type, amount_paise, worker_commission_paise, is_test_mode, summary)
        VALUES ('system', 'worker_payout_recorded', 100000, 500, true, 'Illegal commission');
      `);
      if (auditTamper.status === 0 || auditDelete.status === 0 || auditBadComm.status === 0) {
        throw new Error("financial_audit_events immutability or zero-commission CHECK failed!");
      }

      const orgBSeesOrgAAudit = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '66666666-6666-6666-6666-666666660002';
        SELECT count(*) FROM public.financial_audit_events WHERE id = '17171717-1717-1717-1717-171717170001';
        COMMIT;
      `);
      const orgASeesOwnAudit = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '66666666-6666-6666-6666-666666660001';
        SELECT count(*) FROM public.financial_audit_events WHERE id = '17171717-1717-1717-1717-171717170001';
        COMMIT;
      `);
      if (orgBSeesOrgAAudit.stdout.trim() !== "0" || orgASeesOwnAudit.stdout.trim() !== "1") {
        throw new Error(`financial_audit_events RLS isolation failed: orgA=${orgASeesOwnAudit.stdout.trim()}, orgB=${orgBSeesOrgAAudit.stdout.trim()}`);
      }

      // 7. worker_payout_confirmations blocks non-zero platform_commission_amount
      const badPayoutComm = psql(`
        INSERT INTO public.worker_payout_confirmations (
          worker_profile_id, contractor_organization_id, contractor_declared_amount, worker_agreed_amount, actual_payout_amount, platform_commission_amount, payout_method, payout_reference
        ) VALUES (
          '55555555-5555-5555-5555-555555550001', 'ffffffff-ffff-ffff-ffff-ffffffff0001', 1500, 1500, 1500, 15.00, 'upi', 'UTR-T17-BADCOMM'
        );
      `);
      if (badPayoutComm.status === 0) {
        throw new Error("worker_payout_confirmations zero-commission guard failed to block 15.00 commission!");
      }

      return "Paise checks, INR lock, idempotency, gateway_payment_id uniqueness, order state machine, immutable audit RLS & zero-commission payouts verified";
    });

    // T18: Phase 18 Admin Audit Immutability, Mandatory Reasons, Dual-Approval Anti-Self-Approval, Feature Flags & Abuse Reports RLS
    runTest("T18: Phase 18 append-only admin audit, dual-approval distinct approvers, feature flags & abuse reports RLS", () => {
      const seed = psql(`
        INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
          ('99999999-9999-9999-9999-999999990001', 'admin1@phone.kaamsetu.internal', '{"full_name":"Admin Primary","role":"admin","phone":"+919864990001"}'),
          ('99999999-9999-9999-9999-999999990002', 'admin2@phone.kaamsetu.internal', '{"full_name":"Admin Secondary","role":"admin","phone":"+919864990002"}'),
          ('99999999-9999-9999-9999-999999990003', 'user18@phone.kaamsetu.internal', '{"full_name":"Worker 18","role":"worker","phone":"+919864990003"}')
        ON CONFLICT DO NOTHING;

        BEGIN;
        SET LOCAL ROLE service_role;
        UPDATE public.profiles SET role = 'admin' WHERE id IN ('99999999-9999-9999-9999-999999990001', '99999999-9999-9999-9999-999999990002');
        UPDATE public.profiles SET role = 'worker' WHERE id = '99999999-9999-9999-9999-999999990003';
        COMMIT;
      `);
      if (seed.status !== 0) throw new Error("T18 seed failed: " + seed.stderr);

      // 1. Short reason (< 10 chars) rejected by DB CHECK on admin_governance_audit_logs
      const shortReason = psql(`
        INSERT INTO public.admin_governance_audit_logs (
          actor_user_id, actor_role, mfa_verified, action, target_type, target_id, reason, entry_digest
        ) VALUES (
          '99999999-9999-9999-9999-999999990001', 'admin', true, 'account_suspended', 'user', '99999999-9999-9999-9999-999999990003', 'short', 'digest-short'
        );
      `);
      if (shortReason.status === 0) {
        throw new Error("admin_governance_audit_logs failed to reject reason shorter than 10 chars!");
      }

      // 2. Valid audit row persists, blocks UPDATE & DELETE, and hides rows from non-admins via RLS
      const validAudit = psql(`
        INSERT INTO public.admin_governance_audit_logs (
          id, actor_user_id, actor_role, mfa_verified, action, target_type, target_id, reason, entry_digest
        ) VALUES (
          '18181818-1818-1818-1818-181818180001', '99999999-9999-9999-9999-999999990001', 'admin', true, 'account_suspended', 'user', '99999999-9999-9999-9999-999999990003', 'Repeated verified policy violation under ticket INC-18', 'sha256-t18-01'
        );
      `);
      if (validAudit.status !== 0) throw new Error("Valid admin audit insert failed: " + validAudit.stderr);

      const updAudit = psql(`UPDATE public.admin_governance_audit_logs SET reason = 'Tampered justification override' WHERE id = '18181818-1818-1818-1818-181818180001';`);
      const delAudit = psql(`DELETE FROM public.admin_governance_audit_logs WHERE id = '18181818-1818-1818-1818-181818180001';`);
      if (updAudit.status === 0 || delAudit.status === 0) {
        throw new Error("admin_governance_audit_logs immutability trigger failed to block UPDATE/DELETE!");
      }

      const workerReadsAudit = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '99999999-9999-9999-9999-999999990003';
        SELECT count(*) FROM public.admin_governance_audit_logs;
        COMMIT;
      `);
      const adminReadsAudit = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '99999999-9999-9999-9999-999999990001';
        SELECT count(*) FROM public.admin_governance_audit_logs;
        COMMIT;
      `);
      if (workerReadsAudit.stdout.trim() !== "0" || Number(adminReadsAudit.stdout.trim()) < 1) {
        throw new Error(`admin_governance_audit_logs RLS failed: worker=${workerReadsAudit.stdout.trim()}, admin=${adminReadsAudit.stdout.trim()}`);
      }

      // 3. Dual approval blocks same-admin self-approval at DB CHECK level & allows distinct secondary approver
      const selfApprove = psql(`
        INSERT INTO public.admin_dual_approval_requests (
          operation_type, target_type, target_id, reason, primary_admin_id, secondary_admin_id, status
        ) VALUES (
          'feature_flag_critical_change', 'feature_flag', 'live_payment_gateway_activation', 'Attempting self approval bypass', '99999999-9999-9999-9999-999999990001', '99999999-9999-9999-9999-999999990001', 'approved'
        );
      `);
      if (selfApprove.status === 0) {
        throw new Error("admin_dual_approval_requests CHECK failed to block same-admin self-approval!");
      }

      const distinctApprove = psql(`
        INSERT INTO public.admin_dual_approval_requests (
          operation_type, target_type, target_id, reason, primary_admin_id, secondary_admin_id, status
        ) VALUES (
          'feature_flag_critical_change', 'feature_flag', 'live_payment_gateway_activation', 'Independent second administrator review completed', '99999999-9999-9999-9999-999999990001', '99999999-9999-9999-9999-999999990002', 'approved'
        );
      `);
      if (distinctApprove.status !== 0) throw new Error("Distinct dual approval failed: " + distinctApprove.stderr);

      // 4. Feature flags seeded safely (live payments & expansion OFF) and hidden from non-admins via RLS
      const flagsCheck = psql(`
        SELECT count(*) FROM public.platform_feature_flags
        WHERE flag_key IN ('live_payment_gateway_activation', 'regional_expansion_beyond_pilot')
          AND is_enabled = false AND requires_dual_approval = true;
      `);
      const workerReadsFlags = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '99999999-9999-9999-9999-999999990003';
        SELECT count(*) FROM public.platform_feature_flags;
        COMMIT;
      `);
      if (flagsCheck.stdout.trim() !== "2" || workerReadsFlags.stdout.trim() !== "0") {
        throw new Error(`platform_feature_flags verification failed: safeFlags=${flagsCheck.stdout.trim()}, workerRows=${workerReadsFlags.stdout.trim()}`);
      }

      // 5. Abuse reports allow authenticated reporter submit & admin moderation while isolating non-admins
      const abuseIns = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '99999999-9999-9999-9999-999999990003';
        INSERT INTO public.abuse_reports (id, reporter_id, target_type, target_id, reason)
        VALUES ('18181818-1818-1818-1818-181818180010', '99999999-9999-9999-9999-999999990003', 'worker_profile', '55555555-5555-5555-5555-555555550001', 'Suspected impersonation report for review');
        COMMIT;
      `);
      if (abuseIns.status !== 0) throw new Error("Abuse report insert failed: " + abuseIns.stderr);

      const adminModAbuse = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '99999999-9999-9999-9999-999999990001';
        UPDATE public.abuse_reports
        SET status = 'resolved', moderator_id = '99999999-9999-9999-9999-999999990001', resolution_reason = 'Verified identity with worker directly'
        WHERE id = '18181818-1818-1818-1818-181818180010';
        COMMIT;
      `);
      if (adminModAbuse.status !== 0) throw new Error("Admin abuse report moderation failed: " + adminModAbuse.stderr);

      return "Append-only admin audit, mandatory reason check, dual-approval anti-self-approval, feature flags & abuse reports RLS verified";
    });

    // T19: Phase 19 — Append-only user_consents immutability, privacy_data_requests owner isolation & tightened worker_privacy_settings RLS
    runTest("T19: Phase 19 consent ledger immutability, privacy_data_requests RLS & worker_privacy_settings isolation", () => {
      const seed19 = psql(`
        INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
          ('99191919-1919-1919-1919-191919190001', 'u19a@phone.kaamsetu.internal', '{"full_name":"Privacy Worker A","role":"worker","phone":"+919864190001"}'),
          ('99191919-1919-1919-1919-191919190002', 'u19b@phone.kaamsetu.internal', '{"full_name":"Privacy Customer B","role":"customer","phone":"+919864190002"}')
        ON CONFLICT DO NOTHING;

        INSERT INTO public.worker_profiles (id, user_id, registry_id, slug, occupation_id, headline, city, state, pincode, is_published)
        VALUES (
          '19191919-1919-1919-1919-191919190010',
          '99191919-1919-1919-1919-191919190001',
          'IN-AS-2026-1919-KS',
          'privacy-worker-a-guwahati',
          '11111111-1111-1111-1111-111111111101',
          'Plumber',
          'Guwahati',
          'Assam',
          '781001',
          true
        ) ON CONFLICT DO NOTHING;

        INSERT INTO public.worker_privacy_settings (worker_profile_id)
        VALUES ('19191919-1919-1919-1919-191919190010')
        ON CONFLICT DO NOTHING;
      `);
      if (seed19.status !== 0) throw new Error("T19 seed failed: " + seed19.stderr);

      // 1. User A inserts consent grant & withdrawal; cross-user User B cannot read User A's consents
      const insConsent = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '99191919-1919-1919-1919-191919190001';
        INSERT INTO public.user_consents (id, user_id, consent_type, consent_version, consent_purpose, granted, action, source_surface)
        VALUES ('19191919-1919-1919-1919-191919190020', '99191919-1919-1919-1919-191919190001', 'public_directory_listing', '2026.12-phase19', 'Public directory discovery', true, 'granted', 'privacy_center');
        INSERT INTO public.user_consents (id, user_id, consent_type, consent_version, consent_purpose, granted, action, source_surface, withdrawn_at)
        VALUES ('19191919-1919-1919-1919-191919190021', '99191919-1919-1919-1919-191919190001', 'public_directory_listing', '2026.12-phase19', 'Public directory discovery', false, 'withdrawn', 'privacy_center', now());
        COMMIT;
      `);
      if (insConsent.status !== 0) throw new Error("User consent insert failed: " + insConsent.stderr);

      // Append-only trigger blocks UPDATE and DELETE on user_consents
      const updConsent = psql(`UPDATE public.user_consents SET granted = true WHERE id = '19191919-1919-1919-1919-191919190021';`);
      const delConsent = psql(`DELETE FROM public.user_consents WHERE id = '19191919-1919-1919-1919-191919190021';`);
      if (updConsent.status === 0 || delConsent.status === 0) {
        throw new Error("user_consents append-only trigger failed to block UPDATE/DELETE!");
      }

      const userBReadsConsents = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '99191919-1919-1919-1919-191919190002';
        SELECT count(*) FROM public.user_consents WHERE user_id = '99191919-1919-1919-1919-191919190001';
        COMMIT;
      `);
      if (userBReadsConsents.stdout.trim() !== "0") {
        throw new Error(`Cross-user consent isolation failed: userB saw ${userBReadsConsents.stdout.trim()} rows`);
      }

      // 2. privacy_data_requests allows owner insert/select, blocks cross-user read & insert
      const insReq = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '99191919-1919-1919-1919-191919190001';
        INSERT INTO public.privacy_data_requests (user_id, request_type, status, export_format, export_sha256, completed_at)
        VALUES ('99191919-1919-1919-1919-191919190001', 'data_export', 'completed', 'json', 'sha256-t19-export', now());
        COMMIT;
      `);
      if (insReq.status !== 0) throw new Error("privacy_data_requests insert failed: " + insReq.stderr);

      const userBReadsReqs = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '99191919-1919-1919-1919-191919190002';
        SELECT count(*) FROM public.privacy_data_requests WHERE user_id = '99191919-1919-1919-1919-191919190001';
        COMMIT;
      `);
      if (userBReadsReqs.stdout.trim() !== "0") {
        throw new Error(`Cross-user privacy_data_requests isolation failed: userB saw ${userBReadsReqs.stdout.trim()}`);
      }

      // 3. Tightened worker_privacy_settings RLS prevents User B from reading Worker A's privacy settings
      const userBReadsPrivacy = psql(`
        BEGIN;
        SET LOCAL ROLE authenticated;
        SET LOCAL "request.jwt.claim.sub" = '99191919-1919-1919-1919-191919190002';
        SELECT count(*) FROM public.worker_privacy_settings WHERE worker_profile_id = '19191919-1919-1919-1919-191919190010';
        COMMIT;
      `);
      if (userBReadsPrivacy.stdout.trim() !== "0") {
        throw new Error(`worker_privacy_settings RLS failed: userB saw ${userBReadsPrivacy.stdout.trim()}`);
      }

      return "Append-only user_consents, privacy_data_requests owner isolation, and tightened worker_privacy_settings RLS verified";
    });

    // T20: Phase 20 Performance Hot-Path Composite & Covering Indexes (Migration 60)
    runTest("T20: Phase 20 hot-path composite & covering indexes exist on Postgres catalog", () => {
      const idxRes = psql(`
        SELECT indexname
        FROM pg_indexes
        WHERE schemaname = 'public'
          AND indexname IN (
            'idx_cohort_participants_cohort_metrics',
            'idx_institutional_assessments_inst_status_created',
            'idx_vendor_enquiries_vendor_status_created',
            'idx_user_notifications_user_created_desc',
            'idx_subscription_orders_org_status_created',
            'idx_worker_profiles_pub_city_cat_score'
          )
        ORDER BY indexname;
      `);
      if (idxRes.status !== 0) {
        throw new Error("pg_indexes lookup failed: " + idxRes.stderr);
      }
      const found = idxRes.stdout
        .trim()
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean);
      const expected = [
        "idx_cohort_participants_cohort_metrics",
        "idx_institutional_assessments_inst_status_created",
        "idx_subscription_orders_org_status_created",
        "idx_user_notifications_user_created_desc",
        "idx_vendor_enquiries_vendor_status_created",
      ];
      for (const name of expected) {
        if (!found.includes(name)) {
          throw new Error(`Missing expected Phase 20 index: ${name} (found: ${found.join(", ")})`);
        }
      }
      return `${found.length} hot-path composite indexes active (${found.join(", ")})`;
    });
  });

  // ---------------------------------------------------------------------------
  // SUITE B: REPRESENTATIVE PRE-EXISTING SCHEMA UPGRADE TEST (1..36 -> SEED -> 37..49)
  // ---------------------------------------------------------------------------
  withDisposablePostgres(55434, ({ psql }) => {
    const legacyFiles = files.slice(0, 36);
    const upgradeFiles = files.slice(36);

    for (const f of legacyFiles) {
      const res = psql(null, path.join(MIGRATIONS_DIR, f));
      if (res.status !== 0) {
        report.upgradeDb.failed.push({ phase: "legacy", file: f, error: (res.stderr || "").trim() });
      }
    }

    // Seed pre-existing Phase-40-era rows (legacy 10-digit phones, NULL emails, existing booking)
    const legacySeed = psql(`
      INSERT INTO public.occupations (id, name, hindi_name, slug, nsqf_level)
      VALUES ('11111111-1111-1111-1111-111111111109', 'Plumber', 'प्लंबर', 'plumber-legacy', 4)
      ON CONFLICT DO NOTHING;

      INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
        ('77777777-7777-7777-7777-777777770001', 'legacy1@phone.kaamsetu.internal', '{"full_name":"Legacy Worker 1","role":"worker","phone":"9876500001"}'),
        ('77777777-7777-7777-7777-777777770002', 'legacy2@phone.kaamsetu.internal', '{"full_name":"Legacy Customer","role":"customer","phone":"09876500002"}');

      UPDATE public.profiles SET email = NULL WHERE id = '77777777-7777-7777-7777-777777770001';
      UPDATE public.profiles SET email = NULL WHERE id = '77777777-7777-7777-7777-777777770002';

      INSERT INTO public.worker_profiles (id, user_id, registry_id, slug, occupation_id, headline, city, state, pincode, is_published)
      VALUES ('88888888-8888-8888-8888-888888880001', '77777777-7777-7777-7777-777777770001', 'IN-AS-2025-9999-KS', 'legacy-plumber-guwahati', '11111111-1111-1111-1111-111111111109', 'Legacy Plumber', 'Guwahati', 'Assam', '781001', true);

      INSERT INTO public.bookings (id, booking_reference, customer_id, worker_profile_id, service_title, location_address, location_city, scheduled_start, estimated_cost, status)
      VALUES ('88888888-8888-8888-8888-888888880002', 'BK-LEGACY-01', '77777777-7777-7777-7777-777777770002', '88888888-8888-8888-8888-888888880001', 'Pipe Leak Fix', 'Panbazar', 'Guwahati', now() + interval '1 day', 900, 'requested');
    `);
    if (legacySeed.status !== 0) {
      report.upgradeDb.failed.push({ phase: "legacy_seed", file: "seed", error: legacySeed.stderr });
    }

    for (const f of upgradeFiles) {
      const res = psql(null, path.join(MIGRATIONS_DIR, f));
      if (res.status !== 0) {
        report.upgradeDb.failed.push({ phase: "upgrade", file: f, error: (res.stderr || "").trim() });
      }
    }

    const verifyUpgrade = psql(`
      SELECT json_build_object(
        'profilesCount', (SELECT count(*) FROM public.profiles WHERE id IN ('77777777-7777-7777-7777-777777770001','77777777-7777-7777-7777-777777770002')),
        'workerNormalizedPhone', (SELECT phone_e164 FROM public.profiles WHERE id = '77777777-7777-7777-7777-777777770001'),
        'customerNormalizedPhone', (SELECT phone_e164 FROM public.profiles WHERE id = '77777777-7777-7777-7777-777777770002'),
        'bookingCommission', (SELECT platform_commission_amount::text FROM public.bookings WHERE id = '88888888-8888-8888-8888-888888880002'),
        'tablesRlsOff', COALESCE((SELECT json_agg(c.relname) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity = false), '[]'::json)
      )::text;
    `);
    const checks = JSON.parse(verifyUpgrade.stdout.trim());
    report.upgradeDb.checks = checks;
    report.upgradeDb.seededPreserved =
      checks.profilesCount === 2 &&
      checks.workerNormalizedPhone === "+919876500001" &&
      checks.customerNormalizedPhone === "+919876500002" &&
      checks.bookingCommission === "0.00" &&
      checks.tablesRlsOff.length === 0;
  });

  const cat = report.emptyDb.catalog;
  const allBehPassed = report.behavioralTests.every((t) => t.passed);
  report.passed =
    report.emptyDb.failed.length === 0 &&
    cat.tablesRlsOff.length === 0 &&
    cat.secdefNoSearchPath.length === 0 &&
    cat.publicExecSecdef.length === 0 &&
    cat.zeroCommissionCheckExists === true &&
    report.upgradeDb.failed.length === 0 &&
    report.upgradeDb.seededPreserved === true &&
    allBehPassed;

  return report;
}

// CLI execution
if (import.meta.url === `file://${process.argv[1]}`) {
  const args = new Set(process.argv.slice(2));
  const staticOnly = args.has("--static");
  const requireLive = args.has("--live");

  const staticRes = runStaticMigrationAndDriftAudit();
  console.log(
    `[STATIC MIGRATION & DRIFT CHECK] Migrations: ${staticRes.migrationCount} (latest: ${staticRes.latestMigration}) | Errors: ${staticRes.errors.length}`
  );
  if (!staticRes.passed) {
    for (const e of staticRes.errors) console.error("  ✗", e);
    process.exit(1);
  }
  console.log("  ✓ Static migration ordering, PII policy guard, and TypeScript schema-drift check passed.");

  if (staticOnly) process.exit(0);

  const pgBin = findPgBin();
  if (!pgBin) {
    if (requireLive) {
      console.error("✗ Local PostgreSQL binaries (initdb/pg_ctl/psql) not found for --live mode.");
      process.exit(1);
    }
    console.log("  ℹ Local PostgreSQL not installed; skipping live disposable DB execution (run on a host with Postgres for full live check).");
    process.exit(0);
  }

  console.log(`\n[LIVE POSTGRESQL VERIFICATION] Using binaries in ${pgBin}...`);
  const live = runLivePostgresVerification();
  console.log(`  Empty DB Migrations: ${live.emptyDb.passed}/${live.emptyDb.total} PASS (${live.emptyDb.failed.length} failed)`);
  if (live.emptyDb.failed.length) {
    for (const f of live.emptyDb.failed) console.error("    ✗", f.file, "->", f.error);
  }
  console.log("  Catalog Audit:", JSON.stringify(live.emptyDb.catalog));
  console.log(`  Upgrade DB (1..36 -> seed -> 37..49): failed=${live.upgradeDb.failed.length}, preserved=${live.upgradeDb.seededPreserved}, checks=${JSON.stringify(live.upgradeDb.checks)}`);
  for (const t of live.behavioralTests) {
    console.log(`  ${t.passed ? "✓" : "✗"} ${t.name} ${t.passed ? `(${t.detail})` : `— ${t.error}`}`);
  }

  if (!live.passed) {
    process.exit(1);
  }
  console.log("\n✓ ALL LIVE POSTGRESQL EMPTY-DB, UPGRADE, RLS, SECURITY DEFINER, OTP, PROOF & ZERO-COMMISSION CHECKS PASSED.");
}
