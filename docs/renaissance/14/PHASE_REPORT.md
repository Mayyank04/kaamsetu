# PHASE 14 REPORT — Institution Dashboard & Trusted Credential Verification

**Branch:** `upgrade/14-institutional-verification`  
**Base Commit SHA (Phase 13):** `fc3a6b8c6f4576e5e4478fcb223a70280c6a97bc`  
**Date:** 2026-12-27  
**Operating Classification:** `CLASS_B_CONTROLLED_ROLLOUT` (Guwahati Urban & Shillong Urban)  
**Constitutional Invariant:** `platform_commission_amount = 0.00` on artisan wages (preserved)

---

## 1. Executive Summary

Phase 14 completes the institutional verification, trusted credential lifecycle, multi-party approval governance, restricted evidence vault, and worker self-sovereign disclosure controls across the database, server domain rules, APIs, and accessible Light/Dark UI (`DESIGN.md` v3.0).

All P0–P2 institutional security and functional defects discovered during the Phase 14 audit were remediated at the database, service, API, and UI layers:
- Eliminated the **P0 cross-institution RLS leak** on `public.institutional_credentials` and `public.institution_authorized_signatories` (previously scoped only by `profiles.role = 'institution'` without checking `institution_id`).
- Eliminated **P0 client-supplied actor spoofing** and unchecked Supabase write errors on `/api/governance/attestations` and all institutional credential/assessment routes; actor identity is now derived strictly from authenticated server sessions.
- Enforced **multi-party (two-person) approval** for sensitive and NSQF Level 5+ attestations in both domain rules (`src/server/domain/institution-rules.ts`) and PostgreSQL (`chk_assessment_dual_approval_distinct` constraint).
- Built a **restricted assessment evidence vault** (`public.assessment_evidence_items`) with SHA-256 artifact digests accessible strictly to the owning institution's active verifiers, the worker subject, or platform admins.
- Strictly separated **real institutional credentials** from **simulated sandbox evidence** (`is_simulated`, `evidence_origin`) so unverified institutions cannot issue live verified badges and simulated evidence can never produce a live verified credential.
- Eliminated all hardcoded mock institutions (`DEMO_INSTITUTIONS`), fake cohorts, and hardcoded global metrics (`44`/`32`) in favor of real institution-scoped analytics.
- Delivered a 6-tab accessible **Institution Dashboard** (`/institution/dashboard`) and **Worker Institutional Credential Disclosure Control** panel inside `/dashboard` wired directly to live cryptographic verification (`/api/institution/sandbox/verify` & `/verify/[registryId]`).

---

## 2. Requirement-by-Requirement Verification Matrix

| # | Phase 14 Requirement | Status | Implementation & Verification Evidence |
|---|---|---|---|
| 1 | Institution onboarding & authorization | VERIFIED | `POST/PATCH /api/institution/organization`, DB trigger `prevent_institution_verification_spoofing` (blocks self-setting `verification_status`/`partner_status`), `T15`, Phase 14 tests, Chrome E2E |
| 2 | Secure institution membership | VERIFIED | `public.institution_members` (`owner`, `lead_verifier`, `assessor`, `auditor`; `active`/`revoked`), owner auto-enrollment trigger, `GET/POST/PATCH/DELETE /api/institution/members`, immediate revocation tested |
| 3 | Authorized verifier roles & signatories | VERIFIED | `hasInstitutionPermission()` RBAC matrix, `src/app/api/institution/signatories/route.ts`, Assessor UI/API enforcement verified in tests + Chrome E2E |
| 4 | Worker skill assessment workflow | VERIFIED | `public.institutional_assessments` (`draft` → `submitted` → `primary_approved` → `approved` → `credential_issued` / `rejected`), `/api/institution/assessments`, `/api/institution/assessments/[id]` |
| 5 | Restricted evidence submission & review | VERIFIED | `public.assessment_evidence_items` with SHA-256 digest & owning-institution/worker-subject RLS, `/api/institution/assessments/[id]/evidence`, cross-institution & unrelated-worker `403` verified |
| 6 | Credential approval & cryptographic issuance | VERIFIED | Atomic RPC `issue_institutional_credential_atomic`, canonical hash v2.1 binding `expiresAt`/`isSimulated`/`evidenceOrigin`/`keyVersion`, HMAC-SHA256 signature verification |
| 7 | Credential expiration & terminal revocation | VERIFIED | `expires_at` enforcement in signature + verifier, atomic RPC `transition_institutional_credential_atomic`, terminal `revoked` guard (`409` on reactivation attempt), verified in tests + `T15` |
| 8 | Auditable verification history | VERIFIED | `public.credential_verification_history`, `GET /api/institution/audit`, Audit Log tab verified end-to-end with authenticated actor identity on every event |
| 9 | Multi-party approval for sensitive attestations | VERIFIED | `requiresMultiPartyApproval()` (NSQF ≥ 5 or high-risk trade), `primary_reviewer_id !== secondary_approver_id` enforced in domain rules & DB CHECK constraint, conflicting self-approvals logged as `approval_conflict_blocked` (`409`) |
| 10 | Institution-scoped real analytics | VERIFIED | `computeInstitutionScopedAnalytics()` + `GET /api/institution/metrics`, zero hardcoded global counts, verified Inst A vs Inst B isolation |
| 11 | Evidence access restrictions & worker disclosure controls | VERIFIED | Worker consent required for issuance (`403 WORKER_CONSENT_REQUIRED`), Worker Dashboard `toggle_disclosure` UI + `PATCH /api/institution/credentials`, `/api/verify/[registryId]` returns `403 private` with `worker: null` when disabled |
| 12 | Cryptographic validation & tamper detection | VERIFIED | `POST /api/institution/sandbox/verify` (`no-store`) and `/api/verify/[registryId]` (`no-store`) detect tampered payload fields (`tampered`), tampered expiry (`tampered`), elapsed signed expiry (`expired`), `suspended`, `revoked`, `private`, and `demo` |
| 13 | Prevention of unauthorized badge issuance | VERIFIED | `in_review` institutions blocked from issuing live `"real"` badges (`403 INSTITUTION_NOT_AUTHORIZED_FOR_LIVE_BADGES`); `assessor`/`auditor` blocked (`403`) |
| 14 | Separation of simulated vs real evidence | VERIFIED | `is_simulated` & `evidence_origin` columns, simulated evidence blocked from issuing real badges (`409`) and blocked in strict live production (`403`), honestly tagged as `Simulated Sandbox` / `DEMO / SANDBOX SKILL CARD` |
| 15 | Session-derived actor identity & verified DB writes | VERIFIED | `requireAdmin()` / `requireInstitution()` derive actor identity strictly from signed server sessions across `/api/governance/attestations`, `/api/institution/assessments/[id]`, and `/api/institution/credentials`; every DB write checks `{ error }` before returning success |

---

## 3. Database Migration & Live PostgreSQL Evidence

- **Migration Added:** `supabase/migrations/20261227000007_phase14_institutional_verification_governance.sql` (Migration #55).
- **Schema & Security Changes:**
  - Hardened `public.institutions` with `user_id`, `city`, `pincode`, `accreditation_code`, `primary_trades`, owner RLS, and `prevent_institution_verification_spoofing` trigger.
  - Added `public.institution_members`, `public.institutional_assessments` (with `chk_assessment_dual_approval_distinct`), `public.assessment_evidence_items`, and `public.credential_verification_history`.
  - Replaced overly broad RLS policies on `public.institutional_credentials` and `public.institution_authorized_signatories` with strict `institution_members` org-scoped policies.
  - Added `SECURITY DEFINER` (`SET search_path = ''`, `REVOKE ALL FROM PUBLIC`, `GRANT EXECUTE TO service_role`) atomic RPCs `issue_institutional_credential_atomic` and `transition_institutional_credential_atomic`.
  - Updated `src/types/database.types.ts` to match all new tables and columns.
- **Live Disposable PostgreSQL Verification (`npm run check:migrations:live`):**
  - Empty DB: **`55 / 55`** migrations applied cleanly (`0` errors).
  - RLS Coverage: **`131 / 131`** public tables have RLS enabled.
  - Catalog Audit: `secdefNoSearchPath: []`, `publicExecSecdef: []`.
  - Upgrade DB: Pre-existing records preserved cleanly.
  - Live Behavioral Tests: **`15 / 15` (`T1`–`T15`) PASSED**, including **`T15`** verifying institutional anti-spoofing, cross-institution RLS denial (`Inst B` cannot view/modify `Inst A` credentials, signatories, assessments, or evidence), DB dual-approval conflict constraint (`chk_assessment_dual_approval_distinct`), atomic credential issuance, and terminal revocation lock.

---

## 4. Automated Verification & Build Results

| Command | Result | Details |
|---|---|---|
| `npm run typecheck` | PASS | `0` TypeScript errors (`tsc --noEmit`) |
| `npm run check:boundaries` | PASS | `534` files (`76` client modules), `0` circular dependencies, `0` boundary violations |
| `npm run lint` | PASS | `0` ESLint warnings, `0` errors |
| `npm run test:core` | PASS | **`241 / 241`** tests passed (`99` suites, `0` failures), including all `5 / 5` suites in `test/phase-14-institutional-verification.test.ts` |
| `npm run test:crypto` | PASS | **`16 / 16`** cryptographic signing & verification scenarios passed |
| `npm run check:migrations:live` | PASS | **`55 / 55`** migrations + **`15 / 15`** live PostgreSQL behavioral tests (`T1`–`T15`) |
| `npm run build` | PASS | Clean production build (`151 / 151` routes compiled, `0` errors) |

---

## 5. Real Headless Chrome E2E & Visual Critique Summary

Executed `phase14_e2e_verify.mjs` against the compiled production server (`next start` on `127.0.0.1:3114`) with 4 freshly registered OTP-verified accounts (`Worker 1`, `Institution A Owner`, `Institution A Assessor`, `Institution B Owner`):
- **Result:** **`28 / 28` E2E checks PASSED** (`0` browser console errors, `0` uncaught page errors, `0` horizontal overflow at `1440px`, `768px`, and `360px` across Light & Dark modes).
- **Journeys Exercised End-to-End:**
  1. Institution A verification anti-spoofing block (`403`) & legitimate `in_review` onboarding (`201`).
  2. Authorized verifier management (Owner A adds Assessor A, registers cryptographic signatory, creates cohort, enrolls Worker 1 with consent).
  3. Assessor A logs into `/institution/dashboard` (verifies `SKILL ASSESSOR` role badge & absence of Owner controls), creates NSQF Level 5 assessment requiring dual approval, attaches SHA-256 restricted evidence, grants primary approval, and is blocked (`403`) from self/secondary approval.
  4. Owner A completes independent secondary dual-approval, is blocked (`403`) from issuing a live real badge while `in_review`, issues a clearly tagged `Simulated Sandbox` `KST-INST-...` credential, and verifies it inside the live built-in Cryptographic Credential Verifier.
  5. Worker 1 inspects `/dashboard` → Credentials & Trust → **Institutional Credentials & Disclosure Control**, toggles **Hide from Public** (verified `/api/verify/[registryId]` returns `403 private` with `worker: null`), then re-enables public check and verifies `/verify/[registryId]` renders honestly as `DEMO / SANDBOX SKILL CARD (TEST MODE)`.
  6. Owner A permanently revokes the credential, confirms immediate `revoked` verification response, and verifies complete chronological entries in the **Audit Log** tab.
  7. Institution B registers independently and sees `0` of Institution A's assessments/credentials and receives `403` when attempting to inspect Institution A's restricted evidence vault.
- **Visual Critique & Polish Fixes Applied (Verified via Re-Captured Screenshots):**
  1. Replaced literal markdown backticks in the Cryptographic Credential Verifier helper text with a styled `<code>` element (`src/components/dashboard/institution-dashboard-view.tsx`).
  2. Formatted restricted evidence SHA-256 hashes (`slice(0, 16)…` with full hash on `title`) alongside human-readable `Simulated Sandbox` / `Real Evidence` labels to eliminate mid-word ellipsis truncation (`src/components/dashboard/institution-dashboard-view.tsx`).
  3. Updated Registry ID typography on `/verify/[registryId]` (`src/app/verify/[registryId]/page.tsx`) so 23-character `KST-INST-...` identifiers fit cleanly on a single unbroken line on desktop without single-character orphan wrapping.

---

## 6. Independent Code & Security Review Notes

- **Supabase Active Verifier Parity:** Updated `requireOwnedInstitution` and `requireInstitutionCohortOwnership` in `src/lib/auth/server.ts` so invited active members in `public.institution_members` work identically in both live PostgreSQL/Supabase and isolated demo mode, and updated `createInstitutionOrganization` & `addInstitutionMember` to mark `onboarding_completed = true` so invited verifiers enter `/institution/dashboard` cleanly without being redirected to create a competing institution.
- **No Secret Exposure:** Verified via `git diff HEAD` audit that zero API keys, database passwords, service-role keys, or private tokens were added or logged.
- **No Regression:** Zero regressions across Phases 02–13, 37, and 50–54 (`241/241` `test:core`).

---

## 7. Remaining External Blockers (Unchanged)

1. **Hosted Remote Supabase Project (`anwppwjlismjyovbyfmb.supabase.co`):** DNS remains `NXDOMAIN`; all 55 SQL migrations and RLS/RPC policies are verified against live local disposable PostgreSQL instances and ready to apply once hosted Supabase DNS/project access is restored.
2. **Live Carrier SMS (Twilio / DLT):** Live SMS credentials remain external owner-provisioned secrets.
3. **Live Payment Gateway (Razorpay Merchant Keys):** Live merchant keys remain external owner-provisioned secrets.

---

## 8. Next Step

Phase 14 is complete, verified, committed, and pushed on `upgrade/14-institutional-verification`. Stopping here per the Project Renaissance protocol to await explicit user approval before starting Phase 15.
