# KAAMSETU 2.0 — Controlled Production Release Runbook

**Document Version:** 1.0 (Phase 24 Release Candidate `v2.0.0-rc.1`)  
**Target Operating Scope:** `CLASS_B_CONTROLLED_ROLLOUT` — Guwahati Urban (Assam) & Shillong Urban (Meghalaya)  
**Constitutional Invariant:** `platform_commission_amount = 0.00` (permanent, zero commission on artisan wages)

> **Launch Rule:** Do NOT promote traffic to `https://www.kaamsetu.cv` until every P0 blocker in Section 1 is completed and verified with `HTTP 200` on `/api/ready`.

---

## 1. Mandatory Pre-Launch Gate Closure (Owner / Infrastructure Actions)

### Step 1 — Provision Isolated Staging & Production Supabase Projects (`BLK-P0-01`)
1. Create (or restore) **two separate** Supabase projects in region **Mumbai (`ap-south-1`)**:
   - `kaamsetu-staging` (for Vercel `Preview` deployments)
   - `kaamsetu-production` (Supabase Pro with Point-in-Time Recovery / daily backups enabled, strictly for Vercel `Production`)
2. Verify DNS resolution and TLS connectivity for both project hostnames.
3. Apply all **60** migrations in strict lexicographical order from `supabase/migrations/` (`20261114000001_initial_schema.sql` through `20261227000012_phase20_performance_hot_path_indexes.sql`) first to **Staging**, then after approval to **Production**.
4. Confirm directly against both cloud databases:
   - `138 / 138` public tables have `relrowsecurity = true` (`0` tables with RLS off).
   - `0` `SECURITY DEFINER` functions lack `search_path` or grant `EXECUTE` to `anon`/`PUBLIC`.
   - Storage buckets `portfolio-images` and `worker-avatars` exist with all `8` RLS policies.
   - `chk_bookings_zero_commission` constraint is active.

### Step 2 — Repair Vercel Environment Isolation & Rotate Secrets (`BLK-P0-02`)
1. Upgrade `maya-0a99/kaamsetu` to Vercel Pro (recommended for commercial SLA & function limits).
2. Remove forbidden mock/sandbox configuration from **`Production`**:
   - Delete `ENABLE_IN_MEMORY_RATE_LIMIT_MOCK` from `Production`.
   - Unscope `AUTH_VERIFICATION_MODE`, `DATABASE_URL`, `ED25519_ISSUER_PRIVATE_KEY_PEM`, and `ED25519_ISSUER_PUBLIC_KEY_PEM` from shared `Preview, Production` into **separate** `Preview` and `Production` entries.
3. Generate fresh 256-bit+ cryptographic keys strictly for **`Production`** (never reuse Preview keys):
   - `RATE_LIMIT_HMAC_SECRET` (`openssl rand -hex 32`)
   - `CREDENTIAL_SIGNING_KEY` (`openssl rand -hex 32`, `ACTIVE_SIGNING_KEY_VERSION=v1`)
   - Fresh `ED25519_ISSUER_PRIVATE_KEY_PEM` / `ED25519_ISSUER_PUBLIC_KEY_PEM` keypair
4. Configure **`Production`** mode flags strictly:
   - `KAAMSETU_DEPLOYMENT_ENV=production`
   - `PHONE_OTP_MODE=sms`
   - `AUTH_VERIFICATION_MODE=sms`
   - `NEXT_PUBLIC_APP_URL=https://www.kaamsetu.cv`
   - `ENABLE_LIVE_PAYMENTS=false` (keep `false` until live Razorpay KYC, keys, and webhook secret are explicitly authorized)
5. Configure **`Preview`** (isolated staging/demo) separately:
   - `KAAMSETU_DEPLOYMENT_ENV=demo`
   - `PHONE_OTP_MODE=sandbox`
   - `AUTH_VERIFICATION_MODE=sandbox`
   - `SANDBOX_OTP_CODE=123456`
   - Dedicated `kaamsetu-staging` Supabase credentials & distinct signing keys.

### Step 3 — Configure Live SMS OTP + India TRAI DLT (`BLK-P0-03`) & Operations Alerts (`BLK-P1-02`)
1. Add verified Twilio + India TRAI DLT credentials to **`Production`** only:
   - `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`
   - `TWILIO_DLT_ENTITY_ID`, `TWILIO_DLT_TEMPLATE_ID` (and approved header/sender ID)
2. Add `OPS_ALERT_WEBHOOK_URL` (Slack / PagerDuty / Opsgenie webhook) and optional outbound email (`RESEND_API_KEY` or `SMTP_HOST`) to **`Production`**.

---

## 2. Release Promotion Sequence (Zero Direct Main Commits)

1. Review and approve open PRs in exact sequence:
   - Phase 22 (`upgrade/22-production-infrastructure`) → merge to `main`
   - Phase 23 (`upgrade/23-controlled-deployment`) → merge to `main`
   - Phase 24 (`upgrade/24-final-release-audit`) → merge to `main` (optionally cherry-picking fixes for `AUD-P2-01` and `AUD-P3-01..03` in a follow-up patch PR before GA)
2. Confirm all 6 GitHub Actions CI stages pass on `main` (Secret/Dep Scan, Typecheck/Lint/Boundaries, Live PostgreSQL Migrations + RLS + Integration, Unit/Security/Coverage, Production Build + 23 Route Budgets, Playwright E2E + 14 WCAG 2.2 AA Scans + Visual Baselines).
3. Wait for Staging Preview deployment to build and run Staging Acceptance:
   - `npm run ops:verify-release -- --url=<staging-url> --expected-sha=<commit-sha> --profile=demo` → must return **`GO`**.
   - Execute end-to-end Staging smoke tests across Worker, Customer, Contractor, Institution, Vendor, and Admin personas against `kaamsetu-staging`.
   - Execute authorized Staging load test (`npm run ops:load-test -- --url=<staging-url> --requests=400 --concurrency=20`) → `0%` 5xx, `p95 <= 500ms`.
4. Obtain **explicit written owner approval** before promoting to Production (`https://www.kaamsetu.cv`).

---

## 3. Post-Deploy Non-Destructive Production Verification

Immediately after Production deployment finishes (within 5 minutes):
1. Run the read-only release verifier:
   ```bash
   npm run ops:verify-release -- --url=https://www.kaamsetu.cv --expected-sha=<deployed-sha> --profile=production
   ```
   Confirm **`GO`**:
   - `/api/health` → `HTTP 200`, exact commit SHA match, `commission=0.00`, `authMode=sms`, `classification=CLASS_B_CONTROLLED_ROLLOUT`.
   - `/api/ready` → **`HTTP 200 READY`**, `checks.runtimeEnv=ok`, `checks.database=ok`, `providers.supabase=true`, `providers.smsTwilio=true`, `providers.indiaDltConfigured=true`.
   - `/api/auth/health` → `HTTP 200`, `operational=true`, `mode=sms`, `smsProviderConfigured=true`.
   - `/api/geo/validate` → Guwahati=`true`, Shillong=`true`, Delhi=`false`.
   - Unauthenticated `/dashboard` → `307 /login`; `/api/admin/overview` → `401`.
2. Perform **1 controlled real-handset SMS OTP test** on an authorized test number in Guwahati/Shillong, verifying delivery latency, single-use OTP verification, optional blank email registration, session reload persistence, and clean account deletion via `/account/privacy`.
3. Verify zero spike in `5xx` responses or `OPS_ALERT_WEBHOOK_URL` critical alerts during a 30-minute canary observation window.

---

## 4. Incident Triage, Backup Restoration & Rollback Procedures

### Application Rollback (Target RTO: < 5 minutes)
1. Identify the last known healthy Production deployment ID (`vercel ls --yes`).
2. Promote the previous immutable deployment via Vercel Dashboard (**Deployments → Instant Rollback**) or CLI (`vercel rollback <deployment-url>`).
3. Re-run `npm run ops:verify-release` against `https://www.kaamsetu.cv` to confirm restored health.
4. Keep database migrations intact unless data corruption occurred (all 60 migrations are additive/backward-compatible).

### Database Restore Drill & Recovery (Target RPO: <= 15 min with Supabase PITR / <= 24h daily dump; RTO: <= 60 min)
1. Local verification command (run monthly and before every major schema release):
   ```bash
   npm run ops:backup-drill
   ```
2. For cloud production disaster recovery:
   - Halt mutating traffic (enable maintenance hold or pause traffic ingress).
   - Restore to target PITR timestamp inside Supabase Dashboard (or restore latest verified encrypted `pg_dump -Fc` archive into a clean target database after verifying SHA-256 checksum).
   - Verify `138/138` RLS tables, `chk_bookings_zero_commission`, and row-count integrity before re-enabling traffic.

### Secret Rotation Playbook
- **Credential Signing Key (`CREDENTIAL_SIGNING_KEY`):** Add `CREDENTIAL_SIGNING_KEY_V2`, switch `ACTIVE_SIGNING_KEY_VERSION=v2`, keep `v1` active for historical verification (or add `v1` to `REVOKED_SIGNING_KEY_VERSIONS` immediately if compromised).
- **Rate Limit HMAC (`RATE_LIMIT_HMAC_SECRET`):** Move active secret to `RATE_LIMIT_HMAC_SECRET_PREVIOUS`, deploy new `RATE_LIMIT_HMAC_SECRET`, remove previous key after 24 hours.
- **Supabase Service Role / Twilio / Gemini Keys:** Rotate in provider dashboard, update Vercel Production env, redeploy, and verify `/api/ready` returns `HTTP 200`.
