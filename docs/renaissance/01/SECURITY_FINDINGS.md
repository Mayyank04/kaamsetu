# KAAMSETU 2.0 — Phase 01: Security Audit & Vulnerability Findings

**Audit Date:** 2026-12-27  
**Branch:** `upgrade/01-independent-baseline-audit`  
**Base Commit:** `b75690a530343c06ceb4b9a46105ce80ec028f48`  
**Audit Method:** Manual line-by-line review of authentication, authorization, OTP lifecycle, session management, webhook handlers, file uploads, middleware, CSP/headers, database RLS, tracked secret scan, and `npm audit`.

---

## 1. Executive Security Summary

| Severity | Confirmed Count | Key Highlights |
|---|---|---|
| **P0 (Critical)** | **5** | Login client-supplied role override; ONDC webhook signature bypass; cross-institution credential issuance/revocation IDOR; cross-contractor staffing IDOR; stateless logout without session revocation + fail-open proof replay guard |
| **P1 (High)** | **8** | BFLA on `/institution/dashboard` & `/vendor/dashboard`; null `institutionId` guard bypass on `/api/institution/signatories`; unauthenticated/un-rate-limited Gemini endpoints; missing CSRF Origin defense; 71 mutating APIs without Zod; `ENABLE_IN_MEMORY_RATE_LIMIT_MOCK` & shared Preview/Prod signing keys on Vercel; production demo data leaks (`getInstitutions`, `getWorkerDashboardData`); `npm audit` critical/high CVEs |
| **P2 (Medium)** | **7** | 51 raw `err.message` leaks; account enumeration via OTP send 404/409; non-atomic table-fallback OTP attempt increment; portfolio upload WEBP bounds bug & hardcoded `w-pro-01`; booking state-machine bypass & no self-booking guard; `script-src 'unsafe-inline'` in prod CSP; unauthenticated `/api/translate/feedback` & `/api/voice/tts` |
| **P3 (Low)** | **4** | 2 reference tables without RLS; deprecated `X-XSS-Protection` header & restrictive `camera=()` Permissions-Policy; Supabase project ref leaked in `/api/health`; non-constant-time hash compare in OTP table fallback |

**Secret & Client-Bundle Hygiene Check (VERIFIED PASS):**
- `git grep` across all tracked repository files found **0** committed live API keys, private keys, service-role tokens, or production database credentials (only placeholder examples in `.env.example` and synthetic test fixtures in `test/`).
- Static scan across all `"use client"` files found **0** references to `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, `TWILIO_AUTH_TOKEN`, `RATE_LIMIT_HMAC_SECRET`, `CREDENTIAL_SIGNING_KEY`, or `ED25519_ISSUER_PRIVATE_KEY_PEM`.

---

## 2. Detailed Security Findings (P0–P3)

### SEC-01 — Client-Supplied Role Escalation in `POST /api/auth/login`
- **Severity:** **P0 (Critical)** — Privilege Escalation
- **Location:** `src/app/api/auth/login/route.ts:77, 290, 297, 377, 394` & `src/schemas/auth.schema.ts:154-160`
- **Root Cause:** `directLoginSchema` accepts an optional client-supplied `role` (`worker | contractor | customer | institution | vendor`). On login, lines 290, 297, and 377 prioritize `(role as AppRole)` *ahead of* the authoritative database `profile.role` and sign `kaamsetu_session` with that client-supplied role!
- **Reproduction Steps:**
  1. Register a standard `worker` account.
  2. Send `POST /api/auth/login` with `{ identifier, password, role: "institution" }`.
  3. Server returns HTTP `200`, `user.role: "institution"`, `redirectUrl: "/institution/dashboard"`, and sets an HMAC-signed `kaamsetu_session` cookie containing `role: "institution"` (trusted by Edge middleware `src/lib/supabase/middleware.ts:138` and by `getAuthenticatedSession()` whenever DB lookup falls back or in demo mode).
- **Expected Behavior:** Ignore any client-supplied `role` during login; derive role exclusively from authoritative server-side `public.profiles.role`.
- **Target Remediation Phase:** **Phase 02 / Phase 03 (Authentication & Session Security)**

### SEC-02 — ONDC / Beckn Webhook Cryptographic Signature Bypass
- **Severity:** **P0 (Critical)** — Webhook Forgery & Unauthorized Database Write
- **Location:** `src/app/api/ecosystem/ondc/route.ts:21` & `src/lib/ecosystem/ondc/ondc-adapter.ts:116-130`
- **Root Cause:** `POST /api/ecosystem/ondc` calls `OndcAdapter.verifyIncomingSignature(authHeader, rawBody, timestamp)` without supplying the 4th parameter `trustedPublicKey`. Inside `ondc-adapter.ts:116`, when `trustedPublicKey` is `undefined`, verification downgrades to a regex check (`/^[0-9a-fA-F]{64,}$|^[A-Za-z0-9+/=]{44,}$/`) even in production and writes `signature_verified: true` via `createAdminClient()` to `external_ecosystem_transactions`.
- **Reproduction Steps:** Send an unauthenticated `POST /api/ecosystem/ondc` with a current ISO timestamp and header `Authorization: Signature keyId="fake",signature="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"`. Server returns HTTP 200 `ACK` and records `signature_verified: true`.
- **Expected Behavior:** Require registered Beckn/ONDC Ed25519 public key lookup and fail closed (`401`/`503`) in production when no verified registry public key exists; enforce idempotency against replay.
- **Target Remediation Phase:** **Phase 02 / Security Hardening**

### SEC-03 — Cross-Institution IDOR on Credential Issuance, Suspension & Revocation
- **Severity:** **P0 (Critical)** — Broken Object-Level Authorization (BOLA / IDOR)
- **Location:** `src/app/api/institution/credentials/route.ts:48-95`
- **Root Cause:**
  - `POST` calls `requireInstitution()` and forwards untrusted `body.institutionId` directly to `issueInstitutionalCredential(...)` without asserting `user.institutionId === body.institutionId` (unless `user.role === "admin"`).
  - `PATCH` calls `requireInstitution()` and suspends/revokes any `body.credentialId` without verifying the credential belongs to `user.institutionId`.
- **Reproduction Steps:** Authenticate as Institution A (`institutionId = A`); send `POST /api/institution/credentials` with `institutionId: B` or `PATCH` with a `credentialId` issued by Institution B.
- **Expected Behavior:** Enforce server-side `institutionId` ownership derived strictly from the authenticated user's verified institution record; reject cross-tenant mutations with `403`.
- **Target Remediation Phase:** **Phase 02 / Security Hardening**

### SEC-04 — Cross-Contractor IDOR on Staffing Offers (`GET` & `POST`)
- **Severity:** **P0 (Critical)** — Broken Object-Level Authorization (BOLA / IDOR)
- **Location:** `src/app/api/staffing/cross-region/route.ts:29-78`
- **Root Cause:**
  - `POST` calls `requireContractor()` and passes untrusted `body.organizationId` to `createStaffingOffer(...)` without calling `requireOwnedContractorOrg(body.organizationId)`.
  - `GET` (for any non-worker role, including `customer`, `vendor`, or another `contractor`) accepts any `?organizationId=` query param without verifying role or ownership.
- **Reproduction Steps:** Authenticate as Contractor A (or Customer) and query `GET /api/staffing/cross-region?organizationId=<OrgB>` or `POST` with `organizationId: <OrgB>`.
- **Expected Behavior:** Enforce `requireOwnedContractorOrg(organizationId)` on both `GET` and `POST`.
- **Target Remediation Phase:** **Phase 02 / Security Hardening**

### SEC-05 — Stateless Session Token Without Server-Side Revocation & Fail-Open OTP Proof Consumption
- **Severity:** **P0 (Critical)** — Session Replay After Logout & Multi-Instance Proof Replay
- **Location:** `src/app/api/auth/logout/route.ts:1-55`, `src/lib/auth/otp-service.ts:179-260, 360-400`
- **Root Cause:**
  1. `kaamsetu_session` is a stateless 14-day HMAC token; `POST /api/auth/logout` clears the browser cookie only, leaving any exfiltrated cookie valid for up to 14 days.
  2. `consumePhoneVerificationProofAsync` (`otp-service.ts:388-395`) catches and ignores non-`23505` errors and network exceptions when writing to `consumed_verification_proofs` even in live production, allowing cross-container proof replay if the table is missing or briefly errors.
- **Expected Behavior:** Persist revocable session IDs (`jti`) or user token-version checks server-side and invalidate on logout/password change; fail closed (`503`) in live production when `consumed_verification_proofs` persistence fails.
- **Target Remediation Phase:** **Phase 03 (Authentication & Session Architecture)**

### SEC-06 — Broken Function-Level Authorization (BFLA) on Institutional & Vendor Dashboards
- **Severity:** **P1 (High)** — Broken Function-Level Authorization
- **Location:** `src/app/institution/dashboard/page.tsx:17-34`, `src/app/vendor/dashboard/page.tsx:13-22`, `src/app/dashboard/page.tsx:10-19`, `src/middleware.ts:34-40`
- **Root Cause:** `src/middleware.ts` checks only authentication (`!user`), not role. Neither `/institution/dashboard` (zero auth/role check in page component; loads `institutions[0]` for any logged-in user and crashes if empty), `/vendor/dashboard` (checks `!user` only, not `requireVendor()`), nor `/dashboard` (missing `requireWorker()`) enforces role-based access control.
- **Expected Behavior:** Enforce strict server-side role guards (`requireInstitution()`, `requireVendor()`, `requireWorker()`) on every role-specific dashboard page and in middleware.
- **Target Remediation Phase:** **Phase 03 (Authorization & RBAC)**

### SEC-07 — Null `user.institutionId` Bypasses Cross-Institution Guard
- **Severity:** **P1 (High)** — Authorization Logic Flaw
- **Location:** `src/app/api/institution/signatories/route.ts:21, 61`
- **Root Cause:** Guard reads `if (user.role !== "admin" && user.institutionId && user.institutionId !== body.institutionId)`. When `user.institutionId` is `null`/`undefined`, the check short-circuits to `false` and permits reading/mutating any institution's signatories via `createAdminClient()`.
- **Expected Behavior:** Require `Boolean(user.institutionId)` for non-admin institution users (`if (user.role !== "admin" && (!user.institutionId || user.institutionId !== targetId)) return 403`).
- **Target Remediation Phase:** **Phase 02 / Security Hardening**

### SEC-08 — Unauthenticated & Un-Rate-Limited Paid Gemini AI Endpoints
- **Severity:** **P1 (High)** — API Quota / Billing Exhaustion (DoS)
- **Location:** `src/app/api/ai/extract-skill/route.ts:6-20`, `src/app/api/worker/onboarding/extract/route.ts:6-22`
- **Root Cause:** Both `POST` endpoints require neither authentication nor IP rate limiting and directly invoke paid Google Gemini `generateContent` calls.
- **Expected Behavior:** Enforce persistent IP/session rate limits and payload length bounds (and authentication where workflow allows) before calling Gemini.
- **Target Remediation Phase:** **Phase 02 / Security Hardening**

### SEC-09 — Missing CSRF Origin/Referer Validation on Cookie-Authenticated Mutations
- **Severity:** **P1 (High)** — Cross-Site Request Forgery Defense Gap
- **Location:** `src/middleware.ts:64-75` (`matcher` excludes `api/`) and all 100 mutating API route handlers.
- **Root Cause:** While cookies use `SameSite=Lax`, no server-side `Origin`/`Referer` verification exists on state-changing API routes, leaving same-site subdomain / legacy client vectors unguarded.
- **Expected Behavior:** Implement centralized `Origin`/`Host` validation for all mutating `/api/*` routes (exempting cryptographically signed external webhooks).
- **Target Remediation Phase:** **Phase 02 / Security Hardening**

### SEC-10 — 71 Mutating API Routes Lack Shared Zod Schema Validation
- **Severity:** **P1 (High)** — Input Validation & Mass-Assignment Risk
- **Location:** 71 mutating routes listed in `API_INVENTORY.md` (including `/api/institution/credentials`, `/api/institution/signatories`, `/api/staffing/cross-region`, `/api/governance/disputes`, `/api/governance/worker-outcomes`, `/api/billing/gst-ledger`, `/api/finance/readiness`, `/api/worker/opportunities`, `/api/translate/feedback`).
- **Expected Behavior:** Validate every mutating request payload with explicit, length-bounded Zod schemas under `src/schemas/` and reject unknown/oversized payloads (`400`/`413`).
- **Target Remediation Phase:** **Phase 02 & Phase 04**

### SEC-11 — Production Demo Data Fallbacks & Vercel Env Isolation Violation
- **Severity:** **P1 (High)** — Environment Isolation & Data Integrity
- **Location:**
  - `src/lib/supabase/db/institutions.ts:105-110` (`getInstitutions` returns hardcoded `DEMO_INSTITUTIONS` in production on DB error or empty rows)
  - `src/lib/supabase/db/dashboard.ts:698-714` (`getWorkerDashboardData` returns hardcoded Rameshwar Sharma profile on error/missing auth even in production)
  - `src/lib/supabase/db/contractors.ts:104` (fabricates fake in-memory contractor org on `PGRST205`)
  - Vercel project `maya-0a99/kaamsetu`: `ENABLE_IN_MEMORY_RATE_LIMIT_MOCK` exists in Production; Preview shares `DATABASE_URL` and `ED25519_ISSUER_PRIVATE_KEY_PEM` with Production.
- **Expected Behavior:** Never return synthetic demo data in production; strictly isolate Preview/Demo DB and cryptographic signing keys from Production.
- **Target Remediation Phase:** **Phase 02 (Environment & Data Isolation)**

### SEC-12 — Vulnerable Dependencies (`npm audit`: 1 Critical, 2 High, 7 Moderate)
- **Severity:** **P1 (High)** — Supply Chain & DoS (`cross-spawn`, `zod`, `postcss`, `next`, `minimatch`)
- **Location:** `package.json`, `package-lock.json` (detailed in `DEPENDENCY_AUDIT.md`).
- **Target Remediation Phase:** **Phase 02 / Hardening Phase**

### SEC-13 — Systemic Raw Internal Error Message Leakage (51 API Routes)
- **Severity:** **P2 (Medium)** — Information Disclosure
- **Location:** 51 API routes flagged in `API_INVENTORY.md` (e.g., `src/app/api/worker/portfolio/upload/route.ts:136`, `src/app/api/billing/gst-ledger/route.ts:51`, `src/app/api/governance/disputes/route.ts:44`, `src/app/api/governance/worker-outcomes/route.ts:36`, `src/app/api/ecosystem/ondc/route.ts:53`, `src/app/api/translate/feedback/route.ts:22`).
- **Expected Behavior:** Log redacted details server-side with a correlation ID and return sanitized client-safe error codes/messages via centralized `handleApiError`.
- **Target Remediation Phase:** **Phase 02 / API Hardening**

### SEC-14 — Unauthenticated Account Enumeration & Non-Atomic OTP Table Fallback
- **Severity:** **P2 (Medium)** — Enumeration & Race Condition
- **Location:** `src/lib/auth/otp-service.ts:624-670` (returns explicit `404 ACCOUNT_NOT_FOUND` vs `409 ACCOUNT_ALREADY_EXISTS` before OTP) and `src/lib/auth/otp-service.ts:963-968` (non-atomic attempt counter read-then-write + `===` comparison on fallback path).
- **Target Remediation Phase:** **Phase 03 (OTP & Auth Hardening)**

### SEC-15 — Portfolio Upload Buffer Bounds Check, Hardcoded Fallback ID & Demo Ownership Bypass
- **Severity:** **P2 (Medium)** — Input Validation & Demo Parity
- **Location:** `src/app/api/worker/portfolio/upload/route.ts:11, 31-35, 99, 101`
- **Root Cause:** Checks `buffer.length < 8` before indexing `buffer[8..11]` for WEBP; falls back to hardcoded `"w-pro-01"`; skips ownership query when `user.isDemo` is true.
- **Target Remediation Phase:** **Phase 04 (Worker Profile & Media)**

### SEC-16 — Booking State-Machine Bypass & Missing Self-Booking Guard
- **Severity:** **P2 (Medium)** — Business Logic Integrity
- **Location:** `src/app/api/bookings/route.ts:27-109` & `src/app/api/bookings/[id]/status/route.ts:135-156`
- **Root Cause:** `POST /api/bookings` permits a worker to book themselves and has no upper bound on `estimated_cost`; `PATCH /api/bookings/[id]/status` permits transitioning directly from `requested` -> `completed` without requiring `confirmed`/`in_progress`.
- **Target Remediation Phase:** **Phase 04 (Marketplace & Bookings)**

### SEC-17 — CSP `'unsafe-inline'`, Restrictive `camera=()` & Public Un-Rate-Limited Utility POSTs
- **Severity:** **P2 (Medium)**
- **Location:** `next.config.ts:11, 41, 51`, `src/app/api/translate/feedback/route.ts`, `src/app/api/voice/tts/route.ts`
- **Root Cause:** Production CSP allows `script-src 'self' 'unsafe-inline'`; `Permissions-Policy` sets `camera=()` (blocking in-app QR scanning / photo capture); `X-XSS-Protection` is legacy/deprecated; `/api/translate/feedback` and `/api/voice/tts` accept unauthenticated POSTs with no rate limiting or Zod validation.
- **Target Remediation Phase:** **Phase 02 / Phase 05**

### SEC-18 — 2 Reference Tables Missing RLS & `/api/health` Metadata Exposure
- **Severity:** **P3 (Low)**
- **Location:** `service_coverage_areas`, `supported_languages` (`DATABASE_INVENTORY.md`), `src/app/api/health/route.ts:42-44` (exposes Supabase project ref subdomain publicly).
- **Target Remediation Phase:** **Phase 02**
