# KAAMSETU 2.0 — PHASE 22: SLOs, MONITORING, BACKUP/RESTORE DRILL, SECRET ROTATION & INCIDENT RUNBOOK

- **Operating Scope:** `CLASS_B_CONTROLLED_ROLLOUT` (Guwahati Urban & Shillong Urban)
- **Permanent Invariant:** `platform_commission_amount = 0.00` on all artisan wages
- **Last Drill Verification:** 2026-12-28 (`npm run ops:backup-drill` — PASS)

---

## 1. Service Availability & Latency Targets (SLOs)

Defined in code (`SERVICE_SLO_TARGETS` in `src/lib/observability/ops-monitor.ts`) and realistic for Vercel `bom1` + Supabase `ap-south-1`:

| Metric | Target SLO | Measurement Point | Alert Threshold |
|---|---|---|---|
| **Monthly Service Availability** | **99.5%** (max 3.6h / 216 min monthly error budget) | External uptime monitor polling `GET /api/ready` every 60s from India/APAC | **P0 Page** after 3 consecutive failures (3 min) |
| **Liveness Response** | `HTTP 200` within `300 ms` p95 | `GET /api/health` (zero external DB dependencies) | **P0 Page** on 2 consecutive non-200 responses |
| **Read API Latency** (`/api/workers`, `/api/categories`) | `<= 500 ms` p95 | Vercel Functions logs + `/api/ready` `probeDurationMs` | **P1 Warn** if 15-min p95 > `1000 ms` |
| **Write API Latency** (`/api/bookings`, `/api/auth/otp/*`) | `<= 1200 ms` p95 | Vercel Functions logs | **P1 Warn** if 15-min p95 > `2500 ms` |
| **HTTP 5xx Error Rate** | `< 1.0%` over 5-min window | Vercel log drain / structured `kaamsetu_ops_alert` | **P0 Page** if 5xx rate > `5%` for 5 min |
| **Auth OTP Send Failure Rate** | `< 2.0%` over 10-min window | Structured logs from `/api/auth/otp/send` | **P0 Page** on carrier outage or DLT rejection spike |
| **Payment Webhook Failure / Signature Mismatch** | `0` unhandled errors | `/api/contractor/billing/webhook` | **P1 Alert** on any `5xx` or sustained signature mismatch |

---

## 2. Monitoring, Redacted Error Reporting & Alert Configuration

- **Liveness Endpoint:** `GET /api/health` (`no-store`) — fast process health, deployed commit SHA, hosting region, and governance invariants without blocking on external services.
- **Readiness Endpoint:** `GET /api/ready` (`private, no-store`, `Retry-After: 30` on `503`) — validates runtime env safety + bounded 2500ms live Supabase PostgREST + core schema connectivity. Returns `200 READY` ONLY when operational; fails closed `503 NOT_READY` otherwise.
- **Redacted Error Intake:** `POST /api/telemetry/errors` accepts bounded (`<= 8 KB`) error beacons, scrubs phones, emails, JWTs, Bearer tokens, OTPs, and secret keys via `privacy-logger.ts`, emits structured JSON (`type: "kaamsetu_ops_alert"`), and dispatches deduplicated alerts (5-minute per-fingerprint cooldown) to `OPS_ALERT_WEBHOOK_URL` when configured.
- **Bounded Outage Behavior:** `src/lib/resilience/bounded-retry.ts` enforces strict retry caps (`maxAttempts <= 5`), exponential backoff + jitter, per-attempt timeouts, total wall-clock deadlines, and `CircuitBreaker` (`CLOSED -> OPEN -> HALF_OPEN`) fail-fast behavior to protect Vercel serverless concurrency during upstream outages.

---

## 3. Database Backup Procedures, Isolated Restore Drill & Realistic RTO/RPO

### 3.1 Automated Backup Policy
- **Primary (Supabase Pro — Required for Live Production):** Daily automated logical/physical snapshots (7–30 day retention) **plus** Point-In-Time Recovery (PITR) WAL archiving every 2 minutes in `ap-south-1`.
- **Independent Off-Platform Verification Backup:** Weekly encrypted `pg_dump --format=custom --compress=6 --no-owner --no-acl` archived to restricted encrypted object storage with recorded SHA-256 checksum, accompanied by a monthly automated restore drill (`npm run ops:backup-drill`).
- **Fallback (Supabase Free/Hobby — Pilot/Demo Only):** Daily backups only (no PITR); **not acceptable** for live paid production traffic.

### 3.2 Real Isolated Backup & Restore Drill Evidence (Executed 2026-12-28)
Executed via `npm run ops:backup-drill` (`scripts/db-backup-restore-drill.mjs`) across two completely independent disposable local PostgreSQL clusters (`127.0.0.1:55441` source → `pg_dump -Fc` → SHA-256 → `pg_restore --exit-on-error` → `127.0.0.1:55442` fresh target):

- **Migrations Applied on Source:** `60 / 60`
- **Backup Artifact Size:** `803.8 KiB` (`823,067 bytes`, compressed custom format)
- **Dump Duration:** `257 ms`
- **SHA-256 Checksum:** `1fbab691329b740494d94ed0857237248321175b6167e0b47298d8830584dbac`
- **Restore Duration:** `404 ms` (total drill compute time: `661 ms`)
- **Post-Restore Verification Results:**
  - Exact row parity across `profiles` (`3`), `worker_profiles` (`1`), `bookings` (`1`), `contractor_organizations` (`1`), `financial_audit_events` (`1`).
  - Normalized phone (`+919864220001`) and zero-commission booking (`0.00`) preserved identically.
  - **Row Level Security preserved on `138 / 138` public tables (`tablesRlsOff: []`).**
  - Database `CHECK` constraint actively blocked a post-restore `platform_commission_amount = 50.00` insert (`zeroCommissionEnforcedPostRestore: true`).
- **Real Lesson Captured During Drill:** On PostgreSQL 15+, `pg_restore --exit-on-error` fails if the fresh target database still contains an un-dropped default `public` schema with extensions installed inside `public`; placing `pgcrypto`/`uuid-ossp` in the `extensions` schema (matching Supabase) and running `DROP SCHEMA IF EXISTS public CASCADE;` on the fresh recovery target makes `pg_restore --exit-on-error` succeed cleanly with zero warnings.

### 3.3 Realistic Recovery Objectives (RPO & RTO)

| Hosting Tier | Realistic **RPO** (Max Data Loss) | Realistic **RTO** (Max Recovery Time) | Basis |
|---|---|---|---|
| **Production Target (Supabase Pro + PITR + Vercel Pro)** | **<= 15 minutes** (WAL PITR granularity: ~2 min) | **<= 60 minutes** (PITR restore ~10–25 min + verification + DNS/env swap ~15–20 min) | Validated restore script + managed Supabase PITR + instant Vercel alias rollback |
| **Pre-Launch / Hobby Fallback (Daily Snapshots Only)** | **<= 24 hours** | **<= 4 hours** (manual new project provisioning + `pg_restore` + Vercel env update + smoke test) | Honest ceiling when PITR is not enabled |

---

## 4. Zero-Downtime Secret Rotation Procedures

Rotate every high-privilege credential on a 90-day schedule or immediately (within 1 hour) upon suspected compromise:

| Secret | Rotation Support Built Into Code | Zero-Downtime Rotation Steps |
|---|---|---|
| **`RATE_LIMIT_HMAC_SECRET`** | Supports dual-key verification via `RATE_LIMIT_HMAC_SECRET_PREVIOUS` | 1. Copy current value into `RATE_LIMIT_HMAC_SECRET_PREVIOUS`. 2. Generate new 64-hex random secret (`openssl rand -hex 32`) into `RATE_LIMIT_HMAC_SECRET`. 3. Redeploy Vercel. 4. After 24h (past max rate-limit window), clear `_PREVIOUS`. |
| **`CREDENTIAL_SIGNING_KEY` / Ed25519 Key** | Versioned (`ACTIVE_SIGNING_KEY_VERSION`, `CREDENTIAL_SIGNING_KEY_V2`, `REVOKED_SIGNING_KEY_VERSIONS`) | 1. Add new versioned key (e.g., `CREDENTIAL_SIGNING_KEY_V2` / new Ed25519 pair). 2. Update `ACTIVE_SIGNING_KEY_VERSION=v2`. 3. Keep prior public/HMAC key active for verification of historical cards unless compromised (if compromised, add version to `REVOKED_SIGNING_KEY_VERSIONS` and re-issue affected credentials). |
| **`SUPABASE_SERVICE_ROLE_KEY` & `DATABASE_URL`** | Single active key (brief swap window) | 1. Rotate DB password / regenerate service key in Supabase Dashboard → Project Settings → API/Database. 2. Immediately update Vercel Production env vars. 3. Trigger instant Vercel redeploy and confirm `GET /api/ready` returns `200 READY`. |
| **`TWILIO_AUTH_TOKEN`** | Twilio supports Secondary Auth Token | 1. Request Secondary Auth Token in Twilio Console. 2. Update `TWILIO_AUTH_TOKEN` in Vercel & redeploy. 3. Promote Secondary to Primary in Twilio Console and revoke old token. |
| **`RAZORPAY_WEBHOOK_SECRET` & API Keys** | Dual-secret window supported in webhook verifier | 1. Update webhook secret in Razorpay Dashboard & Vercel. 2. Verify test webhook delivery returns `200`. |

---

## 5. Release Rollback & Migration Recovery Procedures

### 5.1 Application Release Rollback (Target < 3 Minutes)
1. In Vercel Dashboard (`maya-0a99/kaamsetu` → **Deployments**) or via CLI (`vercel rollback`), instantaneously re-alias `www.kaamsetu.cv` to the last known healthy immutable deployment.
2. Verify `GET https://www.kaamsetu.cv/api/health` returns the expected prior `commitShort` and `GET /api/ready` returns `200 READY`.
3. Never force-push or rewrite `main`; open a clean `revert` PR on GitHub.

### 5.2 Database Migration Safety & Recovery (Expand-and-Contract Rule)
1. **Expand-and-Contract Policy:** All production SQL migrations MUST be backward-compatible with the currently running application release (add nullable columns, add `CREATE INDEX IF NOT EXISTS`, never drop/rename live columns in the same release that removes code reads).
2. **Pre-Apply Snapshot:** Take an on-demand Supabase backup / `pg_dump -Fc` snapshot BEFORE applying any production migration.
3. **If a Migration Fails Mid-Release:**
   - Roll back the Vercel application deployment immediately (safe because additive migrations remain backward-compatible).
   - Apply a forward corrective migration (preferred over destructive `DROP` scripts).
   - Only if data corruption occurred, initiate PITR restore to the timestamp immediately preceding migration execution, verify row counts & RLS (`138/138`), and re-open traffic.

---

## 6. Operational Ownership & Incident Escalation

| Severity | Definition & Examples | First Response SLA | Mitigation Target | Owner & Escalation Path |
|---|---|---|---|---|
| **SEV-1 (Critical / P0)** | Production outage (`/api/ready` `503` > 3 min), auth/OTP total failure, confirmed PII/RLS leak, non-zero commission bug, payment double-charge. | **<= 15 minutes** | **<= 60 minutes** | Primary On-Call Engineer → Platform Founder / Release Lead (`Mayyank04`). Pause risky flags via `/admin/dashboard`, rollback Vercel deployment, open incident log, notify affected users if PII impacted. |
| **SEV-2 (Major / P1)** | Single external provider outage (Gemini AI `503`, slow DB p95 > `2.5s`), booking or vendor enquiry degradation, alert storm. | **<= 1 hour** | **<= 4 hours** | Primary On-Call Engineer → confirm graceful degradation (manual fallback active, circuit breaker engaged), open corrective PR. |
| **SEV-3 (Minor / P2)** | Non-critical UI defect, isolated webhook retry resolved automatically, performance budget warning. | **Next business day** | **Next sprint release** | Tracked via GitHub Issue + regression test added before closure. |
