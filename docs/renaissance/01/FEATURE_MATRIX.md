# KAAMSETU 2.0 — Phase 01: Role-Based Feature Matrix (All 6 Personas)

**Audit Date:** 2026-12-27  
**Branch:** `upgrade/01-independent-baseline-audit`  
**Base Commit:** `b75690a530343c06ceb4b9a46105ce80ec028f48`  
**Classification Standard:** Strictly `VERIFIED`, `IMPLEMENTED`, `BLOCKED`, `FAILED`, `NOT TESTED`, or `NOT APPLICABLE`.

---

## 1. Cross-Role Core Platform Capabilities

| Capability | Route / API | Isolated Demo / Test Status | Live Production Status | Notes & Defects |
|---|---|---|---|---|
| Landing Page & Mission Framing | `/` | **VERIFIED** | **VERIFIED** (UI loads; live DB offline) | Heavy bundle (`219 kB`); 0 console/hydration errors |
| Phone OTP Dispatch (Sandbox) | `/api/auth/otp/send` | **VERIFIED** | **NOT APPLICABLE** (strictly blocked in prod) | Works locally with `123456`; Vercel Preview serverless `/tmp` state is ephemeral (PB-04) |
| Phone OTP Dispatch (Live SMS) | `/api/auth/otp/send` | **NOT APPLICABLE** | **BLOCKED** | Twilio + TRAI DLT unconfigured; fails closed with `503 SMS_GATEWAY_UNAVAILABLE` |
| Unified Registration + Optional Email | `/signup`, `/auth/register`, `/onboarding` modal, `/api/auth/register` | **VERIFIED** | **BLOCKED** | Works end-to-end with blank or valid email in isolated demo; live DB is NXDOMAIN |
| Password Login (Phone or Email) | `/login`, `/auth/login`, `/api/auth/login` | **FAILED (Security P0)** | **BLOCKED** | Functional in demo, **FAILED security**: client-supplied `role` overrides DB role (SEC-01) |
| Forgot Password / Account Recovery | `/auth/forgot-password` | **FAILED (404)** | **FAILED (404)** | Broken link at `onboarding-wizard.tsx:1203`; page & API do not exist |
| Session Logout | `/api/auth/logout` | **FAILED (Security P0)** | **BLOCKED** | Clears browser cookie only; no server-side token revocation (SEC-05) |
| Universal 39-Language Translator | `/translate`, `/api/translate*`, `/api/voice/tts` | **VERIFIED** (offline dictionary/fallback) | **IMPLEMENTED** (Gemini HTTP 200; Google/Azure/Bhashini unconfigured) | Browser Web Speech fallback active; server TTS providers unconfigured |
| Public QR Credential Verification | `/verify/[registryId]`, `/api/verify/[registryId]` | **VERIFIED** | **BLOCKED** (live DB) | Renders verifiable card and print action in demo |
| PWA / Offline Fallback | `/offline`, `public/sw.js`, `public/manifest.json` | **VERIFIED** | **VERIFIED** | Manifest shortcut points to `/explore` instead of `/find-professionals` |

---

## 2. Worker Persona (`role = "worker"`)

| Feature | Route / API | Status | Findings / Blockers |
|---|---|---|---|
| Guided 12-Step & Voice Onboarding | `/onboarding`, `/onboarding/voice`, `/api/worker/onboarding/save` | **VERIFIED** (demo) / **BLOCKED** (live DB) | Inline OTP + optional email modal works; draft persists in `localStorage`; broken `/auth/forgot-password` link in sign-in tab |
| AI Voice Skill Extraction | `/api/ai/extract-skill`, `/api/worker/onboarding/extract` | **IMPLEMENTED** | Unauthenticated & un-rate-limited (SEC-08); falls back cleanly when Gemini absent |
| Worker Dashboard | `/dashboard`, `/api/worker/dashboard` | **FAILED (AuthZ + Fallback)** | Missing `requireWorker()` page guard (SEC-06); falls back to hardcoded Rameshwar Sharma profile in prod on error (SEC-11) |
| Skills & Profile Editing | `/api/worker/profile`, `/api/worker/skills`, `/api/worker/profile/correction` | **IMPLEMENTED** | Guarded by `requireWorker()`; live persistence blocked by DB NXDOMAIN |
| Portfolio Image Upload | `/api/worker/portfolio/upload`, `/api/worker/portfolio` | **FAILED (P2 bugs)** | WEBP `buffer.length < 8` bounds bug, hardcoded `"w-pro-01"` fallback, raw storage error leak (SEC-15) |
| Worker Public Profile & Shareable QR | `/profile/[slug]`, `/worker/[slug]` | **VERIFIED** (demo) | Duplicate route pair (`/profile/[slug]` + `/worker/[slug]`) |
| Job Opportunities & Applications ("Find Work") | `/api/worker/opportunities` | **FAILED (P1)** | No `/find-work` UI page on `main`; API queries non-existent columns `operating_city`, `experience_years`, `occupations.title_en` (DB-06) |
| Booking Request Acceptance / Completion | `/api/bookings/[id]/status`, `/api/worker/bookings/[id]` | **IMPLEMENTED** | Missing strict state transition enforcement (SEC-16) |
| Worker Payouts & Zero-Commission Ledger | `/api/worker/payouts` | **IMPLEMENTED** | `platform_commission_amount = 0.00` enforced in code & triggers; live DB unverified |
| Data Export & Consent Audit (DPDP) | `/api/worker/identity/export`, `/api/v2/identity/export`, `/api/worker/consent-audit` | **IMPLEMENTED** | Guarded; live DB verification blocked |
| Worker Disputes & Appeals | `/api/governance/disputes`, `/api/disputes/moderation` | **IMPLEMENTED** | Lacks Zod validation; leaks raw DB error messages |

---

## 3. Customer Persona (`role = "customer"`)

| Feature | Route / API | Status | Findings / Blockers |
|---|---|---|---|
| Category-Based Professional Discovery | `/find-professionals`, `/api/workers` | **PARTIAL / FAILED (Live SQL)** | 12 categories & search work on demo dataset; **FAILED on live Supabase**: `categorySlug`, `subcategory`, `phoneVerificationStatus`, `skill` filters ignored in live SQL query (`profiles.ts:272-383`) |
| Legacy Trade Explorer | `/explore`, `/explore-professions` | **VERIFIED** (demo) | Duplicate competing discovery surface alongside `/find-professionals` |
| Direct Booking Request (Guwahati/Shillong) | `BookingRequestDialog`, `POST /api/bookings` | **VERIFIED** (demo) / **BLOCKED** (live DB) | Enforces `platform_commission_amount = 0.00` & Guwahati/Shillong PIN rollout gate; lacks self-booking & max-cost guards (SEC-16) |
| Customer Bookings Tracking | `/customer/bookings`, `/bookings`, `/api/customer/bookings` | **IMPLEMENTED** | Duplicate route pair; customer can jump `requested -> completed` (SEC-16) |
| Verified Phone Distinction UI | `VerifiedPhoneBadge` | **VERIFIED** | Clearly distinguishes `sms_verified` vs `sandbox_verified` vs unverified |
| Customer Reviews | `CustomerReviewDialog`, `/api/reviews` | **IMPLEMENTED** | Live DB persistence blocked |

---

## 4. Contractor Persona (`role = "contractor"`)

| Feature | Route / API | Status | Findings / Blockers |
|---|---|---|---|
| Contractor Pro Dashboard | `/contractor/dashboard` | **VERIFIED (AuthZ)** / **BLOCKED (Live DB)** | Correctly enforces `requireContractor()` server-side; `createContractorOrganization` fabricates fake fallback org on `PGRST205` (SEC-11) |
| Workforce Roster & Invitations | `/api/contractor/workforce`, `/api/contractor/invitations` | **IMPLEMENTED** | Live DB blocked |
| Project Deployment & Attendance | `/api/contractor/projects`, `/api/contractor/attendance`, `/api/contractor/safety` | **IMPLEMENTED** | Mostly missing Zod schemas; live DB blocked |
| Cross-Region Project Staffing | `/api/staffing/cross-region` | **FAILED (Security P0)** | Cross-contractor IDOR on both `GET` and `POST` (`organizationId` not verified against owner — SEC-04) |
| Commercial Billing, GST & Webhooks | `/api/contractor/billing/*`, `/api/billing/gst-ledger`, `/api/billing/exceptions` | **IMPLEMENTED (Sandbox only)** | Live payment gateway unconfigured; webhook HMAC + replay defense verified in code; `gst-ledger` leaks raw errors |

---

## 5. Institution Persona (`role = "institution"`)

| Feature | Route / API | Status | Findings / Blockers |
|---|---|---|---|
| Institutional Partnerships Dashboard | `/institution/dashboard` | **FAILED (Security P1 + Crash)** | **ZERO role check** (workers can open `/institution/dashboard`!); falls back to `DEMO_INSTITUTIONS` in production; crashes if `institutions` array is empty (SEC-06, SEC-11) |
| Vocational Cohort Management & Exports | `/api/institution/cohorts`, `/api/institution/cohorts/[id]/export` | **IMPLEMENTED** | `requireInstitutionCohortOwnership` has hardcoded `"cohort-other"` demo string |
| W3C Cryptographic Credential Issuance & Revocation | `/api/institution/credentials`, `/api/institution/sandbox/verify` | **FAILED (Security P0)** | **Cross-institution IDOR** on `POST` (issue for any `institutionId`) & `PATCH` (revoke any `credentialId`) (SEC-03) |
| Authorized Signatories Registry | `/api/institution/signatories` | **FAILED (Security P1)** | Null `user.institutionId` short-circuits cross-institution guard (SEC-07) |
| Partner API Keys & Ecosystem Onboarding | `/api/ecosystem/ondc`, `/api/ecosystem/onest` | **FAILED (Security P0)** | ONDC webhook accepts arbitrary forged hex/base64 signatures (SEC-02) |

---

## 6. Vendor Persona (`role = "vendor"`)

| Feature | Route / API | Status | Findings / Blockers |
|---|---|---|---|
| Vendor Hub & Business Dashboard | `/vendor/dashboard` | **FAILED (Security P1)** | Checks `!user` only — missing `requireVendor()` guard; workers/customers can access (SEC-06) |
| Vendor Profile & Product Catalog | `/api/vendor/profile`, `DynamicVendorForm` | **IMPLEMENTED** | Guarded by `requireVendor()`; DB enum compatibility fallback maps `vendor` -> `worker` in `profiles` if remote enum not migrated |
| Vendor Discovery in Marketplace | `/api/workers?profileType=goods_vendor` | **VERIFIED** (demo) / **BLOCKED** (live DB) | Supported in `getPublishedWorkerProfiles` |

---

## 7. Administrator / Moderator Persona (`role = "admin"`)

| Feature | Route / API | Status | Findings / Blockers |
|---|---|---|---|
| Admin Web Console UI | `/admin`, `/admin/dashboard` | **NOT IMPLEMENTED (Missing)** | Listed in `src/middleware.ts:9-10` `PROTECTED_PREFIXES`, but **no `/admin` page exists in `src/app/`** |
| Governance, Financial Readiness & Outcome APIs | `/api/finance/readiness`, `/api/governance/worker-outcomes`, `/api/governance/disputes`, `/api/disputes/moderation`, `/api/billing/gst-ledger` | **IMPLEMENTED** | APIs enforce `requireAdmin()` / `requireModerator()`, but lack Zod validation and leak raw DB errors; `/api/finance/readiness` GET uses default mock earnings numbers when query params omitted |
| Audit Trail, DR Logs & Independent Attestations | `/api/governance/*`, `/api/audit/*` | **IMPLEMENTED** | Backend-only API endpoints; no administrative UI console exists |
