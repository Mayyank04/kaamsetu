# KAAMSETU 2.0 — PHASE 22: PRODUCTION INFRASTRUCTURE & EXTERNAL PROVIDERS AUDIT

- **Branch:** `upgrade/22-production-infrastructure`
- **Audit Date:** 2026-12-28
- **Secret Hygiene:** Zero secret values, API keys, JWTs, or database passwords are recorded in this document.
- **Verification Discipline:** No external service is marked operational unless directly verified live.

---

## 1. Simple, Budget-Compatible Target Topology

KAAMSETU intentionally avoids Kubernetes, Kafka, microservices, or idle dedicated VMs during `CLASS_B_CONTROLLED_ROLLOUT` (Guwahati Urban & Shillong Urban). The simplest reliable stack for the approved budget is:

| Layer | Provider & Region | Why Chosen | Current Live Status |
|---|---|---|---|
| **Web / SSR / API Compute** | Vercel Next.js 15 (`bom1` — Mumbai, India) | Low latency to Guwahati/Shillong (~35–60ms RTT), zero server patching, instant immutable deployment rollbacks, preview environments. | **LIVE (STALE COMMIT `b75690a` ON `main`)** — requires merging `upgrade/*` PRs and remediating Vercel Production env variables before launch. |
| **Database, Auth & Storage** | Supabase PostgreSQL 15+ (`ap-south-1` — Mumbai) | Managed Postgres with native Row Level Security (`138/138` tables), atomic SQL RPCs, connection pooling, private storage buckets, and automated backups. | **BLOCKED — DNS `ENOTFOUND`** on currently configured `*.supabase.co` project; `/api/auth/health` returns `503 DEGRADED`. |
| **SMS OTP Carrier** | Twilio Programmable Messaging + India TRAI DLT | Standard India transactional OTP delivery with DLT Principal Entity + Template ID support. | **NOT CONFIGURED** — production OTP fails closed (`503`) as designed until Twilio + TRAI DLT credentials are provisioned. |
| **AI & Multilingual Engine** | Google Gemini API (`gemini-3.5-flash-lite`) | Low-cost multilingual translation and structured craft extraction. | **KEY CONFIGURED (`geminiConfigured: true`)** — subject to external quota/availability; fails closed with honest `503` if upstream is unavailable. |
| **Commercial Subscriptions** | Razorpay (Contractor B2B plans ONLY; artisan wages remain permanent `₹0.00` commission) | Standard Indian UPI/card/GST gateway with HMAC-SHA256 webhook verification. | **SANDBOX ONLY (`ENABLE_LIVE_PAYMENTS=false`)** — zero live keys set; must remain sandbox until commercial activation is authorized. |
| **Monitoring & Alerting** | Vercel Logs + `/api/health` + `/api/ready` + `OPS_ALERT_WEBHOOK_URL` (Slack/PagerDuty/UptimeRobot) | Zero extra SaaS license overhead for pilot; redacted structured JSON logs + bounded webhook dispatch. | **INSTRUMENTED IN CODE** — requires setting `OPS_ALERT_WEBHOOK_URL` and attaching an external uptime monitor polling `/api/ready`. |

---

## 2. Canonical Supabase Project & Database Connectivity Verification

- **Live DNS & HTTP Probe (2026-12-28):**
  - Configured `NEXT_PUBLIC_SUPABASE_URL` hostname returned **`ENOTFOUND`** from DNS lookup.
  - Live `GET https://www.kaamsetu.cv/api/auth/health` returned **`HTTP 503 DEGRADED`** (`123 ms`).
- **Root Cause:** The legacy Supabase project referenced in `.env.local` and Vercel Production is either paused (free-tier inactivity pause) or deleted.
- **Required Owner Action Before Production Go-Live:**
  1. Provision (or unpause on Supabase Pro for zero inactivity pausing + PITR) the canonical production Supabase project in **`ap-south-1` (Mumbai)** and a separate isolated demo/staging Supabase project for Vercel Preview.
  2. Apply all **60 SQL migrations** in `supabase/migrations/` cleanly (verified `60/60` on clean Postgres).
  3. Update `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `DATABASE_URL` in Vercel **Production** (using the production project) and separately in Vercel **Preview** (using the isolated staging project).
  4. Verify `GET https://www.kaamsetu.cv/api/ready` returns `HTTP 200 READY` with `checks.database.status = "ok"`.

---

## 3. Vercel Project, Branch & Environment Isolation Audit

Audited via `.vercel/project.json`, `vercel whoami`, `vercel env ls`, and live HTTPS probes:

- **Project Identity:** `maya-0a99/kaamsetu` (`projectId: prj_s1mMgSNhAqRXHnKQCHHovwMQwb8V`, Plan: **Hobby**, Region: `bom1`).
- **Canonical Production Domain:** `https://www.kaamsetu.cv` (and Vercel alias `https://kaamsetu-neon.vercel.app`).
- **Live Deployed Commit:** `b75690a` on branch `main` (pre-Renaissance; Phases 01–22 reside on `upgrade/*` branches pending review and merge).
- **Confirmed Vercel Environment Isolation Defects (MUST FIX BEFORE PRODUCTION LAUNCH):**

| Finding | Severity | Observed State in `vercel env ls` | Required Remediation |
|---|---|---|---|
| **In-memory rate-limit mock enabled on Production** | **P0** | `ENABLE_IN_MEMORY_RATE_LIMIT_MOCK` exists in `Production` scope. | Remove `ENABLE_IN_MEMORY_RATE_LIMIT_MOCK` from `Production` (or set `false`) so durable PostgreSQL rate limiting enforces limits across serverless instances. |
| **Shared `DATABASE_URL` & Ed25519 Private Key across `Preview, Production`** | **P0** | `DATABASE_URL` and `ED25519_ISSUER_PRIVATE_KEY_PEM` are scoped to `Preview, Production` together. | Split into distinct `Production`-only and `Preview`-only secrets pointing to separate Supabase projects and distinct signing key pairs. |
| **Sandbox OTP active on Production** | **P0** | `AUTH_VERIFICATION_MODE` is shared across `Preview, Production` and live `/api/health` reported `authMode: "sandbox"` on `vercelEnv: "production"`. | Set `KAAMSETU_DEPLOYMENT_ENV=production`, `PHONE_OTP_MODE=sms`, `AUTH_VERIFICATION_MODE=sms` strictly in `Production`, and keep `KAAMSETU_DEPLOYMENT_ENV=demo` + `sandbox` strictly in `Preview`. |
| **Vercel Hobby Plan Limits** | **P1** | Team `maya-0a99` is on Vercel **Hobby** (non-commercial TOS, shorter function timeouts, no team RBAC/log drains). | Upgrade to **Vercel Pro** (and **Supabase Pro**) prior to live public commercial launch for commercial TOS compliance, longer function limits, log drains, and PITR backups. |

---

## 4. Build-Time vs Runtime Environment Separation

Implemented in `src/lib/env.ts` and enforced via `scripts/validate-runtime-env.mjs`:

- **Build-Time Scope (`npm run check:env:build`):** Validates ONLY public build metadata (`NEXT_PUBLIC_APP_URL`, optional `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_APP_RELEASE`, and confirms `NEXT_PUBLIC_ENABLE_DEMO_AUTH !== "true"`). Allows clean CI/Docker/Vercel builds without injecting server secrets into the build layer.
- **Runtime Scope (`npm run check:env:runtime --profile=production`):** Validates all server-only secrets (`SUPABASE_SERVICE_ROLE_KEY`, 32+ byte high-entropy `RATE_LIMIT_HMAC_SECRET`, `CREDENTIAL_SIGNING_KEY`, Twilio SMS + India DLT IDs, optional Razorpay live keys when `ENABLE_LIVE_PAYMENTS=true`), failing closed on any placeholder, sandbox flag, or in-memory rate-limit mock.

---

## 5. External Providers & India TRAI DLT Compliance Checklist

### 5.1 SMS OTP & India TRAI DLT (Mandatory for Indian Domestic Transactional SMS)
Under TRAI's Telecom Commercial Communications Customer Preference Regulations (TCCCPR 2018), Indian carriers silently drop domestic OTP SMS messages unless registered on an authorized DLT portal (Jio Trueconnect, Airtel DLT, Vilpower, BSNL, or Tata Tele):

1. **Principal Entity (PE) Registration:** Register KAAMSETU's legal entity on an Indian DLT portal and obtain the 19-digit **DLT Principal Entity ID** → store as `TWILIO_DLT_ENTITY_ID`.
2. **Sender Header Registration:** Register a 6-character alphabetic transactional Header (e.g., `KMSETU` — Service Implicit / Transactional category) → store as `TWILIO_DLT_SENDER_ID`.
3. **Content Template Approval:** Register the exact OTP SMS template (e.g., `Your KAAMSETU verification code is {#var#}. Valid for 5 minutes. Do not share this code with anyone.`) and obtain the **DLT Template ID** → store as `TWILIO_DLT_TEMPLATE_ID`.
4. **Twilio Mapping:** Configure `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER` (or Messaging Service SID with DLT Entity/Template parameters mapped for `+91` routes), and run a live 2-carrier Indian handset delivery test (e.g., Jio + Airtel) before declaring live SMS operational.

### 5.2 AI (Google Gemini) & Payment Gateway (Razorpay) Status
- **Google Gemini:** `GEMINI_API_KEY` present in Vercel Production; runtime bounded timeouts and honest `503` degradation are enforced when upstream rate-limits or fails. Monitor daily token spend via Google AI Studio quota caps.
- **Razorpay:** Currently `PAYMENT_GATEWAY_PROVIDER=sandbox`, `ENABLE_LIVE_PAYMENTS=false`. Keep disabled until KYC onboarding, GSTIN invoicing sign-off, live webhook signing (`RAZORPAY_WEBHOOK_SECRET`), and isolated ₹1 live settlement verification are approved.
