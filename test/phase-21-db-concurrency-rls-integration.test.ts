/**
 * KAAMSETU 2.0 — PHASE 21: LIVE DISPOSABLE POSTGRESQL INTEGRATION,
 * CONCURRENCY, TRANSACTIONS, FINANCIAL INVARIANTS & MULTI-TENANT RLS SUITE
 *
 * Boots a completely disposable isolated PostgreSQL cluster (or connects to CI's
 * isolated postgres container — strictly refusing any remote/production host),
 * applies all 60 migrations, and runs real parallel `pg.Pool` concurrency races
 * and cross-tenant PostgreSQL RLS queries.
 */

import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Pool } from "pg";

const ROOT = process.cwd();
const MIGRATIONS_DIR = path.join(ROOT, "supabase", "migrations");
const TEST_PG_PORT = 55439;

function findPgBin() {
  const candidates: string[] = [];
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
      fs.existsSync(path.join(dir, "psql"))
    ) {
      return dir;
    }
  }
  return null;
}

const SUPABASE_PREAMBLE = `
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supabase_auth_admin') THEN CREATE ROLE supabase_auth_admin NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticator') THEN CREATE ROLE authenticator NOINHERIT LOGIN; END IF;
END $$;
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

function assertLocalPostgresOnly(connStr: string) {
  const parsed = new URL(connStr);
  const host = parsed.hostname.toLowerCase();
  assert.ok(
    host === "127.0.0.1" || host === "localhost" || host === "postgres",
    `Refusing to run integration tests against non-isolated Postgres host: ${host}`
  );
}

describe("Phase 21 — Disposable PostgreSQL Concurrency, Transactions, Financial Invariants & Real RLS", () => {
  let pool: Pool;
  let tempDataDir: string | null = null;
  let pgBin: string | null = null;

  before(async () => {
    const externalCiUrl = process.env.KAAMSETU_TEST_POSTGRES_URL;
    let connectionString: string;
    let psqlCmd: string;
    let psqlEnv = { ...process.env };
    let psqlBaseArgs: string[];

    if (externalCiUrl) {
      assertLocalPostgresOnly(externalCiUrl);
      connectionString = externalCiUrl;
      psqlCmd = "psql";
      psqlBaseArgs = ["-v", "ON_ERROR_STOP=1", "-X", "-q", connectionString];
    } else {
      pgBin = findPgBin();
      assert.ok(
        pgBin,
        "Local PostgreSQL binaries (initdb/pg_ctl/psql) or KAAMSETU_TEST_POSTGRES_URL are required for Phase 21 DB integration tests"
      );
      tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "kaamsetu-p21-pg-"));
      const init = spawnSync(
        path.join(pgBin, "initdb"),
        ["-D", tempDataDir, "-U", "postgres", "-A", "trust", "--encoding=UTF8", "--no-locale"],
        { encoding: "utf8" }
      );
      assert.strictEqual(init.status, 0, `initdb failed: ${init.stderr}`);

      const logFile = path.join(tempDataDir, "pg.log");
      const start = spawnSync(
        path.join(pgBin, "pg_ctl"),
        [
          "-D",
          tempDataDir,
          "-l",
          logFile,
          "-o",
          `-p ${TEST_PG_PORT} -k ${tempDataDir} -h 127.0.0.1 -c listen_addresses=127.0.0.1 -c max_connections=60`,
          "start",
        ],
        { encoding: "utf8" }
      );
      assert.strictEqual(start.status, 0, `pg_ctl start failed: ${start.stderr}`);
      connectionString = `postgres://postgres@127.0.0.1:${TEST_PG_PORT}/postgres`;
      psqlCmd = path.join(pgBin, "psql");
      psqlBaseArgs = ["-v", "ON_ERROR_STOP=1", "-X", "-q", "-h", "127.0.0.1", "-p", String(TEST_PG_PORT), "-U", "postgres", "-d", "postgres"];
    }

    // Apply Supabase role/schema preamble + all 60 migrations cleanly
    const runPsql = (args: string[], input?: string) => {
      const res = spawnSync(psqlCmd, [...psqlBaseArgs, ...args], {
        input,
        encoding: "utf8",
        env: psqlEnv,
      });
      assert.strictEqual(res.status, 0, `psql failed (${args.join(" ")}): ${res.stderr}`);
    };

    runPsql(["-f", "-"], SUPABASE_PREAMBLE);
    const migrationFiles = fs
      .readdirSync(MIGRATIONS_DIR)
      .filter((f) => f.endsWith(".sql"))
      .sort();
    assert.ok(migrationFiles.length >= 60, `Expected >= 60 migrations, found ${migrationFiles.length}`);

    for (const file of migrationFiles) {
      runPsql(["-f", path.join(MIGRATIONS_DIR, file)]);
    }

    pool = new Pool({ connectionString, max: 16 });

    // Seed isolated deterministic fixtures across all personas
    await pool.query(`
      INSERT INTO public.occupations (id, name, hindi_name, slug, nsqf_level)
      VALUES ('11111111-1111-1111-1111-111111112101', 'Electrician', 'इलेक्ट्रीशियन', 'electrician-p21', 4)
      ON CONFLICT DO NOTHING;

      INSERT INTO auth.users (id, email, phone, raw_user_meta_data) VALUES
        ('21000000-0000-0000-0000-000000000001', 'w1@phone.kaamsetu.internal', '+919864210001', '{"full_name":"Ramesh Worker","role":"worker","phone":"+919864210001"}'),
        ('21000000-0000-0000-0000-000000000002', 'c1@phone.kaamsetu.internal', '+919864210002', '{"full_name":"Priya Customer","role":"customer","phone":"+919864210002"}'),
        ('21000000-0000-0000-0000-000000000003', 'c2@phone.kaamsetu.internal', '+919864210003', '{"full_name":"Vikram Customer 2","role":"customer","phone":"+919864210003"}'),
        ('21000000-0000-0000-0000-000000000004', 'con1@phone.kaamsetu.internal', '+919864210004', '{"full_name":"Org A Owner","role":"contractor","phone":"+919864210004"}'),
        ('21000000-0000-0000-0000-000000000005', 'con2@phone.kaamsetu.internal', '+919864210005', '{"full_name":"Org B Owner","role":"contractor","phone":"+919864210005"}'),
        ('21000000-0000-0000-0000-000000000006', 'v1@phone.kaamsetu.internal', '+919864210006', '{"full_name":"Vendor A","role":"vendor","phone":"+919864210006"}'),
        ('21000000-0000-0000-0000-000000000007', 'v2@phone.kaamsetu.internal', '+919864210007', '{"full_name":"Vendor B","role":"vendor","phone":"+919864210007"}'),
        ('21000000-0000-0000-0000-000000000008', 'adm1@phone.kaamsetu.internal', '+919864210008', '{"full_name":"Platform Admin","role":"admin","phone":"+919864210008"}')
      ON CONFLICT DO NOTHING;

      UPDATE public.profiles SET role = 'worker' WHERE id = '21000000-0000-0000-0000-000000000001';
      UPDATE public.profiles SET role = 'customer' WHERE id IN ('21000000-0000-0000-0000-000000000002','21000000-0000-0000-0000-000000000003');
      UPDATE public.profiles SET role = 'contractor' WHERE id IN ('21000000-0000-0000-0000-000000000004','21000000-0000-0000-0000-000000000005');
      UPDATE public.profiles SET role = 'vendor' WHERE id IN ('21000000-0000-0000-0000-000000000006','21000000-0000-0000-0000-000000000007');
      UPDATE public.profiles SET role = 'admin' WHERE id = '21000000-0000-0000-0000-000000000008';

      INSERT INTO public.worker_profiles (id, user_id, registry_id, slug, occupation_id, headline, city, state, pincode, is_published)
      VALUES (
        '21555555-5555-5555-5555-555555550001',
        '21000000-0000-0000-0000-000000000001',
        'IN-AS-2026-2101-KS',
        'ramesh-electrician-p21',
        '11111111-1111-1111-1111-111111112101',
        'Senior Industrial Electrician',
        'Guwahati',
        'Assam',
        '781001',
        true
      )
      ON CONFLICT DO NOTHING;

      INSERT INTO public.contractor_organizations (id, owner_id, company_name, operating_city, operating_state, subscription_tier, max_roster_workers) VALUES
        ('21cccccc-cccc-cccc-cccc-cccccccc0001', '21000000-0000-0000-0000-000000000004', 'Kamrup Solar Works A', 'Guwahati', 'Assam', 'starter', 5),
        ('21cccccc-cccc-cccc-cccc-cccccccc0002', '21000000-0000-0000-0000-000000000005', 'Khasi Hills Infra B', 'Shillong', 'Meghalaya', 'starter', 5)
      ON CONFLICT DO NOTHING;

      INSERT INTO public.contractor_projects (id, organization_id, title, client_name, location, status, start_date) VALUES
        ('21dddddd-dddd-dddd-dddd-dddddddd0001', '21cccccc-cccc-cccc-cccc-cccccccc0001', 'Guwahati Grid A', 'APDCL', 'Guwahati', 'planning', '2027-04-01'),
        ('21dddddd-dddd-dddd-dddd-dddddddd0002', '21cccccc-cccc-cccc-cccc-cccccccc0002', 'Shillong Hall B', 'Meghalaya PWD', 'Shillong', 'planning', '2027-04-01')
      ON CONFLICT DO NOTHING;

      INSERT INTO public.vendors (id, user_id, slug, business_name, display_name, primary_category_id, subcategory, state, district, city, locality, pincode, is_published) VALUES
        ('21eeeeee-eeee-eeee-eeee-eeeeeeee0001', '21000000-0000-0000-0000-000000000006', 'vendor-a-p21', 'Assam Silk Looms', 'Assam Silk Looms', 'clothing', 'tailor', 'Assam', 'Kamrup Metropolitan', 'Guwahati', 'Fancy Bazaar', '781001', false),
        ('21eeeeee-eeee-eeee-eeee-eeeeeeee0002', '21000000-0000-0000-0000-000000000007', 'vendor-b-p21', 'Shillong Pine Wood', 'Shillong Pine Wood', 'clothing', 'tailor', 'Meghalaya', 'East Khasi Hills', 'Shillong', 'Police Bazaar', '793001', true)
      ON CONFLICT DO NOTHING;
    `);
  });

  after(async () => {
    if (pool) await pool.end();
    if (tempDataDir && pgBin) {
      spawnSync(path.join(pgBin, "pg_ctl"), ["-D", tempDataDir, "-m", "immediate", "stop"], {
        encoding: "utf8",
      });
      fs.rmSync(tempDataDir, { recursive: true, force: true });
    }
  });

  async function queryAsAuthenticated<T = Record<string, unknown>>(
    userId: string,
    sql: string,
    params: unknown[] = []
  ): Promise<T[]> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL ROLE authenticated");
      await client.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [userId]);
      const res = await client.query(sql, params);
      await client.query("COMMIT");
      return res.rows as T[];
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  test("1. Concurrent OTP verification race (8 parallel clients): exactly 1 VERIFIED, 7 ALREADY_CONSUMED", async () => {
    await pool.query(
      `INSERT INTO public.otp_challenges (phone_hash, otp_hash, role, expires_at)
       VALUES ('p21_race_phone', 'p21_race_otp', 'worker', now() + interval '5 minutes')`
    );

    const results = await Promise.all(
      Array.from({ length: 8 }, async () => {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          await client.query("SET LOCAL ROLE service_role");
          const res = await client.query(
            `SELECT status_code FROM public.verify_and_consume_otp('p21_race_phone', 'p21_race_otp')`
          );
          await client.query("COMMIT");
          return res.rows[0]?.status_code as string;
        } finally {
          client.release();
        }
      })
    );

    const verified = results.filter((s) => s === "VERIFIED").length;
    const consumed = results.filter((s) => s === "ALREADY_CONSUMED").length;
    assert.strictEqual(verified, 1, `Expected exactly 1 VERIFIED under concurrency, got ${JSON.stringify(results)}`);
    assert.strictEqual(consumed, 7, `Expected 7 ALREADY_CONSUMED under concurrency, got ${JSON.stringify(results)}`);
  });

  test("2. Concurrent verification-proof replay race (8 parallel clients): exactly 1 CONSUMED, 7 rejected", async () => {
    const results = await Promise.all(
      Array.from({ length: 8 }, async () => {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          await client.query("SET LOCAL ROLE service_role");
          const res = await client.query(
            `SELECT consumed, reason FROM public.consume_verification_proof('jti-p21-race-001', 'p21_race_phone', now() + interval '15 minutes')`
          );
          await client.query("COMMIT");
          return res.rows[0] as { consumed: boolean; reason: string };
        } finally {
          client.release();
        }
      })
    );

    const winners = results.filter((r) => r.consumed === true && r.reason === "CONSUMED").length;
    const replays = results.filter((r) => r.consumed === false && r.reason === "ALREADY_CONSUMED").length;
    assert.strictEqual(winners, 1, `Expected exactly 1 proof winner, got ${JSON.stringify(results)}`);
    assert.strictEqual(replays, 7, `Expected 7 proof replays blocked, got ${JSON.stringify(results)}`);
  });

  test("3. Concurrent idempotent booking creation (5 parallel requests) & overlapping slot conflict protection", async () => {
    const slotIso = "2027-05-10T09:00:00Z";
    const parallelCreates = await Promise.all(
      Array.from({ length: 5 }, async () => {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          await client.query("SET LOCAL ROLE service_role");
          const res = await client.query(
            `SELECT public.create_booking_atomic(
              '21000000-0000-0000-0000-000000000002'::uuid,
              '21555555-5555-5555-5555-555555550001'::uuid,
              '3-Phase Inverter Setup',
              'Parallel race test',
              'House 14, GS Road',
              'Guwahati',
              '781001',
              $1::timestamptz,
              NULL,
              2400,
              'p21-idem-race-001'
            ) AS payload`,
            [slotIso]
          );
          await client.query("COMMIT");
          return res.rows[0].payload as {
            ok: boolean;
            idempotent_replay: boolean;
            booking: { id: string; platform_commission_amount: number };
          };
        } finally {
          client.release();
        }
      })
    );

    assert.ok(parallelCreates.every((r) => r.ok === true), "All 5 idempotent parallel requests must succeed cleanly");
    const uniqueBookingIds = new Set(parallelCreates.map((r) => r.booking.id));
    assert.strictEqual(uniqueBookingIds.size, 1, "All 5 concurrent retries must resolve to exactly 1 canonical booking row");
    const bookingId = [...uniqueBookingIds][0];

    const dbCount = await pool.query(`SELECT count(*)::int AS c FROM public.bookings WHERE idempotency_key = 'p21-idem-race-001'`);
    assert.strictEqual(dbCount.rows[0].c, 1);

    // Worker confirms booking, then Customer 2 attempts overlapping slot -> MUST reject with WORKER_SLOT_CONFLICT
    const confirmRes = await pool.query(
      `SELECT public.transition_booking_atomic(
        $1::uuid,
        '21000000-0000-0000-0000-000000000001'::uuid,
        'worker',
        'confirmed',
        NULL,
        NULL
      ) AS payload`,
      [bookingId]
    );
    assert.strictEqual(confirmRes.rows[0].payload.ok, true);

    const overlapRes = await pool.query(
      `SELECT public.create_booking_atomic(
        '21000000-0000-0000-0000-000000000003'::uuid,
        '21555555-5555-5555-5555-555555550001'::uuid,
        'Overlapping Panel Repair',
        'Overlap test',
        'Zoo Road',
        'Guwahati',
        '781001',
        '2027-05-10T10:00:00Z'::timestamptz,
        NULL,
        1500,
        'p21-overlap-002'
      ) AS payload`
    );
    assert.strictEqual(overlapRes.rows[0].payload.ok, false);
    assert.strictEqual(overlapRes.rows[0].payload.code, "WORKER_SLOT_CONFLICT");
  });

  test("4. Database-level financial invariants (zero commission, integer paise CHECK, append-only audit ledger)", async () => {
    await assert.rejects(
      pool.query(`
        INSERT INTO public.bookings (customer_id, worker_profile_id, service_title, location_address, location_city, scheduled_start, estimated_cost, platform_commission_amount)
        VALUES ('21000000-0000-0000-0000-000000000002', '21555555-5555-5555-5555-555555550001', 'Commission Hack', 'GS Road', 'Guwahati', now() + interval '5 days', 2000, 150.00)
      `),
      "Non-zero platform commission on bookings must be rejected by PostgreSQL CHECK"
    );

    await assert.rejects(
      pool.query(`
        INSERT INTO public.subscription_orders (
          organization_id, order_reference, plan_tier, billing_cycle,
          base_amount, gst_amount, total_amount,
          base_amount_paise, gst_amount_paise, cgst_paise, sgst_paise, igst_paise, total_amount_paise,
          status, payment_mode
        ) VALUES (
          '21cccccc-cccc-cccc-cccc-cccccccc0001', 'ORD-P21-BADPAISE', 'pro', 'monthly',
          1000, 180, 1180,
          100000, 18000, 9000, 9000, 0, 999999,
          'created', 'test'
        )
      `),
      "Mismatched integer paise total on subscription_orders must be rejected by PostgreSQL CHECK"
    );

    const logIns = await pool.query(`
      INSERT INTO public.financial_audit_events (organization_id, actor_role, event_type, order_reference, amount_paise, summary)
      VALUES ('21cccccc-cccc-cccc-cccc-cccccccc0001', 'system', 'order_created', 'ORD-P21-IMMUTABLE', 118000, 'Phase 21 immutability probe')
      RETURNING id
    `);
    const logId = logIns.rows[0].id;

    await assert.rejects(
      pool.query(`UPDATE public.financial_audit_events SET order_reference = 'tampered' WHERE id = $1`, [logId]),
      "financial_audit_events must reject UPDATE via append-only trigger"
    );
    await assert.rejects(
      pool.query(`DELETE FROM public.financial_audit_events WHERE id = $1`, [logId]),
      "financial_audit_events must reject DELETE via append-only trigger"
    );
  });

  test("5. Real PostgreSQL RLS enforcement isolates multi-tenant orgs, vendors, bookings, privacy & admin tables", async () => {
    // 5a. Contractor Org A sees ONLY Org A project (never Org B)
    const orgAProjects = await queryAsAuthenticated<{ title: string }>(
      "21000000-0000-0000-0000-000000000004",
      "SELECT title FROM public.contractor_projects"
    );
    assert.deepStrictEqual(
      orgAProjects.map((r) => r.title),
      ["Guwahati Grid A"]
    );

    // 5b. Unpublished Vendor A visible to Vendor A, strictly hidden from Vendor B
    const vaPrivate = await queryAsAuthenticated<{ slug: string }>(
      "21000000-0000-0000-0000-000000000006",
      "SELECT slug FROM public.vendors WHERE id = '21eeeeee-eeee-eeee-eeee-eeeeeeee0001'"
    );
    assert.strictEqual(vaPrivate.length, 1);

    const vbSeesVaPrivate = await queryAsAuthenticated<{ slug: string }>(
      "21000000-0000-0000-0000-000000000007",
      "SELECT slug FROM public.vendors WHERE id = '21eeeeee-eeee-eeee-eeee-eeeeeeee0001'"
    );
    assert.strictEqual(vbSeesVaPrivate.length, 0, "Vendor B must not see Vendor A unpublished private record");

    // 5c. Customer 2 cannot see Customer 1's booking
    const c2Bookings = await queryAsAuthenticated<{ id: string }>(
      "21000000-0000-0000-0000-000000000003",
      "SELECT id FROM public.bookings WHERE idempotency_key = 'p21-idem-race-001'"
    );
    assert.strictEqual(c2Bookings.length, 0, "Unrelated customer must not see another customer's booking");

    // 5d. Non-admin cannot read or tamper with admin_governance_audit_logs
    await pool.query(`
      INSERT INTO public.admin_governance_audit_logs (actor_user_id, actor_role, mfa_verified, action, target_type, target_id, reason, entry_digest)
      VALUES ('21000000-0000-0000-0000-000000000008', 'admin', true, 'flag_update', 'feature_flag', 'pilot_guwahati', 'P21 RLS verification seed reason', 'digest-p21-001')
    `);
    const workerSeesAdminLogs = await queryAsAuthenticated<{ id: string }>(
      "21000000-0000-0000-0000-000000000001",
      "SELECT id FROM public.admin_governance_audit_logs"
    );
    assert.strictEqual(workerSeesAdminLogs.length, 0, "Worker must see 0 admin_governance_audit_logs rows");

    // 5e. Cross-user privacy consent isolation
    await queryAsAuthenticated(
      "21000000-0000-0000-0000-000000000001",
      `INSERT INTO public.user_consents (user_id, consent_type, action, consent_version, granted_at)
       VALUES ('21000000-0000-0000-0000-000000000001', 'public_profile_listing', 'granted', '2026-12-27-v1', now())`
    );
    const otherSeesConsents = await queryAsAuthenticated<{ id: string }>(
      "21000000-0000-0000-0000-000000000002",
      "SELECT id FROM public.user_consents WHERE user_id = '21000000-0000-0000-0000-000000000001'"
    );
    assert.strictEqual(otherSeesConsents.length, 0, "Customer must not read another user's consent ledger");
  });
});
