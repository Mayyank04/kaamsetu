# KAAMSETU 2.0 — SERVICE-ROLE (`createAdminClient`) AUDIT (PHASE 05)

**Branch:** `upgrade/05-authorization-isolation`  
**Total Files Referencing `createAdminClient()`:** 66 (43 API routes + 23 server-only services/libraries, including `src/lib/supabase/admin.ts` definition).

## 1. Boundary & Least-Privilege Guarantees

1. **Server-Only Import Barrier:** `src/lib/supabase/admin.ts` enforces `assertServerOnly("src/lib/supabase/admin")` and is verified by `npm run check:boundaries` (0 client imports across 489 files / 67 client modules).
2. **Production Fail-Closed Key Check:** `createAdminClient()` throws `ConfigurationError` in `NODE_ENV=production` whenever `SUPABASE_SERVICE_ROLE_KEY` is absent.
3. **Compensating Server Authorization:** Because the service-role key bypasses PostgreSQL RLS, every caller MUST enforce authoritative server-side authentication, role checks, and object/tenant ownership BEFORE invoking `createAdminClient()`.
4. **Phase 05 Hardening Applied to Service-Role Callers:**
   - `src/app/api/ecosystem/ondc/route.ts`: Fail-closed Ed25519 signature verification + replay protection; truthful `signature_verified` flag.
   - `src/lib/institution/credential-service.ts` + `src/app/api/institution/credentials/route.ts`: Enforced `requireOwnedInstitution` + `requireInstitutionCohortOwnership` + DB-scoped `.eq("institution_id", expectedInstitutionId)` on suspend/revoke + fail-closed signing key in production.
   - `src/app/api/institution/signatories/route.ts`: Replaced nullable `user.institutionId &&` check with `requireOwnedInstitution()`.
   - `src/app/api/worker/outcomes/route.ts`: Added `requireInstitutionCohortOwnership` on GET/POST/PATCH and `requireOwnedWorkerProfile` for worker opt-in.
   - `src/app/api/v2/identity/export/route.ts`: Added missing `.eq("organization_id", callerOrgId)` filter on contractor roster check + removed `!user.isDemo` bypass.
   - `src/app/api/worker/consent-audit/route.ts`: Added cohort ownership + enrollment verification for institution POST/GET.
   - `src/app/api/disputes/moderation/route.ts`: Fixed unfiltered `GET` query that previously dumped all workers when `?workerProfileId=` was omitted.
   - `src/lib/billing/payment-transparency-service.ts` caller (`src/app/api/payments/ledger/route.ts`): Enforced worker/contractor roster/admin scoping + zero-commission invariant.
   - `src/lib/opportunity/cross-region-staffing.ts` caller (`src/app/api/staffing/cross-region/route.ts`): Enforced `requireContractor()` + `requireOwnedContractorOrg()` on GET & POST.
   - `src/lib/opportunity/feedback-service.ts` caller (`src/app/api/opportunity/feedback/route.ts`): Added `requireAuthenticatedUser()` + reporter scoping on GET.

## 2. Complete Inventory of All 66 `createAdminClient()` Call Sites

| # | File | Line(s) | Category | Compensating Server Guard / Caller Enforcement | Audit Verdict |
|---|---|---|---|---|---|
| 1 | `src/app/api/analytics/provenance/route.ts` | 10, 72 | API Route | requireAdmin | PASS |
| 2 | `src/app/api/auth/health/route.ts` | 157 | Auth Lifecycle API | Public auth endpoint (rate-limited, proof/password/token verified) | PASS |
| 3 | `src/app/api/auth/login/route.ts` | 116 | Auth Lifecycle API | Public auth endpoint (rate-limited, proof/password/token verified) | PASS |
| 4 | `src/app/api/auth/password/reset/route.ts` | 75 | Auth Lifecycle API | Public auth endpoint (rate-limited, proof/password/token verified) | PASS |
| 5 | `src/app/api/auth/register/route.ts` | 188 | Auth Lifecycle API | Public auth endpoint (rate-limited, proof/password/token verified) | PASS |
| 6 | `src/app/api/billing/exceptions/route.ts` | 10, 33 | API Route | requireAdmin | PASS |
| 7 | `src/app/api/billing/gst-ledger/route.ts` | 42 | API Route | requireAdmin, requireAuthenticatedUser, requireOwnedContractorOrg | PASS |
| 8 | `src/app/api/contractor/success/route.ts` | 14, 89 | API Route | requireAuthenticatedUser, requireOwnedContractorOrg | PASS |
| 9 | `src/app/api/disputes/moderation/route.ts` | 48, 73, 154 | API Route | requireAuthenticatedUser, requireOwnedWorkerProfile, requireModerator | PASS |
| 10 | `src/app/api/ecosystem/ondc/onboarding/route.ts` | 15, 77 | API Route | requireAdmin | PASS |
| 11 | `src/app/api/ecosystem/ondc/route.ts` | 90 | External Gateway API | Ed25519 signature + 300s freshness + replay idempotency (Phase 05 hardened) | PASS (Hardened) |
| 12 | `src/app/api/ecosystem/onest/route.ts` | 34 | API Route | requireAdmin | PASS |
| 13 | `src/app/api/enterprise/pilot/route.ts` | 15 | API Route | requireAdmin | PASS |
| 14 | `src/app/api/enterprise/sync/route.ts` | 42 | API Route | requireAdmin | PASS |
| 15 | `src/app/api/evidence/verification/route.ts` | 14, 47 | API Route | requireAdmin | PASS |
| 16 | `src/app/api/finance/readiness/route.ts` | 57, 82 | API Route | requireAdmin | PASS |
| 17 | `src/app/api/finance/tool-financing/route.ts` | 21, 111 | API Route | requireAdmin | PASS |
| 18 | `src/app/api/governance/attestations/route.ts` | 15, 49 | API Route | requireAdmin | PASS |
| 19 | `src/app/api/governance/claim-reconciliations/route.ts` | 10 | API Route | requireAdmin | PASS |
| 20 | `src/app/api/governance/disputes/route.ts` | 19, 61 | API Route | requireAuthenticatedUser, requireModerator, requireOwnedWorkerProfile | PASS |
| 21 | `src/app/api/governance/evidence-registry/route.ts` | 22, 97 | API Route | requireAuthenticatedUser, requireAdmin | PASS |
| 22 | `src/app/api/governance/financial-settlement/route.ts` | 35, 122 | API Route | requireAdmin | PASS |
| 23 | `src/app/api/governance/institutional-ratifications/route.ts` | 17, 71 | API Route | requireAdmin | PASS |
| 24 | `src/app/api/governance/operations-dashboard/route.ts` | 25 | API Route | requireAdmin | PASS |
| 25 | `src/app/api/governance/regional-evaluations/route.ts` | 15, 91 | API Route | requireAdmin | PASS |
| 26 | `src/app/api/governance/regional-operating-reviews/route.ts` | 13 | API Route | requireAdmin | PASS |
| 27 | `src/app/api/governance/release-manifests/route.ts` | 14, 74 | API Route | requireAdmin | PASS |
| 28 | `src/app/api/governance/worker-outcomes/route.ts` | 17, 86 | API Route | requireAdmin | PASS |
| 29 | `src/app/api/incidents/lifecycle/route.ts` | 10, 33 | API Route | requireAdmin | PASS |
| 30 | `src/app/api/institution/credentials/route.ts` | 113 | API Route | requireAuthenticatedUser, requireInstitution, requireInstitutionCohortOwnership, requireOwnedInstitution, requireOwnedWorkerProfile | PASS |
| 31 | `src/app/api/institution/onboarding/route.ts` | 15, 62, 102 | API Route | requireAdmin | PASS |
| 32 | `src/app/api/institution/signatories/route.ts` | 34 | API Route | requireInstitution, requireOwnedInstitution | PASS |
| 33 | `src/app/api/payments/ledger/route.ts` | 65, 121 | API Route | requireAuthenticatedUser, requireContractor, requireOwnedContractorOrg, requireOwnedWorkerProfile | PASS |
| 34 | `src/app/api/regions/governance/route.ts` | 13, 36, 60 | API Route | requireAdmin | PASS |
| 35 | `src/app/api/regions/launch-gates/route.ts` | 14, 44 | API Route | requireAdmin | PASS |
| 36 | `src/app/api/regions/liquidity/route.ts` | 10, 55 | API Route | requireAdmin | PASS |
| 37 | `src/app/api/regions/operations/route.ts` | 30 | API Route | requireAdmin | PASS |
| 38 | `src/app/api/v2/identity/export/route.ts` | 74, 103, 148 | API Route | requireAuthenticatedUser, requireOwnedWorkerProfile, requireInstitutionCohortOwnership, requireOwnedContractorOrg | PASS |
| 39 | `src/app/api/worker/consent-audit/route.ts` | 46, 71, 86, 139, 177 | API Route | requireAuthenticatedUser, requireOwnedWorkerProfile, requireInstitution, requireInstitutionCohortOwnership | PASS |
| 40 | `src/app/api/worker/grievance/route.ts` | 67 | API Route | requireAuthenticatedUser, requireWorker, requireOwnedWorkerProfile, requireModerator | PASS |
| 41 | `src/app/api/worker/outcomes/route.ts` | 26, 78, 143 | API Route | requireAuthenticatedUser, requireInstitution, requireInstitutionCohortOwnership, requireOwnedWorkerProfile | PASS |
| 42 | `src/app/api/worker/payouts/route.ts` | 48, 186, 303 | API Route | requireAuthenticatedUser, requireContractor, requireOwnedWorkerProfile, requireOwnedContractorOrg | PASS |
| 43 | `src/app/api/worker/support/route.ts` | 18, 75, 134 | API Route | requireAuthenticatedUser, requireModerator, requireOwnedWorkerProfile | PASS |
| 44 | `src/lib/auth/otp-service.ts` | 493, 711, 779, 948, 1120, 1378 | Auth Service | Server-only auth/session/OTP/MFA persistence | PASS |
| 45 | `src/lib/auth/server.ts` | 247 | Auth Service | Server-only auth/session/OTP/MFA persistence | PASS |
| 46 | `src/lib/billing/financial-reconciliation-service.ts` | 91 | Billing Service | Called from /api/billing/gst-ledger (requireOwnedContractorOrg / requireAdmin) | PASS |
| 47 | `src/lib/billing/payment-transparency-service.ts` | 53, 90, 122 | Billing Service | Called from /api/payments/ledger (worker/contractor roster/admin + 0% commission) | PASS (Hardened) |
| 48 | `src/lib/crm/partner-service.ts` | 40, 78, 108 | Admin Governance Service | Called strictly from requireAdmin() governance endpoints | PASS |
| 49 | `src/lib/disputes/dispute-service.ts` | 42, 82, 106, 147 | Disputes Service | Called from /api/worker/disputes & /api/worker/grievance (requireOwnedWorkerProfile / requireModerator) | PASS |
| 50 | `src/lib/disputes/grievance-service.ts` | 44, 128 | Disputes Service | Called from /api/worker/disputes & /api/worker/grievance (requireOwnedWorkerProfile / requireModerator) | PASS |
| 51 | `src/lib/institution/credential-interop-service.ts` | 44, 88 | Institution Service | Called from /api/institution/signatories (requireOwnedInstitution) | PASS (Hardened) |
| 52 | `src/lib/institution/credential-service.ts` | 82, 148, 237, 270, 305, 342 | Institution Service | Callers enforce requireOwnedInstitution + cohort ownership; suspend/revoke DB-scoped | PASS (Hardened) |
| 53 | `src/lib/interop/identity-access-service.ts` | 60, 98, 134 | Interop Service | Scoped by worker-issued revocable bearer token or admin | PASS |
| 54 | `src/lib/interop/identity-interop-v2-2.ts` | 186 | Interop Service | Scoped by worker-issued revocable bearer token or admin | PASS |
| 55 | `src/lib/interop/identity-interop-v2.ts` | 114, 190 | Interop Service | Scoped by worker-issued revocable bearer token or admin | PASS |
| 56 | `src/lib/observability/telemetry-service.ts` | 127 | Observability Service | Server-side redacted telemetry persistence | PASS |
| 57 | `src/lib/opportunity/cross-region-staffing.ts` | 41, 84, 133, 157 | Staffing Service | Called from /api/staffing/cross-region (requireOwnedContractorOrg / requireWorker) | PASS (Hardened) |
| 58 | `src/lib/opportunity/feedback-service.ts` | 21, 55, 79 | Feedback Service | Called from /api/opportunity/feedback (requireAuthenticatedUser + reporter scope) | PASS (Hardened) |
| 59 | `src/lib/regions/regional-lifecycle-service.ts` | 49, 113 | Admin Governance Service | Called strictly from requireAdmin() governance endpoints | PASS |
| 60 | `src/lib/regions/regional-operations-service.ts` | 73, 118, 168, 248 | Admin Governance Service | Called strictly from requireAdmin() governance endpoints | PASS |
| 61 | `src/lib/regions/regional-service.ts` | 57, 79 | Admin Governance Service | Called strictly from requireAdmin() governance endpoints | PASS |
| 62 | `src/lib/security/rate-limiter.ts` | 202, 474, 644 | Security Service | HMAC-hashed rate limit RPCs (no client exposure) | PASS |
| 63 | `src/lib/supabase/admin.ts` | 14 | Factory | assertServerOnly + prod ConfigurationError fail-closed | PASS (Core) |
| 64 | `src/server/auth/account-security.ts` | 64, 121, 165, 264, 375, 421, 457, 503, 580, 628, 682, 775 | Auth Service | Server-only auth/session/OTP/MFA persistence | PASS |
| 65 | `src/server/auth/session-store.ts` | 106, 188, 252, 310, 346, 385 | Auth Service | Server-only auth/session/OTP/MFA persistence | PASS |
| 66 | `src/server/services/onboarding.service.ts` | 136 | Onboarding Service | Called from /api/worker/onboarding/save (worker/admin role only, user.id derived) | PASS (Hardened) |
