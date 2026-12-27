# KAAMSETU 2.0 — PHASE 09 COMPLETION REPORT
## Unified Registration & Voice-First Onboarding

- **Phase:** Phase 09 — Unified Registration & Voice-First Onboarding
- **Branch:** `upgrade/09-registration-onboarding`
- **Base Commit (Approved Phase 08):** `3aaf8aa748ef4fb9722ae9d3c984c1f556bfce85`
- **Status:** Complete & Independently Verified (Ready for Review & Approval)

---

## 1. Executive Summary

Phase 09 unified registration and multi-persona onboarding across all five public KAAMSETU personas (`worker`, `vendor`, `contractor`, `customer`, `institution`), repaired six confirmed runtime and architecture defects uncovered during the audit and real-browser verification, introduced secure per-user persistent onboarding drafts, enforced mandatory onboarding completion server-side on all five role dashboards, and verified every persona end to end from first visit through registration, onboarding, refresh recovery, bypass enforcement, and authenticated dashboard hydration in real headless Chrome.

---

## 2. Confirmed Defects Remediated

| ID | Severity | Defect | Resolution |
|---|---|---|---|
| `DEF-09-01` | **P0** | Voice/text onboarding Step 2 -> Step 3 failed at runtime: `AudioRecorder` passed a React `MouseEvent` into `OnboardingWizard.handleAnalyze`, which attempted to POST `FormData` to `/api/ai/extract-skill` instead of calling canonical `/api/worker/onboarding/extract`. `/onboarding/voice` also defaulted to the 12-step form instead of voice attestation. | Rewired `OnboardingWizard.handleAnalyze()` directly to `POST /api/worker/onboarding/extract` with `{ transcript, language, inputMode }`, fixed `AudioRecorder` button callback, initialized `/onboarding/voice` with `initialWorkflowStyle="voice_attestation"`, and made `servicesOffered[].indicativeRate` nullable-safe for live Gemini output. |
| `DEF-09-02` | **P0** | `OnboardingService.saveProfile()` generated a new random `registryId` and `slug` before checking `existingProfile`, creating duplicate credentials in Supabase and duplicate worker profiles in `localDemoStore` on repeat or concurrent double submissions, while hardcoding `http://localhost:3000`. | Added per-user in-flight concurrency guard (`inFlightOnboardingSaves`), preserved existing `id`, `registry_id`, and `slug` on repeat/update submissions across Supabase and `localDemoStore`, switched URL generation to `getCanonicalAppUrl()`, and marked `onboarding_completed_at` + cleared saved drafts atomically. |
| `DEF-09-03` | **P1** | Four personas (`vendor`, `contractor`, `customer`, `institution`) lacked role-specific onboarding flows. Newly registered institutions hit a dead-end `"Institution Profile Pending"` screen, `/vendor/dashboard` always passed `initialVendor={null}`, and `InstitutionDashboardView` threw `TypeError` when `cohorts` was empty (`cohorts[0]` undefined). | Built `RoleOnboardingFlow` (`vendor`, `contractor`, `customer`, `institution`), `RoleOnboardingService`, and `POST /api/onboarding/complete`; hydrated `/vendor/dashboard` via `VendorService.getProfileForUser(user.id)`; updated contractor/institution data loaders for local/demo persistence; added empty-cohort state in `InstitutionDashboardView`. |
| `DEF-09-04` | **P1** | Freshly registered accounts could bypass mandatory onboarding by navigating directly to `/dashboard`, `/vendor/dashboard`, `/contractor/dashboard`, `/customer/bookings`, or `/institution/dashboard`. | Tracked authoritative `onboardingCompleted` on accounts/profiles/sessions (`GET /api/auth/me` & `getAuthenticatedSession()`), returned `onboardingRequired: true` on registration, and enforced server-side `if (user.role !== "admin" && user.onboardingCompleted === false) redirect("/onboarding")` across all five role dashboard pages. |
| `DEF-09-05` | **P1** | No server-backed persistent onboarding drafts existed; partial non-sensitive registration progress was lost on accidental refresh; Guided 12-Step omitted PIN validation, privacy visibility toggles, and consent confirmation; recoverable save errors lacked retry controls. | Added `supabase/migrations/20261227000003_phase09_onboarding_drafts_and_completion.sql` (`user_onboarding_drafts` with owner-only RLS + `profiles.onboarding_completed_at`), `GET/PUT/DELETE /api/onboarding/draft`, `src/lib/auth/registration-draft.ts` (non-sensitive `sessionStorage` draft, strictly excluding passwords/OTPs/proofs), Step 5 PIN + Step 12 privacy/consent controls, and one-click retry banners. |
| `DEF-09-06` | **P2** | Registration and onboarding views retained light-only `text-forest` / `bg-red-50` / `bg-amber-50` classes causing low dark-mode contrast on Steps 1–3; the onboarding auth modal did not distinguish sandbox phone verification from carrier SMS; `csrf.ts` rejected same-origin `http://127.0.0.1` loopback requests under local `next start` smoke testing. | Harmonized `/signup`, `RoleOnboardingFlow`, `OnboardingWizard`, `Guided12StepWizard`, `LanguageSelector`, `AudioRecorder`, and `ExtractionEditor` with Phase 07 Light/Dark semantic tokens; updated modal verified badge to `"✓ Phone number verified — Sandbox mode"` in sandbox mode; updated `csrf.ts` to allow exact same-origin loopback hosts only when `Host` itself is `localhost`/`127.0.0.1` (keeping HTTPS-only production enforcement strict). |

---

## 3. Files Added & Updated

### New Files
- `supabase/migrations/20261227000003_phase09_onboarding_drafts_and_completion.sql`
- `src/schemas/role-onboarding.schema.ts`
- `src/server/services/role-onboarding.service.ts`
- `src/app/api/onboarding/draft/route.ts`
- `src/app/api/onboarding/complete/route.ts`
- `src/lib/auth/registration-draft.ts`
- `src/components/onboarding/role-onboarding-flow.tsx`
- `test/phase-09-registration-onboarding.test.ts`
- `docs/renaissance/09/PHASE_PLAN.md`
- `docs/renaissance/09/PHASE_REPORT.md`

### Modified Files
- `src/lib/demo/local-demo-store.ts` (idempotent per-user worker upsert, onboarding drafts, vendor/contractor/institution/customer onboarding stores, `onboarding_completed` flag)
- `src/types/auth.ts` & `src/lib/auth/server.ts` (authoritative `onboardingCompleted`, `onboardingCompletedAt`, `isPhoneVerified`, role entity hydration)
- `src/app/api/auth/register/route.ts` (`onboardingCompleted: false`, additive `onboardingRequired: true` & `onboardingUrl: "/onboarding"`, removed placeholder contractor scaffold)
- `src/server/services/onboarding.service.ts` (concurrency guard, idempotent identity preservation, canonical URL, atomic onboarding completion + draft cleanup)
- `src/schemas/onboarding.schema.ts` & `src/lib/gemini/onboarding-extractor.ts` (nullable-safe `indicativeRate`, unref'd timeout & unhandled rejection guard, offline test fallback)
- `src/server/database/repositories/vendor.repository.ts`, `src/lib/supabase/db/contractors.ts`, `src/lib/supabase/db/institutions.ts` (resilient isolated demo hydration)
- `src/app/dashboard/page.tsx`, `src/app/vendor/dashboard/page.tsx`, `src/app/contractor/dashboard/page.tsx`, `src/app/customer/bookings/page.tsx`, `src/app/institution/dashboard/page.tsx`, `src/components/dashboard/institution-dashboard-view.tsx` (mandatory server-side onboarding enforcement, vendor hydration, empty-cohort state)
- `src/app/auth/register/page.tsx`, `src/app/onboarding/voice/page.tsx`, `src/components/onboarding/onboarding-wizard.tsx`, `src/components/onboarding/guided-12-step-wizard.tsx`, `src/components/onboarding/extraction-editor.tsx`, `src/components/onboarding/audio-recorder.tsx`, `src/components/onboarding/language-selector.tsx`, `src/components/onboarding/sovereign-success-card.tsx`
- `src/lib/security/csrf.ts` & `src/lib/auth/use-phone-verification.ts`
- `package.json` (wired `test/phase-09-registration-onboarding.test.ts` into `test:core`)

---

## 4. Verification Evidence

### 4.1 Automated Engineering Gates
- **`npm run typecheck`:** PASS (`0` TypeScript errors)
- **`npm run check:boundaries`:** PASS (`513` files scanned, `75` client modules, `0` cycles, `0` violations)
- **`npm run lint`:** PASS (`0` ESLint warnings or errors)
- **`npm run test:core`:** PASS (**211 / 211 tests passing across 94 suites**, including:
  - `test/phase-09-registration-onboarding.test.ts`: **13 / 13 PASS**
  - `test/phase-03-database-integrity.test.ts`: **PASS** (empty-DB & upgrade-DB PostgreSQL migrations + RLS security audit including `20261227000003_phase09_onboarding_drafts_and_completion.sql`)
  - `test/phase-04-authentication-security.test.ts`, `test/phase-05-authorization-isolation.test.ts`, `test/phase-06-application-security.test.ts`, `test/phase-07-design-system.test.ts`, `test/phase-08-public-website.test.ts`, `test/phase-53-phone-verified-registration.test.ts`, `test/phase-54-1-onboarding-modal-registration.test.ts`, `test/project-rebirth-recovery.test.ts`, `test/ux-landing-header-regression.test.ts`: all **PASS**)
- **`npm run check:migrations:live`:** PASS
- **`npm run build`:** PASS (clean production build, 144 static/dynamic routes compiled cleanly)

### 4.2 Real Headless Chrome E2E Verification (`next start` in isolated `KAAMSETU_DEPLOYMENT_ENV=demo`)
- **Visual & Responsive Matrix (14/14 PASS):** `/signup`, `/onboarding`, `/onboarding/voice`, and `/onboarding?openAuth=true` verified in Light & Dark modes at `360px` and `1440px` (`0` horizontal overflow, `0` console errors, `0` CSP errors, `0` failed requests).
- **All 5 Persona Journeys (5/5 PASS):**

| Persona | Registration & Email | Mandatory Bypass Blocked | Mid-Onboarding Refresh / Draft | Onboarding Completion | Dashboard Hydrated |
|---|---|---|---|---|---|
| **Worker** | OTP `123456` + Email + Interrupted `/signup` refresh restored | `/dashboard` -> `/onboarding` | Voice/Text Step 2 transcript restored across reload | Fixed `/api/worker/onboarding/extract` -> PIN `781001` -> Sovereign Skill Card | `/dashboard` shows `Pranab Gogoi`; Logout & re-login verified |
| **Vendor** | OTP `123456` + Blank optional email | `/vendor/dashboard` -> `/onboarding` | Step 2 restored across reload from server draft | 3-step Vendor flow (shop, category, PIN `781028`, consent) | `/vendor/dashboard` shows `Kalita Hardware & Solar Repairs` |
| **Contractor** | OTP `123456` + Blank optional email | `/contractor/dashboard` -> `/onboarding` | Persistent draft active | 3-step Contractor flow (firm, trades, PIN `781001`, consent) | `/contractor/dashboard` shows `Barman Civil & Solar Builders` |
| **Customer** | OTP `123456` + Email | `/customer/bookings` -> `/onboarding` | Persistent draft active | 3-step Customer flow (preferences, PIN `793003` Shillong, consent) | `/customer/bookings` loads cleanly for `Ananya` |
| **Institution** | OTP `123456` + Blank optional email | `/institution/dashboard` -> `/onboarding` | Persistent draft active | 3-step Institution flow (ITI name, accreditation code, trades, PIN `781006`, consent) | `/institution/dashboard` shows `Government Vocational ITI Dispur` with clean empty-cohort state |

---

## 5. External Blockers (Unchanged from Earlier Phases)
- Remote hosted Supabase project (`anwppwjlismjyovbyfmb.supabase.co`) remains unreachable (`NXDOMAIN`); Phase 09 SQL migration was verified against live disposable local PostgreSQL (`check:migrations:live` & Phase 03 suite) and is ready to apply once hosted Supabase is restored.
- Live carrier SMS OTP (`Twilio` + Indian DLT template registration) requires owner production credentials; sandbox OTP remains strictly isolated to local development and `KAAMSETU_DEPLOYMENT_ENV=demo` and is explicitly labeled `"Phone verified — Sandbox mode"` in the UI.

---

## 6. Readiness & Next Step
Phase 09 is verified complete, committed on `upgrade/09-registration-onboarding`, and ready for user review and approval before starting Phase 10.
