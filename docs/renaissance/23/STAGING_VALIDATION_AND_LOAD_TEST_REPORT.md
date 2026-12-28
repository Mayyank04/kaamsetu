# KAAMSETU 2.0 — PHASE 23: ISOLATED STAGING VALIDATION & LOAD-TEST REPORT

- **Release Candidate Branch:** `upgrade/23-controlled-deployment` (built on `4e806dd46f77462b03986f192dc9fddbcfdddb95`)
- **Validation Date:** 2026-12-28
- **Staging Isolation Guarantee:** Zero shared production databases, zero shared signing keys, zero live paid provider calls. Remote Vercel Preview was intentionally NOT deployed because Phase 22 `vercel env ls` confirmed `Preview` still shares `DATABASE_URL` and `ED25519_ISSUER_PRIVATE_KEY_PEM` with `Production` until the owner splits them. All staging validations below were executed against an isolated local production-mode Next.js staging server (`http://127.0.0.1:3123`) paired with disposable local PostgreSQL (`60/60` migrations).

---

## 1. Staging Release-Candidate Verification Matrix

| Validation Domain | Method & Scope | Result | Honest Qualification / External Dependency Note |
|---|---|---|---|
| **Immutable Release Build & JS Budgets** | `npm run build && npm run check:budgets` | **PASS** (`169/169` routes, `23/23` route budgets, shared gzip `100.3 kB / 125 kB`) | Built cleanly with `NODE_ENV=production` |
| **Migrations on Fresh & Upgrade Staging DB** | `npm run check:migrations:live` (`60` SQL migrations, `T1–T20`) | **PASS** (`60/60`, `138/138` tables RLS ON, `303` policies) | Disposable PostgreSQL; live Supabase production DB still `ENOTFOUND` |
| **Public Persona Workflows (Worker, Customer, Contractor, Institution, Vendor)** | Automated suites (`test:unit` 229, `test:security` 78) + Playwright `critical-journeys.spec.ts` | **PASS** (`0` failures) | Isolated sandbox/in-memory + disposable Postgres |
| **Cross-Tenant Security & DB Concurrency** | `npm run test:integration` (`11/11` real `pg.Pool` parallel races + `SET LOCAL ROLE authenticated` RLS) + `test:security` | **PASS** (`0` failures, `0` skipped) | Verified 8-client OTP/proof races, 5-client booking race, cross-org/vendor/admin/privacy isolation |
| **Credential Issuance, Tamper Detection & Revocation** | `test:crypto` (`16/16`) + `phase-14` & `T15` atomic issuance/revocation RPCs + Playwright `/verify` lookup | **PASS** | Cryptographic rotation & terminal revocation verified |
| **Payment Sandbox & Financial Invariants** | `phase-17`, `T17`, `test:integration`, `test:security` (exact integer-paise GST, `platform_commission_amount = 0.00`, immutable audit ledger) | **PASS (SANDBOX)** | **Live Razorpay NOT VERIFIED** (`ENABLE_LIVE_PAYMENTS=false`; no live keys provisioned) |
| **SMS OTP Delivery (Sandbox vs Live Carrier)** | Sandbox OTP (`123456`) & strict production fail-closed verified | **PASS (SANDBOX); BLOCKED (LIVE SMS)** | **Live Twilio SMS + India TRAI DLT NOT VERIFIED** (credentials & DLT Entity/Template IDs not provisioned yet) |
| **Translation & Voice Reliability** | `phase-16` deterministic safety/fallback/quota checks + Playwright `/translate` smoke | **PASS (DETERMINISTIC FALLBACK)** | 2 live paid Gemini API tests intentionally gated in isolated CI (`GEMINI_API_KEY` scrubbed); manual text fallback verified |
| **Responsive Layouts & WCAG 2.2 AA Accessibility** | Playwright `smoke.spec.ts` (`12` routes × `1440px` + `360px` Mobile, `0px` overflow) + `accessibility.spec.ts` (`14/14` Light+Dark `@axe-core/playwright`) + `visual-regression.spec.ts` (`5` baselines) | **PASS (`24/24`)** | `0` critical/serious WCAG 2.2 AA violations across all 14 Light & Dark scans |
| **Monitoring, Backup/Restore & Rollback Readiness** | `/api/health`, `/api/ready`, `/api/telemetry/errors`, `npm run ops:backup-drill` (`803.8 KiB` dump `257ms`, restore `404ms`, `138/138` RLS parity) | **PASS** | `OPS_ALERT_WEBHOOK_URL` ready for external Slack/PagerDuty endpoint attachment |

---

## 2. Non-Destructive Staging Release Verification (`http://127.0.0.1:3123`)

Executed via `node scripts/verify-deployment-release.mjs --url=http://127.0.0.1:3123 --expected-sha=4e806dd46f77462b03986f192dc9fddbcfdddb95 --allow-unready-db`:

- **Decision:** **`GO` (for isolated staging RC)** — `6 / 6` checks PASS:
  - `✓ [P0] Liveness & Commit SHA Match (/api/health)` — `commit=4e806dd`, `commission=0.00`, `CLASS_B_CONTROLLED_ROLLOUT`
  - `✓ [P1] Production Readiness Probe (/api/ready)` — verified fail-closed `503 NOT_READY` + `Cache-Control: private, no-store`
  - `✓ [P0] Guwahati & Shillong Controlled Rollout Boundaries (/api/geo/validate)` — `Guwahati=true`, `Shillong=true`, `Delhi=false`
  - `✓ [P1] Categories Taxonomy API (/api/categories)` — `HTTP 200`, `12` categories
  - `✓ [P0] Auth Fail-Closed & Private Cache Safety` — `/dashboard` `307 -> /login`, `/api/admin/overview` `401`, `/api/auth/me` `private, no-store`
  - `✓ [P0] Public Routes & PWA Shell Smoke` — All 11 routes (`/`, `/find-professionals`, `/how-it-works`, `/login`, `/signup`, `/privacy`, `/terms`, `/verify`, `/offline.html`, `/sw.js`, `/manifest.json`) returned `HTTP 200`

---

## 3. Authorized Staging Concurrent Load Test (`npm run ops:load-test`)

Executed via `node scripts/staging-load-test.mjs --url=http://127.0.0.1:3123 --concurrency=20 --iterations=20` against isolated production-mode `next start` (`400` real concurrent HTTP requests across 20 concurrent workers):

- **Total Requests:** `400` (`400` HTTP `2xx`, **`0` HTTP `5xx`**, **`0` network errors** → **`0.00%` error rate**, SLO `<= 1.0%` **PASS**)
- **Total Wall Duration:** `2,231 ms`
- **Sustained Throughput:** **`179.3 requests/sec`**
- **Aggregate Latency:** `p50 = 71.4 ms` | **`p95 = 270.9 ms`** (SLO `<= 500 ms` **PASS**) | `p99 = 303.2 ms`

### Per-Route Breakdown (20 Concurrent Workers)

| Endpoint | Requests | `p50` | `p95` | `p99` | SLO (`<= 500ms`) |
|---|---:|---:|---:|---:|---|
| `GET /api/health` | `67` | `17.0 ms` | `36.1 ms` | `99.5 ms` | **PASS** |
| `GET /api/categories` | `68` | `40.4 ms` | `81.6 ms` | `135.5 ms` | **PASS** |
| `POST /api/geo/validate` | `67` | `40.7 ms` | `93.9 ms` | `108.7 ms` | **PASS** |
| `GET /find-professionals` | `66` | `170.7 ms` | `274.7 ms` | `304.3 ms` | **PASS** |
| `GET /login` | `66` | `176.7 ms` | `277.0 ms` | `302.2 ms` | **PASS** |
| `GET /` | `66` | `169.7 ms` | `286.5 ms` | `305.5 ms` | **PASS** |

*Note: These metrics measure the isolated single-node Next.js production server under 20 concurrent local workers without remote Supabase RTT. Re-run `npm run ops:load-test` against the dedicated cloud staging deployment once an isolated staging Supabase project is provisioned.*
