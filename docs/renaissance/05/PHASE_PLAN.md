# KAAMSETU 2.0 — PHASE 05 IMPLEMENTATION & ACCEPTANCE PLAN
## RBAC, Object-Level Authorization & Multi-Tenant Isolation

- **Branch:** `upgrade/05-authorization-isolation`
- **Base Commit SHA:** `f289647e3afc3cd5bbbddef3868224b9e8fcc101` (`upgrade/04-authentication-security`)
- **Audit Scope:** All 132 API route handlers (`src/app/api/**/route.ts`), 27 Next.js pages (`src/app/**/page.tsx`), `src/middleware.ts`, `src/lib/auth/server.ts`, 41 `createAdminClient()` usages, and Supabase RLS / multi-tenant isolation invariants.

---

## 1. Confirmed Authorization & Multi-Tenant Defects to Remediate

### A. Authoritative Role Resolution & Middleware Hardening (P0/P1)
1. **AUTHZ-01 (`src/lib/auth/server.ts`, `src/app/api/auth/login/route.ts`, `src/middleware.ts`):**
   - Eliminate all authorization decisions derived from user-editable `auth.users.user_metadata` (`user_metadata?.actual_role`, `user_metadata?.role`).
   - Authoritative role must come strictly from `public.profiles.role` (or server-signed `kaamsetu_session` re-verified against `public.profiles` / isolated `localDemoStore`).
   - Fail closed in middleware (`src/middleware.ts`) for role-scoped portal prefixes (`/admin`, `/contractor`, `/institution`, `/vendor`) using only signed session or server-trusted metadata — never client-editable `user_metadata`.
2. **AUTHZ-02 (`src/lib/auth/server.ts`):**
   - Add centralized `requireOwnedInstitution(institutionId)` and `requireOwnedVendor(vendorId)` helpers that strictly reject `null`/`undefined` tenant IDs for non-admin callers (`403`).
   - Tighten `requireOwnedWorkerProfile`, `requireOwnedContractorOrg`, `requireInstitutionCohortOwnership`, and `requireResourceOwnership` so `user.isDemo` or missing tenant IDs (`null`) can **never** bypass cross-tenant checks.
   - Standardize `AuthError` codes (`UNAUTHENTICATED` -> `401`, `FORBIDDEN` -> `403`, `NOT_FOUND` -> `404`) and ensure `handleApiError` never leaks raw DB errors or stack traces in production.

### B. P0 Critical IDOR / BFLA / Cryptographic Signature Defects
3. **AUTHZ-03 (`DEF-P0-02` — `src/app/api/ecosystem/ondc/route.ts` & `src/lib/ecosystem/ondc/ondc-adapter.ts`):**
   - Fail closed when no trusted ONDC public key is configured in production (`503`/`401`); never accept regex-length signatures or write `signature_verified: true` without cryptographic Ed25519 verification against a registered key (`ONDC_TRUSTED_PUBLIC_KEYS` JSON map by `keyId` or `ONDC_TRUSTED_PUBLIC_KEY`).
   - Enforce replay idempotency on `transaction_id:message_id` and redact internal errors.
4. **AUTHZ-04 (`DEF-P0-03` — `src/app/api/institution/credentials/route.ts` & `src/lib/institution/credential-service.ts`):**
   - `GET`: Scope results strictly to caller identity (`worker` -> own `workerProfileId`, `institution` -> own `institutionId`, `admin` -> any; reject `customer`/`vendor`/`contractor` with `403`).
   - `POST`: Enforce `requireOwnedInstitution(body.institutionId)` and `requireInstitutionCohortOwnership(body.cohortId)` before issuance.
   - `PATCH`: Verify target credential belongs to `user.institutionId` (unless `admin`) before suspend/revoke; return `404` when absent without leaking cross-tenant existence.
   - Fail closed in production if `CREDENTIAL_SIGNING_KEY` is unconfigured (remove hardcoded fallback key in production).
5. **AUTHZ-05 (`DEF-P0-04` — `src/app/api/staffing/cross-region/route.ts`):**
   - `GET`: Non-worker callers must pass `requireContractor()` + `requireOwnedContractorOrg(organizationId)`.
   - `POST`: Must pass `requireOwnedContractorOrg(body.organizationId)` before creating staffing offer.
6. **AUTHZ-06 (`src/app/api/payments/ledger/route.ts`):**
   - `GET`: Restrict strictly (`worker` -> own `workerProfileId`, `contractor` -> verified org ownership + worker on roster/booking, `admin` -> any; `customer`/`vendor`/`institution` -> `403`).
   - `POST`: Restrict to `requireContractor()` (with verified `contractorOrganizationId` ownership + worker relationship) or `requireAdmin()`, enforcing `platformCommissionAmount === 0.00`.
7. **AUTHZ-07 (`src/app/api/worker/outcomes/route.ts`):**
   - `GET`/`POST`: Require `cohortId` and enforce `requireInstitutionCohortOwnership(cohortId)` (non-admin institutions can only view/write outcomes for cohorts they own).
   - `PATCH`: Allow ONLY the owning `worker` (`requireOwnedWorkerProfile`) or owning cohort institution (`requireInstitutionCohortOwnership`) or `admin` to update `outcome_tracking_opted_in` (non-owners -> `403`).
8. **AUTHZ-08 (`src/app/api/v2/identity/export/route.ts`):**
   - Contractor roster check MUST filter by `.eq("organization_id", user.contractorOrgId)` (previously checked any org!) and enforce strict checks even in demo mode.
   - Institution check MUST verify `user.institutionId` ownership via `requireInstitutionCohortOwnership(body.cohortId)` and enrollment without `isDemo` bypass.
9. **AUTHZ-09 (`src/app/api/worker/consent-audit/route.ts`):**
   - `POST`: Institution callers MUST prove `user.institutionId` owns a cohort enrolling `parsed.workerProfileId` before recording consent events (previously allowed any institution to inject consent for any worker!).
   - `GET`: Reject institutions without `user.institutionId` or cohort relationship; remove `!user.isDemo` bypass and redact raw DB error messages.
10. **AUTHZ-10 (`src/app/api/disputes/moderation/route.ts`):**
    - `GET`: Always apply `.eq("worker_profile_id", targetWorkerId)` for `worker` callers even when `?workerProfileId=` query param is omitted (previously leaked ALL workers' appeals!).
11. **AUTHZ-11 (`src/app/api/opportunity/feedback/route.ts`):**
    - `GET`: Previously completely unauthenticated! Require `requireAuthenticatedUser()`; `admin`/`moderator` may inspect all reports for an `opportunityId`, while regular users may inspect only their own submitted reports (`reporter_profile_id === user.id`).

### C. P1 Horizontal / Vertical Escalation, Tenant Leaks & State-Machine Integrity
12. **AUTHZ-12 (`SEC-07` — Institution Routes & Dashboard):**
    - `src/app/api/institution/signatories/route.ts`: Replace nullable `user.institutionId &&` check with `requireOwnedInstitution(institutionId)`.
    - `src/app/api/institution/cohorts/route.ts`: Never fall back to `institutions[0]` for non-admin institution users lacking `user.institutionId` (return `403`).
    - `src/app/api/institution/cohorts/[id]/progress/route.ts`: Enforce `requireInstitutionCohortOwnership(cohortId)` and log authoritative `user.institutionId` (remove hardcoded `"inst-asdm-001"`).
    - `src/app/api/institution/metrics/route.ts`: Scope returned `institutions` list strictly to `user.institutionId` for non-admin institution users.
    - `src/app/api/institution/sandbox/verify/route.ts`: Return proper `401` (`AuthError`) on invalid partner API key and `400` (`ValidationError`) on missing identifier instead of `500`.
    - `src/app/institution/dashboard/page.tsx`: Enforce `requireInstitution()` and load strictly the caller's owned institution/cohorts (never blindly load `institutions[0]`).
13. **AUTHZ-13 (`src/app/api/contractor/projects/[id]/crew/route.ts`):**
    - `GET`, `POST`, `DELETE`: Verify `project.contractor_organizations.owner_id === user.id` (unless `admin`); verify `workforceId` belongs to the same `organization_id` on `POST`; guard non-Supabase mock fallback so production fails closed (`503`).
14. **AUTHZ-14 (`SEC-06` — Dashboard Role Guards):**
    - `src/app/vendor/dashboard/page.tsx`: Enforce `vendor` or `admin` role (redirect wrong roles to their own dashboard).
    - `src/app/dashboard/page.tsx`: Enforce authenticated `worker` or `admin` role (redirect unauthenticated to `/login?redirect=/dashboard`, wrong roles to their own dashboard).
    - `src/app/contractor/dashboard/page.tsx`: Distinguish unauthenticated (redirect `/login`) vs wrong role (redirect to own role dashboard).
15. **AUTHZ-15 (Bookings, Reviews & Worker Resource Ownership):**
    - `src/app/api/bookings/route.ts`: Prevent self-booking (`worker` booking their own `worker_profile_id` -> `400`/`403`) and restrict booking creation to `customer`, `contractor`, or `admin` (plus non-self `worker` only if booking another professional, or standard authenticated booking without self-booking).
    - `src/app/api/bookings/[id]/status/route.ts` & `src/app/api/worker/bookings/[id]/route.ts`: Enforce `validateBookingTransition()` from `src/server/domain/booking-rules.ts` (blocking `requested -> completed` state-skip) and enforce worker ownership in BOTH Supabase and isolated local/demo mode.
    - `src/app/api/reviews/route.ts`: Enforce booking customer ownership, `status === "completed"`, worker match, and duplicate check in BOTH Supabase and isolated local/demo mode.
    - `src/app/api/worker/portfolio/upload/route.ts`: Fix WEBP buffer bounds (`buffer.length < 12`), remove hardcoded `"w-pro-01"` fallback, enforce `requireOwnedWorkerProfile(targetProfileId)` unconditionally, and redact raw storage errors.
    - `src/app/api/worker/portfolio/route.ts`: Remove hardcoded `"w-pro-01"` fallback; require `targetProfileId` and enforce ownership in non-Supabase mode too.
    - `src/app/api/worker/profile/route.ts`: Remove `if (!user.isDemo)` skip before `requireOwnedWorkerProfile(targetWorkerId)`.
    - `src/app/api/worker/profile/correction/route.ts`: Remove hardcoded `"55555555-5555-5555-5555-555555550001"` fallback; enforce `requireOwnedWorkerProfile(targetProfileId)`.
    - `src/app/api/worker/skills/route.ts`: Enforce `requireOwnedWorkerProfile(targetProfileId)` BEFORE the non-Supabase branch.
    - `src/app/api/worker/associations/route.ts`: Verify `workforceId` belongs to `wp.id` on `toggle_visibility`; guard `!isConfigured.supabase` in production (`503`).
    - `src/app/api/worker/identity/export/route.ts`: Fail closed (`503`) in production when Supabase is unconfigured instead of returning mock Rameshwar dossier; use `ValidationError` / `RateLimitError` / `NotFoundError` for proper 400/404/429 codes.
    - `src/app/api/worker/onboarding/save/route.ts`: Restrict to `worker` (or `admin`) role so `customer`/`contractor`/`institution`/`vendor` cannot mint worker profiles.
    - `src/app/api/vendor/draft/route.ts`: Enforce `requireVendor()` on `GET`, `POST`, `DELETE` and redact internal errors.

---

## 2. Acceptance Criteria

1. Zero authorization decisions rely on client-editable `user_metadata` (`src/lib/auth/server.ts`, `src/app/api/auth/login/route.ts`, `src/middleware.ts`).
2. Every confirmed P0/P1 IDOR, cross-tenant leak, and BFLA defect above is remediated with standardized `401`/`403`/`404` status codes.
3. `test/phase-05-authorization-isolation.test.ts` proves negative cross-tenant and horizontal/vertical privilege escalation controls across all 6 personas + unauthenticated visitors, wired into `npm run test:core`.
4. All verification gates pass: `npm run typecheck`, `npm run lint`, `npm run check:boundaries`, `npm run check:migrations:live`, `npm run test:core`, `npm run test:phase35.1`, `npm run build`, and live PostgreSQL RLS/multi-tenant checks (`test/contractor-institution-security.test.ts` + `test/rls-integration.test.ts`).
5. Complete deliverables authored under `docs/renaissance/05/`:
   - `PHASE_PLAN.md`
   - `AUTHORIZATION_MATRIX.md`
   - `SERVICE_ROLE_AUDIT.md`
   - `PHASE_REPORT.md`
