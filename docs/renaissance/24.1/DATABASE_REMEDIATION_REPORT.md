# KAAMSETU 2.0 — Phase 24.1 Database Remediation Report

**Phase:** Phase 24.1
**Status:** `VERIFIED` (Disposable PostgreSQL CI & Local) | `BLOCKED` (Live Production Cloud Supabase Host `ENOTFOUND`)

---

## 1. Root Cause & Remediation Summary

The CI job `Disposable PostgreSQL RLS, Concurrency & Migrations` (`161529923868` in run `52234470541`) failed before executing a single SQL migration because `scripts/verify-migrations.mjs` `findPgBin()` only searched `["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"]`. On Ubuntu 26.04 GitHub runners, `postgresql` installs server binaries (`initdb`, `pg_ctl`, `psql`, `pg_dump`, `pg_restore`) inside `/usr/lib/postgresql/<major>/bin`.

### Files Remediated (`0337149`)
1. `scripts/verify-migrations.mjs`: Replaced static 3-path lookup with dynamic descending-version discovery scanning `/usr/lib/postgresql/*/bin`, `/opt/homebrew/opt/postgresql@*/bin`, standard bin paths, and `PATH`, plus per-cluster Unix socket isolation (`-k <dataDir> -h 127.0.0.1 -c listen_addresses=127.0.0.1`).
2. `scripts/db-backup-restore-drill.mjs`: Applied matching dynamic version discovery so backup/restore drills support PostgreSQL 15–18+ on Linux and macOS.
3. `test/phase-21-db-concurrency-rls-integration.test.ts`: Applied matching dynamic version discovery alongside `KAAMSETU_TEST_POSTGRES_URL` container connectivity (`postgres:16-alpine`).

## 2. Database Integrity & Security Verification

- **No production migrations were modified** (`0` new corrective migrations required; all 60 existing migrations applied cleanly with `0` errors on both clean and upgrade databases).
- **No RLS policies, CHECK constraints, or SECURITY DEFINER guards were weakened.**
- **Local macOS PostgreSQL 16 Verification:** `60/60` migrations PASS, `138/138` RLS ON, `303` public policies + `8` storage policies, `20/20` behavioral/RLS tests (`T1–T20`) PASS, `11/11` concurrency integration tests PASS, `npm run ops:backup-drill` PASS (`803.8 KiB`, `138/138` RLS, `exactParity: true`).
- **Remote GitHub Actions Ubuntu 26.04 Verification (Runs `52735778594` job `163216987193` & `52737270971` job `163221891750`):** `Disposable PostgreSQL RLS, Concurrency & Migrations` **PASSED (`success`)** in `1m 04s`–`1m 08s` across both `check:migrations:live` (`T1–T20`) and `test:integration` against the `postgres:16-alpine` service container.

## 3. External Production Database Status

Live production probe against `https://kaamsetu-neon.vercel.app/api/ready` (`2026-12-30T10:53:21Z`, commit `7e1217d`) confirmed:
- `checks.database.status: "degraded"` — `"Database host unreachable or timed out within 2500ms budget."`
- Production cloud Supabase provisioning remains an owner-side external blocker (`BLK-P0-01`) and was **NOT** touched or modified without authorization.
