# KAAMSETU 2.0 — Known Limitations, Remaining Defects & External Blockers

**Audit Phase:** Phase 24 — Independent Final Audit & Release Certification  
**Audit Date:** 2026-12-28  
**Branch Audited:** `upgrade/24-final-release-audit`

This document explicitly registers every confirmed blocker, code defect, dependency waiver, external dependency, and unverified platform boundary so that no stakeholder operates under assumptions of "zero bugs" or "complete readiness."

---

## 1. P0 Production Launch Blockers (Must Be Resolved Before Controlled Production Launch)

| ID | Blocker | Owner | Current Evidence | Resolution Gate |
|---|---|---|---|---|
| **`BLK-P0-01`** | **Canonical Supabase Production & Staging Databases Unreachable** | Infrastructure / Owner | Local DNS for configured `anwppw***.supabase.co` returns `ENOTFOUND`; live `https://www.kaamsetu.cv/api/auth/health` returns `HTTP 503 DATABASE_CONNECTION_ERROR`; Vercel Preview `/api/ready` returns `HTTP 503` (`database: unconfigured`) | Provision/restore distinct Mumbai (`ap-south-1`) Staging & Production Supabase projects, apply all 60 migrations, verify `138/138` RLS & PITR backups, confirm `/api/ready` returns `HTTP 200` |
| **`BLK-P0-02`** | **Vercel Production Environment Isolation & Security Misconfiguration** | Infrastructure / Owner | `vercel env ls` shows `ENABLE_IN_MEMORY_RATE_LIMIT_MOCK` set in `Production`, `AUTH_VERIFICATION_MODE=sandbox` active in `Production`, and `DATABASE_URL` + `ED25519_ISSUER_PRIVATE_KEY_PEM` shared across `Preview, Production` | Delete `ENABLE_IN_MEMORY_RATE_LIMIT_MOCK` from `Production`; separate Preview vs Production secrets/DB URLs; set `AUTH_VERIFICATION_MODE=sms` & `PHONE_OTP_MODE=sms` in Production; rotate Ed25519 keypair |
| **`BLK-P0-03`** | **Live SMS OTP & India TRAI DLT Unconfigured** | Owner / Telecom | Live `/api/auth/health` reports `smsProviderConfigured: false`; zero Twilio or TRAI DLT env vars in Vercel; zero carrier SMS delivery verified | Provision Twilio production credentials + approved India TRAI DLT Entity ID, Sender Header & OTP Template ID; verify real SMS delivery to Guwahati/Shillong handsets |
| **`BLK-P0-04`** | **Unmerged PRs & Production Commit Drift** | Repository Owner | Live `www.kaamsetu.cv` serves commit `8618540` (Phase 21) and `404` on `/api/ready`; Phases 22 (`4e806dd`), 23 (`4815027`), and 24 (`upgrade/24-final-release-audit`) are not yet merged to `main` | Review & merge Phases 22–24 PRs into `main` after fixing `BLK-P0-01`–`03`, then re-run `npm run ops:verify-release` verifying exact deployed SHA & `HTTP 200` `/api/ready` |

---

## 2. P1 Operational & Commercial Blockers

| ID | Limitation | Current State | Impact |
|---|---|---|---|
| **`BLK-P1-01`** | **Vercel Hobby Plan Hosting Tier** | Project `maya-0a99/kaamsetu` runs on Hobby tier | Non-commercial license terms, lower function timeouts & concurrency caps, no enterprise SLA; upgrade to Vercel Pro recommended before controlled production traffic |
| **`BLK-P1-02`** | **Alerting & Email Providers Unconfigured** | `OPS_ALERT_WEBHOOK_URL`, `SMTP_HOST`, `RESEND_API_KEY` absent (`emailProviderConfigured: false`) | Critical runtime alerts only reach stdout logs; optional user email verification & recovery emails cannot be sent |
| **`BLK-P1-03`** | **Live Payment Gateway Unconfigured** | `ENABLE_LIVE_PAYMENTS=false`, zero `RAZORPAY_*` keys in Vercel Production | Paid contractor subscription capture is sandbox-only (**Live Payments = NOT READY**). Worker profiles and bookings remain permanently `₹0.00` commission |
| **`BLK-P1-04`** | **Legal & DPDP Compliance Sign-Off Pending** | Technical privacy center, consent ledger, export & erasure implemented (`Phase 19`), but no external Indian legal counsel audit completed | Legal review of Privacy Policy, Terms of Service, retention schedules, and India DPDP Act 2023 obligations required before general commercial rollout |

---

## 3. Confirmed Non-P0 Application Defects Discovered in Phase 24 Independent Audit

| ID | Severity | Location | Exact Finding | Recommended Fix |
|---|---|---|---|---|
| **`AUD-P2-01`** | **P2** | `src/lib/auth/otp-service.ts` (`L1396`, `L1503`, `L1595`) | Non-deferred OTP verification checks `isProduction` (`NODE_ENV === "production"`) instead of `isStrictLiveProduction`, causing `503 DATABASE_UNAVAILABLE` in `next start` (`KAAMSETU_DEPLOYMENT_ENV=demo`) when remote Supabase is unreachable (while `sendOtp` and deferred `/signup` registration handle `demo` cleanly) | Replace `isProduction` with `isStrictLiveProduction` on those 3 fallback guards so `demo` staging mode behaves consistently |
| **`AUD-P3-01`** | **P3** | `src/app/api/user/preferences/route.ts` (`L48–L95`) | `POST` accepts raw `req.json()` without Zod enum validation or `parseJsonBody()` byte cap and returns `{ success: true, saved: true }` even if Supabase upsert fails | Wrap with `parseJsonBody` + strict Zod schema and return accurate persistence status |
| **`AUD-P3-02`** | **P3** | `src/components/onboarding/onboarding-wizard.tsx` (Step 1) | Initial `/onboarding` screen renders `<h2>1. Choose Language</h2>` with `0` visible `<h1>` elements (`<h1>` appears only on subsequent steps) | Render a visible `<h1>` heading above the Step 1 stepper |
| **`AUD-P3-03`** | **P3** | `src/app/api/institution/sandbox/verify/route.ts` | Secondary credential lookup route does not call `validatePublicUtilityRateLimit` | Add IP-based `validatePublicUtilityRateLimit` guard matching `/api/verify/[registryId]` |
| **`ACC-P3-01`** | **P3** | `src/components/auth/unified-auth-form.tsx` (`/signup` 360px mobile) | Country code `<select>` label `India (+91)` clips slightly to `India (+91` inside the compact native select dropdown at 360px width (verified in Chromium screenshot) | Shorten compact option display to `+91 (IN)` or widen mobile select slightly |

*(Note: Blocking P1 security finding `ACC-P1-02` — unthrottled client telemetry beacon webhook amplification & unbounded dedup map in `src/app/api/telemetry/errors/route.ts` and `src/lib/observability/ops-monitor.ts` — and P2 doc link defect `ACC-P2-01` were caught and remediated with regression tests during the Phase 24 independent acceptance audit.)*

---

## 4. Platform, Testing & Supply-Chain Limitations

1. **Native Mobile (Android / iOS Capacitor) & Desktop (Electron) — `NOT READY`:** Configuration and security policies (`capacitor.config.ts`, `desktop/security-policy.cjs`, `mobile/index.html`) were audited and unit-tested, but **zero** signed APK/AAB, IPA, DMG/EXE binaries have been built, notarized, or tested on physical Android/iOS/Windows/macOS devices.
2. **Non-Chromium Browser Engines (`LIM-ENG-01`):** Automated E2E, visual, and `axe-core` tests executed on **Chromium 161** only. Safari/WebKit automation is disabled on the macOS audit host and Firefox is not installed. Cross-engine QA on Safari (especially iOS Safari voice/PWA) and Firefox is required before General Availability.
3. **Manual Assistive-Technology Audit (`LIM-A11Y-01`):** Automated `@axe-core/playwright` passed `14 / 14` Light+Dark scans (`0` critical/serious violations), but manual VoiceOver, NVDA, and TalkBack screen-reader sessions across authenticated role dashboards and Indic languages remain pending.
4. **Field Core Web Vitals & Cloud Load Testing (`LIM-PERF-01`):** Laboratory budgets (`23/23`) and local concurrent load (`173.2 RPS`, `p95=262.4ms`) passed, but zero real-user field p75 CrUX/RUM data exists and cloud-hosted Supabase PgBouncer concurrency load testing has not been run yet.
5. **External AI & Web Speech Variability (`LIM-AI-01`):** Live paid Gemini API tests (`2` cases in `test/phase-16-ai-voice-translation.test.ts`) are intentionally gated off during offline CI; live translation/extraction depends on `GEMINI_API_KEY` quota and upstream availability. Browser SpeechRecognition/SpeechSynthesis support varies significantly across Indian mobile browsers (manual keyboard fallback is mandatory and verified present).
6. **Time-Bounded Upstream Dependency Waivers (`config/security-audit-waivers.json`):** Two breaking-major upstream dependency chains remain waived until `2027-06-30`: `postcss` bundled inside `next@15.5.31` (fix requires `next@16.x`, mitigated because PostCSS executes strictly at build time on first-party CSS) and `zod@3.24.2` (`GHSA-mrhx-c7xc-m3w5`, fix requires `zod@4.x`, mitigated by pre-parse `parseJsonBody()` byte caps and bounded schema lengths).
7. **Untouched Pre-Existing Local User Edits:** Three local files with pre-existing uncommitted user formatting (`customer-bookings-container.tsx`, `contractor-dashboard-view.tsx`, `institution-dashboard-view.tsx`) were deliberately left untouched and excluded from Phase 24 commits.
