# KAAMSETU — PROJECT RENAISSANCE: PHASE 01 FORENSIC AUDIT & BASELINE

**Date:** 2026-12-24  
**Base Commit:** `b75690a530343c06ceb4b9a46105ce80ec028f48` (`origin/main`)  
**Engineering Branch:** `repair/kaamsetu-project-renaissance`  
**Live Deployment Inspected:** `https://kaamsetu-neon.vercel.app` & `https://www.kaamsetu.cv` (Vercel deployment `dpl_7ULNtUuUCmbnqcwrG2f1jZiLL7XJ`)  
**Runtime Tooling Verified:** Node `v26.15.0` (repo `engines.node: 22.x`), Next.js `15.5.29`, React `19.0.0`, Vercel CLI `68.6.0` (`mayyank04`, team `maya-0a99`).

---

## 1. Live Reproduction of Reported Production OTP Failure

Directly reproduced against `https://kaamsetu-neon.vercel.app`:

1. **`POST https://kaamsetu-neon.vercel.app/api/auth/otp/send`** with `{"phone":"+919864000001","intent":"registration","termsAccepted":true}`:
   ```json
   {
     "success": false,
     "code": "SMS_GATEWAY_UNAVAILABLE",
     "message": "Live SMS delivery is not configured for this production environment. Please contact support or try again once SMS delivery is enabled.",
     "isSandbox": false
   }
   ```
2. **`GET https://kaamsetu-neon.vercel.app/api/auth/health`** returned HTTP `503`:
   - `deploymentEnv: "production"`, `mode: "sandbox"`, `code: "DATABASE_CONNECTION_ERROR"` (`anwppwjlismjyovbyfmb.supabase.co` -> `fetch failed`).
3. **Exact Root Cause Analysis:**
   - Live production sets `VERCEL_ENV=production` / `NODE_ENV=production` without `KAAMSETU_DEPLOYMENT_ENV=demo`, so `isSandboxOtpAllowed()` rightly blocks sandbox OTP on the live domain, while live Twilio SMS credentials are unconfigured.
   - **Critical Serverless Demo Gap:** Even when deployed as an isolated demo (`KAAMSETU_DEPLOYMENT_ENV=demo`), OTP challenges (`memoryOtpStore`) and isolated demo records (`localDemoStore` -> `/tmp/kaamsetu-isolated-demo-store.json`) are process/container-local! On Vercel serverless, consecutive requests (`otp/send` -> `otp/verify` -> `register` -> `onboarding/save` -> `bookings`) can hit separate cold Lambda containers, causing intermittent challenge-not-found or lost-profile failures unless backed by either an isolated DB or HMAC-signed HttpOnly stateless demo state cookies.
   - **Preview Environment Gap:** Vercel Preview deployments (`VERCEL_ENV=preview`) run with `NODE_ENV=production` and did not automatically classify as isolated demo deployments when `PHONE_OTP_MODE=sandbox` / `AUTH_VERIFICATION_MODE=sandbox`.

---

## 2. Route-by-Route Functionality Matrix (Baseline)

| Route / API | Classification | Observed Baseline Findings |
|---|---|---|
| `/` (Homepage) | **PARTIAL** | Clean tokens, 12-trade cap, zero fake stats; lacks explicit 3-path consumer entry points ("Find Work", "Hire a Professional", "Create My Skill Profile") and still leans administrative rather than editorial consumer discovery. |
| `/signup`, `/auth/register` | **PARTIAL** | Works locally in sandbox; single long vertical form rather than step-by-step mobile-first auth; relies on process-local OTP state in serverless demo. |
| `/login`, `/auth/login` | **PARTIAL** | Works locally; relies on container-local demo accounts when DB is unreachable in serverless demo. |
| `/onboarding`, `/onboarding/voice` | **BROKEN (UX & Serverless)** | 12-step wizard finishes before showing an excessively tall single-screen registration modal (`authIsSandbox` defaults `true` before API response); `pendingSubmission` is not persisted across page refresh if auth fails; live Vercel fails at OTP step. |
| `/find-work` | **NOT IMPLEMENTED** | Missing route! No worker job/opportunity discovery page exists. |
| `/api/worker/opportunities` | **BROKEN** | References non-existent schema columns (`wp.operating_city`, `wp.experience_years`, `occupations.title_en`), has no public read/filter search, no duplicate-application check, and no isolated demo mode. |
| `/find-professionals` | **PARTIAL** | 12 categories & URL query hydration exist, but search lacks `AbortController` stale-response protection and worker cards lack report/block actions. |
| `/profile/[slug]` & `/verify/[registryId]` | **PARTIAL** | Truthful status banners & QR code exist; skill card lacks one-click Share & Download Card actions and elevated physical craft styling. |
| `/dashboard`, `/customer/bookings`, `/bookings` | **PARTIAL** | Protected routes redirect cleanly; demo sessions/bookings need stateless cookie durability for Vercel demo deployments. |
| `/translate` & `/api/translate` | **VERIFIED** | Live Gemini translation works (`HTTP 200`, `provider: "gemini"`); UI needs clearer unreviewed machine-translation disclosure. |
| `/api/auth/health` | **PARTIAL** | Fast fail-short (~90ms), but missing explicit Phase 02 diagnostic fields (`deploymentPurpose`, `otpProviderMode`, `providerConfigured`, `databaseAvailable`, `challengeStorageAvailable`, `rateLimiterAvailable`, `sandboxEligible`, `authReady`). |
| `/api/reports/abuse` | **PARTIAL** | Supports `worker_profile`, `review`, `booking`, `contractor`; needs `opportunity` target type + demo-mode persistence + UI trigger. |
| Supabase DB (`anwppwjlismjyovbyfmb.supabase.co`) | **BLOCKED (External)** | Returns DNS `NXDOMAIN` / `fetch failed` locally and on Vercel. |
| Twilio Live SMS OTP | **BLOCKED (External)** | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER` & TRAI DLT unconfigured. |

---

## 3. Prioritized Defect Register

| ID | Priority | Defect | Target Phase |
|---|---|---|---|
| **REN-01** | **P0** | Deployed Vercel sandbox / preview demo cannot complete OTP because container-local RAM/`/tmp` storage breaks across stateless serverless invocations, and `VERCEL_ENV=preview` isn't mapped to isolated demo mode. | Phase 02 |
| **REN-02** | **P0** | `/api/auth/health` missing sanitized diagnostic telemetry fields (`deploymentPurpose`, `otpProviderMode`, `providerConfigured`, `databaseAvailable`, `challengeStorageAvailable`, `rateLimiterAvailable`, `sandboxEligible`, `authReady`). | Phase 02 |
| **REN-03** | **P0** | Onboarding registration modal is excessively tall, defaults `authIsSandbox=true` client-side, loses `pendingSubmission` on refresh, and mixes validation vs infrastructure failures. | Phase 03 |
| **REN-04** | **P1** | `/find-work` opportunity discovery route does not exist, and `/api/worker/opportunities` uses mismatched column names (`operating_city`, `experience_years`, `title_en`) and lacks search/filter/dedupe/demo isolation. | Phase 04 |
| **REN-05** | **P1** | `/find-professionals` lacks `AbortController` stale-request cancellation and trust/safety report actions. | Phase 04 |
| **REN-06** | **P2** | Homepage & major screens still resemble an administrative portal; lack 3 explicit entry points (`Find Work`, `Hire a Professional`, `Create My Skill Profile`), editorial hero (`"Your skills deserve more opportunities."`), and enhanced tactile skill card with share/download. | Phase 05 |
| **REN-07** | **P2** | Accessibility & simplicity gaps: skip-to-content link, browser surface tokens (selection/scrollbar/focus), machine-translation disclaimer, and simpler step-by-step microcopy. | Phase 06 |
| **REN-08** | **P1** | Full-stack API audit: ensure consistent status codes, Zod payload validation, demo/live parity across bookings, opportunities, profile edits, abuse reporting, and admin guards. | Phase 07 |
| **REN-09** | **P1** | Security & performance hardening: CSRF origin validation on state-changing routes, CSP/security header audit, PII/OTP log audit, bundle & Web Vitals verification. | Phase 08 |
| **REN-10** | **External** | Live Supabase host (`anwppwjlismjyovbyfmb.supabase.co`) NXDOMAIN & Twilio/DLT SMS credentials absent (owner external blockers for Live Production release). | Phase 10 |
