# KAAMSETU 2.0 — Phase 01: Complete Independent Engineering Baseline Audit & P0–P3 Defect Register

**Audit Date:** 2026-12-27  
**Branch:** `upgrade/01-independent-baseline-audit`  
**Base Commit:** `b75690a530343c06ceb4b9a46105ce80ec028f48` (`origin/main`)  
**Live Production Probed:** `https://www.kaamsetu.cv` (`dpl_7ULNtUuUCmbnqcwrG2f1jZiLL7XJ`, commit `b75690a`, `bom1`, Node `v22.24.0`)

---

## 1. Git, Branch & Deployment Topology

| Property | Verified Value |
|---|---|
| Repository | `Mayyank04/kaamsetu` |
| Approved Base (`origin/main`) | `b75690a530343c06ceb4b9a46105ce80ec028f48` (PR #46 merged `336e753`) |
| Active Audit Branch | `upgrade/01-independent-baseline-audit` (branched cleanly from `origin/main`) |
| Production Deployment Commit | `b75690a530343c06ceb4b9a46105ce80ec028f48` (**MATCHES `origin/main`**) |
| Other Existing Local Branches (Untouched) | `phase-54-find-professionals-and-verified-identity` (`336e753`), `repair/kaamsetu-project-renaissance` (`0047f69`) |
| Uncommitted Source Changes at Start | None (clean working tree) |

---

## 2. Historical Report & Documentation Reconciliation (Claims vs. Verified Reality)

Per the Permanent Engineering Governance Protocol, prior reports were treated strictly as historical claims and verified independently against commit `b75690a`:

| Historical Document | Claim Made | Independent Verified Reality on `b75690a` | Reconciliation Verdict |
|---|---|---|---|
| `reports/KAAMSETU_POST_RELEASE_VERIFICATION.md` (Nov 30) | Declared `"READY FOR PRODUCTION"` with all 20 toolkit checks passed | Live Supabase host is NXDOMAIN (`503`), Twilio SMS is unconfigured (`503`), 5 P0 security flaws exist (login role override, ONDC signature bypass, 2 cross-tenant IDORs, unrevocable sessions), `1024px` header overflows on every page, and `/how-it-works` & `/explore` have critical `axe-core` WCAG failures | **REFUTED (Premature verdict)** |
| `reports/KAAMSETU_PROJECT_REBIRTH_LAUNCH_REPORT.md` (Dec 24) | Identified 3 external blockers: Supabase NXDOMAIN, Live SMS unconfigured, Vercel Prod commit behind `main` | Vercel Prod commit mismatch is now **RESOLVED** (`b75690a` live); Supabase NXDOMAIN and Live SMS remain **BLOCKED**; additionally Preview shares `DATABASE_URL` and `ED25519_ISSUER_PRIVATE_KEY_PEM` with Production | **PARTIALLY RECONCILED** |
| `README.md` | Claims `"Tailwind CSS 4.0"`, `"Zero-SMS Friction / without SMS OTP deadlocks"`, `"116 routes"`, `gemini-2.5-flash` | Actual `package.json` uses **`tailwindcss: ^3.4.17`**; Phase 53/54 restored mandatory phone OTP; build has **127 route entries** (25 pages + 119 API route files); `env.ts` defaults to non-existent **`gemini-3.8-flash`** | **STALE / CONTRADICTORY** |
| `ARCHITECTURE.md` | Claims `"99 API endpoints"`, `"31 migrations"`, `"Phase 37"` | Actual repository has **119 API routes**, **48 SQL migrations**, **120 DB tables**, **26 RPCs**, and **75 test files** | **STALE** |
| `public/llms.txt` | Lists `https://kaamsetu-neon.vercel.app/...` and category slugs like `electrical-solar`, `plumbing-sanitation` | Canonical custom domain is `https://www.kaamsetu.cv`; actual `MARKETPLACE_CATEGORIES` slugs are `electrical`, `plumbing`, etc. | **STALE / INCONSISTENT** |

---

## 3. Baseline Engineering Health Snapshot

| Dimension | Verdict | Exact Observed Metric | Detailed Report |
|---|---|---|---|
| Clean Install (`npm ci`) | **VERIFIED** | 518 packages in 5s; lockfile consistent | [DEPENDENCY_AUDIT.md](./DEPENDENCY_AUDIT.md) |
| TypeScript (`npx tsc --noEmit`) | **VERIFIED** | 0 errors (`npm run typecheck` script missing) | [DEPENDENCY_AUDIT.md](./DEPENDENCY_AUDIT.md) |
| ESLint (`npm run lint`) | **VERIFIED** | 0 warnings, 0 errors (EOL ESLint 8) | [DEPENDENCY_AUDIT.md](./DEPENDENCY_AUDIT.md) |
| Production Build (`npm run build`) | **VERIFIED** | 7.1s; 127 build entries (17 static, 110 dynamic) | [DEPENDENCY_AUDIT.md](./DEPENDENCY_AUDIT.md) |
| `npm audit` | **FAILED** | 10 CVEs: **1 Critical**, **2 High**, **7 Moderate** | [DEPENDENCY_AUDIT.md](./DEPENDENCY_AUDIT.md) |
| `npm run check:deploy` | **FAILED** | `VERDICT: NOT READY` (`Supabase:Connectivity: fetch failed`) | [PRODUCTION_BLOCKERS.md](./PRODUCTION_BLOCKERS.md) |
| All 75 Automated Tests (Isolated) | **FAILED (38/75)** | **38 PASS**, **36 FAIL**, **1 BLOCKED** (2 source-string-only, 27 hybrid) | [TEST_BASELINE.md](./TEST_BASELINE.md) |
| API & Security Posture (119 APIs) | **FAILED** | **5 P0**, **8 P1**, **7 P2**, **4 P3** findings; 71 mutating APIs lack Zod; 51 leak raw errors; 0 CSRF origin checks | [API_INVENTORY.md](./API_INVENTORY.md), [SECURITY_FINDINGS.md](./SECURITY_FINDINGS.md) |
| Database & RLS (48 Migrations, 120 Tables) | **BLOCKED (Live)** | 118/120 tables have RLS in SQL; live DB NXDOMAIN; broken column names in `/api/worker/opportunities`; live SQL ignores 4 marketplace filters | [DATABASE_INVENTORY.md](./DATABASE_INVENTORY.md) |
| Real Browser & Responsive (Dev + Prod, 5 VPs) | **FAILED** | 0 errors in Dev; Prod has **+33px `1024px` header overflow on every route**, BFLA reproduced live, 2 console errors on `/explore`, 4 routes missing `<h1>`, fabricated dashboard KPI deltas | [UX_AUDIT.md](./UX_AUDIT.md) |
| Lighthouse (`13.9.1`) & `axe-core` | **PARTIAL** | Perf 100 / BP 100 on localhost; A11y 95–99 (`color-contrast`, `heading-order`, 12 critical unlabeled inputs/selects across `/how-it-works` & `/explore`); `/find-professionals` SEO 92 (`canonical`) | [UX_AUDIT.md](./UX_AUDIT.md) |

---

## 4. Complete Consolidated P0–P3 Defect Register

Every confirmed defect discovered during Phase 01 is tracked below with exact file/line citation, severity, reproduction, expected behavior, and recommended remediation phase.

### P0 — Critical Blockers (Security, Data Integrity & Production Outage)

| ID | Finding | File / Line | Reproduction | Expected Behavior | Target Phase |
|---|---|---|---|---|---|
| **DEF-P0-01** | **Client-supplied `role` privilege escalation on login** | `src/app/api/auth/login/route.ts:77,290,297,377,394`; `src/schemas/auth.schema.ts:154-160` | Register as `worker`; `POST /api/auth/login` with `{ identifier, password, role: "institution" }` -> returns HTTP `200`, `role: "institution"`, signed cookie with `role: "institution"` (**Live-reproduced in Chrome**) | Ignore client-supplied `role`; derive session role exclusively from `public.profiles.role` | **Phase 02 / Phase 03** |
| **DEF-P0-02** | **ONDC/Beckn webhook cryptographic signature bypass** | `src/app/api/ecosystem/ondc/route.ts:21`; `src/lib/ecosystem/ondc/ondc-adapter.ts:116-130` | `POST /api/ecosystem/ondc` with any 64-char hex signature & current timestamp -> writes `signature_verified: true` via admin client | Require verified Beckn registry Ed25519 key; fail closed (`401`/`503`) when key absent | **Phase 02** |
| **DEF-P0-03** | **Cross-institution IDOR on credential issuance & revocation** | `src/app/api/institution/credentials/route.ts:48-95` | Authenticated Institution A sends `POST` with Institution B's `institutionId` or `PATCH` with Institution B's `credentialId` | Bind `institutionId` strictly to `user.institutionId` and verify credential ownership before suspend/revoke | **Phase 02** |
| **DEF-P0-04** | **Cross-contractor IDOR on staffing offers (`GET` & `POST`)** | `src/app/api/staffing/cross-region/route.ts:29-78` | Authenticated Contractor A (or Customer on `GET`) queries or creates offers using Contractor B's `organizationId` | Enforce `requireOwnedContractorOrg(organizationId)` on both `GET` and `POST` | **Phase 02** |
| **DEF-P0-05** | **Unrevocable 14-day stateless sessions & fail-open OTP proof replay guard** | `src/app/api/auth/logout/route.ts:1-55`; `src/lib/auth/otp-service.ts:388-395` | Copy `kaamsetu_session` cookie -> call `/api/auth/logout` -> replay copied cookie; or trigger DB error on `consumed_verification_proofs` insert | Track revocable server-side sessions (`jti` / token version) and invalidate on logout; fail closed (`503`) in prod if proof table write errors | **Phase 03** |
| **DEF-P0-06** | **Live production Supabase host unreachable (`NXDOMAIN`)** | Vercel Production env (`NEXT_PUBLIC_SUPABASE_URL = anwppwjlismjyovbyfmb.supabase.co`) | `GET https://www.kaamsetu.cv/api/auth/health` -> `503 DATABASE_CONNECTION_ERROR`; `dig` returns empty | Restore/provision active Supabase project (`ap-south-1`), run all 48 migrations, update Vercel Production env | **Phase 02 (External Blocker)** |
| **DEF-P0-07** | **Live SMS OTP provider unconfigured in production** | Vercel Production env; `src/lib/auth/otp-service.ts:535-565` | Request OTP on `https://www.kaamsetu.cv` -> `503 SMS_GATEWAY_UNAVAILABLE` | Configure Twilio + India TRAI DLT (or equivalent DLT-compliant SMS provider) in Vercel Production | **Phase 03 (External Blocker)** |
| **DEF-P0-08** | **Forbidden dev bypass var in Vercel Prod & shared Preview/Prod DB/Ed25519 keys** | Vercel env `maya-0a99/kaamsetu` (`ENABLE_IN_MEMORY_RATE_LIMIT_MOCK`, `DATABASE_URL`, `ED25519_ISSUER_PRIVATE_KEY_PEM`) | `npx vercel env ls` shows `ENABLE_IN_MEMORY_RATE_LIMIT_MOCK` in Production and shared DB/signing keys across Preview & Production | Remove `ENABLE_IN_MEMORY_RATE_LIMIT_MOCK` from Prod; provision separate Demo DB & separate non-prod signing keys for Preview | **Phase 02 (External + Config)** |

### P1 — High Severity (Broken Core Flows, Authorization & Compliance)

| ID | Finding | File / Line | Reproduction | Expected Behavior | Target Phase |
|---|---|---|---|---|---|
| **DEF-P1-01** | **BFLA on `/institution/dashboard`, `/vendor/dashboard` & `/dashboard`** | `src/app/institution/dashboard/page.tsx:17-34`; `src/app/vendor/dashboard/page.tsx:13-22`; `src/app/dashboard/page.tsx:10-19`; `src/middleware.ts:34-40` | Log in as `worker` -> open `/institution/dashboard` (renders ASDM data) & `/vendor/dashboard` (renders vendor hub) (**Live-reproduced in Chrome**) | Enforce server-side `requireInstitution()`, `requireVendor()`, `requireWorker()` and role checks in middleware | **Phase 03** |
| **DEF-P1-02** | **Null `user.institutionId` bypasses signatory tenant check** | `src/app/api/institution/signatories/route.ts:21,61` | Institution user with null `institutionId` mutates another institution's signatories | Require `Boolean(user.institutionId)` for all non-admin institution requests (`403` otherwise) | **Phase 02** |
| **DEF-P1-03** | **Unauthenticated & un-rate-limited paid Gemini API endpoints** | `src/app/api/ai/extract-skill/route.ts:6-20`; `src/app/api/worker/onboarding/extract/route.ts:6-22` | Send repeated unauthenticated `POST` requests -> triggers Gemini API quota | Enforce persistent rate limiting, payload size caps, and session/nonce controls | **Phase 02** |
| **DEF-P1-04** | **Missing CSRF Origin/Referer validation on 100 mutating APIs** | `src/middleware.ts:64-75` & `src/app/api/**` | Cross-origin form/fetch POST to cookie-authenticated API | Centralize `Origin`/`Host` CSRF validation across mutating `/api/*` routes | **Phase 02** |
| **DEF-P1-05** | **71 mutating API routes lack shared Zod schema validation** | Listed in `API_INVENTORY.md` | Send malformed types/extra properties to unvalidated endpoints | Validate every mutating route with bounded Zod schemas in `src/schemas/` | **Phase 02 / Phase 04** |
| **DEF-P1-06** | **Live Supabase worker directory ignores 4 marketplace filters** | `src/lib/supabase/db/profiles.ts:272-383` | Query `/api/workers?category=electrical&phoneVerificationStatus=sms_verified` against live Supabase -> SQL ignores `categorySlug`, `subcategory`, `phoneVerificationStatus`, `skill` | Apply all 4 filters in PostgreSQL query matching demo behavior | **Phase 04** |
| **DEF-P1-07** | **Broken schema column references in `/api/worker/opportunities` & missing `/find-work` UI** | `src/app/api/worker/opportunities/route.ts:44-48` | Queries `wp.operating_city`, `wp.experience_years`, `occupations.title_en` (actual columns: `city`, `years_experience`, `name`) | Fix column names to match schema and implement unified worker opportunities UI | **Phase 04** |
| **DEF-P1-08** | **Production demo data leaks in DB helpers** | `src/lib/supabase/db/institutions.ts:105-110`; `src/lib/supabase/db/dashboard.ts:698-714`; `src/lib/supabase/db/contractors.ts:104` | Trigger DB error or empty table in production -> returns hardcoded ASDM / Rameshwar Sharma / fake contractor org | Gate all demo fixtures strictly behind `isDemoPersistenceAllowed()`; return honest empty/error states in prod | **Phase 02** |
| **DEF-P1-09** | **Broken link `/auth/forgot-password` (HTTP 404)** | `src/components/onboarding/onboarding-wizard.tsx:1203` | Open onboarding modal -> Sign In tab -> click `"Forgot password?"` -> HTTP `404` | Implement phone-OTP password reset flow at `/auth/forgot-password` | **Phase 03** |
| **DEF-P1-10** | **`+33px/+34px` horizontal overflow at `1024px` slicing `"Sign In"` on every page** | `src/components/layout/institutional-header.tsx` | Open any route at `1024×768` (`prod_home_1024.png`) -> `"Sign In"` cut to `"Si"` | Move desktop nav breakpoint to `xl:` or compact `lg:` spacing for `0px` overflow at `1024px` | **Phase 05** |
| **DEF-P1-11** | **Fabricated KPI trend deltas displayed to new workers with `0` activity** | `src/components/dashboard/analytics-overview.tsx` | Sign up new worker -> open `/dashboard` (`prod_dashboard_authed_1440.png`) -> shows `+28% vs last week`, `Verified by 4 Contractors`, `3 Pending Response` alongside `0` counts | Replace hardcoded strings with computed metrics or honest zero-state labels | **Phase 04 / Phase 05** |
| **DEF-P1-12** | **Critical WCAG 2.1 AA form labeling violations on `/how-it-works` (6) and `/explore` (6)** | `src/app/how-it-works/page.tsx`; `src/app/explore/page.tsx` | Run `axe-core` -> `label` (6 nodes) & `select-name` (6 nodes), impact `critical` | Add explicit `<label htmlFor>` / `aria-label` to every form control | **Phase 05** |
| **DEF-P1-13** | **10 `npm audit` vulnerabilities (1 Critical `cross-spawn`, 2 High `zod`/`postcss`, 7 Moderate)** | `package.json`, `package-lock.json` | `npm audit --json` | Patch non-breaking advisories immediately; enforce request body caps before Zod; plan ESLint 9 & Next/Zod upgrades | **Phase 02 / Hardening** |
| **DEF-P1-14** | **CI executes zero tests, zero security scans & ignores `upgrade/*` branches** | `.github/workflows/ci.yml:1-35` | Inspect `.github/workflows/ci.yml` | Add `typecheck`, isolated test runner, `npm audit`, and `upgrade/*` trigger to CI | **Phase 02** |
| **DEF-P1-15** | **`bookings.platform_commission_amount` reconciliation omits `CHECK (= 0.00)` & `consumed_verification_proofs` lacks TTL cleanup** | `supabase/migrations/20261224000001_project_rebirth_otp_proofs_and_schema_reconcile.sql` | Inspect migration SQL | Add idempotent `CHECK (platform_commission_amount = 0.00)` constraint and expired proof cleanup routine | **Phase 02** |
| **DEF-P1-16** | **Empty-string optional env var crashes production startup (`validateEnv`)** | `src/lib/env.ts:7-15,127` | Set `NEXT_PUBLIC_SUPABASE_URL=""` with `NODE_ENV=production` -> `next start` throws `Invalid environment configuration` | Preprocess empty env strings `""` to `undefined` in `envSchema` | **Phase 02** |
| **DEF-P1-17** | **Serverless demo mode uses ephemeral process memory & `/tmp`** | `src/lib/auth/otp-service.ts:127-130`; `src/lib/demo/local-demo-store.ts` | Multi-container Vercel Preview loses OTP challenge / demo account between requests | Back Vercel Preview/Demo with dedicated isolated Demo Supabase project | **Phase 02** |
| **DEF-P1-18** | **Canonical domain split (`www.kaamsetu.cv` vs `kaamsetu-neon.vercel.app`) & `GEMINI_MODEL` mismatch (`gemini-3.8-flash`)** | `src/lib/env.ts:27,93`, `capacitor.config.ts:7,17`, `desktop/main.cjs:4`, `public/llms.txt`, `sitemap.ts`, `robots.ts` | Inspect configs & `/api/health` | Unify canonical domain `https://www.kaamsetu.cv` and valid Gemini model default (`gemini-2.0-flash` / `gemini-2.5-flash`) | **Phase 02 / Phase 06** |

### P2 — Medium Severity (Usability, Hygiene, Consistency & Tooling)

| ID | Finding | File / Area | Target Phase |
|---|---|---|---|
| **DEF-P2-01** | 51 API routes leak raw `err.message` / `error.message` to clients | `API_INVENTORY.md` | Phase 02 |
| **DEF-P2-02** | Unauthenticated OTP account enumeration (`404`/`409`) & non-atomic table-fallback attempt increment | `src/lib/auth/otp-service.ts:624-670, 963-968` | Phase 03 |
| **DEF-P2-03** | Portfolio upload WEBP `buffer.length < 8` bounds check, hardcoded `"w-pro-01"`, demo ownership skip | `src/app/api/worker/portfolio/upload/route.ts:11,99,101` | Phase 04 |
| **DEF-P2-04** | Booking API missing self-booking guard, max cost bound, and strict state transition validation (`requested -> completed`) | `src/app/api/bookings/route.ts`, `src/app/api/bookings/[id]/status/route.ts:135-156` | Phase 04 |
| **DEF-P2-05** | 36 of 75 automated tests fail in isolated run (18 live-PG deps, 14 superseded historical assertions, 3 live-server/key deps); 24 npm scripts hardcode `--env-file=.env.local`; missing `npm test` & `typecheck` | `package.json`, `test/*` | Phase 02 / Test Modernization |
| **DEF-P2-06** | Global `axe-core` `label-content-name-mismatch` on header language button (19/19 pages); `color-contrast` on `/` & `/how-it-works`; `heading-order` failures; 4 routes missing `<h1>` | `institutional-header.tsx`, `page.tsx`, `how-it-works`, `translate`, `onboarding`, `verify` | Phase 05 |
| **DEF-P2-07** | Lighthouse SEO `92` on `/find-professionals` (invalid `rel=canonical`); soft-404 HTTP 200 on `/profile/[invalid-slug]`; `llms.txt` category slug mismatch | `find-professionals/layout.tsx`, `profile/[slug]/page.tsx`, `public/llms.txt` | Phase 06 |
| **DEF-P2-08** | 2 console CSP/RSC fetch errors on `/explore` & `/explore-professions` from middleware redirect host mismatch | `src/app/explore/page.tsx`, `src/middleware.ts` | Phase 04 / Phase 05 |
| **DEF-P2-09** | Duplicate routes & diverging components (`/signup` vs `/auth/register` vs modal; `/find-professionals` vs `/explore` vs `/explore-professions`; `/profile/[slug]` vs `/worker/[slug]`; `/bookings` vs `/customer/bookings`); 7 dead prefixes in `middleware.ts`; missing `/admin` UI | `ROUTE_INVENTORY.md` | Phase 03–05 |
| **DEF-P2-10** | Visual & mobile polish: `/dashboard` 8-tab horizontal scrollbar at `1440px`, truncated category titles (`Home Repair &...`) at `1440px`, clipped `+91` select on `390px`, serif fallback vs Plus Jakarta Sans inconsistency, heavy client JS (`251 kB` on `/onboarding`) | `UX_AUDIT.md` | Phase 05 |
| **DEF-P2-11** | Production CSP uses `script-src 'unsafe-inline'`, restrictive `camera=()`, un-rate-limited `/api/translate/feedback` & `/api/voice/tts`, `/api/auth/health` omits `otp_challenges`/`consumed_verification_proofs`/Twilio checks | `next.config.ts`, `auth/health/route.ts`, `translate/feedback`, `voice/tts` | Phase 02 / Phase 05 |
| **DEF-P2-12** | Migration timestamp naming mismatch (`20261117_master_infrastructure_repair.sql`, `20261118_direct_registration_no_otp.sql`) + EOL `eslint@8.57.1` + Node `22.x` vs local `26.15.0` | `supabase/migrations/`, `package.json` | Phase 02 / Hardening |

### P3 — Low Severity (Hygiene & Minor Polish)

| ID | Finding | File / Area | Target Phase |
|---|---|---|---|
| **DEF-P3-01** | 2 public reference tables lack explicit RLS (`service_coverage_areas`, `supported_languages`) | `DATABASE_INVENTORY.md` | Phase 02 |
| **DEF-P3-02** | `/api/health` publicly exposes Supabase project ref subdomain; `robots.ts` disallows non-existent `/register` while omitting `/signup` & `/offline` | `src/app/api/health/route.ts:43`, `src/app/robots.ts:40` | Phase 02 / Phase 06 |
| **DEF-P3-03** | Misplaced `@types/qrcode` in `dependencies`; missing `desktop/package-lock.json`; `manifest.json` & `desktop/main.cjs` point to `/explore`; `768px` top bar truncation; unused `next-themes` switcher; `===` OTP hash comparison in table fallback | `package.json`, `desktop/`, `public/manifest.json`, `institutional-header.tsx`, `otp-service.ts:967` | Phase 05 / Cleanup |
| **DEF-P3-04** | Historical documentation sprawl (`README.md`, `ARCHITECTURE.md`, 30+ legacy root `PHASE_*.md` reports contradicting current codebase) | Repository root | Documentation Cleanup Phase |
