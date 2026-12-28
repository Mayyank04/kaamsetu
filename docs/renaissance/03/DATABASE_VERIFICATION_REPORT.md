# KAAMSETU 2.0 — Phase 03 Database Verification Report

**Phase:** Phase 03 — Database Recovery, Migration Reconciliation & RLS  
**Branch:** `upgrade/03-database-integrity`  
**Date:** 2026-12-27

---

## 1. Remote Supabase Connectivity Verification (`BLOCKED — External Infrastructure`)

| Check | Command / Target | Observed Result | Classification |
|---|---|---|---|
| Production DNS lookup | `dig +short anwppwjlismjyovbyfmb.supabase.co` | Empty (`NXDOMAIN`) | **BLOCKED** |
| Production auth health probe | `curl -sS https://www.kaamsetu.cv/api/auth/health` | HTTP `503` — `DATABASE_CONNECTION_ERROR` (cannot resolve host) | **BLOCKED** |

> **Honest Governance Statement:** Live remote Supabase application cannot be executed until the project owner restores or provisions the remote Supabase project per `docs/renaissance/03/BACKUP_AND_RECOVERY_RUNBOOK.md`. All SQL migrations, upgrade paths, RLS policies, storage policies, `SECURITY DEFINER` controls, and rate-limiter RPCs were independently executed and verified against **real local PostgreSQL 14.20** disposable clusters.

---

## 2. Live Disposable PostgreSQL 14.20 Verification Evidence (`VERIFIED`)

Executed via `npm run check:migrations:live` (`scripts/verify-migrations.mjs --live`) using `/opt/homebrew/bin/{initdb,pg_ctl,createdb,psql}`:

### 2.1 Suite A — Empty Disposable Database (`49 / 49` Migrations)
- **Result:** `49 / 49 PASS (0 failed)` with `-v ON_ERROR_STOP=1`.
- **Live PostgreSQL Catalog Audit:**
  ```json
  {
    "tablesTotal": 120,
    "tablesRlsOn": 120,
    "tablesRlsOff": [],
    "secdefNoSearchPath": [],
    "publicExecSecdef": [],
    "appRoles": ["worker", "customer", "contractor", "admin", "institution", "vendor"],
    "storageBuckets": ["portfolio-images", "worker-avatars"],
    "storagePoliciesCount": 8,
    "publicPoliciesCount": 260,
    "zeroCommissionCheckExists": true
  }
  ```
- **Relational Integrity Counts:** `140` foreign keys, `176` unique indexes.

### 2.2 Suite B — Representative Pre-Existing Schema Upgrade (`1..36 -> Seed -> 37..49`)
- Applied Migrations `01..36` -> seeded legacy Phase-40-era rows (10-digit unnormalized phones `9876500001` & `09876500002`, `NULL` emails, published worker profile, existing `requested` booking) -> applied Migrations `37..49`.
- **Result:** `failed = 0`, `preserved = true`:
  ```json
  {
    "profilesCount": 2,
    "workerNormalizedPhone": "+919876500001",
    "customerNormalizedPhone": "+919876500002",
    "bookingCommission": "0.00",
    "tablesRlsOff": []
  }
  ```

### 2.3 Suite C — Live Behavioral RLS, Identity, OTP, Proof, Rate-Limit & Commission Tests (`11 / 11 PASS`)

| ID | Behavioral Invariant Tested Live in PostgreSQL 14.20 | Observed Evidence | Status |
|---|---|---|---|
| **T1** | Normalized `phone_e164` auto-populated & rejects duplicate formatted phone across roles | Blocked formatted duplicate `'09876543210'` (customer) against existing `'+919876543210'` (worker) | **VERIFIED** |
| **T2** | Nullable email permits multiple `NULL` accounts & enforces case-insensitive uniqueness | `4` `NULL`-email accounts coexist; duplicate `'SUNITA@example.com'` against `'sunita@example.com'` blocked | **VERIFIED** |
| **T3** | RLS blocks `anon` & cross-user `SELECT` on `public.profiles` while allowing owner positive control | `Anon = 0`, `Cross-User = 0`, `Owner = 1` (`+919876543211\|sunita@example.com`) | **VERIFIED** |
| **T4** | Unpublished worker draft hidden from `anon`/other users & cross-user `UPDATE` blocked | `Anon` sees only published (`1/2`); cross-user `UPDATE` affected `0` rows | **VERIFIED** |
| **T5** | Bookings cross-tenant isolation + reference tables read-only for `anon` + `otp_challenges` denied | `Customer B = 0`, `Customer A = 1`; `service_coverage_areas` readable by `anon` & DELETE rejected; `otp_challenges` denied | **VERIFIED** |
| **T6** | Storage RLS enforces strict folder ownership on BOTH `portfolio-images` & `worker-avatars` | Owner uploads passed on both buckets; cross-user upload to `worker-avatars` blocked | **VERIFIED** |
| **T7** | `verify_and_consume_otp` is atomic, single-use, and denied to `anon`/`authenticated` | `anon` denied; wrong OTP -> `INVALID_OTP`, right OTP -> `VERIFIED`, replay -> `ALREADY_CONSUMED` | **VERIFIED** |
| **T8** | `consume_verification_proof` enforces single-use replay protection & expiry rejection | First -> `true:CONSUMED`, Replay -> `false:ALREADY_CONSUMED`, Expired -> `false:EXPIRED` | **VERIFIED** |
| **T9** | Database rejects non-zero commission, self-booking, invalid state jumps & terminal reopens | `100.00` commission rejected, self-booking rejected, `requested -> completed` rejected, valid lifecycle passed, `completed -> cancelled` rejected | **VERIFIED** |
| **T10** | Trigger blocks authenticated self-promotion to `admin` & verification-status spoofing | `role`, `is_verified`, `phone_verified`, `phone_verification_status`, `email_verified` all stayed locked (`worker\|false\|false\|not_verified\|false`) | **VERIFIED** |
| **T11** | Rate-limiter RPCs operate atomically on `auth_rate_limits.count` without column drift | `check_and_increment` (`true:1 -> true:2`) -> `get_rate_limit_status` (`true:2:true`) -> `clear_rate_limit` (`false:0`) | **VERIFIED** |

---

## 3. Automated Test & Build Verification Summary

| Suite / Command | Observed Result | Classification |
|---|---|---|
| `npm run check:migrations:live` | 49/49 empty DB, 49/49 upgrade DB, 120/120 RLS, 15/15 `SECURITY DEFINER`, 11/11 live behavioral PASS | **VERIFIED** |
| `npx tsx test/rate-limiter.test.ts` (live PostgreSQL 14.20) | **17 / 17 scenarios PASS** (including dual-secret lockout rotation, atomic concurrency serialization, 5-attempt lockout, `clear_rate_limit`) | **VERIFIED** |
| `npx tsx test/credential-signature.test.ts` | **16 / 16 scenarios PASS** | **VERIFIED** |
| `npx tsx test/otp-rate-limiter-incident-repair.test.ts` | **14 / 14 scenarios PASS** | **VERIFIED** |
| `npm run test:core` (11 suites incl. new `phase-03-database-integrity.test.ts`) | **139 / 139 subtests PASS** (`0 failed`, `0 skipped`) | **VERIFIED** |
| `npm run typecheck` (`tsc --noEmit`) | Exit `0` (`0` TypeScript errors after regenerating `src/types/database.types.ts`) | **VERIFIED** |
| `npm run lint` | Exit `0` (`0` ESLint warnings or errors) | **VERIFIED** |
| `npm run check:boundaries` | Scanned `469` files, `0` cycles, `0` violations | **VERIFIED** |
| `npm run build` | Compiled cleanly (`127` route entries) | **VERIFIED** |
| Live remote Supabase `db push` | Host `anwppwjlismjyovbyfmb.supabase.co` returns `NXDOMAIN` | **BLOCKED** |
