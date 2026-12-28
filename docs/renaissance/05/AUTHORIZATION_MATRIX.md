# KAAMSETU 2.0 — COMPLETE AUTHORIZATION MATRIX (PHASE 05)

**Branch:** `upgrade/05-authorization-isolation`  
**Coverage:** 132 API Route Handlers, 27 Next.js Pages, Middleware Boundary Rules, Database RLS (124/124 tables), and Privileged Actions.

## 1. Role Hierarchy & Authoritative Resolution Rules

- **Authoritative Source of Truth:** `public.profiles.role` (PostgreSQL enum `app_role`: `worker`, `customer`, `contractor`, `institution`, `vendor`, `admin`).
- **Zero `user_metadata` Trust:** Client-editable `auth.users.user_metadata` is **never** consulted for authorization in `src/lib/auth/server.ts`, `src/app/api/auth/login/route.ts`, `src/lib/supabase/middleware.ts`, or `src/middleware.ts`.
- **Standardized Error Contract:**
  - `401 UNAUTHENTICATED`: Missing, expired, invalid, or revoked session.
  - `403 FORBIDDEN`: Valid session lacking required role, MFA verification (for privileged admin accounts), or tenant/object ownership.
  - `404 NOT_FOUND`: Resource missing or hidden across tenant boundaries (e.g., cross-org project crews, cross-institution credential mutation) so resource existence is never leaked.
- **Middleware Exclusion Rule:** `src/middleware.ts` intentionally excludes `/api/*` from browser redirect middleware so every API handler enforces fine-grained JSON HTTP `401`/`403`/`404` responses independently.

## 2. Page-Level Authorization Matrix (All 27 Next.js Pages)

| Page Route | Access Policy | Middleware Gate | Server Component Gate | Wrong-Role Behavior |
|---|---|---|---|---|
| `/` | Public | Pass-through | Public marketplace landing | N/A |
| `/about` | Public | Pass-through | Public static page | N/A |
| `/how-it-works` | Public | Pass-through | Public static page | N/A |
| `/privacy` | Public | Pass-through | Public legal policy | N/A |
| `/terms` | Public | Pass-through | Public legal terms | N/A |
| `/offline` | Public | Pass-through | PWA offline fallback | N/A |
| `/explore` | Public | Pass-through | Published professionals only | N/A |
| `/explore-professions` | Public | Pass-through | Published profession taxonomy | N/A |
| `/find-professionals` | Public | Pass-through | Published directory only | N/A |
| `/translate` | Public | Pass-through | Multilingual utility | N/A |
| `/profile/[slug]` | Public (published profiles) | Pass-through | Published worker profile view | 404 if unpublished/missing |
| `/worker/[slug]` | Public (published profiles) | Pass-through (does not block /worker/[slug]) | Published worker profile view | 404 if unpublished/missing |
| `/verify/[registryId]` | Public credential verifier | Pass-through | Signed public credential check | Shows invalid/not found |
| `/onboarding` | Public / Worker signup | Pass-through | Unified OTP signup + draft | N/A |
| `/onboarding/voice` | Public / Worker voice onboarding | Pass-through | Voice onboarding entry | N/A |
| `/login` | Guest-only | Redirects authenticated to role dashboard | Canonical login form | Redirects to role dashboard |
| `/auth/login` | Guest-only | Redirects authenticated to role dashboard | Canonical login form | Redirects to role dashboard |
| `/signup` | Guest-only | Redirects authenticated to role dashboard | Canonical signup form | Redirects to role dashboard |
| `/auth/register` | Guest-only | Redirects authenticated to role dashboard | Canonical signup form | Redirects to role dashboard |
| `/auth/forgot-password` | Public | Pass-through | Phone OTP password reset | N/A |
| `/account/security` | Authenticated (all 6 roles) | Redirects unauthenticated -> /login | Session/MFA/email/password security | 401 -> /login |
| `/dashboard` | worker | admin | Redirects unauthenticated -> /login | Server auth + role check (Phase 05 fixed) | Redirects to own role dashboard |
| `/bookings` | Authenticated | Redirects unauthenticated -> /login | User bookings scoped to user.id | 401 -> /login |
| `/customer/bookings` | Authenticated | Redirects unauthenticated -> /login | getAuthenticatedSession() -> user.id bookings | 401 -> /login |
| `/contractor/dashboard` | contractor | admin | Auth + trustedRole check (Phase 05 fixed) | Server auth + role check (Phase 05 fixed) | Redirects to own role dashboard |
| `/institution/dashboard` | institution | admin | Auth + trustedRole check (Phase 05 fixed) | Server auth + owned institution only (Phase 05 fixed) | Redirects to own role dashboard |
| `/vendor/dashboard` | vendor | admin | Auth + trustedRole check (Phase 05 fixed) | Server auth + role check (Phase 05 fixed) | Redirects to own role dashboard |

## 3. Complete API Endpoint Authorization Matrix (All 132 Route Handlers — Middleware-Excluded)

| # | Route | Methods | Allowed Roles / Auth Mechanism | Server Guards Detected | Uses Service Role | Object / Tenant Scope & Notes | Status |
|---|---|---|---|---|---|---|---|
| 1 | `/api/ai/extract-skill` | `POST` | Public (read-only / stateless helper) | `public/custom` | No | Published public catalog, geo/translation/voice helpers | VERIFIED |
| 2 | `/api/analytics/provenance` | `GET, POST` | admin (MFA-enforced if enabled) | `requireAdmin` | Yes (audited) | Platform administration & governance | VERIFIED |
| 3 | `/api/auth/account/status` | `POST` | Self (suspend/delete with reauth) | admin (any) | `requireAuthenticatedUser, requireAdmin` | No | Account lifecycle & global session revocation | VERIFIED |
| 4 | `/api/auth/email/change/confirm` | `POST` | Authenticated Self (all 6 roles) | `requireAuthenticatedUser` | No | Own sessions, MFA, password, email change, reauth | VERIFIED |
| 5 | `/api/auth/email/change/request` | `POST` | Authenticated Self (all 6 roles) | `requireAuthenticatedUser` | No | Own sessions, MFA, password, email change, reauth | VERIFIED |
| 6 | `/api/auth/health` | `GET` | Public Auth Lifecycle (rate-limited) | `public/custom` | Yes (audited) | Self-service OTP/login/register/logout/reset/MFA-verify/health | VERIFIED |
| 7 | `/api/auth/login` | `POST` | Public Auth Lifecycle (rate-limited) | `public/custom` | Yes (audited) | Self-service OTP/login/register/logout/reset/MFA-verify/health | VERIFIED |
| 8 | `/api/auth/logout` | `POST` | Public Auth Lifecycle (rate-limited) | `public/custom` | No | Self-service OTP/login/register/logout/reset/MFA-verify/health | VERIFIED |
| 9 | `/api/auth/me` | `GET` | Public Auth Lifecycle (rate-limited) | `getAuthenticatedSession` | No | Self-service OTP/login/register/logout/reset/MFA-verify/health | VERIFIED |
| 10 | `/api/auth/mfa/disable` | `POST` | Authenticated Self (all 6 roles) | `requireAuthenticatedUser` | No | Own sessions, MFA, password, email change, reauth | VERIFIED |
| 11 | `/api/auth/mfa/enable` | `POST` | Authenticated Self (all 6 roles) | `requireAuthenticatedUser` | No | Own sessions, MFA, password, email change, reauth | VERIFIED |
| 12 | `/api/auth/mfa/enroll` | `GET, POST` | Authenticated Self (all 6 roles) | `requireAuthenticatedUser` | No | Own sessions, MFA, password, email change, reauth | VERIFIED |
| 13 | `/api/auth/mfa/recovery-codes` | `POST` | Authenticated Self (all 6 roles) | `requireAuthenticatedUser` | No | Own sessions, MFA, password, email change, reauth | VERIFIED |
| 14 | `/api/auth/mfa/verify` | `POST` | Public Auth Lifecycle (rate-limited) | `public/custom` | No | Self-service OTP/login/register/logout/reset/MFA-verify/health | VERIFIED |
| 15 | `/api/auth/otp/send` | `POST` | Public Auth Lifecycle (rate-limited) | `public/custom` | No | Self-service OTP/login/register/logout/reset/MFA-verify/health | VERIFIED |
| 16 | `/api/auth/otp/verify` | `POST` | Public Auth Lifecycle (rate-limited) | `public/custom` | No | Self-service OTP/login/register/logout/reset/MFA-verify/health | VERIFIED |
| 17 | `/api/auth/password/change` | `POST` | Authenticated Self (all 6 roles) | `requireAuthenticatedUser` | No | Own sessions, MFA, password, email change, reauth | VERIFIED |
| 18 | `/api/auth/password/reset` | `POST` | Public Auth Lifecycle (rate-limited) | `public/custom` | Yes (audited) | Self-service OTP/login/register/logout/reset/MFA-verify/health | VERIFIED |
| 19 | `/api/auth/persona` | `POST` | None (410 Gone) | `public/custom` | No | Decommissioned demo persona auth | VERIFIED |
| 20 | `/api/auth/reauthenticate` | `POST` | Authenticated Self (all 6 roles) | `requireAuthenticatedUser` | No | Own sessions, MFA, password, email change, reauth | VERIFIED |
| 21 | `/api/auth/register` | `POST` | Public Auth Lifecycle (rate-limited) | `public/custom` | Yes (audited) | Self-service OTP/login/register/logout/reset/MFA-verify/health | VERIFIED |
| 22 | `/api/auth/sessions/[id]` | `DELETE` | Authenticated Self (all 6 roles) | `requireAuthenticatedUser` | No | Own sessions, MFA, password, email change, reauth | VERIFIED |
| 23 | `/api/auth/sessions` | `GET` | Authenticated Self (all 6 roles) | `requireAuthenticatedUser` | No | Own sessions, MFA, password, email change, reauth | VERIFIED |
| 24 | `/api/billing/exceptions` | `GET, POST` | admin (MFA-enforced if enabled) | `requireAdmin` | Yes (audited) | Platform administration & governance | VERIFIED |
| 25 | `/api/billing/gst-ledger` | `GET, POST` | GET: contractor (own org) / admin; POST: admin | `requireAdmin, requireAuthenticatedUser, requireOwnedContractorOrg` | Yes (audited) | requireOwnedContractorOrg + requireAdmin | VERIFIED |
| 26 | `/api/bookings/[id]/status` | `PATCH` | Booking customer | assigned worker | admin | `requireAuthenticatedUser` | No | Participant ownership + canonical state machine (Phase 05 fixed) | VERIFIED |
| 27 | `/api/bookings` | `POST` | Authenticated (non-self) | `requireAuthenticatedUser` | No | Anti-self-booking + Class B geo + 0% commission (Phase 05 fixed) | VERIFIED |
| 28 | `/api/categories` | `GET` | Public (read-only / stateless helper) | `public/custom` | No | Published public catalog, geo/translation/voice helpers | VERIFIED |
| 29 | `/api/contractor/billing/cancel` | `POST` | contractor (own org) | admin | `requireContractor` | No | Derived from user.id -> contractor_organizations.owner_id | VERIFIED |
| 30 | `/api/contractor/billing/history` | `GET` | contractor (own org) | admin | `requireContractor` | No | Derived from user.id -> contractor_organizations.owner_id | VERIFIED |
| 31 | `/api/contractor/billing/order` | `POST` | contractor (own org) | admin | `requireContractor` | No | Derived from user.id -> contractor_organizations.owner_id | VERIFIED |
| 32 | `/api/contractor/billing/verify` | `POST` | contractor (own org) | admin | `requireContractor` | No | Derived from user.id -> contractor_organizations.owner_id | VERIFIED |
| 33 | `/api/contractor/billing/webhook` | `POST` | Signed Webhook (HMAC + 300s replay) | `verifyWebhookSignature` | No | Payment gateway signature & idempotency | VERIFIED |
| 34 | `/api/contractor/invitations` | `GET, POST` | contractor (own org) | admin | `requireContractor` | No | Derived from user.id -> contractor_organizations.owner_id | VERIFIED |
| 35 | `/api/contractor/opportunities` | `GET, POST` | contractor (own org) | admin | `requireContractor` | No | Derived from user.id -> contractor_organizations.owner_id | VERIFIED |
| 36 | `/api/contractor/organization` | `GET, POST` | contractor (own org) | admin | `requireContractor` | No | Derived from user.id -> contractor_organizations.owner_id | VERIFIED |
| 37 | `/api/contractor/projects/[id]/crew` | `GET, POST, DELETE` | contractor (own project & roster) | admin | `requireContractor` | No | Owner_id + org roster verification; 404 on cross-org (Phase 05 fixed) | VERIFIED |
| 38 | `/api/contractor/projects/match` | `POST` | contractor (own org) | admin | `requireContractor` | No | Derived from user.id -> contractor_organizations.owner_id | VERIFIED |
| 39 | `/api/contractor/projects` | `GET, POST` | contractor (own org) | admin | `requireContractor` | No | Derived from user.id -> contractor_organizations.owner_id | VERIFIED |
| 40 | `/api/contractor/subscription` | `GET, POST` | contractor (own org) | admin | `requireContractor` | No | Derived from user.id -> contractor_organizations.owner_id | VERIFIED |
| 41 | `/api/contractor/success` | `GET, POST` | contractor (own org) | admin | `requireAuthenticatedUser, requireOwnedContractorOrg` | Yes (audited) | requireOwnedContractorOrg (hardened Phase 05) | VERIFIED |
| 42 | `/api/contractor/workforce` | `GET, POST, DELETE` | contractor (own org) | admin | `requireContractor` | No | Derived from user.id -> contractor_organizations.owner_id | VERIFIED |
| 43 | `/api/customer/bookings` | `GET` | customer | contractor | `requireCustomerOrContractor` | No | Derived strictly from user.id | VERIFIED |
| 44 | `/api/disputes/moderation` | `GET, POST, PATCH` | GET/POST: worker (own) | moderator/admin; PATCH: moderator/admin | `requireAuthenticatedUser, requireOwnedWorkerProfile, requireModerator` | Yes (audited) | Scoped worker_profile_id fix (Phase 05 fixed) | VERIFIED |
| 45 | `/api/ecosystem/ondc/onboarding` | `GET, POST` | admin (MFA-enforced if enabled) | `requireAdmin` | Yes (audited) | Platform administration & governance | VERIFIED |
| 46 | `/api/ecosystem/ondc` | `POST, GET` | GET: Public metadata; POST: Ed25519 Signed ONDC BPP | `verifyIncomingSignature` | Yes (audited) | Fail-closed Ed25519 + replay idempotency (Phase 05 fixed) | VERIFIED |
| 47 | `/api/ecosystem/onest/readiness` | `GET, POST` | admin (MFA-enforced if enabled) | `requireAdmin` | No | Platform administration & governance | VERIFIED |
| 48 | `/api/ecosystem/onest` | `POST, GET` | admin (MFA-enforced if enabled) | `requireAdmin` | Yes (audited) | Platform administration & governance | VERIFIED |
| 49 | `/api/enterprise/pilot` | `GET, POST` | admin (MFA-enforced if enabled) | `requireAdmin` | Yes (audited) | Platform administration & governance | VERIFIED |
| 50 | `/api/enterprise/sync` | `POST, GET` | admin (MFA-enforced if enabled) | `requireAdmin` | Yes (audited) | Platform administration & governance | VERIFIED |
| 51 | `/api/evidence/verification` | `GET, POST` | admin (MFA-enforced if enabled) | `requireAdmin` | Yes (audited) | Platform administration & governance | VERIFIED |
| 52 | `/api/finance/readiness` | `GET, POST` | admin (MFA-enforced if enabled) | `requireAdmin` | Yes (audited) | Platform administration & governance | VERIFIED |
| 53 | `/api/finance/tool-financing` | `GET, POST` | admin (MFA-enforced if enabled) | `requireAdmin` | Yes (audited) | Platform administration & governance | VERIFIED |
| 54 | `/api/geo/custom-locality` | `POST` | Public (read-only / stateless helper) | `getAuthenticatedSession` | No | Published public catalog, geo/translation/voice helpers | VERIFIED |
| 55 | `/api/geo/districts` | `GET` | Public (read-only / stateless helper) | `public/custom` | No | Published public catalog, geo/translation/voice helpers | VERIFIED |
| 56 | `/api/geo/lookup` | `GET` | Public (read-only / stateless helper) | `public/custom` | No | Published public catalog, geo/translation/voice helpers | VERIFIED |
| 57 | `/api/geo/states` | `GET` | Public (read-only / stateless helper) | `public/custom` | No | Published public catalog, geo/translation/voice helpers | VERIFIED |
| 58 | `/api/geo/validate` | `POST` | Public (read-only / stateless helper) | `public/custom` | No | Published public catalog, geo/translation/voice helpers | VERIFIED |
| 59 | `/api/governance/attestations` | `GET, POST` | admin (MFA-enforced if enabled) | `requireAdmin` | Yes (audited) | Platform administration & governance | VERIFIED |
| 60 | `/api/governance/claim-reconciliations` | `GET` | admin (MFA-enforced if enabled) | `requireAdmin` | Yes (audited) | Platform administration & governance | VERIFIED |
| 61 | `/api/governance/class-a-readiness` | `GET` | admin (MFA-enforced if enabled) | `requireAdmin` | No | Platform administration & governance | VERIFIED |
| 62 | `/api/governance/disputes` | `GET, POST` | GET/POST: worker (own) | moderator/admin; transition: moderator/admin | `requireAuthenticatedUser, requireModerator, requireOwnedWorkerProfile` | Yes (audited) | requireOwnedWorkerProfile / requireModerator | VERIFIED |
| 63 | `/api/governance/evidence-registry` | `GET, POST` | GET: auth (public-safe) / admin (all); POST: admin | `requireAuthenticatedUser, requireAdmin` | Yes (audited) | Classification filter + requireAdmin | VERIFIED |
| 64 | `/api/governance/financial-settlement` | `GET, POST` | admin (MFA-enforced if enabled) | `requireAdmin` | Yes (audited) | Platform administration & governance | VERIFIED |
| 65 | `/api/governance/gap-assessment` | `GET` | admin (MFA-enforced if enabled) | `requireAdmin` | No | Platform administration & governance | VERIFIED |
| 66 | `/api/governance/institutional-blockers` | `GET` | admin (MFA-enforced if enabled) | `requireAdmin` | No | Platform administration & governance | VERIFIED |
| 67 | `/api/governance/institutional-ratifications` | `GET, POST` | admin (MFA-enforced if enabled) | `requireAdmin` | Yes (audited) | Platform administration & governance | VERIFIED |
| 68 | `/api/governance/operations-dashboard` | `GET` | admin (MFA-enforced if enabled) | `requireAdmin` | Yes (audited) | Platform administration & governance | VERIFIED |
| 69 | `/api/governance/regional-evaluations` | `GET, POST` | admin (MFA-enforced if enabled) | `requireAdmin` | Yes (audited) | Platform administration & governance | VERIFIED |
| 70 | `/api/governance/regional-operating-reviews` | `GET` | admin (MFA-enforced if enabled) | `requireAdmin` | Yes (audited) | Platform administration & governance | VERIFIED |
| 71 | `/api/governance/release-manifests` | `GET, POST` | admin (MFA-enforced if enabled) | `requireAdmin` | Yes (audited) | Platform administration & governance | VERIFIED |
| 72 | `/api/governance/worker-outcomes` | `GET, POST` | admin (MFA-enforced if enabled) | `requireAdmin` | Yes (audited) | Platform administration & governance | VERIFIED |
| 73 | `/api/health` | `GET` | Public (read-only / stateless helper) | `public/custom` | No | Published public catalog, geo/translation/voice helpers | VERIFIED |
| 74 | `/api/incidents/lifecycle` | `GET, POST` | admin (MFA-enforced if enabled) | `requireAdmin` | Yes (audited) | Platform administration & governance | VERIFIED |
| 75 | `/api/institution/cohorts/[id]/export` | `GET` | institution (own cohort) | admin | `requireInstitutionCohortOwnership` | No | requireInstitutionCohortOwnership + consent masking | VERIFIED |
| 76 | `/api/institution/cohorts/[id]/participants` | `GET, POST` | GET: inst(own cohort)/admin; POST: worker(own) | inst(own cohort)/admin | `requireAuthenticatedUser, requireInstitutionCohortOwnership, requireOwnedWorkerProfile` | No | requireOwnedWorkerProfile / requireInstitutionCohortOwnership | VERIFIED |
| 77 | `/api/institution/cohorts/[id]/progress` | `POST` | institution (own cohort) | admin | `requireInstitutionCohortOwnership` | No | requireInstitutionCohortOwnership + participant check (Phase 05 fixed) | VERIFIED |
| 78 | `/api/institution/cohorts` | `GET` | institution (own) | admin | `requireInstitution, requireOwnedInstitution` | No | requireOwnedInstitution; removed institutions[0] leak (Phase 05 fixed) | VERIFIED |
| 79 | `/api/institution/credentials` | `GET, POST, PATCH` | GET: worker(own)/inst(own)/admin; POST/PATCH: inst(own)/admin | `requireAuthenticatedUser, requireInstitution, requireInstitutionCohortOwnership, requireOwnedInstitution, requireOwnedWorkerProfile` | Yes (audited) | requireOwnedInstitution + cohort + credential scope (Phase 05 fixed) | VERIFIED |
| 80 | `/api/institution/metrics` | `GET` | institution (own only) | admin (all) | `requireInstitution` | No | Scoped strictly to user.institutionId (Phase 05 fixed) | VERIFIED |
| 81 | `/api/institution/onboarding` | `GET, POST, PATCH` | admin (MFA-enforced if enabled) | `requireAdmin` | Yes (audited) | Platform administration & governance | VERIFIED |
| 82 | `/api/institution/sandbox/verify` | `POST, GET` | Public registry lookup / Optional Partner API Key | `validatePartnerApiKey` | No | SHA-256 partner key check (401 on invalid key, Phase 05 fixed) | VERIFIED |
| 83 | `/api/institution/signatories` | `GET, POST` | institution (own) | admin | `requireInstitution, requireOwnedInstitution` | Yes (audited) | requireOwnedInstitution rejects null institutionId (Phase 05 fixed) | VERIFIED |
| 84 | `/api/observability/ecosystem-dashboard` | `GET` | admin (MFA-enforced if enabled) | `requireAdmin` | No | Platform administration & governance | VERIFIED |
| 85 | `/api/observability/integrations` | `GET` | admin (MFA-enforced if enabled) | `requireAdmin` | No | Platform administration & governance | VERIFIED |
| 86 | `/api/opportunity/feedback` | `POST, GET` | POST: auth; GET: auth(own reports) | moderator/admin(all) | `requireAuthenticatedUser` | No | Added auth + reporter scoping on GET (Phase 05 fixed) | VERIFIED |
| 87 | `/api/partner/crm` | `GET, POST` | admin (MFA-enforced if enabled) | `requireAdmin` | No | Platform administration & governance | VERIFIED |
| 88 | `/api/payments/ledger` | `GET, POST` | GET: worker(own)/contractor(roster)/admin; POST: contractor(roster)/admin | `requireAuthenticatedUser, requireContractor, requireOwnedContractorOrg, requireOwnedWorkerProfile` | Yes (audited) | Tenant + roster ownership + 0% commission (Phase 05 fixed) | VERIFIED |
| 89 | `/api/pilot/metrics` | `GET` | admin (MFA-enforced if enabled) | `requireAdmin` | No | Platform administration & governance | VERIFIED |
| 90 | `/api/regional/sustained-operations` | `GET` | admin (MFA-enforced if enabled) | `requireAdmin` | No | Platform administration & governance | VERIFIED |
| 91 | `/api/regions/governance` | `GET, POST, PATCH` | admin (MFA-enforced if enabled) | `requireAdmin` | Yes (audited) | Platform administration & governance | VERIFIED |
| 92 | `/api/regions/launch-gates` | `GET, POST` | admin (MFA-enforced if enabled) | `requireAdmin` | Yes (audited) | Platform administration & governance | VERIFIED |
| 93 | `/api/regions/lifecycle` | `GET, POST` | requireAdmin, requireAuthenticatedUser | `requireAdmin, requireAuthenticatedUser` | No | Server-side auth | VERIFIED |
| 94 | `/api/regions/liquidity` | `GET, POST` | admin (MFA-enforced if enabled) | `requireAdmin` | Yes (audited) | Platform administration & governance | VERIFIED |
| 95 | `/api/regions/operations` | `GET, POST, PATCH` | admin (MFA-enforced if enabled) | `requireAdmin` | Yes (audited) | Platform administration & governance | VERIFIED |
| 96 | `/api/regions/siliguri/gates` | `GET, POST` | admin (MFA-enforced if enabled) | `requireAdmin` | No | Platform administration & governance | VERIFIED |
| 97 | `/api/reports/abuse` | `POST` | Authenticated (any role) | `requireAuthenticatedUser` | No | Reporter strictly derived from user.id | VERIFIED |
| 98 | `/api/reviews` | `POST` | Booking customer | admin | `requireAuthenticatedUser` | No | Completed booking customer ownership (Supabase + demo, Phase 05 fixed) | VERIFIED |
| 99 | `/api/staffing/cross-region` | `GET, POST, PATCH` | GET: worker(own)/contractor(own org)/admin; POST: contractor(own org)/admin; PATCH: worker(own) | `requireAuthenticatedUser, requireContractor, requireOwnedContractorOrg, requireWorker` | No | requireOwnedContractorOrg on GET & POST (Phase 05 fixed) | VERIFIED |
| 100 | `/api/translate/detect` | `POST` | Public (read-only / stateless helper) | `public/custom` | No | Published public catalog, geo/translation/voice helpers | VERIFIED |
| 101 | `/api/translate/feedback` | `POST` | Public (read-only / stateless helper) | `public/custom` | No | Published public catalog, geo/translation/voice helpers | VERIFIED |
| 102 | `/api/translate/languages` | `GET` | Public (read-only / stateless helper) | `public/custom` | No | Published public catalog, geo/translation/voice helpers | VERIFIED |
| 103 | `/api/translate` | `POST` | Public (read-only / stateless helper) | `public/custom` | No | Published public catalog, geo/translation/voice helpers | VERIFIED |
| 104 | `/api/user/preferences` | `GET, POST` | Guest (local no-op) | Authenticated Self | `getAuthenticatedSession` | No | Derived strictly from user.id | VERIFIED |
| 105 | `/api/v1/interop/worker/[token]` | `GET` | Scoped Worker Bearer Token | `resolveIdentityDossierByToken` | No | Worker-issued revocable time-limited token | VERIFIED |
| 106 | `/api/v2/identity/export` | `POST` | worker(own) | inst(own cohort+enrolled) | contractor(own org roster) | admin | `requireAuthenticatedUser, requireOwnedWorkerProfile, requireInstitutionCohortOwnership, requireOwnedContractorOrg` | Yes (audited) | Added org_id filter + removed isDemo bypass (Phase 05 fixed) | VERIFIED |
| 107 | `/api/vendor/draft` | `GET, POST, DELETE` | vendor | admin | `requireVendor` | No | requireVendor on GET/POST/DELETE (Phase 05 fixed) | VERIFIED |
| 108 | `/api/vendor/profile` | `GET, POST` | vendor | admin | `requireVendor` | No | requireVendor + user_id ownership | VERIFIED |
| 109 | `/api/voice/tts` | `GET, POST` | Public (read-only / stateless helper) | `public/custom` | No | Published public catalog, geo/translation/voice helpers | VERIFIED |
| 110 | `/api/worker/associations` | `GET, POST` | worker (own profile) | admin/moderator where applicable | `requireWorker` | No | requireWorker + requireOwnedWorkerProfile / user.id | VERIFIED |
| 111 | `/api/worker/bookings/[id]` | `PATCH` | worker (own profile) | admin/moderator where applicable | `requireWorker` | No | requireWorker + requireOwnedWorkerProfile / user.id | VERIFIED |
| 112 | `/api/worker/consent-audit` | `GET, POST` | GET/POST: worker(own) | inst(own cohort+enrolled) | admin | `requireAuthenticatedUser, requireOwnedWorkerProfile, requireInstitution, requireInstitutionCohortOwnership` | Yes (audited) | Added institution cohort+enrollment check (Phase 05 fixed) | VERIFIED |
| 113 | `/api/worker/dashboard` | `GET` | worker (own profile) | admin/moderator where applicable | `requireWorker` | No | requireWorker + requireOwnedWorkerProfile / user.id | VERIFIED |
| 114 | `/api/worker/disputes` | `GET, POST` | worker (own profile) | admin/moderator where applicable | `requireWorker` | No | requireWorker + requireOwnedWorkerProfile / user.id | VERIFIED |
| 115 | `/api/worker/grievance` | `GET, POST, PATCH` | worker (own profile) | admin/moderator where applicable | `requireAuthenticatedUser, requireWorker, requireOwnedWorkerProfile, requireModerator` | Yes (audited) | requireWorker + requireOwnedWorkerProfile / user.id | VERIFIED |
| 116 | `/api/worker/identity/export` | `GET` | worker (own profile) | admin/moderator where applicable | `requireWorker` | No | requireWorker + requireOwnedWorkerProfile / user.id | VERIFIED |
| 117 | `/api/worker/identity/grants` | `GET, POST, DELETE` | worker (own profile) | admin/moderator where applicable | `requireWorker` | No | requireWorker + requireOwnedWorkerProfile / user.id | VERIFIED |
| 118 | `/api/worker/impact-replication` | `GET` | admin (MFA-enforced if enabled) | `requireAdmin` | No | Platform administration & governance | VERIFIED |
| 119 | `/api/worker/invitations/[id]/respond` | `POST` | worker (own profile) | admin/moderator where applicable | `requireWorker` | No | requireWorker + requireOwnedWorkerProfile / user.id | VERIFIED |
| 120 | `/api/worker/invitations` | `GET` | worker (own profile) | admin/moderator where applicable | `requireWorker` | No | requireWorker + requireOwnedWorkerProfile / user.id | VERIFIED |
| 121 | `/api/worker/onboarding/extract` | `POST` | Public (read-only / stateless helper) | `public/custom` | No | Published public catalog, geo/translation/voice helpers | VERIFIED |
| 122 | `/api/worker/onboarding/save` | `POST` | worker | admin | `requireAuthenticatedUser` | No | Role-restricted to worker/admin (Phase 05 fixed) | VERIFIED |
| 123 | `/api/worker/opportunities` | `GET, POST` | worker (own profile) | admin/moderator where applicable | `requireWorker` | No | requireWorker + requireOwnedWorkerProfile / user.id | VERIFIED |
| 124 | `/api/worker/outcomes` | `GET, POST, PATCH` | GET/POST: inst(own cohort)/admin; PATCH: worker(own)/inst(own cohort)/admin | `requireAuthenticatedUser, requireInstitution, requireInstitutionCohortOwnership, requireOwnedWorkerProfile` | Yes (audited) | Cohort & worker ownership enforced (Phase 05 fixed) | VERIFIED |
| 125 | `/api/worker/payouts` | `GET, POST, PATCH` | GET/PATCH: worker(own)/contractor(own org)/admin; POST: contractor(own org)/admin | `requireAuthenticatedUser, requireContractor, requireOwnedWorkerProfile, requireOwnedContractorOrg` | Yes (audited) | Hardened requireOwned* guards (Phase 05) | VERIFIED |
| 126 | `/api/worker/portfolio` | `POST, DELETE` | worker (own profile) | admin/moderator where applicable | `requireWorker, requireOwnedWorkerProfile` | No | requireWorker + requireOwnedWorkerProfile / user.id | VERIFIED |
| 127 | `/api/worker/portfolio/upload` | `POST` | worker (own profile) | admin/moderator where applicable | `requireWorker, requireOwnedWorkerProfile` | No | requireWorker + requireOwnedWorkerProfile / user.id | VERIFIED |
| 128 | `/api/worker/profile/correction` | `POST` | worker (own profile) | admin/moderator where applicable | `requireWorker, requireOwnedWorkerProfile` | No | requireWorker + requireOwnedWorkerProfile / user.id | VERIFIED |
| 129 | `/api/worker/profile` | `PATCH, POST` | worker (own profile) | admin/moderator where applicable | `requireWorker, requireOwnedWorkerProfile` | No | requireWorker + requireOwnedWorkerProfile / user.id | VERIFIED |
| 130 | `/api/worker/skills` | `POST, DELETE` | worker (own profile) | admin/moderator where applicable | `requireWorker, requireOwnedWorkerProfile` | No | requireWorker + requireOwnedWorkerProfile / user.id | VERIFIED |
| 131 | `/api/worker/support` | `GET, POST, PATCH` | worker (own profile) | admin/moderator where applicable | `requireAuthenticatedUser, requireModerator, requireOwnedWorkerProfile` | Yes (audited) | requireWorker + requireOwnedWorkerProfile / user.id | VERIFIED |
| 132 | `/api/workers` | `GET` | Public (read-only / stateless helper) | `public/custom` | No | Published public catalog, geo/translation/voice helpers | VERIFIED |

## 4. Database Operations & Privileged Actions Matrix

| Domain / Table Group | RLS Status | Client (anon/authenticated) Access | Service-Role (`createAdminClient`) Justification |
|---|---|---|---|
| `public.profiles` | Enabled (verified live) | Own row SELECT/UPDATE only; trigger blocks role & verification escalation | Login/register lookup, account status, phone uniqueness |
| `public.worker_profiles`, `portfolio`, `worker_skills` | Enabled (verified live) | Published profiles readable publicly; mutations owner-only | Onboarding atomic upsert & worker export reads |
| `public.bookings`, `public.reviews` | Enabled (verified live) | Participant-scoped SELECT/UPDATE; DB trigger enforces 0% commission, no self-booking, valid state machine | Admin settlement & reconciliation |
| `public.contractor_organizations`, `contractor_workforce`, `contractor_projects`, `project_crew_assignments` | Enabled (verified live) | Owner-only (`owner_id = auth.uid()`); workers cannot be altered by contractors | Roster checks in payouts, staffing, GST ledger & v2 export (all gated by `requireOwnedContractorOrg`) |
| `public.institutions`, `institutional_cohorts`, `cohort_participants`, `institutional_credentials`, `institution_authorized_signatories` | Enabled (verified live) | Institution owner & consented worker self-determination | Credential issuance/revocation, signatories & outcomes (all gated by `requireOwnedInstitution` / `requireInstitutionCohortOwnership`) |
| `public.otp_challenges`, `verification_proofs`, `user_sessions`, `user_mfa_factors`, `user_mfa_recovery_codes`, `email_change_requests` | Enabled (verified live) | `otp_challenges`, `verification_proofs`, MFA tables denied to all client roles; `user_sessions` owner-only | Strictly server-side auth lifecycle via `SECURITY DEFINER` RPCs & `src/server/auth/*` |
| Storage buckets (`portfolio-images`, `worker-avatars`) | 8 RLS policies (verified live) | Path-prefix folder ownership `(storage.foldername(name))[1] = auth.uid()` | N/A (uses authenticated SSR Supabase client) |
