# KAAMSETU 2.0 — Phase 01: Complete Route, Component, Module & Configuration Inventory

**Audit Date:** 2026-12-27  
**Branch:** `upgrade/01-independent-baseline-audit`  
**Base Commit:** `b75690a530343c06ceb4b9a46105ce80ec028f48`

---

## 1. Repository Architecture Counts (VERIFIED)

| Layer | Directory | File Count |
|---|---|---|
| App Router Pages | `src/app/**/page.tsx` | **25** |
| App Router Layouts | `src/app/**/layout.tsx` | **4** |
| API Route Handlers | `src/app/api/**/route.ts` | **119** |
| UI & Feature Components | `src/components/**` | **72** |
| Feature Domain Slices | `src/features/**` | **6** |
| Server Services & Repositories | `src/server/**` | **19** |
| Shared Lib Utilities & Services | `src/lib/**` | **184** |
| Shared Zod Validation Schemas | `src/schemas/**` | **6** |
| Referenced Environment Variables | `process.env.*` across `src/` | **54** |

---

## 2. All 25 App Router Pages

| # | Route | File | Mode | Build Type | Auth Requirement | Duplicate / Issue Audit |
|---|---|---|---|---|---|---|
| 1 | `/` | `src/app/page.tsx` (532L) | Client | Static ○ (219 kB) | Public | Main landing page; client component (532 lines); heavy JS bundle |
| 2 | `/about` | `src/app/about/page.tsx` (221L) | Server | Static ○ (106 kB) | Public | Server-rendered informational page |
| 3 | `/auth/login` | `src/app/auth/login/page.tsx` (2L) | Server | Static ○ (121 kB) | Guest (redirects if authed) | DUPLICATE entry point re-exporting /login |
| 4 | `/auth/register` | `src/app/auth/register/page.tsx` (840L) | Client | Static ○ (126 kB) | Guest (redirects if authed) | DUPLICATE entry point (840 lines) re-exported by /signup |
| 5 | `/bookings` | `src/app/bookings/page.tsx` (7L) | Server | Dynamic ƒ (182 kB) | Protected (middleware) | DUPLICATE route of /customer/bookings |
| 6 | `/contractor/dashboard` | `src/app/contractor/dashboard/page.tsx` (34L) | Server | Dynamic ƒ (125 kB) | Protected + requireContractor() | Properly calls requireContractor() server-side |
| 7 | `/customer/bookings` | `src/app/customer/bookings/page.tsx` (30L) | Server | Dynamic ƒ (182 kB) | Protected + session check | No role restriction (any authed role can view own bookings) |
| 8 | `/dashboard` | `src/app/dashboard/page.tsx` (20L) | Server | Dynamic ƒ (217 kB) | Protected (middleware only) | P1: Missing requireWorker() check; fallback returns Rameshwar demo profile on error |
| 9 | `/explore` | `src/app/explore/page.tsx` (738L) | Client | Static ○ (246 kB) | Public | DUPLICATE marketplace/directory (738 lines) alongside /find-professionals |
| 10 | `/explore-professions` | `src/app/explore-professions/page.tsx` (4L) | Server | Static ○ (246 kB) | Public | DUPLICATE alias re-exporting /explore |
| 11 | `/find-professionals` | `src/app/find-professionals/page.tsx` (939L) | Client | Static ○ (144 kB) | Public | Primary category marketplace (939 lines); live SQL misses 4 filters |
| 12 | `/how-it-works` | `src/app/how-it-works/page.tsx` (495L) | Client | Static ○ (134 kB) | Public | Client component (495 lines) with JSON-LD layout |
| 13 | `/institution/dashboard` | `src/app/institution/dashboard/page.tsx` (36L) | Server | Dynamic ƒ (107 kB) | Protected (middleware only) | P1 BFLA: ZERO role check (workers can view!); returns DEMO_INSTITUTIONS in prod; institutions[0] crash if empty |
| 14 | `/login` | `src/app/login/page.tsx` (186L) | Client | Static ○ (121 kB) | Guest (redirects if authed) | Primary login page (186 lines); shares flow with /auth/login |
| 15 | `/offline` | `src/app/offline/page.tsx` (61L) | Client | Static ○ (119 kB) | Public (PWA fallback) | Missing from robots.ts disallow list |
| 16 | `/onboarding` | `src/app/onboarding/page.tsx` (17L) | Server | Static ○ (251 kB) | Public (inline modal signup) | Contains BROKEN link /auth/forgot-password (line 1203); heaviest First Load JS (251 kB) |
| 17 | `/onboarding/voice` | `src/app/onboarding/voice/page.tsx` (17L) | Server | Static ○ (251 kB) | Public | DUPLICATE voice-mode wrapper around OnboardingWizard |
| 18 | `/privacy` | `src/app/privacy/page.tsx` (164L) | Server | Static ○ (106 kB) | Public | Server-rendered legal policy |
| 19 | `/profile/[slug]` | `src/app/profile/[slug]/page.tsx` (72L) | Server | Dynamic ƒ (200 kB) | Public | Primary public worker profile page |
| 20 | `/signup` | `src/app/signup/page.tsx` (2L) | Server | Static ○ (126 kB) | Guest (redirects if authed) | Re-exports /auth/register |
| 21 | `/terms` | `src/app/terms/page.tsx` (189L) | Server | Static ○ (106 kB) | Public | Server-rendered terms of service |
| 22 | `/translate` | `src/app/translate/page.tsx` (86L) | Server | Static ○ (125 kB) | Public | Universal 39-language translator workspace |
| 23 | `/vendor/dashboard` | `src/app/vendor/dashboard/page.tsx` (24L) | Server | Dynamic ƒ (217 kB) | Protected (session only) | P1 BFLA: Checks !user only, NOT requireVendor() — workers/customers can access! |
| 24 | `/verify/[registryId]` | `src/app/verify/[registryId]/page.tsx` (391L) | Server | Dynamic ƒ (123 kB) | Public | Public QR & digital skill credential verification page |
| 25 | `/worker/[slug]` | `src/app/worker/[slug]/page.tsx` (5L) | Server | Dynamic ƒ (200 kB) | Public | DUPLICATE alias of /profile/[slug] |

---

## 3. Layouts (4)

- `src/app/explore/layout.tsx` (35 lines)
- `src/app/find-professionals/layout.tsx` (58 lines)
- `src/app/how-it-works/layout.tsx` (84 lines)
- `src/app/layout.tsx` (171 lines)

---

## 4. Broken Links, Missing Routes & Stale Navigation References

| ID | Severity | Source File & Line | Broken / Stale Target | Observed Behavior | Target Phase |
|---|---|---|---|---|---|
| RT-01 | **P1** | `src/components/onboarding/onboarding-wizard.tsx:1203` | `/auth/forgot-password` | Returns HTTP **404 Not Found** — no password reset/recovery page exists in `src/app/` | Phase 03 (Auth & Recovery) |
| RT-02 | **P2** | `src/middleware.ts:6-20` | `/worker/dashboard`, `/worker/settings`, `/admin/dashboard`, `/admin`, `/identity/card`, `/identity/edit`, `/employer/manage` | 7 route prefixes declared in `PROTECTED_PREFIXES` have no matching pages in `src/app/` | Phase 03 / Architecture Cleanup |
| RT-03 | **P2** | `public/manifest.json:27` & `desktop/main.cjs:26` | `/explore` labeled "Find Professionals" (manifest short_name: "Find Work") | Points PWA shortcut & Electron menu to legacy `/explore` instead of `/find-professionals`; `/find-work` route does not exist on `main` | Phase 04 (Discovery Consolidation) |
| RT-04 | **P2** | `public/llms.txt:24-35` | Slugs `electrical-solar`, `plumbing-sanitation`, etc. | Slugs do not match actual `MARKETPLACE_CATEGORIES` slugs (`electrical`, `plumbing`, etc.) in `src/lib/constants/marketplace-categories.ts` | Phase 06 (SEO & AI Visibility) |
| RT-05 | **P3** | `src/app/robots.ts:40` | `disallow: "/register"` | Route `/register` does not exist; actual route `/signup` and `/offline` are omitted from `disallow` | Phase 06 (SEO) |

---

## 5. Duplicate Implementation Map (Consolidation Candidates)

1. **Authentication Entry Points (3 surfaces):**
   - `/signup` -> re-exports `/auth/register` (`src/app/auth/register/page.tsx`, 840 lines)
   - `/login` <-> `/auth/login` (`src/app/login/page.tsx`, 186 lines)
   - Inline registration & sign-in modal inside `src/components/onboarding/onboarding-wizard.tsx` (1,255 lines)
2. **Marketplace / Professional Discovery (3 routes):**
   - `/find-professionals` (`939 lines`, 12-category Phase 54 marketplace)
   - `/explore` (`738 lines`, legacy trade explorer)
   - `/explore-professions` (re-exports `/explore`)
3. **Worker Public Profiles (2 routes):**
   - `/profile/[slug]` and `/worker/[slug]`
4. **Customer Bookings (2 routes):**
   - `/customer/bookings` and `/bookings`
5. **Onboarding (2 routes + 2 modes inside 1 wizard):**
   - `/onboarding` and `/onboarding/voice` (both render `OnboardingWizard` containing both `Guided12StepWizard` and 4-step voice flow)
6. **Backend Service Layer Split (`src/server/` vs `src/lib/`):**
   - `src/server/services/` (10 service files) and `src/server/database/repositories/` (4 repos) coexist alongside parallel legacy DB helpers in `src/lib/supabase/db/` and domain services in `src/lib/` (184 files).

---

## 6. Complete Module Inventory

### 6.1 Components (`src/components/` — 72 files)
- `src/components/customer/booking-card.tsx`
- `src/components/customer/customer-bookings-container.tsx`
- `src/components/customer/customer-review-dialog.tsx`
- `src/components/dashboard/analytics-overview.tsx`
- `src/components/dashboard/availability-settings.tsx`
- `src/components/dashboard/contractor-dashboard-view.tsx`
- `src/components/dashboard/dashboard-header.tsx`
- `src/components/dashboard/identity-widget.tsx`
- `src/components/dashboard/institution-dashboard-view.tsx`
- `src/components/dashboard/job-requests.tsx`
- `src/components/dashboard/portfolio-manager.tsx`
- `src/components/dashboard/profile-editor-modal.tsx`
- `src/components/dashboard/reviews-view.tsx`
- `src/components/dashboard/skills-manager.tsx`
- `src/components/dashboard/work-history-view.tsx`
- `src/components/dashboard/worker-dashboard-container.tsx`
- `src/components/feedback/empty-state.tsx`
- `src/components/feedback/error-banner.tsx`
- `src/components/identity/credential-dialog.tsx`
- `src/components/identity/kaamscore-gauge.tsx`
- `src/components/identity/professional-card.tsx`
- `src/components/identity/sovereign-card.tsx`
- `src/components/identity/trust-badge.tsx`
- `src/components/layout/institutional-footer.tsx`
- `src/components/layout/institutional-header.tsx`
- `src/components/layout/mobile-bottom-nav.tsx`
- `src/components/location/hierarchical-location-selector.tsx`
- `src/components/monitoring/web-vitals-reporter.tsx`
- `src/components/onboarding/audio-recorder.tsx`
- `src/components/onboarding/extraction-editor.tsx`
- `src/components/onboarding/guided-12-step-wizard.tsx`
- `src/components/onboarding/language-selector.tsx`
- `src/components/onboarding/onboarding-wizard.tsx`
- `src/components/onboarding/sovereign-success-card.tsx`
- `src/components/profile/booking-request-dialog.tsx`
- `src/components/profile/profile-hero.tsx`
- `src/components/profile/profile-portfolio.tsx`
- `src/components/profile/profile-services.tsx`
- `src/components/profile/profile-skills.tsx`
- `src/components/profile/public-profile-container.tsx`
- `src/components/profile/qr-dialog.tsx`
- `src/components/pwa/platform-runtime-bridge.tsx`
- `src/components/pwa/pwa-register.tsx`
- `src/components/translation/audio-channel-bar.tsx`
- `src/components/translation/language-pair-selector.tsx`
- `src/components/translation/translate-button.tsx`
- `src/components/translation/translated-content.tsx`
- `src/components/translation/translation-dialog.tsx`
- `src/components/translation/universal-translator-workspace.tsx`
- `src/components/translation/voice-translation-widget.tsx`
- `src/components/ui/avatar.tsx`
- `src/components/ui/badge.tsx`
- `src/components/ui/button.tsx`
- `src/components/ui/card.tsx`
- `src/components/ui/dialog.tsx`
- `src/components/ui/domain-skeletons.tsx`
- `src/components/ui/dropdown-menu.tsx`
- `src/components/ui/input.tsx`
- `src/components/ui/label.tsx`
- `src/components/ui/progress.tsx`
- `src/components/ui/separator.tsx`
- `src/components/ui/skeleton.tsx`
- `src/components/ui/slider.tsx`
- `src/components/ui/sonner.tsx`
- `src/components/ui/switch.tsx`
- `src/components/ui/tabs.tsx`
- `src/components/ui/textarea.tsx`
- `src/components/ui/verified-phone-badge.tsx`
- `src/components/vendor/dynamic-vendor-form.tsx`
- `src/components/vendor/vendor-dashboard-view.tsx`
- `src/components/verify/print-button.tsx`
- `src/components/voice/intelligent-voice-assistant.tsx`

### 6.2 Feature Modules (`src/features/` — 6 files)
- `src/features/authentication/index.ts`
- `src/features/bookings/index.ts`
- `src/features/contractors/index.ts`
- `src/features/contractors/services/billing-calculator.ts`
- `src/features/onboarding/index.ts`
- `src/features/worker-identity/index.ts`

### 6.3 Server Modules (`src/server/` — 19 files)
- `src/server/auth/index.ts`
- `src/server/auth/session.ts`
- `src/server/configuration/environment.ts`
- `src/server/database/index.ts`
- `src/server/database/repositories/booking.repository.ts`
- `src/server/database/repositories/contractor.repository.ts`
- `src/server/database/repositories/institution.repository.ts`
- `src/server/database/repositories/worker.repository.ts`
- `src/server/logging/logger.ts`
- `src/server/services/booking.service.ts`
- `src/server/services/contractor.service.ts`
- `src/server/services/credential.service.ts`
- `src/server/services/geographic-authorization.service.ts`
- `src/server/services/grievance.service.ts`
- `src/server/services/index.ts`
- `src/server/services/institution.service.ts`
- `src/server/services/onboarding.service.ts`
- `src/server/services/payout.service.ts`
- `src/server/services/worker-identity.service.ts`

### 6.4 Zod Schemas (`src/schemas/` — 6 files)
- `src/schemas/auth.schema.ts`
- `src/schemas/index.ts`
- `src/schemas/onboarding.schema.ts`
- `src/schemas/verification.schema.ts`
- `src/schemas/voice.schema.ts`
- `src/schemas/worker.schema.ts`

### 6.5 Referenced Environment Variables (54 unique `process.env.*` keys)
- `ACTIVE_SIGNING_KEY_VERSION`
- `ALLOW_INSECURE_SANDBOX_IN_PRODUCTION`
- `AUTH_SECRET`
- `AUTH_VERIFICATION_MODE`
- `AZURE_SPEECH_KEY`
- `AZURE_SPEECH_REGION`
- `AZURE_TRANSLATOR_KEY`
- `AZURE_TRANSLATOR_REGION`
- `BHASHINI_API_KEY`
- `BHASHINI_USER_ID`
- `CREDENTIAL_SIGNING_KEY`
- `DIGILOCKER_AUTH_URL`
- `DIGILOCKER_CLIENT_ID`
- `DIGILOCKER_CLIENT_SECRET`
- `DIGILOCKER_REDIRECT_URI`
- `DIGILOCKER_TOKEN_URL`
- `ENABLE_DEMO_AUTH`
- `ENABLE_DIGILOCKER_LIVE`
- `ENABLE_IN_MEMORY_RATE_LIMIT_MOCK`
- `ENABLE_LIVE_PAYMENTS`
- `GEMINI_API_KEY`
- `GEMINI_MODEL`
- `GIT_COMMIT`
- `GOOGLE_CLOUD_TTS_API_KEY`
- `GOOGLE_TRANSLATE_API_KEY`
- `JWT_SECRET`
- `KAAMSETU_DEPLOYMENT_ENV`
- `NEXT_PHASE`
- `NEXT_PUBLIC_APP_URL`
- `NEXT_PUBLIC_ENABLE_DEMO_AUTH`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `NEXT_PUBLIC_SUPABASE_URL`
- `NODE_ENV`
- `PAYMENT_GATEWAY_SECRET`
- `PHONE_OTP_MODE`
- `RATE_LIMIT_HMAC_SECRET`
- `RATE_LIMIT_HMAC_SECRET_PREVIOUS`
- `RAZORPAY_KEY_SECRET`
- `REVOKED_SIGNING_KEY_VERSIONS`
- `SANDBOX_OTP_CODE`
- `SUPABASE_SERVICE_ROLE_KEY`
- `TWILIO_ACCOUNT_SID`
- `TWILIO_AUTH_TOKEN`
- `TWILIO_PHONE_NUMBER`
- `VERCEL`
- `VERCEL_DEPLOYMENT_ID`
- `VERCEL_ENV`
- `VERCEL_GIT_COMMIT_REF`
- `VERCEL_GIT_COMMIT_SHA`
- `VERCEL_GIT_REPO_OWNER`
- `VERCEL_GIT_REPO_SLUG`
- `VERCEL_PROJECT_PRODUCTION_URL`
- `VERCEL_REGION`
- `VERCEL_URL`
