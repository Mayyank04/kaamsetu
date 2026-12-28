# KAAMSETU 2.0 — PHASE 20: PERFORMANCE OPTIMIZATION, ROUTE BUDGETS & VITALS REPORT

- **Branch:** `upgrade/20-performance-platform`
- **Base Commit:** `2486ba6fc78afdc19b9826125567c4c0f11dc0fc` (Phase 19)
- **Verification Date:** 2026-12-28
- **Measurement Discipline:** Laboratory (synthetic Chrome CDP) metrics are strictly separated from Field (real-user p75) Core Web Vitals.

---

## 1. Summary of Performance Optimizations Implemented

| Area | Baseline Defect | Phase 20 Fix | Measurable Impact |
|---|---|---|---|
| **Unused Dependencies** | 7 unused runtime packages in `package.json` (`framer-motion`, `@radix-ui/react-tooltip`, and 5 redundant `@fontsource/*` packages whose `.woff2` files are already self-hosted in `src/fonts/`). | Removed via `npm uninstall` (10 total packages removed from `package-lock.json` including transitive deps). | Eliminates dead dependency attack surface, install bloat, and bundler graph overhead. |
| **Font Preload Contention** | `src/app/layout.tsx` preloaded all 5 `localFont()` families (21 `.woff2` files, ~700 KB) on every page, competing with critical CSS/JS on Slow 3G. | Kept `preload: true` strictly on Latin `Plus Jakarta Sans` (5 weights); set `preload: false` on Devanagari, Bengali/Assamese, Tamil, and Telugu while preserving self-hosted `display: "swap"` on-demand loading. | Preloaded `<link rel="preload" as="font">` links reduced from **21 -> 5** across every route (~640 KB removed from critical Slow-3G preload queue). |
| **Client JS Code Splitting** | Zero `next/dynamic` boundaries in `src/`. `InstitutionalHeader` eagerly bundled `TranslationDialog` on every route; `PublicProfileContainer`, `WorkerDashboardContainer`, `/explore`, and `qrcode` loaded eagerly. | Added `next/dynamic(..., { ssr: false })` + conditional mount for `TranslationDialog`, `BookingRequestDialog`, `QRDialog`, `ProfileEditorModal`, and `IntelligentVoiceAssistant`; switched `qrcode` to on-demand `import("qrcode")`; converted `/offline` from Client to Server Component. | Client module count reduced (`81 -> 80`); `/privacy`, `/terms`, `/about`, and `/offline` First Load JS reduced to **`103.8 kB`** gzip (`+3.5 kB` above shared root). |
| **Database N+1 & Query Indexes** | `getInstitutionCohorts` ran a per-cohort N+1 loop against `cohort_participants`; `/api/auth/health` queried 16 tables/columns/RPCs sequentially; missing covering composite indexes on hot queues. | Batched `cohort_participants` via single `.in("cohort_id", cohortIds)` query; parallelized `/api/auth/health` probes with `Promise.all`; applied Migration 60 (`20261227000012_phase20_performance_hot_path_indexes.sql`) with 6 idempotent composite/covering indexes. | `O(N+1) -> O(2)` queries in `getInstitutionCohorts`; `16 -> 1` parallel batch in `/api/auth/health`; all 6 indexes verified active in live PostgreSQL `T20`. |
| **Offline Shell Hydration Bug** | Live Chrome offline test uncovered that precaching Next.js App Router `"use client"` `/offline` caused an infinite `<Suspense>` loading skeleton when navigating offline to unvisited routes. | Converted `src/app/offline/page.tsx` to a pure Server Component and added a zero-JS, CSP-compliant `public/offline.html` precached by `public/sw.js`. | `/offline` route JS dropped `116.5 kB -> 103.8 kB`; offline navigation renders `"You appear to be offline"` instantly with zero JS or network dependencies. |

---

## 2. Automated Per-Route Performance Budgets (`npm run check:budgets`)

Enforced by `scripts/check-performance-budgets.mjs` against real compiled `.next/app-build-manifest.json` and `.next/build-manifest.json` gzipped (`zlib` level 9) First Load JS artifacts.

- **Shared Root JS (`rootMainFiles`, gzip):** `100.3 kB` / budget `<= 125 kB` (**PASS**)

| Route | Measured First Load JS (gzip) | Budget Ceiling | Status |
|---|---:|---:|---|
| `/` | `209.6 kB` | `<= 230 kB` | **PASS** |
| `/privacy` | `103.8 kB` | `<= 135 kB` | **PASS** |
| `/terms` | `103.8 kB` | `<= 135 kB` | **PASS** |
| `/about` | `103.8 kB` | `<= 135 kB` | **PASS** |
| `/offline` | `103.8 kB` | `<= 135 kB` | **PASS** |
| `/verify` | `117.9 kB` | `<= 145 kB` | **PASS** |
| `/login` | `119.6 kB` | `<= 145 kB` | **PASS** |
| `/account/security` | `122.0 kB` | `<= 145 kB` | **PASS** |
| `/signup` | `124.7 kB` | `<= 150 kB` | **PASS** |
| `/translate` | `124.8 kB` | `<= 155 kB` | **PASS** |
| `/contractor/billing` | `125.6 kB` | `<= 150 kB` | **PASS** |
| `/account/privacy` | `126.0 kB` | `<= 145 kB` | **PASS** |
| `/admin/dashboard` | `126.1 kB` | `<= 155 kB` | **PASS** |
| `/vendor/[slug]` | `134.1 kB` | `<= 155 kB` | **PASS** |
| `/institution/dashboard` | `140.7 kB` | `<= 165 kB` | **PASS** |
| `/how-it-works` | `141.7 kB` | `<= 165 kB` | **PASS** |
| `/contractor/dashboard` | `145.1 kB` | `<= 170 kB` | **PASS** |
| `/profile/[slug]` | `186.9 kB` | `<= 215 kB` | **PASS** |
| `/find-professionals` | `193.1 kB` | `<= 215 kB` | **PASS** |
| `/vendor/dashboard` | `200.8 kB` | `<= 225 kB` | **PASS** |
| `/explore` | `212.2 kB` | `<= 245 kB` | **PASS** |
| `/dashboard` | `226.5 kB` | `<= 245 kB` | **PASS** |
| `/onboarding` | `260.6 kB` | `<= 275 kB` | **PASS** |

Result: **23 / 23 route budgets PASS.**

---

## 3. Laboratory (Synthetic) Core Web Vitals Measurements

> **IMPORTANT:** All measurements below are **LABORATORY (synthetic)** measurements executed locally against `npx next start` (`NODE_ENV=production`) in Headless Google Chrome `159.0.8154.113` via Chrome DevTools Protocol with HTTP cache disabled and Service Worker bypassed (`Network.setBypassServiceWorker: true`) for cold-cache honesty. They are **not** real-user field (CrUX/RUM) p75 measurements.

### 3.1 Desktop Unthrottled (`1440×900`, 1x CPU, Cold Cache)

| Route | TTFB | FCP | Lab LCP | Lab CLS | Lab INP (Trusted Click) | Preloaded Fonts | Transfer (Cold) | Overflow | Console / 5xx |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `/` | `56 ms` | `180 ms` | `180 ms` | `0.0000` | `32 ms` | `5` | `678.7 KiB` | `0 px` | `0 / 0` |
| `/find-professionals` | `12 ms` | `60 ms` | `60 ms` | `0.0000` | `0 ms` | `5` | `555.3 KiB` | `0 px` | `0 / 0` |
| `/how-it-works` | `11 ms` | `40 ms` | `40 ms` | `0.0000` | `0 ms` | `5` | `546.2 KiB` | `0 px` | `0 / 0`* |
| `/login` | `8 ms` | `56 ms` | `56 ms` | `0.0000` | `0 ms` | `5` | `480.9 KiB` | `0 px` | `0 / 0` |
| `/translate` | `16 ms` | `72 ms` | `176 ms` | `0.0005` | `16 ms` | `5` | `800.8 KiB` | `0 px` | `0 / 0`* |

*\*On `/how-it-works` (interactive demo button) and `/translate` (provider capability probe), `503` responses from `/api/ai/extract-skill` and `/api/translate` are expected honest fail-closed responses when `GEMINI_API_KEY` is unconfigured in local `.env.local`.*

### 3.2 Low-End Android Emulation — Fast 3G (`360×800`, 4x CPU Throttle, `1.6 Mbps / 150ms RTT`, Cold Cache)

| Route | TTFB | FCP | Lab LCP | Lab CLS | Lab INP (Trusted Tap) | Preloaded Fonts | Transfer (Cold) | Overflow | Console / 5xx |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `/` | `150 ms` | `848 ms` | **`848 ms`** | **`0.0000`** | **`72 ms`** | `5` | `673.1 KiB` | `0 px` | `0 / 0` |
| `/find-professionals` | `150 ms` | `792 ms` | **`792 ms`** | **`0.0000`** | **`0 ms`** | `5` | `500.3 KiB` | `0 px` | `0 / 0` |
| `/login` | `150 ms` | `776 ms` | **`776 ms`** | **`0.0000`** | **`0 ms`** | `5` | `425.9 KiB` | `0 px` | `0 / 0` |

### 3.3 Extreme Constrained Network — Slow 3G (`360×800`, 4x CPU Throttle, `400 Kbps / 400ms RTT`, Cold Cache)

| Route | TTFB | FCP | Lab LCP | Lab CLS | Preloaded Fonts | Transfer (Cold) | Overflow | Console / 5xx |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| `/` | `400 ms` | `3912 ms` | `3912 ms` | `0.0000` | `5` | `621.0 KiB` | `0 px` | `0 / 0` |
| `/login` | `400 ms` | `2600 ms` | `2600 ms` | `0.0000` | `5` | `424.5 KiB` | `0 px` | `0 / 0` |

**Honest Slow 3G Cold-Cache Observation:** At `400 Kbps` (`50 KB/s`) with a completely cold browser cache, downloading the ~425–621 KiB React/Next.js framework + page bundle physically takes > 2.5s (`2.60s` on `/login`, `3.91s` on `/`), whereas once the release-aware Service Worker activates, repeat static asset transfers drop to `< 10 KiB` (`Lab LCP ~104 ms`). Further reducing first-visit Slow 3G LCP on `/` below `2.5s` would require migrating additional homepage sections from client components to pure Server Components in a future iteration.

---

## 4. Field (Real-User p75) Core Web Vitals Status

- **Target Field p75 SLOs (when sufficient production field data exists):**
  - `LCP <= 2.5s` (75th percentile)
  - `INP <= 200ms` (75th percentile)
  - `CLS <= 0.1` (75th percentile)
- **Current Field Measurement Status:** **INSUFFICIENT FIELD DATA (NOT YET COLLECTED).**
  - KAAMSETU is operating under `CLASS_B_CONTROLLED_ROLLOUT` without 28-day CrUX origin qualification.
  - Real-user telemetry instrumentation (`src/components/monitoring/web-vitals-reporter.tsx` -> `/api/telemetry/web-vitals`) is active and strips PII/query parameters before emitting `LCP`, `INP`, `CLS`, `FCP`, and `TTFB` beacons.
  - **Field p75 compliance MUST NOT be claimed** until production traffic in Guwahati and Shillong generates a statistically valid 28-day RUM/CrUX dataset.

---

## 5. Database Index Verification (Migration 60 — Live PostgreSQL)

Migration `supabase/migrations/20261227000012_phase20_performance_hot_path_indexes.sql` verified via `npm run check:migrations:live` (`60/60` empty-DB and legacy upgrade suites, `T20 PASS`):
1. `idx_cohort_participants_cohort_metrics` on `public.cohort_participants (cohort_id, consent_for_institution, training_completed, credential_issued)`
2. `idx_institutional_assessments_inst_status_created` on `public.institutional_assessments (institution_id, status, created_at DESC)`
3. `idx_vendor_enquiries_vendor_status_created` on `public.vendor_enquiries (vendor_id, status, created_at DESC)`
4. `idx_user_notifications_user_created_desc` on `public.user_notifications (user_id, created_at DESC)`
5. `idx_subscription_orders_org_status_created` on `public.subscription_orders (organization_id, status, created_at DESC)`
6. `idx_worker_profiles_pub_city_cat_score` partial index on `public.worker_profiles (city, category_slug, kaamscore DESC) WHERE is_published = TRUE`
