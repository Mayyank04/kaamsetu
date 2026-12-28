# KAAMSETU 2.0 — Phase 01: Production Blockers & December 24 Rebirth Reconciliation

**Audit Date:** 2026-12-27  
**Branch:** `upgrade/01-independent-baseline-audit`  
**Base Commit:** `b75690a530343c06ceb4b9a46105ce80ec028f48` (`origin/main`)  
**Canonical Live Domains Probed:** `https://www.kaamsetu.cv` & `https://kaamsetu-neon.vercel.app`

---

## 1. Re-Evaluation of the Three December 24, 2026 Project Rebirth Blockers

| December 24 Blocker | Status on 2026-12-27 | Classification | Live Empirical Evidence |
|---|---|---|---|
| **1. Vercel Production Commit Mismatch** (Prod behind `main`) | **RESOLVED** | **VERIFIED** | `GET https://www.kaamsetu.cv/api/health` returned HTTP `200`, `commit: "b75690a530343c06ceb4b9a46105ce80ec028f48"`, `deploymentId: "dpl_7ULNtUuUCmbnqcwrG2f1jZiLL7XJ"`, `vercelEnv: "production"`, `region: "bom1"`, `nodeVersion: "v22.24.0"`. Matches `origin/main` HEAD exactly. |
| **2. Supabase Production Connectivity (`NXDOMAIN`)** | **STILL BLOCKED (P0)** | **BLOCKED** | `GET https://www.kaamsetu.cv/api/auth/health` returned HTTP `503` (`status: "DEGRADED"`, `code: "DATABASE_CONNECTION_ERROR"`, `details: "fetch failed"`). `dig +short anwppwjlismjyovbyfmb.supabase.co` returned empty (`NXDOMAIN`). Local `npm run check:deploy` also failed with `[FAIL] Supabase:Connectivity: Probe error/timeout: fetch failed`. |
| **3. Live SMS Provider (Twilio + India TRAI DLT)** | **STILL BLOCKED (P0)** | **BLOCKED** | `vercel env ls` on `maya-0a99/kaamsetu` confirms `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `TWILIO_PHONE_NUMBER` are absent from Vercel Production & Preview. Production fail-closes OTP dispatch with `503 SMS_GATEWAY_UNAVAILABLE`. |

---

## 2. Newly Discovered Production & Deployment Blockers (2026-12-27)

### PB-01 (P0) — Production Supabase Host Unreachable / Deleted or Paused (`NXDOMAIN`)
- **Affected Surface:** All database-backed routes in live production (`https://www.kaamsetu.cv`).
- **Evidence:**
  - `GET https://www.kaamsetu.cv/api/health` reports `services.supabase.url: "anwppwjlismjyovbyfmb.supabase.co"`.
  - DNS lookup `dig +short anwppwjlismjyovbyfmb.supabase.co` returns zero records.
  - `GET https://www.kaamsetu.cv/api/auth/health` fails its 3-second PostgREST probe with HTTP 503 `DATABASE_CONNECTION_ERROR`.
- **Impact:** Live user registration, password login, OTP challenge persistence, worker profile saves, bookings, and distributed rate limiting are all non-operational in production.
- **Owner Action Required (External):**
  1. Restore or provision a live Supabase project in the Supabase Dashboard (region `ap-south-1` Mumbai recommended to match Vercel `bom1`).
  2. Apply all 48 SQL migrations in `supabase/migrations/` in chronological order (including `20261224000001_project_rebirth_otp_proofs_and_schema_reconcile.sql`).
  3. Update `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `DATABASE_URL` in Vercel Production (and separate isolated database credentials for Preview/Staging).
  4. Re-run `npm run check:deploy`, `npm run test:rls`, and `GET https://www.kaamsetu.cv/api/auth/health` -> verify HTTP `200 OPERATIONAL`.

### PB-02 (P0) — Live SMS OTP Provider Missing & Production Env Misconfiguration
- **Affected Surface:** `src/lib/auth/otp-service.ts:535-565`, Vercel Production env vars (`maya-0a99/kaamsetu`).
- **Evidence (`vercel env ls`):**
  - Production sets `AUTH_VERIFICATION_MODE` (observed via `/api/health` as `"sandbox"`) while `KAAMSETU_DEPLOYMENT_ENV` is unset (defaults to `"production"`).
  - `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER` are not configured.
  - Because `isStrictLiveProduction === true`, `sendOtp()` correctly fails closed with `503 SMS_GATEWAY_UNAVAILABLE` — meaning **no live visitor on `www.kaamsetu.cv` can complete phone OTP registration right now**.
- **Owner Action Required (External):**
  1. Provision a live SMS provider supporting India routes (Twilio + TRAI DLT Entity ID & Template ID registration, or MSG91 / AWS SNS India DLT).
  2. Set `PHONE_OTP_MODE=sms`, `AUTH_VERIFICATION_MODE=sms`, `KAAMSETU_DEPLOYMENT_ENV=production`, and provider credentials in Vercel Production.
  3. Keep sandbox strictly isolated to a dedicated Preview/Demo deployment (`KAAMSETU_DEPLOYMENT_ENV=demo`, `PHONE_OTP_MODE=sandbox`) backed by an isolated non-production database.

### PB-03 (P0) — `ENABLE_IN_MEMORY_RATE_LIMIT_MOCK` Exists in Vercel Production Environment
- **Affected Surface:** Vercel Production env vars (`maya-0a99/kaamsetu`), `src/lib/security/rate-limiter.ts:190-195`.
- **Evidence:** `vercel env ls` shows `ENABLE_IN_MEMORY_RATE_LIMIT_MOCK` configured on `Production` (created 40d ago).
- **Risk:** Although `rate-limiter.ts:191` currently guards with `!isStrictLiveProduction`, leaving a forbidden dev-only bypass variable in Production violates defense-in-depth and contradicts `VERCEL_ENVIRONMENT_VARIABLE_AUDIT.md:31` ("STRICTLY FORBIDDEN IN PROD").
- **Owner Action Required:** Remove `ENABLE_IN_MEMORY_RATE_LIMIT_MOCK` from Vercel Production via `vercel env rm ENABLE_IN_MEMORY_RATE_LIMIT_MOCK production`.

### PB-04 (P1) — Serverless Demo Mode Relies on Process Memory & Ephemeral `/tmp`
- **Affected Surface:** `src/lib/auth/otp-service.ts:127-130`, `src/lib/demo/local-demo-store.ts`.
- **Evidence:** `memoryOtpStore` lives in `globalThis` and `localDemoStore` writes to `/tmp/kaamsetu-isolated-demo-store.json`. On Vercel Preview (`KAAMSETU_DEPLOYMENT_ENV=demo`), `NEXT_PUBLIC_SUPABASE_URL` is unset, so consecutive Lambda invocations (`otp/send` -> `otp/verify` -> `register`) hitting different containers lose challenge state and demo account records.
- **Remediation:** Provision a dedicated Demo/Staging Supabase project for Vercel Preview deployments (Phase 02) rather than relying on `/tmp` or `globalThis`.

### PB-05 (P1) — Canonical Domain Fragmentation (`www.kaamsetu.cv` vs `kaamsetu-neon.vercel.app`)
- **Affected Files:**
  - `src/app/sitemap.ts:10`, `src/app/robots.ts:10`, `src/app/api/health/route.ts:27`
  - `public/llms.txt:15-21`
  - `capacitor.config.ts:7,17` (`allowNavigation` only permits `kaamsetu-neon.vercel.app`, blocking `www.kaamsetu.cv`!)
  - `desktop/main.cjs:4` (loads `https://kaamsetu-neon.vercel.app`)
- **Impact:** SEO canonical URLs, `llms.txt`, native Android/iOS Capacitor navigation allowlist, and Electron desktop client all reference the legacy `kaamsetu-neon.vercel.app` alias instead of canonical `https://www.kaamsetu.cv`.
- **Remediation:** Standardize `NEXT_PUBLIC_APP_URL=https://www.kaamsetu.cv` across code defaults, `llms.txt`, `capacitor.config.ts`, and `desktop/main.cjs` (Phase 02 / SEO & Mobile Alignment).

### PB-06 (P1) — `GEMINI_MODEL` Default Mismatch & Unverified Third-Party Optional Integrations
- **Evidence:**
  - `src/lib/env.ts:27,93` defaults `GEMINI_MODEL` to `"gemini-3.8-flash"` (a non-existent Gemini model ID that triggers HTTP 404 before falling back to candidates), whereas `src/app/api/health/route.ts:50` reports `"gemini-2.0-flash"`.
  - `npm run check:deploy` confirms the following optional integrations are **NOT CONFIGURED** (and must never be claimed as live):
    - Google Cloud Translate (`GOOGLE_TRANSLATE_API_KEY`) — `NOT CONFIGURED`
    - Azure Translator (`AZURE_TRANSLATOR_KEY`, `AZURE_TRANSLATOR_REGION`) — `NOT CONFIGURED`
    - Bhashini Translation API (`BHASHINI_API_KEY`, `BHASHINI_USER_ID`) — `NOT CONFIGURED`
    - MeitY DigiLocker (`DIGILOCKER_CLIENT_ID`, `DIGILOCKER_CLIENT_SECRET`) — `NOT CONFIGURED`
    - Google Cloud TTS / Azure Speech (`GOOGLE_CLOUD_TTS_API_KEY`, `AZURE_SPEECH_KEY`) — `NOT CONFIGURED`
    - Live Payment Gateway (`ENABLE_LIVE_PAYMENTS`, `PAYMENT_GATEWAY_SECRET` / `RAZORPAY_KEY_SECRET`) — `NOT CONFIGURED` (billing runs in `sandbox` mode).

### PB-07 (P1) — Vercel Preview vs Production Environment Drift
- **Evidence (`vercel env ls`):**
  - Present ONLY in **Preview**: `KAAMSETU_DEPLOYMENT_ENV`, `PHONE_OTP_MODE`, `SANDBOX_OTP_CODE`.
  - Present ONLY in **Production**: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, `NEXT_PUBLIC_APP_URL`, `ENABLE_IN_MEMORY_RATE_LIMIT_MOCK`.
  - Present in **Both**: `RATE_LIMIT_HMAC_SECRET`, `CREDENTIAL_SIGNING_KEY`, `AUTH_VERIFICATION_MODE`, `DATABASE_URL`, `ED25519_ISSUER_PRIVATE_KEY_PEM`, `ED25519_ISSUER_PUBLIC_KEY_PEM`.
- **Risk:** Preview shares `DATABASE_URL` and `ED25519_ISSUER_PRIVATE_KEY_PEM` with Production (violating strict environment & signing-key isolation required by Governance Section 6!).

---

## 3. Summary of Release Gate Impact

Because of **PB-01 (Supabase NXDOMAIN)**, **PB-02 (No Live SMS Provider)**, **PB-07 (Shared Preview/Prod DB & Ed25519 Keys)**, plus **P0 application security defects documented in `SECURITY_FINDINGS.md`** (login role override, ONDC signature bypass, cross-institution credential IDOR, cross-contractor staffing IDOR), **KAAMSETU is NOT READY FOR LIVE PRODUCTION LAUNCH** until Phase 02–04 repairs and external infrastructure provisioning are completed.
