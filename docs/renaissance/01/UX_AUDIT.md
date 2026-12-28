# KAAMSETU 2.0 — Phase 01: Real-Browser UX, Responsive, Accessibility & Lighthouse Baseline Audit

**Audit Date:** 2026-12-27  
**Branch:** `upgrade/01-independent-baseline-audit`  
**Base Commit:** `b75690a530343c06ceb4b9a46105ce80ec028f48`  
**Browser Engine:** Google Chrome `159.0.8154.113` (Headless CDP)  
**Accessibility Engine:** `axe-core` (WCAG 2.0/2.1 Level A & AA ruleset)  
**Performance/SEO Engine:** Official Lighthouse CLI `13.9.1`  
**Screenshots Captured:** 44 PNG captures across `320px`, `390px`, `768px`, `1024px`, and `1440px` (stored in conversation artifact directory `phase01_screenshots/`).

---

## 1. Local Development Mode (`next dev`) Baseline

Executed against `http://127.0.0.1:3098` at `1440×900`:

| Route | Rendered Path | Horizontal Overflow | Console Errors | Page Errors | Hydration Warnings | HTTP `>=400` | Verdict |
|---|---|---|---|---|---|---|---|
| `/` | `/` | None | 0 | 0 | 0 | 0 | **VERIFIED** |
| `/find-professionals` | `/find-professionals` | None | 0 | 0 | 0 | 0 | **VERIFIED** |
| `/onboarding` | `/onboarding` | None | 0 | 0 | 0 | 0 | **VERIFIED** |
| `/signup` | `/signup` | None | 0 | 0 | 0 | 0 | **VERIFIED** |
| `/login` | `/login` | None | 0 | 0 | 0 | 0 | **VERIFIED** |
| `/translate` | `/translate` | None | 0 | 0 | 0 | 0 | **VERIFIED** |

---

## 2. Production Mode (`next start`, Isolated Demo) — Complete Route & `axe-core` Matrix (`1440×900`)

Executed against `http://127.0.0.1:3099` (`NODE_ENV=production`, `KAAMSETU_DEPLOYMENT_ENV=demo`, `PHONE_OTP_MODE=sandbox`):

| Route | Final Path | `<h1>` Count | Console Errors | HTTP Errors | `axe-core` WCAG Violations | Key Finding |
|---|---|---|---|---|---|---|
| `/` | `/` | 1 | 0 | 0 | **2** | `color-contrast` (`.inline-block`), `label-content-name-mismatch` (header language trigger) |
| `/about` | `/about` | 1 | 0 | 0 | **1** | `label-content-name-mismatch` (header language trigger) |
| `/how-it-works` | `/how-it-works` | 1 | 0 | 0 | **3** | **CRITICAL:** 6 unlabeled form inputs (`textarea` etc.), `.text-sage` contrast, header label mismatch |
| `/find-professionals` | `/find-professionals` | 1 | 0 | 0 | **1** | Header label mismatch; category cards truncate (`Home Repair &...`, `Cleaning &...`) |
| `/explore` | `/explore` | 1 | **2** | 0 | **2** | **CRITICAL:** 6 `<select>` elements missing accessible names + 2 CSP/RSC prefetch console errors |
| `/explore-professions` | `/explore-professions` | 1 | **2** | 0 | **2** | Same 6 unlabeled `<select>` elements + 2 CSP/RSC prefetch console errors |
| `/translate` | `/translate` | **0** | 0 | 0 | **1** | Missing `<h1>` heading + header label mismatch |
| `/onboarding` | `/onboarding` | **0** | 0 | 0 | **1** | Missing `<h1>` heading + header label mismatch |
| `/onboarding/voice` | `/onboarding/voice` | **0** | 0 | 0 | **1** | Missing `<h1>` heading + header label mismatch |
| `/signup` | `/signup` | 1 | 0 | 0 | **1** | Header label mismatch; `+91` country selector text clips slightly on `390px` |
| `/auth/register` | `/auth/register` | 1 | 0 | 0 | **1** | Duplicate of `/signup`; header label mismatch |
| `/login` | `/login` | 1 | 0 | 0 | **1** | Header label mismatch |
| `/auth/login` | `/auth/login` | 1 | 0 | 0 | **1** | Duplicate of `/login`; header label mismatch |
| `/offline` | `/offline` | 1 | 0 | 0 | **1** | Header label mismatch |
| `/privacy` | `/privacy` | 1 | 0 | 0 | **1** | Header label mismatch |
| `/terms` | `/terms` | 1 | 0 | 0 | **1** | Header label mismatch |
| `/profile/rameshwar-sharma-jaipur` | `/profile/rameshwar-sharma-jaipur` | 1 | 0 | 0 | **1** | Header label mismatch |
| `/worker/rameshwar-sharma-jaipur` | `/worker/rameshwar-sharma-jaipur` | 1 | 0 | 0 | **1** | Duplicate of `/profile/[slug]`; header label mismatch |
| `/verify/IN-RJ-2026-4029-KS` | `/verify/IN-RJ-2026-4029-KS` | **0** | 0 | 0 | **2** | Missing `<h1>` heading + 2 `axe-core` violations |

### Auth-Guard & Broken-Route Probes (Unauthenticated)
- `/dashboard`, `/bookings`, `/customer/bookings`, `/contractor/dashboard`, `/institution/dashboard`, `/vendor/dashboard` -> All 6 redirect cleanly to `/login?redirect=...` when unauthenticated (**VERIFIED**).
- `/auth/forgot-password` (linked from `src/components/onboarding/onboarding-wizard.tsx:1203`) -> **HTTP 404 Not Found** (**FAILED — P1**).
- `/profile/nonexistent-worker-slug-999` -> Renders `"Profile Not Found | KAAMSETU"` with **HTTP 200 OK** (Soft-404 SEO defect — **P2**).

### Authenticated Live BFLA Reproduction (Logged in Strictly as `role = "worker"`)
- Navigating to `/contractor/dashboard` -> Redirected to `/login` (**VERIFIED**).
- Navigating to `/institution/dashboard` -> **FAILED (P1 BFLA):** Loaded full institutional dashboard (`h1: "Assam Skill Development Mission (ASDM)"`)!
- Navigating to `/vendor/dashboard` -> **FAILED (P1 BFLA):** Loaded full vendor hub (`h1: "Create Vendor Profile"`)!
- Navigating to `/dashboard` -> Loaded worker dashboard for freshly registered `"Audit Test Worker"`, revealing **fabricated KPI deltas** (`+28% vs last week`, `Verified by 4 Contractors`, `3 Pending Response`, `+18 pts this quarter`) displayed alongside `0` real counts!

---

## 3. Five-Viewport Responsive Matrix (`320`, `390`, `768`, `1024`, `1440px`)

Tested across 8 primary user routes (`/`, `/find-professionals`, `/onboarding`, `/signup`, `/login`, `/translate`, `/profile/rameshwar-sharma-jaipur`, `/verify/IN-RJ-2026-4029-KS`):

| Viewport | Horizontal Overflow Status | Visual Critique Findings (Verified on Captured PNGs) |
|---|---|---|
| **320×568** | **PASS (0px overflow)** across all 8 routes | Clean single-column mobile layout; bottom mobile nav docks properly; no clipped primary CTAs. |
| **390×844** | **PASS (0px overflow)** across all 8 routes | On `/signup`, country code `<select>` clips `India (+91` before closing parenthesis; `color-contrast` violation on `/` `.inline-block`. |
| **768×1024** | **PASS (0px overflow)** across all 8 routes | On `/onboarding` (`prod_onboarding_768.png`), top announcement bar truncates `"Permanent Zero Commission on Artis..."` mid-word. |
| **1024×768** | **FAILED (+33px to +34px overflow on ALL 8 routes!)** | **P1 DEFECT (`UX-01`):** Confirmed visually in `prod_home_1024.png` — desktop header enables at `lg:` (`1024px`), where nav links + `Partners` + `A` + `English` + Translate + `Create Profile` + `Sign In` exceed `1024px` by `33–34px`, slicing `"Sign In"` to `"Si"` at the right edge on every page! |
| **1440×900** | **PASS (0px overflow)** across all 19 public routes | On `/dashboard` (`prod_dashboard_authed_1440.png`), the 8-tab strip overflows horizontally with a visible scrollbar; on `/find-professionals` (`prod_find-professionals_1440.png`), 2 of 12 category titles truncate (`Home Repair &...`, `Cleaning &...`). |

---

## 4. Official Lighthouse CLI `13.9.1` Baselines (Production Build)

Executed against local `next start` (`http://127.0.0.1:3101`):

| Route | Form Factor | Performance | Accessibility | Best Practices | SEO | FCP | LCP | CLS | Failed Lighthouse Audits |
|---|---|---|---|---|---|---|---|---|---|
| `/` | Desktop | **100** | **95** | **100** | **100** | 247ms | 247ms | 0.000 | `color-contrast`, `heading-order`, `label-content-name-mismatch` |
| `/` | Mobile | **100** | **95** | **100** | **100** | 909ms | 909ms | 0.000 | `color-contrast`, `heading-order` |
| `/find-professionals` | Mobile | **100** | **99** | **100** | **92** | 906ms | 906ms | 0.000 | `heading-order`, **`canonical`** (invalid `rel=canonical`) |
| `/signup` | Mobile | **100** | **98** | **100** | **100** | 907ms | 907ms | 0.000 | `heading-order` |
| `/onboarding` | Mobile | **100** | **98** | **100** | **100** | 906ms | 906ms | 0.000 | `heading-order` |

> **Caveat:** Localhost Lighthouse measures unthrottled server TTFB against local `127.0.0.1`; real-user mobile LCP over 3G/4G in Assam/Meghalaya will be materially impacted by heavy First Load JS (`251 kB` on `/onboarding`, `246 kB` on `/explore`, `219 kB` on `/`).

---

## 5. UX, Accessibility & Visual Defect List

| ID | Severity | File / Area | Finding | Reproduction | Expected Behavior | Target Phase |
|---|---|---|---|---|---|---|
| UX-01 | **P1** | `src/components/layout/institutional-header.tsx` | **+33px/+34px horizontal overflow at `1024px`** across all pages; `"Sign In"` sliced to `"Si"` | Open `/` at `1024×768` (`prod_home_1024.png`) | Switch desktop header nav at `xl:` (`1280px`) or compact `lg:` spacing so all controls fit within `1024px` with `0px` overflow | Phase 05 (UI & Navigation) |
| UX-02 | **P1** | `src/components/dashboard/analytics-overview.tsx` | **Fabricated KPI trend badges** (`+28% vs last week`, `Verified by 4 Contractors`, `3 Pending Response`, `+18 pts`) shown to brand-new workers with `0` real activity | Sign up new worker -> open `/dashboard` (`prod_dashboard_authed_1440.png`) | Display real database-backed deltas or honest empty-state text (`"No views yet"`, `"Complete onboarding to receive inquiries"`) | Phase 04 / Phase 05 |
| UX-03 | **P1** | `src/app/how-it-works/page.tsx` & `src/app/explore/page.tsx` | **Critical WCAG 2.1 AA form labeling failures:** 6 unlabeled inputs on `/how-it-works` (`label`) + 6 unlabeled `<select>` filters on `/explore` (`select-name`) | Run `axe-core` on `/how-it-works` and `/explore` | Every `<input>`, `<textarea>`, and `<select>` must have an associated `<label>` or `aria-label` | Phase 05 (Accessibility) |
| UX-04 | **P2** | `src/components/layout/institutional-header.tsx` | Global `axe-core` `label-content-name-mismatch` on Language Switcher button across all 19 pages | Run `axe-core` on any route at `1440px` | Ensure accessible name includes visible label text (`"English"`) or omit conflicting `aria-label` | Phase 05 (Accessibility) |
| UX-05 | **P2** | `src/app/translate/page.tsx`, `onboarding`, `verify/[registryId]`, `src/app/page.tsx` | **Missing `<h1>`** on 4 routes (`/translate`, `/onboarding`, `/onboarding/voice`, `/verify/[registryId]`); **`heading-order`** violations on `/`, `/find-professionals`, `/signup`, `/onboarding`; contrast failures on `/` `.inline-block` and `/how-it-works` `.text-sage` | Run Lighthouse + `axe-core` | Exactly one visible `<h1>` per page, sequential heading levels (`h1 -> h2 -> h3`), WCAG AA >= 4.5:1 contrast | Phase 05 (Accessibility & SEO) |
| UX-06 | **P2** | `src/app/find-professionals/layout.tsx` & `src/app/profile/[slug]/page.tsx` | Invalid `rel=canonical` on `/find-professionals` (Lighthouse SEO 92) + soft-404 (HTTP 200 instead of 404) on `/profile/[invalid-slug]` | Run Lighthouse on `/find-professionals`; open `/profile/nonexistent-worker-slug-999` | Emit valid canonical URL and call Next.js `notFound()` (HTTP 404) for unknown worker slugs | Phase 06 (SEO) |
| UX-07 | **P2** | `src/app/explore/page.tsx` & `src/middleware.ts` | 2 console CSP/RSC fetch errors on `/explore` & `/explore-professions` when Next.js prefetches `/customer/bookings` and middleware redirects using mismatched host origin | Open `/explore` on `http://127.0.0.1:3099` and inspect console | Use relative redirect path or canonical host; disable prefetch on auth-gated customer links for guests | Phase 04 / Phase 05 |
| UX-08 | **P2** | `src/app/find-professionals/page.tsx`, `src/app/auth/register/page.tsx`, `src/components/dashboard/worker-dashboard-container.tsx` | Visual polish gaps: category titles truncate (`Home Repair &...`, `Cleaning &...`) at `1440px`; `India (+91` clips in country select on `390px`; `/dashboard` 8-tab bar scrolls horizontally at `1440px`; inconsistent unstyled serif fallback headings on `/find-professionals`, `/signup`, `/dashboard` vs Plus Jakarta Sans on `/` | Inspect `prod_find-professionals_1440.png`, `prod_signup_390.png`, `prod_dashboard_authed_1440.png` | Enforce single coherent typographic token system from `DESIGN.md`; allow 2-line wrapping on category tiles; wrap/compact dashboard tabs; widen mobile country select | Phase 05 (Design System Polish) |
| UX-09 | **P3** | `src/components/layout/institutional-header.tsx` | Top announcement strip truncates `"Permanent Zero Commission on Artis..."` at `768px`; dark/system theme toggle absent despite `next-themes` installed | Inspect `prod_onboarding_768.png` | Responsive text shortening at `md:` and deliberate light/dark/system theme control | Phase 05 (UI Polish) |
