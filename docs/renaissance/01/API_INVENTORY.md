# KAAMSETU 2.0 — Phase 01: Complete API Endpoint Inventory (119 Routes)

**Audit Date:** 2026-12-27  
**Branch:** `upgrade/01-independent-baseline-audit`  
**Base Commit:** `b75690a530343c06ceb4b9a46105ce80ec028f48`  
**Reconciliation Verdict:** **VERIFIED** — Exactly **119 API route files** exist under `src/app/api/` (reconciling the stale "99 endpoints" claim in `ARCHITECTURE.md`).

---

## 1. Aggregate Static & Manual Audit Metrics

| Metric | Count | Percentage / Notes |
|---|---|---|
| Total API route files | **119** | 100% reconciled against `src/app/api/**/route.ts` |
| Routes with mutating handlers (`POST`/`PUT`/`PATCH`/`DELETE`) | **90** | 75.6% of all routes |
| Mutating routes with server auth guard (`require*` / `getAuthenticatedSession`) | **75** | 15 unauthenticated mutating routes audited individually |
| Mutating routes using Zod validation | **19** | **71 mutating routes lack Zod schema validation (P1/P2)** |
| Routes with explicit rate limiting | **6** | Only auth/OTP routes; AI, translation, TTS, and mutation routes lack rate limits |
| Routes returning raw `err.message` / `error.message` | **51** | Systemic information-disclosure hygiene gap (P2) |
| Routes containing demo/fallback branches | **24** | Must be strictly gated by `isDemoPersistenceAllowed()` |
| Routes with CSRF Origin/Referer enforcement | **0** | Missing global CSRF defense on cookie-authenticated mutations (P1) |

---

## 2. Complete Reconciled Table of All 119 API Route Files

| # | Route | Methods | Auth Guard | Zod | Rate Limit | DB Client | Demo Branch | Raw Err Leak | Audit Notes / Verified Findings |
|---|---|---|---|---|---|---|---|---|---|
| 1 | `/api/ai/extract-skill` (`src/app/api/ai/extract-skill/route.ts`) | POST | No | Yes | No | Service/None | No | No | P1: Unauthenticated & un-rate-limited paid Gemini API endpoint |
| 2 | `/api/analytics/provenance` (`src/app/api/analytics/provenance/route.ts`) | GET, POST | Yes | No | No | Admin | No | Yes | Missing Zod schema validation |
| 3 | `/api/auth/health` (`src/app/api/auth/health/route.ts`) | GET | No | No | No | Admin | No | Yes | P2: Does not check otp_challenges/consumed_verification_proofs or Twilio status |
| 4 | `/api/auth/login` (`src/app/api/auth/login/route.ts`) | POST | No | Yes | Yes | Admin | Yes | Yes | P0: Client-supplied role overrides DB role in signed cookie (login/route.ts:290,297,377) |
| 5 | `/api/auth/logout` (`src/app/api/auth/logout/route.ts`) | POST | No | No | No | SSR | No | No | P0: Stateless cookie clear only; no server-side session revocation list |
| 6 | `/api/auth/me` (`src/app/api/auth/me/route.ts`) | GET | Yes | No | No | Service/None | Yes | No | — |
| 7 | `/api/auth/otp/send` (`src/app/api/auth/otp/send/route.ts`) | POST | No | Yes | No | Service/None | No | No | P1: Account enumeration via 404/409 before OTP; production SMS blocked |
| 8 | `/api/auth/otp/verify` (`src/app/api/auth/otp/verify/route.ts`) | POST | No | Yes | No | Service/None | No | No | P2: Table-fallback attempt increment non-atomic; === hash compare |
| 9 | `/api/auth/persona` (`src/app/api/auth/persona/route.ts`) | POST | No | No | No | Service/None | No | No | Deprecated 410 Gone (decommissioned demo auth) |
| 10 | `/api/auth/register` (`src/app/api/auth/register/route.ts`) | POST | No | Yes | Yes | Admin | Yes | Yes | P0: consumePhoneVerificationProofAsync fails open on DB error in prod |
| 11 | `/api/billing/exceptions` (`src/app/api/billing/exceptions/route.ts`) | GET, POST | Yes | No | No | Admin | No | Yes | Missing Zod schema validation |
| 12 | `/api/billing/gst-ledger` (`src/app/api/billing/gst-ledger/route.ts`) | GET, POST | Yes | No | No | Admin | No | Yes | Missing Zod schema validation |
| 13 | `/api/bookings` (`src/app/api/bookings/route.ts`) | POST | Yes | Yes | No | Service/None | Yes | No | P2: No self-booking guard; no max estimated_cost cap |
| 14 | `/api/bookings/[id]/status` (`src/app/api/bookings/[id]/status/route.ts`) | PATCH | Yes | Yes | No | SSR | Yes | No | P2: Customer can jump requested->completed bypassing state transitions |
| 15 | `/api/categories` (`src/app/api/categories/route.ts`) | GET | No | No | No | Service/None | No | No | — |
| 16 | `/api/contractor/billing/cancel` (`src/app/api/contractor/billing/cancel/route.ts`) | POST | Yes | No | No | Service/None | No | No | Missing Zod schema validation |
| 17 | `/api/contractor/billing/history` (`src/app/api/contractor/billing/history/route.ts`) | GET | Yes | No | No | Service/None | No | No | — |
| 18 | `/api/contractor/billing/order` (`src/app/api/contractor/billing/order/route.ts`) | POST | Yes | No | No | Service/None | No | No | Missing Zod schema validation |
| 19 | `/api/contractor/billing/verify` (`src/app/api/contractor/billing/verify/route.ts`) | POST | Yes | No | No | Service/None | No | No | Missing Zod schema validation |
| 20 | `/api/contractor/billing/webhook` (`src/app/api/contractor/billing/webhook/route.ts`) | POST | Yes | No | No | Service/None | No | No | Missing Zod schema validation |
| 21 | `/api/contractor/invitations` (`src/app/api/contractor/invitations/route.ts`) | GET, POST | Yes | No | No | Service/None | No | No | Missing Zod schema validation |
| 22 | `/api/contractor/opportunities` (`src/app/api/contractor/opportunities/route.ts`) | GET, POST | Yes | No | No | SSR | No | No | Missing Zod schema validation |
| 23 | `/api/contractor/organization` (`src/app/api/contractor/organization/route.ts`) | GET, POST | Yes | No | No | Service/None | No | No | Missing Zod schema validation |
| 24 | `/api/contractor/projects` (`src/app/api/contractor/projects/route.ts`) | GET, POST | Yes | No | No | Service/None | No | No | Missing Zod schema validation |
| 25 | `/api/contractor/projects/[id]/crew` (`src/app/api/contractor/projects/[id]/crew/route.ts`) | GET, POST, DELETE | Yes | No | No | SSR | No | No | Missing Zod schema validation |
| 26 | `/api/contractor/projects/match` (`src/app/api/contractor/projects/match/route.ts`) | POST | Yes | No | No | Service/None | No | No | Missing Zod schema validation |
| 27 | `/api/contractor/subscription` (`src/app/api/contractor/subscription/route.ts`) | GET, POST | Yes | No | No | Service/None | No | No | Missing Zod schema validation |
| 28 | `/api/contractor/success` (`src/app/api/contractor/success/route.ts`) | GET, POST | Yes | No | No | Admin | No | Yes | Missing Zod schema validation |
| 29 | `/api/contractor/workforce` (`src/app/api/contractor/workforce/route.ts`) | GET, POST, DELETE | Yes | No | No | Service/None | No | No | Missing Zod schema validation |
| 30 | `/api/customer/bookings` (`src/app/api/customer/bookings/route.ts`) | GET | Yes | No | No | Service/None | Yes | No | — |
| 31 | `/api/disputes/moderation` (`src/app/api/disputes/moderation/route.ts`) | GET, POST, PATCH | Yes | Yes | No | Admin | Yes | Yes | Returns raw error message |
| 32 | `/api/ecosystem/ondc` (`src/app/api/ecosystem/ondc/route.ts`) | GET, POST | No | No | No | Admin | Yes | No | P0: Signature verification bypass (trustedPublicKey omitted -> accepts any 64-hex/44-b64 string) |
| 33 | `/api/ecosystem/ondc/onboarding` (`src/app/api/ecosystem/ondc/onboarding/route.ts`) | GET, POST | Yes | No | No | Admin | Yes | Yes | Missing Zod schema validation |
| 34 | `/api/ecosystem/onest` (`src/app/api/ecosystem/onest/route.ts`) | GET, POST | Yes | No | No | Admin | Yes | No | Missing Zod schema validation |
| 35 | `/api/ecosystem/onest/readiness` (`src/app/api/ecosystem/onest/readiness/route.ts`) | GET, POST | Yes | No | No | Service/None | No | Yes | Missing Zod schema validation |
| 36 | `/api/enterprise/pilot` (`src/app/api/enterprise/pilot/route.ts`) | GET, POST | Yes | No | No | Admin | No | Yes | Missing Zod schema validation |
| 37 | `/api/enterprise/sync` (`src/app/api/enterprise/sync/route.ts`) | GET, POST | Yes | No | No | Admin | No | No | Missing Zod schema validation |
| 38 | `/api/evidence/verification` (`src/app/api/evidence/verification/route.ts`) | GET, POST | Yes | No | No | Admin | No | Yes | Missing Zod schema validation |
| 39 | `/api/finance/readiness` (`src/app/api/finance/readiness/route.ts`) | GET, POST | Yes | No | No | Admin | Yes | No | Missing Zod schema validation |
| 40 | `/api/finance/tool-financing` (`src/app/api/finance/tool-financing/route.ts`) | GET, POST | Yes | No | No | Admin | Yes | Yes | Missing Zod schema validation |
| 41 | `/api/geo/custom-locality` (`src/app/api/geo/custom-locality/route.ts`) | POST | Yes | No | No | SSR | No | No | Missing Zod schema validation |
| 42 | `/api/geo/districts` (`src/app/api/geo/districts/route.ts`) | GET | No | No | No | Service/None | No | No | — |
| 43 | `/api/geo/lookup` (`src/app/api/geo/lookup/route.ts`) | GET | No | No | No | Service/None | No | No | — |
| 44 | `/api/geo/states` (`src/app/api/geo/states/route.ts`) | GET | No | No | No | Service/None | No | No | — |
| 45 | `/api/geo/validate` (`src/app/api/geo/validate/route.ts`) | POST | No | No | No | Service/None | No | No | Missing Zod schema validation |
| 46 | `/api/governance/attestations` (`src/app/api/governance/attestations/route.ts`) | GET, POST | Yes | No | No | Admin | No | Yes | Missing Zod schema validation |
| 47 | `/api/governance/claim-reconciliations` (`src/app/api/governance/claim-reconciliations/route.ts`) | GET | Yes | No | No | Admin | No | Yes | Returns raw error message |
| 48 | `/api/governance/class-a-readiness` (`src/app/api/governance/class-a-readiness/route.ts`) | GET | Yes | No | No | Service/None | No | Yes | Returns raw error message |
| 49 | `/api/governance/disputes` (`src/app/api/governance/disputes/route.ts`) | GET, POST | Yes | No | No | Admin | No | Yes | Missing Zod schema validation |
| 50 | `/api/governance/evidence-registry` (`src/app/api/governance/evidence-registry/route.ts`) | GET, POST | Yes | No | No | Admin | No | Yes | Missing Zod schema validation |
| 51 | `/api/governance/financial-settlement` (`src/app/api/governance/financial-settlement/route.ts`) | GET, POST | Yes | Yes | No | Admin | No | Yes | Returns raw error message |
| 52 | `/api/governance/gap-assessment` (`src/app/api/governance/gap-assessment/route.ts`) | GET | Yes | No | No | Service/None | No | Yes | Returns raw error message |
| 53 | `/api/governance/institutional-blockers` (`src/app/api/governance/institutional-blockers/route.ts`) | GET | Yes | No | No | Service/None | No | Yes | Returns raw error message |
| 54 | `/api/governance/institutional-ratifications` (`src/app/api/governance/institutional-ratifications/route.ts`) | GET, POST | Yes | No | No | Admin | No | Yes | Missing Zod schema validation |
| 55 | `/api/governance/operations-dashboard` (`src/app/api/governance/operations-dashboard/route.ts`) | GET | Yes | No | No | Admin | No | Yes | Returns raw error message |
| 56 | `/api/governance/regional-evaluations` (`src/app/api/governance/regional-evaluations/route.ts`) | GET, POST | Yes | No | No | Admin | No | Yes | Missing Zod schema validation |
| 57 | `/api/governance/regional-operating-reviews` (`src/app/api/governance/regional-operating-reviews/route.ts`) | GET | Yes | No | No | Admin | No | Yes | Returns raw error message |
| 58 | `/api/governance/release-manifests` (`src/app/api/governance/release-manifests/route.ts`) | GET, POST | Yes | No | No | Admin | No | Yes | Missing Zod schema validation |
| 59 | `/api/governance/worker-outcomes` (`src/app/api/governance/worker-outcomes/route.ts`) | GET, POST | Yes | No | No | Admin | No | Yes | Missing Zod schema validation |
| 60 | `/api/health` (`src/app/api/health/route.ts`) | GET | No | No | No | Service/None | No | No | P3: Exposes Supabase project ref subdomain; GEMINI_MODEL fallback mismatch |
| 61 | `/api/incidents/lifecycle` (`src/app/api/incidents/lifecycle/route.ts`) | GET, POST | Yes | No | No | Admin | No | Yes | Missing Zod schema validation |
| 62 | `/api/institution/cohorts` (`src/app/api/institution/cohorts/route.ts`) | GET | Yes | No | No | Service/None | No | No | — |
| 63 | `/api/institution/cohorts/[id]/export` (`src/app/api/institution/cohorts/[id]/export/route.ts`) | GET | Yes | No | No | Service/None | Yes | Yes | Returns raw error message |
| 64 | `/api/institution/cohorts/[id]/participants` (`src/app/api/institution/cohorts/[id]/participants/route.ts`) | GET, POST | Yes | No | No | Service/None | No | No | Missing Zod schema validation |
| 65 | `/api/institution/cohorts/[id]/progress` (`src/app/api/institution/cohorts/[id]/progress/route.ts`) | POST | Yes | No | No | Service/None | No | No | Missing Zod schema validation |
| 66 | `/api/institution/credentials` (`src/app/api/institution/credentials/route.ts`) | GET, POST, PATCH | Yes | No | No | SSR | No | No | P0: Cross-institution IDOR on POST (issue) & PATCH (suspend/revoke) |
| 67 | `/api/institution/metrics` (`src/app/api/institution/metrics/route.ts`) | GET | Yes | No | No | Service/None | No | No | — |
| 68 | `/api/institution/onboarding` (`src/app/api/institution/onboarding/route.ts`) | GET, POST, PATCH | Yes | No | No | Admin | No | Yes | Missing Zod schema validation |
| 69 | `/api/institution/sandbox/verify` (`src/app/api/institution/sandbox/verify/route.ts`) | GET, POST | No | No | No | Service/None | No | No | Missing Zod schema validation |
| 70 | `/api/institution/signatories` (`src/app/api/institution/signatories/route.ts`) | GET, POST | Yes | No | No | Admin | No | Yes | P1: Null user.institutionId bypasses cross-institution guard (lines 21,61) |
| 71 | `/api/observability/ecosystem-dashboard` (`src/app/api/observability/ecosystem-dashboard/route.ts`) | GET | Yes | No | No | Service/None | No | Yes | Returns raw error message |
| 72 | `/api/observability/integrations` (`src/app/api/observability/integrations/route.ts`) | GET | Yes | No | No | Service/None | No | No | — |
| 73 | `/api/opportunity/feedback` (`src/app/api/opportunity/feedback/route.ts`) | GET, POST | Yes | No | No | Service/None | No | No | Missing Zod schema validation |
| 74 | `/api/partner/crm` (`src/app/api/partner/crm/route.ts`) | GET, POST | Yes | No | No | SSR | No | No | Missing Zod schema validation |
| 75 | `/api/payments/ledger` (`src/app/api/payments/ledger/route.ts`) | GET, POST | Yes | No | No | SSR | No | No | Missing Zod schema validation |
| 76 | `/api/pilot/metrics` (`src/app/api/pilot/metrics/route.ts`) | GET | Yes | No | No | Service/None | No | No | — |
| 77 | `/api/regional/sustained-operations` (`src/app/api/regional/sustained-operations/route.ts`) | GET | Yes | No | No | Service/None | No | Yes | Returns raw error message |
| 78 | `/api/regions/governance` (`src/app/api/regions/governance/route.ts`) | GET, POST, PATCH | Yes | No | No | Admin | No | Yes | Missing Zod schema validation |
| 79 | `/api/regions/launch-gates` (`src/app/api/regions/launch-gates/route.ts`) | GET, POST | Yes | No | No | Admin | No | Yes | Missing Zod schema validation |
| 80 | `/api/regions/lifecycle` (`src/app/api/regions/lifecycle/route.ts`) | GET, POST | Yes | No | No | Service/None | No | No | Missing Zod schema validation |
| 81 | `/api/regions/liquidity` (`src/app/api/regions/liquidity/route.ts`) | GET, POST | Yes | No | No | Admin | No | Yes | Missing Zod schema validation |
| 82 | `/api/regions/operations` (`src/app/api/regions/operations/route.ts`) | GET, POST, PATCH | Yes | No | No | Admin | No | Yes | Missing Zod schema validation |
| 83 | `/api/regions/siliguri/gates` (`src/app/api/regions/siliguri/gates/route.ts`) | GET, POST | Yes | No | No | Service/None | No | Yes | Missing Zod schema validation |
| 84 | `/api/reports/abuse` (`src/app/api/reports/abuse/route.ts`) | POST | Yes | No | No | Service/None | No | No | Missing Zod schema validation |
| 85 | `/api/reviews` (`src/app/api/reviews/route.ts`) | POST | Yes | Yes | No | SSR | No | No | — |
| 86 | `/api/staffing/cross-region` (`src/app/api/staffing/cross-region/route.ts`) | GET, POST, PATCH | Yes | No | No | SSR | No | No | P0/P1: Cross-contractor IDOR on GET & POST (organizationId not ownership-checked) |
| 87 | `/api/translate` (`src/app/api/translate/route.ts`) | POST | No | No | No | Service/None | No | Yes | Missing Zod schema validation |
| 88 | `/api/translate/detect` (`src/app/api/translate/detect/route.ts`) | POST | No | No | No | Service/None | No | Yes | Missing Zod schema validation |
| 89 | `/api/translate/feedback` (`src/app/api/translate/feedback/route.ts`) | POST | No | No | No | Service/None | No | Yes | P2: Unauthenticated POST without rate limit or Zod validation; raw err leak |
| 90 | `/api/translate/languages` (`src/app/api/translate/languages/route.ts`) | GET | No | No | No | Service/None | No | Yes | Returns raw error message |
| 91 | `/api/user/preferences` (`src/app/api/user/preferences/route.ts`) | GET, POST | Yes | No | No | SSR | Yes | Yes | Missing Zod schema validation |
| 92 | `/api/v1/interop/worker/[token]` (`src/app/api/v1/interop/worker/[token]/route.ts`) | GET | No | No | No | Service/None | No | No | — |
| 93 | `/api/v2/identity/export` (`src/app/api/v2/identity/export/route.ts`) | POST | Yes | No | Yes | Admin | Yes | Yes | Missing Zod schema validation |
| 94 | `/api/vendor/draft` (`src/app/api/vendor/draft/route.ts`) | GET, POST, DELETE | Yes | No | No | SSR | No | Yes | Missing Zod schema validation |
| 95 | `/api/vendor/profile` (`src/app/api/vendor/profile/route.ts`) | GET, POST | Yes | No | No | SSR | Yes | No | Missing Zod schema validation |
| 96 | `/api/voice/tts` (`src/app/api/voice/tts/route.ts`) | GET, POST | No | No | No | Service/None | Yes | No | P2: Unauthenticated POST without rate limit; raw err leak |
| 97 | `/api/worker/associations` (`src/app/api/worker/associations/route.ts`) | GET, POST | Yes | No | No | SSR | No | No | Missing Zod schema validation |
| 98 | `/api/worker/bookings/[id]` (`src/app/api/worker/bookings/[id]/route.ts`) | PATCH | Yes | Yes | No | SSR | No | No | — |
| 99 | `/api/worker/consent-audit` (`src/app/api/worker/consent-audit/route.ts`) | GET, POST | Yes | Yes | No | Admin | Yes | Yes | Returns raw error message |
| 100 | `/api/worker/dashboard` (`src/app/api/worker/dashboard/route.ts`) | GET | Yes | No | No | Service/None | Yes | No | — |
| 101 | `/api/worker/disputes` (`src/app/api/worker/disputes/route.ts`) | GET, POST | Yes | No | No | SSR | No | No | Missing Zod schema validation |
| 102 | `/api/worker/grievance` (`src/app/api/worker/grievance/route.ts`) | GET, POST, PATCH | Yes | Yes | Yes | Admin | No | Yes | Returns raw error message |
| 103 | `/api/worker/identity/export` (`src/app/api/worker/identity/export/route.ts`) | GET | Yes | No | Yes | SSR | Yes | No | — |
| 104 | `/api/worker/identity/grants` (`src/app/api/worker/identity/grants/route.ts`) | GET, POST, DELETE | Yes | No | No | SSR | No | No | Missing Zod schema validation |
| 105 | `/api/worker/impact-replication` (`src/app/api/worker/impact-replication/route.ts`) | GET | Yes | No | No | Service/None | No | Yes | Returns raw error message |
| 106 | `/api/worker/invitations` (`src/app/api/worker/invitations/route.ts`) | GET | Yes | No | No | Service/None | No | No | — |
| 107 | `/api/worker/invitations/[id]/respond` (`src/app/api/worker/invitations/[id]/respond/route.ts`) | POST | Yes | No | No | Service/None | No | No | Missing Zod schema validation |
| 108 | `/api/worker/onboarding/extract` (`src/app/api/worker/onboarding/extract/route.ts`) | POST | No | Yes | No | Service/None | No | No | P1: Unauthenticated & un-rate-limited paid Gemini API endpoint |
| 109 | `/api/worker/onboarding/save` (`src/app/api/worker/onboarding/save/route.ts`) | POST | Yes | Yes | No | Service/None | Yes | No | — |
| 110 | `/api/worker/opportunities` (`src/app/api/worker/opportunities/route.ts`) | GET, POST | Yes | No | No | SSR | No | No | P1: Broken DB column references (operating_city, experience_years, title_en) |
| 111 | `/api/worker/outcomes` (`src/app/api/worker/outcomes/route.ts`) | GET, POST, PATCH | Yes | No | No | Admin | No | Yes | Missing Zod schema validation |
| 112 | `/api/worker/payouts` (`src/app/api/worker/payouts/route.ts`) | GET, POST, PATCH | Yes | Yes | Yes | Admin | Yes | Yes | Returns raw error message |
| 113 | `/api/worker/portfolio` (`src/app/api/worker/portfolio/route.ts`) | POST, DELETE | Yes | Yes | No | SSR | No | No | — |
| 114 | `/api/worker/portfolio/upload` (`src/app/api/worker/portfolio/upload/route.ts`) | POST | Yes | No | No | SSR | Yes | No | P2: WEBP buffer.length<8 bounds bug, fallback w-pro-01, raw storage err leak |
| 115 | `/api/worker/profile` (`src/app/api/worker/profile/route.ts`) | POST, PATCH | Yes | Yes | No | Service/None | Yes | No | — |
| 116 | `/api/worker/profile/correction` (`src/app/api/worker/profile/correction/route.ts`) | POST | Yes | No | No | Service/None | No | No | Missing Zod schema validation |
| 117 | `/api/worker/skills` (`src/app/api/worker/skills/route.ts`) | POST, DELETE | Yes | Yes | No | SSR | No | No | — |
| 118 | `/api/worker/support` (`src/app/api/worker/support/route.ts`) | GET, POST, PATCH | Yes | No | No | Admin | No | Yes | Missing Zod schema validation |
| 119 | `/api/workers` (`src/app/api/workers/route.ts`) | GET | No | No | No | Service/None | No | No | P1: Live Supabase branch ignores categorySlug, subcategory, phoneVerificationStatus, skill filters |
