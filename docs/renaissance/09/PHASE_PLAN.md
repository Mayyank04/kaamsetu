# KAAMSETU 2.0 — PHASE 09 IMPLEMENTATION & ACCEPTANCE PLAN
## Unified Registration & Voice-First Onboarding

- **Branch:** `upgrade/09-registration-onboarding`
- **Base Commit (Approved Phase 08):** `3aaf8aa748ef4fb9722ae9d3c984c1f556bfce85`
- **Status:** In Progress
- **Scope:** Unify registration and onboarding across all 5 public personas (`worker`, `vendor`, `contractor`, `customer`, `institution`), repair voice/text onboarding extraction and duplicate-profile creation, implement secure persistent drafts, enforce mandatory onboarding completion server-side, and verify every persona end to end in automated tests and real headless Chrome.

---

## 1. Confirmed Baseline Defects Found in Audit

| ID | Severity | Location | Confirmed Defect |
|---|---|---|---|
| `DEF-09-01` | **P0** | `src/components/onboarding/onboarding-wizard.tsx`, `audio-recorder.tsx`, `src/app/onboarding/voice/page.tsx` | Voice/text onboarding Step 2 -> Step 3 is broken at runtime: `AudioRecorder` invokes `onClick={onAnalyze}` passing a React `MouseEvent` into `handleAnalyze(audioBlob, textInput)` which posts `FormData` to `/api/ai/extract-skill` (which only accepts JSON `{ transcript, language }`), instead of calling the canonical `POST /api/worker/onboarding/extract` endpoint with `{ transcript, language, inputMode }`. `/onboarding/voice` also defaults to `guided_12_step` instead of `voice_attestation`. |
| `DEF-09-02` | **P0** | `src/server/services/onboarding.service.ts`, `src/lib/demo/local-demo-store.ts` | `OnboardingService.saveProfile()` generates a new random `registryId` and `slug` before checking `existingProfile`, creating duplicate `credential_registry` rows in Supabase and duplicate worker profiles in `localDemoStore` on repeat/double submissions. No per-user concurrency lock exists, and `http://localhost:3000` is hardcoded instead of `getCanonicalAppUrl()`. |
| `DEF-09-03` | **P1** | `src/app/auth/register/page.tsx`, `src/components/onboarding/onboarding-wizard.tsx`, `src/app/vendor/dashboard/page.tsx`, `src/app/institution/dashboard/page.tsx`, `src/lib/supabase/db/contractors.ts` | Four of five personas (`vendor`, `contractor`, `customer`, `institution`) have no role-specific onboarding steps. Newly registered `institution` users hit a dead-end `"Institution Profile Pending"` screen; `/vendor/dashboard` passes `initialVendor={null}`; newly registered `contractor` users receive static demo data or redirect failure when Supabase is unreachable in demo mode. |
| `DEF-09-04` | **P1** | `src/lib/auth/server.ts`, dashboard server routes | No `onboardingCompleted` state is tracked or enforced server-side. Freshly registered accounts can bypass mandatory onboarding by navigating directly to `/dashboard`, `/vendor/dashboard`, `/contractor/dashboard`, `/customer/bookings`, or `/institution/dashboard`. |
| `DEF-09-05` | **P1** | `src/app/auth/register/page.tsx`, `src/components/onboarding/` | No server-backed persistent onboarding drafts (`GET/PUT/DELETE /api/onboarding/draft`). Partial non-sensitive registration progress is lost on accidental refresh; Guided 12-Step `"Save Draft"` only displays a local notice and lacks PIN validation and explicit privacy/visibility consent controls; recoverable save failures do not offer one-click retry preserving user input. |
| `DEF-09-06` | **P2** | `src/app/auth/register/page.tsx`, `src/components/onboarding/*.tsx` | Registration and onboarding views still use hardcoded light-only palette classes (`text-forest`, `bg-red-50`, `bg-emerald-50`, `bg-amber-50`) instead of Phase 07 Light/Dark semantic tokens. The onboarding auth modal displays `"✓ Phone number verified"` without distinguishing sandbox mode from carrier SMS verification. |

---

## 2. Target Architecture & Implementation Scope

### 2.1 Backend & Persistence Layer
1. **Migration (`supabase/migrations/20261227000003_phase09_onboarding_drafts_and_completion.sql`):**
   - Idempotent addition of `onboarding_completed_at TIMESTAMPTZ` and `privacy_preferences JSONB` on `public.profiles`.
   - New `public.user_onboarding_drafts` table keyed by `user_id` with strict owner-only RLS (`auth.uid() = user_id`).
2. **Schemas (`src/schemas/role-onboarding.schema.ts`):**
   - `onboardingDraftUpsertSchema`: bounded draft payload rejecting sensitive credential keys (`password`, `otp`, `verificationProof`).
   - `roleOnboardingCompleteSchema`: discriminated union validating `vendor`, `contractor`, `customer`, and `institution` onboarding inputs (business/firm/institution names, trades/skills, Indian 6-digit PIN + city/state/district, experience/crew size, optional GSTIN format, privacy visibility, and explicit consent).
3. **Secure Persistent Draft API (`src/app/api/onboarding/draft/route.ts`):**
   - `GET`, `PUT`, `DELETE` — strictly authenticated (`requireAuthenticatedUser()`), scoped to `user.id` (zero cross-user IDOR), backed by `user_onboarding_drafts` in Supabase or `localDemoStore` in isolated local/demo mode.
4. **Transactional Multi-Persona Onboarding Completion (`src/server/services/role-onboarding.service.ts` & `src/app/api/onboarding/complete/route.ts`):**
   - Per-user in-flight concurrency guard preventing duplicate creation under double submission.
   - Strict role matching (`payload.role === user.role`, HTTP 403 otherwise).
   - Geographic validation via `GeographicAuthorizationService` (preserving Guwahati & Shillong Class B dispatch boundaries while allowing non-dispatch nationwide skill identity).
   - Atomic persistence of role profile + `onboarding_completed_at` + privacy/consent preferences + draft cleanup.
5. **Hardened Worker Onboarding (`src/server/services/onboarding.service.ts`):**
   - Per-user concurrency lock; preserves existing `id`, `registry_id`, and `slug` on update/retry (zero duplicate profiles or duplicate credentials); uses `getCanonicalAppUrl()`; marks `onboarding_completed = true` and clears drafts atomically.
6. **Authoritative Session & Dashboard Data Resolution:**
   - Expose `onboardingCompleted: boolean` and `isPhoneVerified: boolean` on `AuthenticatedUser`, `UserProfile`, and `GET /api/auth/me`.
   - Preserve `POST /api/auth/register` `redirectUrl` contract for existing Phase 04/49 regression tests while returning additive `onboardingRequired: true` and `onboardingUrl: "/onboarding"`.
   - Enforce mandatory onboarding server-side on `/dashboard`, `/vendor/dashboard`, `/contractor/dashboard`, `/customer/bookings`, and `/institution/dashboard` (`if (user.role !== "admin" && user.onboardingCompleted === false) redirect("/onboarding")`).
   - Hydrate newly onboarded `worker`, `vendor`, `contractor`, `customer`, and `institution` profiles accurately in both Supabase and isolated local/demo modes.

### 2.2 Unified Registration & Multi-Persona Onboarding UI
1. **Shared Registration Draft & Validation Helpers (`src/lib/auth/registration-draft.ts`):**
   - Persists only non-sensitive fields (`role`, `fullName`, `countryCode`, `phone`, `email`) in `sessionStorage` with automatic TTL; never stores passwords, OTP codes, or verification proofs.
2. **Refined `/signup` & `/auth/register` (`src/app/auth/register/page.tsx`):**
   - Preserves mandatory E.164 phone OTP verification, optional email, password/confirm, 5-role selector, and consent checkbox.
   - Adds inline validation on blur/change/submit, interrupted-registration draft restoration banner, truthful `Phone verified` vs `Phone verified — Sandbox mode` badges, Light/Dark semantic tokens, `>= 44px` touch targets, and redirects new accounts straight into `/onboarding`.
3. **Unified Multi-Persona `/onboarding` & `/onboarding/voice`:**
   - Authenticated `vendor`, `contractor`, `customer`, and `institution` users see `RoleOnboardingFlow` (`src/components/onboarding/role-onboarding-flow.tsx`) tailored to their role, with server-backed persistent draft sync, PIN lookup, inline validation, consent & privacy toggles, recoverable network-failure retry, and redirect to their dashboard upon completion.
   - `worker` and unauthenticated visitors see the unified worker onboarding workspace with:
     - **Guided 12-Step Form** (now including 6-digit PIN lookup, privacy visibility + consent control, server draft sync, and clear inline validation).
     - **Voice Attestation** (39 Indian languages, Web Speech API with graceful manual text fallback, fixed `POST /api/worker/onboarding/extract` integration, review/edit screen with PIN + consent/visibility control).
     - **Unified `"Save Your Skill Profile"` Modal** preserving every existing ID/label invariant (`phase-54-1`), truthful sandbox vs SMS verification label, and Light/Dark token parity.

---

## 3. Acceptance Criteria & Verification Matrix

1. **Automated Test Suites (`npm run test:core` including new `test/phase-09-registration-onboarding.test.ts`):**
   - All 5 personas (`worker`, `vendor`, `contractor`, `customer`, `institution`) complete OTP -> registration (with & without email) -> draft save/load -> duplicate-submit idempotency -> onboarding completion -> `onboardingCompleted: true` -> logout -> login.
   - Mandatory onboarding bypass prevention verified (`onboardingCompleted: false` before completion; role mismatch rejected 403; invalid skills/PIN/experience rejected 400; unauthenticated draft access rejected 401).
   - Worker duplicate submission preserves exact `registryId` and `slug` with zero duplicate rows.
   - All existing Phase 01–08 & Phase 44–54 regression suites pass with zero regressions.
2. **Real Headless Chrome E2E Verification (`KAAMSETU_DEPLOYMENT_ENV=demo` on `next start`):**
   - Interrupted registration refresh recovery on `/signup`.
   - Complete first-visit -> registration -> onboarding -> authenticated dashboard journey for all 5 personas (`worker` voice/manual + guided, `vendor`, `contractor`, `customer`, `institution`).
   - Direct dashboard URL bypass blocked before onboarding completion and allowed after completion.
   - Refresh mid-onboarding, Back navigation, Duplicate submission guard, and Logout/Re-login verified.
   - Visual inspection across Light & Dark modes at `360px` and `1440px` with `0` console/CSP errors and `0` horizontal overflow.
3. **Engineering Gates:**
   - `npm run typecheck`, `npm run lint`, `npm run check:boundaries`, `npm run test:core`, `npm run check:migrations:live`, and clean `npm run build` all pass.
