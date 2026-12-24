# KAAMSETU — PROJECT REBIRTH: ENGINEERING RECOVERY & LAUNCH-READINESS REPORT

**Date:** 2026-12-24  
**Repository:** `Mayyank04/kaamsetu`  
**Active Branch:** `phase-54-find-professionals-and-verified-identity` (base HEAD `a060b7f` + Project Rebirth recovery changes)  
**Canonical Live Deployment Inspected:** `https://kaamsetu-neon.vercel.app` (currently running commit `a52ec25` on branch `main`)  
**Authorized Rollout Scope:** `CLASS_B_CONTROLLED_ROLLOUT` (Guwahati Urban PIN `781001–781039` & Shillong Urban PIN `793001–793022`)  
**Permanent Constitutional Invariant:** `platform_commission_amount = 0.00` on artisan wages

---

## 1. Executive Verdict — Separate Deliverable Classifications

| Deliverable | Status | Summary |
|---|---|---|
| **Deliverable A — Demonstration Ready** | **VERIFIED** | Full isolated demo mode (`KAAMSETU_DEPLOYMENT_ENV=demo`, `PHONE_OTP_MODE=sandbox`, `AUTH_VERIFICATION_MODE=sandbox`, `SANDBOX_OTP_CODE=123456`) works end to end across real production builds (`next start`), all 13 automated suites (189/189 tests), and real headless Chrome E2E journeys across 7 viewports (`320–1920px`). |
| **Deliverable B — Production Ready** | **BLOCKED BY EXTERNAL DEPENDENCIES** | Application code, security guards, production fail-closed OTP logic, non-destructive SQL migration, and builds are ready (`IMPLEMENTED`), **but live production launch is blocked by three external owner dependencies**: (1) configured Supabase project `anwppwjlismjyovbyfmb.supabase.co` returns DNS `NXDOMAIN` (unreachable/paused), (2) live Twilio + India TRAI DLT SMS credentials are unconfigured, and (3) Vercel production tracks `main` (`a52ec25`) rather than this repaired branch. |

---

## 2. Prioritized Defect Register (Phases 01–08)

| ID | Severity | Area | Root Cause Identified | Files Modified / Created | Status | Verification Evidence |
|---|---|---|---|---|---|---|
| **D-01** | **P0** | OTP & Auth Sandbox Isolation | `otp-service.ts` contained a dead-code production check in `verifyOtp`, allowed `PHONE_OTP_MODE=sandbox` in `sendOtp`, while `api/auth/otp/send/route.ts` hid `isSandbox`/`sandboxCode` whenever `NODE_ENV=production` — breaking both live and Vercel sandbox testing. | `src/lib/env.ts`, `src/lib/auth/otp-service.ts`, `src/app/api/auth/otp/send/route.ts`, `src/app/api/auth/otp/verify/route.ts`, `src/lib/security/rate-limiter.ts` | **VERIFIED** | `test:phase50` (15/15), `test:phase52` (9/9), `test:incident-repair` (14/14), `test/project-rebirth-recovery.test.ts` (1.1 & 1.2) |
| **D-02** | **P0** | Live SMS Provider Abstraction | Live Twilio SMS dispatch was missing a clean server-side provider wrapper with timeouts and secret-redacted logging; live production needed strict fail-closed `503 SMS_GATEWAY_UNAVAILABLE`. | `src/lib/auth/otp-service.ts`, `.env.example` | **IMPLEMENTED / BLOCKED** (live SMS creds absent) | Unit/security tests verify strict `503` fail-closed; live delivery awaits owner Twilio + DLT creds |
| **D-03** | **P0** | Serverless OTP Proof Single-Use & DB Schema Drift | Verification proof replay tracking was in-memory only; `otp_challenges` lacked reconciled `consumed`/`consumed_at` and atomic `verify_and_consume_otp` RPC with `FOR UPDATE`; atomic fallback didn't enforce `.eq("consumed", false)` or record wrong-OTP lockouts. | `supabase/migrations/20261224000001_project_rebirth_otp_proofs_and_schema_reconcile.sql`, `src/lib/auth/otp-service.ts`, `src/app/api/auth/register/route.ts` | **IMPLEMENTED** (migration ready for live DB) / **VERIFIED** (in isolated demo + unit tests) | `test:phase53` (14/14), `test:phase54.1` (10/10), `test/project-rebirth-recovery.test.ts` (2.2) |
| **D-04** | **P0** | Unauthenticated Customer Bookings ID Leak | `src/app/customer/bookings/page.tsx` hardcoded `customerId = "22222222-2222-2222-2222-222222220001"`, exposing bookings without session verification. | `src/app/customer/bookings/page.tsx` | **VERIFIED** | Browser E2E confirms unauthenticated `/customer/bookings` redirects to `/login` |
| **D-05** | **P0** | Supabase Outage 7s Retry Hangs | `anwppwjlismjyovbyfmb.supabase.co` returns `NXDOMAIN`; `@supabase/postgrest-js` retried failed calls for ~7s each, hanging `/api/auth/health` (>10s) and SSR routes. | `src/lib/supabase/resilient-fetch.ts`, `src/lib/supabase/admin.ts`, `src/lib/supabase/server.ts`, `src/lib/supabase/middleware.ts`, `src/app/api/auth/health/route.ts` | **VERIFIED** | `/api/auth/health` responds in 81–266ms with explicit `503 DATABASE_CONNECTION_ERROR` instead of hanging |
| **D-06** | **P1** | Demo Auth Password & Profile Persistence | Demo accounts lacked salted password hashing, refresh persistence, and isolated worker profile storage; `OnboardingService` checked raw `NODE_ENV !== "production"` which blocked demo profile creation under `next start`. | `src/lib/demo/local-demo-store.ts`, `src/app/api/auth/register/route.ts`, `src/app/api/auth/login/route.ts`, `src/app/api/auth/logout/route.ts`, `src/lib/auth/server.ts`, `src/server/services/onboarding.service.ts`, `src/app/api/worker/onboarding/save/route.ts` | **VERIFIED** | Full Chrome E2E: OTP -> Register (no email) -> Onboarding Save -> Verify Card -> Discovery -> Logout -> Login -> Session Restore |
| **D-07** | **P1** | Booking Deduplication & Status Transitions | Booking API lacked duplicate-submission conflict protection (`409`) and role-based status transition enforcement across live & demo modes. | `src/lib/supabase/db/bookings.ts`, `src/app/api/bookings/route.ts`, `src/app/api/bookings/[id]/status/route.ts`, `src/components/profile/booking-request-dialog.tsx` | **VERIFIED** | `test/project-rebirth-recovery.test.ts` (3.2) & Chrome E2E (`bookingCreated: 200`, `duplicateBlockedStatus: 409`) |
| **D-08** | **P1** | Dishonest UI Fallback & Hardcoded OTP Labels | `/find-professionals` substituted hardcoded `FEATURED_PROFESSIONALS` on API error; `/signup` & `onboarding-wizard` hardcoded `"Sandbox testing mode"` / `"123456"` regardless of server response; unknown `/profile/[slug]` leaked Rameshwar Sharma's demo profile; `/verify/[registryId]` lacked banners for `revoked`, `tampered`, `expired`, `suspended`, and `DEMO / SANDBOX SKILL CARD`. | `src/app/find-professionals/page.tsx`, `src/app/auth/register/page.tsx`, `src/components/onboarding/onboarding-wizard.tsx`, `src/app/login/page.tsx`, `src/components/ui/verified-phone-badge.tsx`, `src/lib/supabase/db/dashboard.ts`, `src/lib/supabase/db/profiles.ts`, `src/app/profile/[slug]/page.tsx`, `src/app/verify/[registryId]/page.tsx`, `src/app/api/worker/profile/route.ts` | **VERIFIED** | Visual inspection of screenshots `rebirth_01`–`rebirth_07`, `test/project-rebirth-recovery.test.ts` (4.1), Chrome E2E (`unknownProfileCheck.showsNotFound: true`, `leaksDemoWorker: false`) |
| **D-09** | **P2** | Discovery Search by Name & Deep-Link Query Params | `getMockWorkerProfiles` omitted `fullName` in text search; `/find-professionals` ignored initial `?search=` / `?q=` / `?category=` / `?city=` URL parameters. | `src/lib/supabase/db/profiles.ts`, `src/app/find-professionals/page.tsx` | **VERIFIED** | Chrome E2E navigated to `/find-professionals?q=Ankur` and found newly published worker `Ankur Das` |
| **D-10** | **P2** | Landing Page Clarity, Bundle Weight & Footer Honesty | Added CSS-only hero entrance (zero Framer Motion weight on `/`), 2-column Worker vs Customer clarity split, accessible `<details>` FAQ accordion, removed raw `CLASS_B_CONTROLLED_ROLLOUT` enum from public UI, fixed `"36 States & UTs"`, fixed `Aadhaar Status` unlinked color on `/verify`. | `src/app/page.tsx`, `src/components/layout/institutional-footer.tsx`, `src/app/verify/[registryId]/page.tsx` | **VERIFIED** | `npm run build` (`/` First Load JS 219 kB, shared 102 kB), `ux-landing-header-regression.test.ts` (5/5), visual review of `rebirth_01`, `rebirth_02`, `rebirth_07` |

---

## 3. Automated Test & Build Verification Matrix

All commands were actually executed locally after final edits (zero skipped suites):

| Verification Command | Result | Details |
|---|---|---|
| `npx tsc --noEmit` | **PASS** | 0 TypeScript errors |
| `npm run lint` | **PASS** | 0 ESLint warnings or errors |
| `npm run build` | **PASS** | Next.js 15.5.29 production build compiled cleanly (`127/127` static pages generated; shared First Load JS `102 kB`) |
| `npm run test:incident-repair` | **PASS (14/14)** | Production fail-closed SMS & HMAC guards, sandbox badge honesty |
| `npm run test:phase49:auth` | **PASS (18/18)** | 5-role registration/login, session tampering, logout cookie clearing, open-redirect defense, OTP anti-replay & lockout |
| `npm run test:phase50` | **PASS (15/15)** | Auth security, production sandbox rejection, RLS boundaries |
| `npm run test:phase51` | **PASS (17/17)** | Core marketplace, geo boundaries, booking invariants |
| `npm run test:phase52` | **PASS (9/9)** | Live production fail-closed verification |
| `npm run test:phase53` | **PASS (14/14)** | Phone OTP normalization, expiry, replay, uniqueness |
| `npm run test:phase54` | **PASS (19/19)** | 12-category discovery taxonomy, verified phone identity, optional email |
| `npm run test:phase54.1` | **PASS (10/10)** | Unified registration modal & inline OTP lifecycle |
| `npm run test:recovery` | **PASS (25/25)** | Master engineering recovery & constitutional invariants |
| `npm run test:crypto` | **PASS (16/16)** | Credential HMAC signing, tampering, expiry, revocation checks |
| `npm run test:phase44` | **PASS (20/20)** | Zero-commission billing & contractor workflow invariants |
| `npx tsx --env-file=.env.local --test test/ux-landing-header-regression.test.ts` | **PASS (5/5)** | Preserved UX invariants (header, 12-trade cap, Aadhaar plain copy, `"Institution Verified"`, `"Residential Housekeeping & Deep Cleaning"`) |
| `npx tsx --env-file=.env.local --test test/project-rebirth-recovery.test.ts` | **PASS (7/7)** | 3-env isolation, scrypt hashing, proof replay, unpublished privacy, booking dedupe & status transitions, UI truthfulness |
| **Total Automated Tests** | **189 / 189 PASS** | **13 / 13 suites passing (100%)** |
| `npm run check:deploy` | **EXPECTED FAIL (1 external blocker)** | Passed all secret checks & Gemini API (`HTTP 200`); failed `Supabase:Connectivity` (`anwppwjlismjyovbyfmb.supabase.co` NXDOMAIN) and flagged Twilio SMS unconfigured |

---

## 4. Independent Headless Chrome E2E & Multi-Viewport Evidence

Executed against the actual production build (`next start -p 3007` with `KAAMSETU_DEPLOYMENT_ENV=demo`):

- **7-Viewport Matrix (`320, 360, 390, 768, 1024, 1440, 1920 px`) across `/` and `/find-professionals` (14 checks):**
  - Horizontal overflow: `false` (14/14)
  - Cumulative Layout Shift (CLS): `0` (14/14)
  - Largest Contentful Paint (LCP): `24 ms – 124 ms` (14/14)
  - Console errors / uncaught runtime exceptions / failed HTTP responses: `0` (14/14)
- **End-to-End Interactive Journeys Executed:**
  - Inline OTP request & sandbox badge display on `/signup`: **PASS**
  - Wrong OTP (`000000`) rejected with clear user message: **PASS**
  - Valid sandbox OTP (`123456`) verified server-side & displayed `Phone verified — Sandbox mode`: **PASS**
  - Registration completed **without email** -> redirected to `/onboarding` with authenticated session: **PASS**
  - Worker onboarding saved (`IN-AS-2026-8272-KS`, slug `ankur-das-guwahati-8272`) & persisted across navigation: **PASS**
  - `/verify/IN-AS-2026-8272-KS` rendered scannable QR + explicit `DEMO / SANDBOX SKILL CARD (TEST MODE)` banner: **PASS**
  - `/profile/ankur-das-guwahati-8272` rendered real worker profile; `/profile/nonexistent-worker-99999` rendered `"We couldn't find that page"` without leaking demo data: **PASS**
  - `/find-professionals?q=Ankur` surfaced newly published worker `Ankur Das` with zero raw enum text: **PASS**
  - `POST /api/bookings` created booking (`BK-2026-4401`, zero commission) and blocked identical duplicate submission with `HTTP 409`: **PASS**
  - `POST /api/auth/logout` cleared session; unauthenticated `/customer/bookings` redirected to `/login`; keyboard `Tab` focused interactive links cleanly; `/login` with registered phone restored authenticated session and redirected to `/dashboard`: **PASS**
  - `POST /api/translate` (English -> Hindi) succeeded via live Gemini (`provider: "gemini"`, `status: "translated"`): **PASS**

---

## 5. Security & Privacy Hygiene Summary

- **Client Bundle Audit:** Verified zero server secrets (`SUPABASE_SERVICE_ROLE_KEY`, `AUTH_SECRET`, `RATE_LIMIT_HMAC_SECRET`, `TWILIO_AUTH_TOKEN`, `GEMINI_API_KEY`) referenced in any `"use client"` component.
- **No Plaintext Secrets or Master OTPs:** Demo password storage uses salted `crypto.scryptSync` + `timingSafeEqual`; live production strictly blocks sandbox OTP even if `PHONE_OTP_MODE=sandbox` or `ALLOW_INSECURE_SANDBOX_IN_PRODUCTION` is set.
- **No PII/OTP Leakage:** Redacted OTP/password logging and explicit privacy guard preventing unpublished worker profiles from appearing in `/api/workers` or `/profile/[slug]`.

---

## 6. Deployment Readiness Checklists

### Deliverable A — Deploy / Run Isolated Demonstration Environment (Ready Now)

Configure an **isolated** Vercel preview/demo project (separate URL & data boundary from live production) or run locally with:

```bash
KAAMSETU_DEPLOYMENT_ENV=demo
PHONE_OTP_MODE=sandbox
AUTH_VERIFICATION_MODE=sandbox
SANDBOX_OTP_CODE=123456
RATE_LIMIT_HMAC_SECRET=<64-hex-char-secret>
CREDENTIAL_SIGNING_KEY=<64-hex-char-secret>
AUTH_SECRET=<64-hex-char-secret>
GEMINI_API_KEY=<optional-gemini-key>
GEMINI_MODEL=gemini-3.8-flash
NEXT_PUBLIC_APP_URL=https://<your-isolated-demo-domain>
```

### Deliverable B — Owner Action Checklist to Unblock Live Production

1. **Restore or Provision Live Supabase Database:**
   - The currently configured project `anwppwjlismjyovbyfmb.supabase.co` resolves to `NXDOMAIN`. Restore/unpause it in Supabase Dashboard or provision a new production Supabase project and update `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `DATABASE_URL` in Vercel Production env vars.
   - Apply all migrations in `supabase/migrations/`, including `supabase/migrations/20261224000001_project_rebirth_otp_proofs_and_schema_reconcile.sql`.
   - Re-run `npm run check:deploy` and `npm run test:rls` against the live project to verify `Connectivity: PASS` and RLS enforcement.
2. **Configure Live Production SMS OTP (Twilio + India TRAI DLT):**
   - Register transactional OTP sender ID & DLT template for Indian `+91` delivery.
   - Set in Vercel Production env vars:
     - `KAAMSETU_DEPLOYMENT_ENV=production`
     - `PHONE_OTP_MODE=sms`
     - `AUTH_VERIFICATION_MODE=live`
     - `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`
     - Remove `SANDBOX_OTP_CODE` and `ALLOW_INSECURE_SANDBOX_IN_PRODUCTION`.
3. **Align Vercel Production Git Branch (Owner Authorization Required):**
   - Review and merge `phase-54-find-professionals-and-verified-identity` into `main` (currently deployed at `a52ec25`) once steps 1 and 2 are complete, then smoke-test real SMS delivery and `GET /api/auth/health` (`HTTP 200`) on `https://kaamsetu-neon.vercel.app`.
