# KAAMSETU 2.0 — PHASE 22 IMPLEMENTATION & ACCEPTANCE PLAN
## Production Infrastructure & Operational Resilience

- **Branch:** `upgrade/22-production-infrastructure`
- **Base Commit:** `b98f49787f2fd05bb1068dc27d0d5f0c2776b89f` (Phase 21)
- **Operating Principle:** Use the simplest reliable infrastructure compatible with the approved budget (Vercel Mumbai `bom1` + Supabase PostgreSQL `ap-south-1`), never expose secret values in reports or logs, and never claim an external service is operational without verified live evidence.

---

## Live Infrastructure Baseline Audit Findings

1. **Canonical Supabase Project (`BLOCKED — DNS ENOTFOUND`):** The configured `*.supabase.co` hostname currently fails DNS resolution (`ENOTFOUND`), and live `https://www.kaamsetu.cv/api/auth/health` returns `HTTP 503 DEGRADED`. Production DB connectivity requires restoring or provisioning the active canonical Supabase project and updating Vercel environment variables.
2. **Vercel Project & Branch State (`DRIFT CONFIRMED`):** Project `kaamsetu` (`prj_s1mMgSNhAqRXHnKQCHHovwMQwb8V`, team `maya-0a99`, Hobby plan, region `bom1`) currently serves stale commit `b75690a` from `main` on both `https://www.kaamsetu.cv` and `https://kaamsetu-neon.vercel.app`, with `authMode: "sandbox"` present on `vercelEnv: "production"` (none of the Phase 01–22 `upgrade/*` branches have been merged into `main` yet).
3. **External Providers (`HONEST STATUS`):**
   - **Twilio SMS + India TRAI DLT:** Not configured (`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, `TWILIO_DLT_ENTITY_ID`, `TWILIO_DLT_TEMPLATE_ID` unset).
   - **Razorpay Payments:** Sandbox only (`ENABLE_LIVE_PAYMENTS=false`, live credentials unset).
   - **Gemini AI:** Key configured (`geminiConfigured: true`), subject to external API quota/availability.
   - **Email (SMTP/Resend) & Operational Alert Webhook:** Not configured.
4. **Infrastructure Engineering Gaps to Build in Phase 22:**
   - Separate **build-time** vs **runtime** environment validation (`validateBuildEnvironment()` & `validateRuntimeEnvironment(profile)` + CLI scripts `npm run check:env:build` / `npm run check:env:runtime`).
   - Dedicated **`GET /api/ready`** readiness probe distinct from fast liveness `GET /api/health` (checks env safety + bounded 2.5s Supabase PostgREST + core schema + provider readiness without leaking secrets; returns `503 NOT_READY` whenever DB/config is unavailable).
   - **Bounded retry + circuit-breaker resilience primitive** (`src/lib/resilience/bounded-retry.ts`) for safe outage handling.
   - **Structured operational monitoring, redacted client/server error intake & deduplicated critical alerting** (`src/lib/observability/ops-monitor.ts` + `POST /api/telemetry/errors`).
   - **Real isolated PostgreSQL backup & restore drill** (`scripts/db-backup-restore-drill.mjs` + `npm run ops:backup-drill`) using real `pg_dump -Fc` + SHA-256 verification + `pg_restore` across two independent disposable Postgres clusters to establish measured RTO/RPO evidence.
   - Reconciled `.env.example` & `vercel.json` (adding `/api/ready` to `no-store` header policy) plus complete SLO, backup/restore, India DLT, secret rotation, rollback/migration recovery, and incident escalation runbooks.

---

## Acceptance Criteria

1. Build-time vs runtime environment validation separated and verified via automated tests (`local`, `demo`, `production` fail-closed rules including India DLT & strong secret checks).
2. `/api/health` (fast liveness) and `/api/ready` (honest readiness returning `503` when DB/config fails) verified via unit and live production tests.
3. Bounded retry + circuit breaker and redacted operational alerting verified with PII/secret stripping and deduplication tests.
4. Real isolated `pg_dump` -> SHA-256 -> `pg_restore` drill executed cleanly across two separate disposable Postgres clusters with 100% row, RLS, and zero-commission integrity verification and measured timings.
5. Full `npm run qa:release` (including Phase 22 tests) passes cleanly with zero secrets exposed anywhere in code or reports.
