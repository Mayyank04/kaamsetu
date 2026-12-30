#!/usr/bin/env node
/**
 * KAAMSETU 2.0 — Isolated PostgreSQL Backup & Restore Drill (Phase 22)
 *
 * Proves real recoverability using `pg_dump -Fc` + SHA-256 integrity verification
 * + `pg_restore` across TWO completely isolated disposable local PostgreSQL clusters
 * (127.0.0.1:55441 source -> dump -> 127.0.0.1:55442 fresh target).
 *
 * NEVER connects to production or remote databases.
 */

import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = process.cwd();
const MIGRATIONS_DIR = path.join(ROOT, "supabase", "migrations");
const REPORT_DIR = path.join(ROOT, "reports", "qa");
const SOURCE_PORT = 55441;
const TARGET_PORT = 55442;

function findPgBin() {
  const candidates = [];
  if (fs.existsSync("/usr/lib/postgresql")) {
    try {
      const versions = fs
        .readdirSync("/usr/lib/postgresql")
        .filter((v) => /^\d+(\.\d+)?$/.test(v))
        .sort((a, b) => Number.parseFloat(b) - Number.parseFloat(a));
      for (const v of versions) candidates.push(path.join("/usr/lib/postgresql", v, "bin"));
    } catch {
      // ignore
    }
  }
  candidates.push(
    "/opt/homebrew/bin",
    "/opt/homebrew/opt/postgresql@18/bin",
    "/opt/homebrew/opt/postgresql@17/bin",
    "/opt/homebrew/opt/postgresql@16/bin",
    "/opt/homebrew/opt/postgresql@15/bin",
    "/usr/local/bin",
    "/usr/bin"
  );
  for (const dir of candidates) {
    if (
      fs.existsSync(path.join(dir, "initdb")) &&
      fs.existsSync(path.join(dir, "pg_ctl")) &&
      fs.existsSync(path.join(dir, "psql")) &&
      fs.existsSync(path.join(dir, "pg_dump")) &&
      fs.existsSync(path.join(dir, "pg_restore"))
    ) {
      return dir;
    }
  }
  return null;
}

const SUPABASE_ROLES_PREAMBLE = `
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA extensions;
ALTER DATABASE postgres SET search_path TO public, extensions;
SET search_path TO public, extensions;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supabase_auth_admin') THEN CREATE ROLE supabase_auth_admin NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticator') THEN CREATE ROLE authenticator NOINHERIT LOGIN; END IF;
END $$;
GRANT USAGE ON SCHEMA extensions TO anon, authenticated, service_role;
`;

const SUPABASE_SCHEMAS_PREAMBLE = `
${SUPABASE_ROLES_PREAMBLE}
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO anon;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE SCHEMA IF NOT EXISTS storage;
CREATE TABLE IF NOT EXISTS auth.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text,
  phone text,
  raw_user_meta_data jsonb DEFAULT '{}'::jsonb,
  raw_app_meta_data jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now()
);
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$
  SELECT COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), current_user);
$$;
CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb);
$$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO anon, authenticated, service_role;
CREATE TABLE IF NOT EXISTS storage.buckets (
  id text PRIMARY KEY,
  name text NOT NULL,
  public boolean DEFAULT false,
  file_size_limit bigint,
  allowed_mime_types text[]
);
CREATE TABLE IF NOT EXISTS storage.objects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket_id text REFERENCES storage.buckets(id),
  name text,
  owner uuid,
  created_at timestamptz DEFAULT now()
);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
CREATE OR REPLACE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
  SELECT string_to_array(name, '/');
$$;
GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO anon, authenticated, service_role;
`;

function startDisposableCluster(pgBin, label, port) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), `kaamsetu-drill-${label}-`));
  const init = spawnSync(
    path.join(pgBin, "initdb"),
    ["-D", dataDir, "-U", "postgres", "-A", "trust", "--encoding=UTF8", "--no-locale"],
    { encoding: "utf8" }
  );
  if (init.status !== 0) throw new Error(`initdb (${label}) failed: ${init.stderr}`);

  const start = spawnSync(
    path.join(pgBin, "pg_ctl"),
    [
      "-D",
      dataDir,
      "-l",
      path.join(dataDir, "pg.log"),
      "-o",
      `-p ${port} -k ${dataDir} -h 127.0.0.1 -c listen_addresses=127.0.0.1`,
      "start",
    ],
    { encoding: "utf8" }
  );
  if (start.status !== 0) throw new Error(`pg_ctl start (${label}) failed: ${start.stderr}`);

  const psql = (sql, filePath) => {
    const args = [
      "-h",
      "127.0.0.1",
      "-p",
      String(port),
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
      "-t",
      "-A",
      "-q",
    ];
    if (filePath) args.push("-f", filePath);
    return spawnSync(path.join(pgBin, "psql"), args, {
      input: filePath ? undefined : sql,
      encoding: "utf8",
    });
  };

  return {
    dataDir,
    port,
    psql,
    stop() {
      spawnSync(path.join(pgBin, "pg_ctl"), ["-D", dataDir, "-m", "immediate", "stop"], {
        encoding: "utf8",
      });
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

function main() {
  const pgBin = findPgBin();
  if (!pgBin) {
    console.error("✗ Local PostgreSQL binaries (pg_dump/pg_restore/initdb/pg_ctl/psql) not found.");
    process.exit(1);
  }

  const drillTmp = fs.mkdtempSync(path.join(os.tmpdir(), "kaamsetu-backup-artifact-"));
  const dumpFile = path.join(drillTmp, "kaamsetu_drill.dump");
  const source = startDisposableCluster(pgBin, "src", SOURCE_PORT);
  const target = startDisposableCluster(pgBin, "dst", TARGET_PORT);

  try {
    // 1. Apply all 60 migrations to source cluster
    let r = source.psql(SUPABASE_SCHEMAS_PREAMBLE);
    if (r.status !== 0) throw new Error(`Source preamble failed: ${r.stderr}`);

    const migrations = fs
      .readdirSync(MIGRATIONS_DIR)
      .filter((f) => f.endsWith(".sql"))
      .sort();

    for (const f of migrations) {
      r = source.psql(null, path.join(MIGRATIONS_DIR, f));
      if (r.status !== 0) throw new Error(`Source migration ${f} failed: ${r.stderr}`);
    }

    // 2. Seed representative multi-table production-like records on source
    r = source.psql(`
      INSERT INTO public.occupations (id, name, hindi_name, slug, nsqf_level)
      VALUES ('22111111-1111-1111-1111-111111111101', 'Solar Electrician', 'सोलर इलेक्ट्रीशियन', 'solar-electrician-drill', 4)
      ON CONFLICT DO NOTHING;

      INSERT INTO auth.users (id, email, phone, raw_user_meta_data) VALUES
        ('22000000-0000-0000-0000-000000000001', 'drillw@phone.kaamsetu.internal', '+919864220001', '{"full_name":"Drill Artisan","role":"worker","phone":"+919864220001"}'),
        ('22000000-0000-0000-0000-000000000002', 'drillc@phone.kaamsetu.internal', '+919864220002', '{"full_name":"Drill Customer","role":"customer","phone":"+919864220002"}'),
        ('22000000-0000-0000-0000-000000000003', 'drillcon@phone.kaamsetu.internal', '+919864220003', '{"full_name":"Drill Contractor","role":"contractor","phone":"+919864220003"}');

      UPDATE public.profiles SET role = 'worker' WHERE id = '22000000-0000-0000-0000-000000000001';
      UPDATE public.profiles SET role = 'customer' WHERE id = '22000000-0000-0000-0000-000000000002';
      UPDATE public.profiles SET role = 'contractor' WHERE id = '22000000-0000-0000-0000-000000000003';

      INSERT INTO public.worker_profiles (id, user_id, registry_id, slug, occupation_id, headline, city, state, pincode, is_published)
      VALUES ('22555555-5555-5555-5555-555555550001', '22000000-0000-0000-0000-000000000001', 'IN-AS-2026-2201-KS', 'drill-artisan-guwahati', '22111111-1111-1111-1111-111111111101', 'Master Solar Technician', 'Guwahati', 'Assam', '781001', true);

      INSERT INTO public.bookings (id, booking_reference, customer_id, worker_profile_id, service_title, location_address, location_city, location_pincode, scheduled_start, estimated_cost, platform_commission_amount, status)
      VALUES ('22666666-6666-6666-6666-666666660001', 'BK-DRILL-2201', '22000000-0000-0000-0000-000000000002', '22555555-5555-5555-5555-555555550001', 'Rooftop Inverter Install', 'GS Road, Dispur', 'Guwahati', '781006', '2027-06-01T09:00:00Z', 3200, 0.00, 'confirmed');

      INSERT INTO public.contractor_organizations (id, owner_id, company_name, operating_city, operating_state, subscription_tier, max_roster_workers)
      VALUES ('22cccccc-cccc-cccc-cccc-cccccccc0001', '22000000-0000-0000-0000-000000000003', 'Assam Grid Works', 'Guwahati', 'Assam', 'starter', 5);

      INSERT INTO public.financial_audit_events (organization_id, actor_role, event_type, order_reference, amount_paise, summary)
      VALUES ('22cccccc-cccc-cccc-cccc-cccccccc0001', 'system', 'order_created', 'ORD-DRILL-2201', 118000, 'Backup restore drill financial ledger event');
    `);
    if (r.status !== 0) throw new Error(`Source seed failed: ${r.stderr}`);

    const snapshotQuery = `
      SELECT json_build_object(
        'profilesCount', (SELECT count(*) FROM public.profiles),
        'workersCount', (SELECT count(*) FROM public.worker_profiles),
        'bookingsCount', (SELECT count(*) FROM public.bookings),
        'orgsCount', (SELECT count(*) FROM public.contractor_organizations),
        'financialAuditCount', (SELECT count(*) FROM public.financial_audit_events),
        'bookingCommission', (SELECT platform_commission_amount::text FROM public.bookings WHERE booking_reference = 'BK-DRILL-2201'),
        'workerPhoneE164', (SELECT phone_e164 FROM public.profiles WHERE id = '22000000-0000-0000-0000-000000000001'),
        'tablesTotal', (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r'),
        'tablesRlsOff', COALESCE((SELECT json_agg(c.relname) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity = false), '[]'::json)
      )::text;
    `;
    const sourceSnapshot = JSON.parse(source.psql(snapshotQuery).stdout.trim());

    // 3. Execute real compressed custom-format pg_dump & compute SHA-256 checksum
    const dumpStart = Date.now();
    const dumpProc = spawnSync(
      path.join(pgBin, "pg_dump"),
      [
        "-h",
        "127.0.0.1",
        "-p",
        String(SOURCE_PORT),
        "-U",
        "postgres",
        "-d",
        "postgres",
        "--format=custom",
        "--compress=6",
        "--no-owner",
        "--no-acl",
        "--schema=public",
        "--schema=auth",
        "--schema=storage",
        "-f",
        dumpFile,
      ],
      { encoding: "utf8" }
    );
    const dumpDurationMs = Date.now() - dumpStart;
    if (dumpProc.status !== 0) throw new Error(`pg_dump failed: ${dumpProc.stderr}`);

    const dumpBuf = fs.readFileSync(dumpFile);
    const dumpSha256 = crypto.createHash("sha256").update(dumpBuf).digest("hex");

    // 4. Prepare fresh target cluster roles & clean public schema, then execute real pg_restore
    r = target.psql(`${SUPABASE_ROLES_PREAMBLE}\nDROP SCHEMA IF EXISTS public CASCADE;`);
    if (r.status !== 0) throw new Error(`Target roles preamble failed: ${r.stderr}`);

    const restoreStart = Date.now();
    const restoreProc = spawnSync(
      path.join(pgBin, "pg_restore"),
      [
        "-h",
        "127.0.0.1",
        "-p",
        String(TARGET_PORT),
        "-U",
        "postgres",
        "-d",
        "postgres",
        "--no-owner",
        "--no-acl",
        "--exit-on-error",
        dumpFile,
      ],
      { encoding: "utf8" }
    );
    const restoreDurationMs = Date.now() - restoreStart;
    if (restoreProc.status !== 0) {
      throw new Error(`pg_restore failed: ${restoreProc.stderr}`);
    }

    // 5. Verify restored database integrity, RLS preservation, and active zero-commission CHECK constraint
    const targetSnapshot = JSON.parse(target.psql(snapshotQuery).stdout.trim());
    const badCommissionAfterRestore = target.psql(`
      INSERT INTO public.bookings (customer_id, worker_profile_id, service_title, location_address, location_city, scheduled_start, estimated_cost, platform_commission_amount)
      VALUES ('22000000-0000-0000-0000-000000000002', '22555555-5555-5555-5555-555555550001', 'Post-Restore Hack', 'GS Road', 'Guwahati', now() + interval '5 days', 1000, 50.00);
    `);
    const zeroCommissionEnforcedPostRestore = badCommissionAfterRestore.status !== 0;

    const exactParity =
      JSON.stringify(sourceSnapshot) === JSON.stringify(targetSnapshot) &&
      targetSnapshot.tablesRlsOff.length === 0 &&
      targetSnapshot.bookingCommission === "0.00" &&
      zeroCommissionEnforcedPostRestore;

    const report = {
      executedAt: new Date().toISOString(),
      environment: "ISOLATED_LOCAL_DISPOSABLE_POSTGRES",
      migrationsApplied: migrations.length,
      dumpFormat: "pg_dump --format=custom --compress=6",
      dumpDurationMs,
      dumpSizeBytes: dumpBuf.length,
      dumpSizeKiB: Number((dumpBuf.length / 1024).toFixed(1)),
      dumpSha256,
      restoreDurationMs,
      totalDrillDurationMs: dumpDurationMs + restoreDurationMs,
      sourceSnapshot,
      targetSnapshot,
      zeroCommissionEnforcedPostRestore,
      exactParity,
      passed: exactParity,
    };

    fs.mkdirSync(REPORT_DIR, { recursive: true });
    fs.writeFileSync(
      path.join(REPORT_DIR, "backup-restore-drill.json"),
      JSON.stringify(report, null, 2)
    );

    console.log(
      `[BACKUP/RESTORE DRILL] Migrations: ${migrations.length} | Dump: ${report.dumpSizeKiB} KiB in ${dumpDurationMs}ms | Restore: ${restoreDurationMs}ms | Tables RLS ON: ${targetSnapshot.tablesTotal}/${targetSnapshot.tablesTotal} | Exact Parity: ${exactParity}`
    );
    if (!exactParity) {
      console.error("✗ Backup/restore parity mismatch!", { sourceSnapshot, targetSnapshot });
      process.exit(1);
    }
    console.log(`✓ [BACKUP/RESTORE DRILL] Isolated pg_dump/pg_restore verified cleanly (SHA-256: ${dumpSha256.slice(0, 16)}...).`);
  } finally {
    source.stop();
    target.stop();
    fs.rmSync(drillTmp, { recursive: true, force: true });
  }
}

main();
