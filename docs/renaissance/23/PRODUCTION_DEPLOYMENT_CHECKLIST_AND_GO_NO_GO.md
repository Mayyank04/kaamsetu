# KAAMSETU 2.0 — PHASE 23: PRODUCTION DEPLOYMENT CHECKLIST & GO / NO-GO GATE

- **Evaluation Timestamp:** 2026-12-28T04:23:11Z
- **Production Domain Inspected (Read-Only):** `https://www.kaamsetu.cv`
- **Live Deployed Commit SHA:** `8618540d4fc1250ca80d61553f95e345e08fcc19` (`main` — PR #48 / Phase 21 merged)
- **Release Candidate Branch:** `upgrade/23-controlled-deployment` (ahead of `main` by Phase 22 `4e806dd` + Phase 23)
- **Controlled Rollout Scope:** `CLASS_B_CONTROLLED_ROLLOUT` — **Guwahati Urban (Assam) & Shillong Urban (Meghalaya) ONLY**

---

## FINAL LAUNCH DECISION: `NO-GO — PRODUCTION LAUNCH HELD`

Per Phase 23 governance (**"If any P0 blocker remains, stop the launch. Obtain explicit approval before applying production migrations or deploying production traffic."**), production cutover and production database migration execution are **STOPPED** until all **5 confirmed P0 blockers** below are resolved and explicitly approved by the owner.

---

## 1. Confirmed P0 Launch Blockers (Observed Live)

| Blocker ID | Severity | Confirmed Evidence | Exact Remediation Required Before GO |
|---|---|---|---|
| **P0-1** | **P0** | Live `GET https://www.kaamsetu.cv/api/auth/health` returns **`HTTP 503 DEGRADED` (`DATABASE_CONNECTION_ERROR`)**; configured `*.supabase.co` hostname fails DNS (`ENOTFOUND`). | Restore or provision canonical production Supabase project (**Pro plan, `ap-south-1` Mumbai, PITR enabled**), apply all 60 SQL migrations, and update Vercel Production DB env vars. |
| **P0-2** | **P0** | Live `vercel env ls` shows `ENABLE_IN_MEMORY_RATE_LIMIT_MOCK` on `Production`, `authMode: "sandbox"` on `vercelEnv: "production"`, and `DATABASE_URL` + `ED25519_ISSUER_PRIVATE_KEY_PEM` shared across `Preview, Production`. | Remove `ENABLE_IN_MEMORY_RATE_LIMIT_MOCK` from `Production`; set `KAAMSETU_DEPLOYMENT_ENV=production`, `PHONE_OTP_MODE=sms`, `AUTH_VERIFICATION_MODE=sms` strictly in `Production`; provision distinct Preview Supabase DB & signing keys. |
| **P0-3** | **P0** | Live `/api/auth/health` confirms `smsProviderConfigured: false`; zero Twilio SMS or India TRAI DLT variables configured on Vercel Production. | Complete India TRAI DLT Entity + Header + Template registration, set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, `TWILIO_DLT_ENTITY_ID`, `TWILIO_DLT_TEMPLATE_ID`, `TWILIO_DLT_SENDER_ID`, and verify real SMS OTP delivery on 2 Indian carriers (e.g., Jio + Airtel). |
| **P0-4** | **P0** | Phase 22 (`upgrade/22-production-infrastructure`, `4e806dd`) and Phase 23 (`upgrade/23-controlled-deployment`) PRs are not yet reviewed/merged into `main` (`8618540`); live `https://www.kaamsetu.cv/api/ready` returns `HTTP 404`. | Review and merge Phase 22 and Phase 23 PRs into `main` with all 6 GitHub Actions CI gates green. |
| **P0-5** | **P0** | Vercel project `maya-0a99/kaamsetu` is on the **Hobby** plan (non-commercial TOS, no log drains) and explicit owner cutover approval has not been issued. | Upgrade Vercel team to **Pro**, configure `OPS_ALERT_WEBHOOK_URL` + external `/api/ready` uptime monitor, and issue explicit written launch authorization. |

---

## 2. Live Production Read-Only Probe Summary (`https://www.kaamsetu.cv` on `8618540`)

What **IS** already verified live on `https://www.kaamsetu.cv` (from merged Phases 01–21):
- `✓` Guwahati (`781001`) `isDispatchEligible=true`, Shillong (`793001`) `isDispatchEligible=true`, New Delhi (`110001`) `isDispatchEligible=false`
- `✓` `/api/categories` returns `HTTP 200` with all `12` categories
- `✓` `/dashboard` redirects unauthenticated requests (`HTTP 307 → /login`), `/api/admin/overview` returns `HTTP 401`, `/api/auth/me` emits `Cache-Control: private, no-store`
- `✓` All 11 core public & PWA routes (`/`, `/find-professionals`, `/how-it-works`, `/login`, `/signup`, `/privacy`, `/terms`, `/verify`, `/offline.html`, `/sw.js`, `/manifest.json`) return `HTTP 200`
- `✗` `/api/health` commit SHA `8618540` trails Phase 22/23 RC (`4e806dd`+)
- `✗` `/api/ready` returns `HTTP 404` (added in Phase 22)
- `✗` `/api/auth/health` returns `HTTP 503 DATABASE_CONNECTION_ERROR`

---

## 3. Complete Ordered Production Cutover Checklist (Execute ONLY After P0-1..P0-5 Clear & Owner Approves)

### Pre-Cutover (Staging & Approvals)
- [ ] **Step 1:** Review and merge `upgrade/22-production-infrastructure` and `upgrade/23-controlled-deployment` PRs into `main`; verify all 6 GitHub Actions release gates (`KAAMSETU Release Gate`) pass green on `main`.
- [ ] **Step 2:** Provision isolated **Staging** Supabase project (`ap-south-1`), apply all 60 migrations, point Vercel `Preview` exclusively at Staging DB & Staging signing keys, and verify `npm run ops:verify-release` + `npm run ops:load-test` pass against Vercel Preview URL.
- [ ] **Step 3:** Confirm Vercel Production and Supabase Production are on Pro plans with PITR enabled and zero shared secrets with Preview.
- [ ] **Step 4:** Remove `ENABLE_IN_MEMORY_RATE_LIMIT_MOCK` from Vercel Production; set `KAAMSETU_DEPLOYMENT_ENV=production`, `PHONE_OTP_MODE=sms`, `AUTH_VERIFICATION_MODE=sms`, Twilio + India TRAI DLT IDs, `OPS_ALERT_WEBHOOK_URL`, and `ENABLE_LIVE_PAYMENTS=false` (keep Razorpay sandbox until separate commercial sign-off).
- [ ] **Step 5:** Record explicit owner sign-off for production migration window and production traffic deployment.

### Production Migration & Deployment Window
- [ ] **Step 6:** Capture pre-migration on-demand snapshot / `pg_dump --format=custom --compress=6` + record SHA-256 checksum.
- [ ] **Step 7:** Apply pending SQL migrations (`supabase/migrations/01..60`) cleanly to canonical production Supabase DB; verify `138/138` tables have `relrowsecurity = true` and zero-commission `CHECK` is active.
- [ ] **Step 8:** Validate runtime env locally against checklist (`npm run check:env:runtime -- --profile=production` on deployment secrets without echoing values).
- [ ] **Step 9:** Promote approved immutable `main` commit SHA on Vercel Production (`www.kaamsetu.cv`, region `bom1`).

### Non-Destructive Post-Deployment Production Verification
- [ ] **Step 10:** Run non-destructive verifier against live production:
  ```bash
  npm run ops:verify-release -- --url=https://www.kaamsetu.cv --expected-sha=<APPROVED_MAIN_SHA>
  ```
  Confirm **`Decision: GO`**:
  - `/api/health` exact `commitShort` match, `commission=0.00`, `CLASS_B_CONTROLLED_ROLLOUT`, `authMode=sms`.
  - `/api/ready` returns **`HTTP 200 READY`** (`checks.database.status = "ok"`, `providers.smsTwilio = true`, `providers.indiaDltConfigured = true`).
  - Guwahati (`781001`) & Shillong (`793001`) dispatch enabled; New Delhi (`110001`) dispatch blocked.
  - `/dashboard` `307 → /login`, `/api/admin/overview` `401`, `/api/auth/me` `private, no-store`.
- [ ] **Step 11:** Execute 1 controlled live SMS OTP verification on a real Indian handset (and clean up test account if desired) to verify TRAI DLT carrier delivery end-to-end.
- [ ] **Step 12:** Confirm external uptime monitor polling `https://www.kaamsetu.cv/api/ready` (60s interval) reports green and sends test alert to `OPS_ALERT_WEBHOOK_URL`.

### Immediate Rollback Trigger (< 3 Minutes)
- If `/api/ready` fails `503` for > 3 minutes, auth/OTP fails, or 5xx exceeds `5%`: execute `vercel rollback` in Vercel Dashboard (`maya-0a99/kaamsetu` → Deployments → Instant Rollback) and verify `/api/health` reverts to the prior stable SHA.
