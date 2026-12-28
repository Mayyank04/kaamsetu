# KAAMSETU 2.0 — Final Independent Performance Report

**Audit Phase:** Phase 24 — Independent Final Audit & Release Certification  
**Audit Date:** 2026-12-28  
**Branch Audited:** `upgrade/24-final-release-audit` (base `4815027c862d9b0b1e36a53baf496fa6a9c7d8da`)

> **Mandatory Measurement Separation:** All measurements in Sections 1–3 below are **Laboratory Measurements** collected against local production builds (`next start`) and isolated synthetic load runs. **Field Real-User Measurements (p75 CrUX / RUM)** are reported separately in Section 4 and are currently **UNCOLLECTED**.

---

## 1. Laboratory Build & Per-Route JavaScript Budgets (`npm run check:budgets`)

Independently re-executed against the fresh Phase 24 production build (`next build`):
- **Shared Root First Load JS (gzip):** `100.3 kB` (budget `<= 125 kB`; Next.js report `103 kB`)
- **Edge Middleware Bundle:** `111 kB`
- **Budget Enforcement Result:** **`23 / 23` tracked routes PASSED** (`0` violations)

| Route | Measured First Load JS (gzip) | Budget Ceiling | Headroom | Status |
|---|---:|---:|---:|---|
| `/` | `209.6 kB` | `230 kB` | `20.4 kB` | PASS |
| `/about`, `/privacy`, `/terms`, `/offline` | `103.8 kB` | `135 kB` | `31.2 kB` | PASS |
| `/verify` | `117.9 kB` | `145 kB` | `27.1 kB` | PASS |
| `/login` | `119.6 kB` | `145 kB` | `25.4 kB` | PASS |
| `/account/security` | `122.0 kB` | `145 kB` | `23.0 kB` | PASS |
| `/signup` | `124.7 kB` | `150 kB` | `25.3 kB` | PASS |
| `/translate` | `124.8 kB` | `155 kB` | `30.2 kB` | PASS |
| `/contractor/billing` | `125.6 kB` | `150 kB` | `24.4 kB` | PASS |
| `/account/privacy` | `126.0 kB` | `145 kB` | `19.0 kB` | PASS |
| `/admin/dashboard` | `126.1 kB` | `155 kB` | `28.9 kB` | PASS |
| `/vendor/[slug]` | `134.1 kB` | `155 kB` | `20.9 kB` | PASS |
| `/institution/dashboard` | `140.7 kB` | `165 kB` | `24.3 kB` | PASS |
| `/how-it-works` | `141.7 kB` | `165 kB` | `23.3 kB` | PASS |
| `/contractor/dashboard` | `145.1 kB` | `170 kB` | `24.9 kB` | PASS |
| `/profile/[slug]` | `186.9 kB` | `215 kB` | `28.1 kB` | PASS |
| `/find-professionals` | `193.1 kB` | `215 kB` | `21.9 kB` | PASS |
| `/vendor/dashboard` | `200.8 kB` | `225 kB` | `24.2 kB` | PASS |
| `/explore` | `212.2 kB` | `245 kB` | `32.8 kB` | PASS |
| `/dashboard` | `226.5 kB` | `245 kB` | `18.5 kB` | PASS |
| `/onboarding` | `260.6 kB` | `275 kB` | `14.4 kB` | PASS |

---

## 2. Laboratory Browser Paint & Navigation Timings (Local `next start`, Unthrottled Loopback)

Measured directly in Phase 24 via headless Chromium (`127.0.0.1:3124`):

| Route | Desktop 1440px TTFB | Desktop 1440px FCP | Mobile 360px TTFB | Mobile 360px FCP |
|---|---:|---:|---:|---:|
| `/` | `12 ms` | `204 ms` | `12 ms` | `176 ms` |
| `/find-professionals` | `11 ms` | `124 ms` | `9 ms` | `76 ms` |
| `/onboarding` | `9 ms` | `92 ms` | `13 ms` | `92 ms` |
| `/login` | `8 ms` | `64 ms` | `8 ms` | `48 ms` |
| `/verify` | `13 ms` | `64 ms` | `10 ms` | `44 ms` |
| `/translate` | `12 ms` | `80 ms` | `11 ms` | `64 ms` |
| `/how-it-works` | `10 ms` | `76 ms` | `10 ms` | `56 ms` |
| `/about` | `12 ms` | `68 ms` | `13 ms` | `56 ms` |
| `/privacy` | `11 ms` | `72 ms` | `10 ms` | `52 ms` |
| `/terms` | `11 ms` | `72 ms` | `13 ms` | `52 ms` |
| `/design-system` | `15 ms` | `88 ms` | `11 ms` | `60 ms` |

*Note: Loopback timings reflect server rendering + client hydration speed without WAN RTT or 4G throttling. Live edge latency to `https://www.kaamsetu.cv` (Vercel Mumbai `bom1`) observed during Phase 24 HTTP probes was `60 ms` (`/api/categories`), `656 ms` (`/api/health`), and `1305 ms` (`/` cold/edge SSR).*

---

## 3. Laboratory Concurrent Load Test & Database Query Resilience

- **Staging Concurrent Load Test (`npm run ops:load-test -- --url=http://127.0.0.1:3124 --requests=400 --concurrency=20`):**
  - **Total Requests:** `400` across `20` concurrent workers in `2,310 ms`
  - **Throughput:** **`173.2 RPS`**
  - **5xx / Network Errors:** **`0%`** (`0 / 400`)
  - **Latency Distribution:** `p50 = 77.7 ms`, **`p95 = 262.4 ms`** (SLO target `<= 500 ms`), `p99 = 372.7 ms`
  - **SLO Result:** **PASS**
- **Database Hot-Path Indexes:** All 6 composite/covering indexes from Migration 60 (`20261227000012_phase20_performance_hot_path_indexes.sql`) were independently verified present in the live PostgreSQL catalog (`T20`).
- **Operational Resilience Primitives:** Bounded retry with exponential backoff + jitter (`src/lib/resilience/bounded-retry.ts`), `CircuitBreaker`, `resilientSupabaseFetch`, `resilient-mutation.ts` (idempotent offline reconnect queue), release-aware `public/sw.js` (`Cache-Control: no-cache, no-store`), and zero-JS `public/offline.html` all verified active and passing tests.

---

## 4. Field Core Web Vitals & Real-World Production Load (Honest Disclosure)

- **Target Field SLOs (75th percentile):** `LCP <= 2.5s`, `INP <= 200ms`, `CLS <= 0.1`.
- **Current Field Measurement Status:** **`UNCOLLECTED / NOT VERIFIED IN FIELD`**.
  - Client Web Vitals telemetry (`LCP`, `INP`, `CLS`, `FCP`, `TTFB`) is wired to `/api/telemetry/errors` / Web Vitals collector, but `https://www.kaamsetu.cv` has no sufficient public CrUX traffic sample or populated production RUM dataset yet.
  - Cloud-hosted load testing against a real Mumbai (`ap-south-1`) Supabase PostgreSQL connection pool (PgBouncer) under live serverless concurrency has not yet been executed because the cloud Supabase project is unreachable (`BLK-P0-01`) and Vercel is on Hobby Plan (`BLK-P1-01`).
  - Therefore, KAAMSETU **cannot** claim field-verified Core Web Vitals or cloud-DB production throughput until staging/production cloud databases are provisioned and real traffic/load telemetry is gathered.
