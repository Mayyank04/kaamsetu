# KAAMSETU 2.0 — PROJECT RENAISSANCE
## Phase 13 Completion & Verification Report: Contractor Dashboard & Workforce Ecosystem

- **Branch:** `upgrade/13-contractor-workforce`
- **Base Commit (Approved Phase 12):** `a30b6178c8b983674fae00f012c0d998ce67896d`
- **Date:** December 27, 2026
- **Operating Scope:** `CLASS_B_CONTROLLED_ROLLOUT` (Guwahati Urban, Assam & Shillong Urban, Meghalaya)
- **Permanent Constitutional Invariant:** `platform_commission_amount = 0.00` on artisan wages (worker skill identities remain permanently free and intact regardless of contractor subscription status or roster removal).

---

## 1. Executive Summary & Confirmed Defects Remediated

Phase 13 hardened and completed the entire contractor organization, role-based team permission, two-sided workforce consent, project staffing & crew allocation, job opportunity/application, and server-verified subscription billing ecosystem.

| Defect ID | Severity | Confirmed Root Cause Before Phase 13 | Remediation Implemented |
|---|---|---|---|
| `DEF-13-01` | P0 | `POST /api/contractor/subscription` allowed unpaid direct elevation to `pro`/`business` without billing capture; `contractor-dashboard-view.tsx` embedded `kaamsetu-sandbox-secret-key-32bytes-min` in client JS; `POST /api/contractor/billing/verify` lacked org ownership binding. | Blocked unpaid paid-tier upgrades (`402 PAID_UPGRADE_REQUIRES_VERIFIED_BILLING`), removed all signing secrets from frontend JS, bound `verifyAndCapturePayment` to caller `organizationId` (`403` cross-org), marked failed/tampered payments `failed` without elevating tier, and added PostgreSQL trigger `prevent_contractor_subscription_spoofing`. |
| `DEF-13-02` | P1 | `contractor_workforce` allowed unilateral contractor enrollment via `POST /api/contractor/workforce` without worker consent; `GET /api/worker/invitations` fell back to hardcoded `"55555555-5555-5555-5555-555555550001"`; invitations lacked revocation and expiration enforcement. | Enforced explicit accepted invitation requirement (`403 WORKER_CONSENT_REQUIRED`), removed fallback UUID, added `PATCH/DELETE /api/contractor/invitations/[id]` revocation (`409 INVITATION_REVOKED`) and `expires_at` enforcement (`410 INVITATION_EXPIRED`), and cascaded worker removal across active project crew assignments while preserving worker profiles. |
| `DEF-13-03` | P1 | `contractors.ts`, `invitations.ts`, and `payment-service.ts` returned hardcoded mock records (`org-demo-aarav-001`, `Rameshwar Sharma`, `APDCL`, `ORD-2026-B812`); `contractor_team_members` lacked multi-role RBAC (`owner`/`manager`/`supervisor`/`viewer`), status revocation, and non-recursive RLS. | Eliminated all hardcoded contractor/invoice mocks, reconciled `contractor_team_members` via migration `20261227000006` with owner auto-enrollment trigger and non-recursive RLS, implemented `GET/POST/PATCH/DELETE /api/contractor/team` with immediate revocation, and enforced role permissions across all contractor endpoints. |
| `DEF-13-04` | P2 | Contractor dashboard lacked in-dashboard worker discovery, project lifecycle transitions, staffing fill tracking, crew assignment/release, opportunity applicant review, organization editing, team management, and Light/Dark semantic tokens (`DESIGN.md` v3.0). | Rebuilt `src/components/dashboard/contractor-dashboard-view.tsx` into a 6-tab accessible Light/Dark workspace (Overview & Real Analytics, Workforce & Invitations, Projects & Crew, Opportunities & Applicants, Team & Organization, Subscription & Billing) and added Open Trade Opportunities with `Apply with Consent` to `worker-dashboard-container.tsx`. |

---

## 2. Database Migration & Live PostgreSQL Verification

- **Migration Added:** `supabase/migrations/20261227000006_phase13_contractor_ecosystem_entitlements.sql`
  - Reconciles `public.contractor_team_members` (`member_role`, `invited_by`, `status`, `updated_at`), auto-enrolls existing/new owners via trigger `ensure_contractor_owner_membership`, and replaces recursive `SELECT` policies with non-recursive org-scoped policies.
  - Extends `public.contractor_projects` (`description`, `staffing_requirements`, `'cancelled'` status) and `public.workforce_invitations` (`revoked_at`, `revoked_by`, `'revoked'` status).
  - Enforces `prevent_contractor_subscription_spoofing` trigger on `public.contractor_organizations` preventing authenticated role self-elevation of `subscription_tier`, `subscription_status`, `max_roster_workers`, or `subscription_expires_at`.
  - Updates `contractor_organizations`, `contractor_workforce`, and `contractor_projects` RLS so active team members see strictly their own organization while revoked members lose access immediately.
- **Database Verification (`npm run check:migrations:live`):**
  - `54/54` migrations applied cleanly to an empty disposable PostgreSQL instance and cleanly upgraded a representative legacy DB.
  - `127/127` public tables confirmed with RLS enabled, `0` `SECURITY DEFINER` functions missing `search_path`, `0` public `EXECUTE` leaks on `SECURITY DEFINER` functions.
  - `14/14` live PostgreSQL behavioral tests (`T1`–`T14`) passed, including `T14` verifying Org A vs Org B isolation, active team visibility, immediate revocation of team access, and database-level blocking of authenticated subscription spoofing.

---

## 3. Domain Rules, Schemas & API Endpoints Delivered

### Domain & Schema Modules
- `src/server/domain/contractor-rules.ts` — Pure role permission matrix (`owner`, `manager`, `supervisor`, `viewer`), fail-closed subscription entitlement resolution (`resolveEffectiveEntitlements`: expired/past_due/cancelled drop immediately to Starter limits), project lifecycle state machine (`validateProjectStatusTransition`), and real-data analytics aggregation (`computeRealWorkforceAnalytics`, permanent `platformWageCommissionInr: 0`).
- `src/schemas/contractor.schema.ts` — Shared Zod schemas for organization creation/updates, team membership, invitations, projects + staffing requirements, crew assignment, opportunities/applicant review, and billing order/verification.

### Hardened & New API Routes
- `GET/POST/PATCH /api/contractor/organization` — Org creation (`starter` default, `409` duplicate guard), real dashboard aggregation, owner-only profile updates with `403 SUBSCRIPTION_SPOOFING_BLOCKED`.
- `GET/POST/PATCH/DELETE /api/contractor/team` (**New**) — Role-based team seats enforcing `team:manage` (owner-only), `maxTeamMembers` entitlement (`402` on Starter), and immediate access revocation.
- `GET/POST /api/contractor/invitations` & `PATCH/DELETE /api/contractor/invitations/[id]` (**New**) — Consented invitation dispatch with `expires_at`, quota enforcement, and org-isolated revocation.
- `GET/POST/DELETE /api/contractor/workforce` — Active consented roster listing, `403 WORKER_CONSENT_REQUIRED` on unilateral add, and cascading removal revoking active project crew assignments while preserving worker profiles.
- `GET/POST /api/contractor/projects`, `PATCH /api/contractor/projects/[id]` (**New**), `GET/POST/DELETE /api/contractor/projects/[id]/crew` — Project lifecycle (`planning`, `in_progress`, `on_hold`, `completed`, `cancelled`), staffing requirements, and active-roster-only crew allocation with anti-existence-leak `404` on cross-org access.
- `GET/POST /api/contractor/opportunities` & `PATCH /api/contractor/opportunities/[id]` (**New**) — Trade opportunity publishing and org-isolated applicant shortlisting/acceptance/rejection.
- `GET/POST /api/contractor/subscription`, `POST /api/contractor/billing/order`, `POST /api/contractor/billing/verify`, `GET /api/contractor/billing/history`, `POST /api/contractor/billing/cancel` — Server-verified checkout with transparent 18% GST, `402` block on unpaid direct upgrades, org-bound payment verification, `failed` status persistence without tier elevation, and worker-sovereignty-preserving cancellation.
- `GET /api/worker/invitations`, `POST /api/worker/invitations/[id]/respond`, `GET/POST /api/worker/opportunities` — Worker invitation acceptance/decline (`410` expired, `409` revoked, `403` cross-worker) and explicit-consent trade opportunity applications (`409` duplicate guard).

---

## 4. Verification & Evidence Matrix

| Gate | Command / Harness | Result |
|---|---|---|
| TypeScript Strict Check | `npm run typecheck` | PASS (`0` errors) |
| Architecture Boundaries | `npm run check:boundaries` | PASS (`526` files, `76` client modules, `0` cycles, `0` violations) |
| ESLint | `npm run lint` | PASS (`0` errors, `0` warnings) |
| Core Test Suite (Phases 02–13, 37, 50–54, UX) | `npm run test:core` | PASS (`236/236` tests, including `6/6` Phase 13 suites) |
| Cryptographic Integrity Suite | `npm run test:crypto` | PASS (`16/16` tests) |
| Disposable Live PostgreSQL Migrations & RLS | `npm run check:migrations:live` | PASS (`54/54` migrations, `127/127` RLS tables, `14/14` live PG tests `T1`–`T14`) |
| Production Build (clean shell) | `npm run build` | PASS (all static & dynamic routes compiled cleanly) |
| Real Headless Chrome E2E (3 live accounts: Contractor A, Contractor B, Worker 1) | `phase13_e2e_verify.mjs` against `next start` (`:3113`) | PASS (`17/17` journeys, `0` console errors, `0` page errors, `0` horizontal overflow across `360px`, `768px`, `1440px` Light & Dark) |

### Design Governance & Visual Critique Record
- **Skills Consulted:** `human-quality-frontend`, `humanizer`, and `DESIGN.md` v3.0 (Daylight Parchment `#F7F5F0` / `#153E35` / `#E8C999` / `#171D1A` and Evening Guild Ledger `#0D1714` / `#13221D` / `#88CEBC`, zero `rounded-xl`/`2xl`/`3xl`, `>= 44px` touch targets, tabular numerals, zero fake metrics).
- **Browser Screenshots Inspected:** `1440x900` Light & Dark Overview, Workforce Search & Invitation, Worker Incoming Invitation on `/dashboard`, Projects & Assigned Crew, Pro Billing & GST History Light & Dark, `768x1024` Tablet Light, and `360x800` Mobile Light & Dark.
- **Refinements Applied After Visual Inspection:** Removed `+ 18% GST` label from the free `₹0` Starter plan card (`₹0 / forever · Free tier`), added `pb-24 sm:pb-10` mobile bottom-nav clearance on `<main>`, and fixed singular/plural active project count grammar; re-verified full automated suite, build, and 17/17 Chrome E2E checks after edits.

---

## 5. Remaining External Blockers (Unchanged, Honestly Documented)

1. **Remote Hosted Supabase Instance (`anwppwjlismjyovbyfmb.supabase.co`):** DNS returns `NXDOMAIN` from this workstation. All 54 SQL migrations and RLS policies were verified against a live local disposable PostgreSQL instance (`check:migrations:live`), and local/demo isolation persists via `localDemoStore` until hosted Supabase credentials are provisioned.
2. **Live Payment Gateway (Razorpay Merchant Credentials):** Live merchant keys (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `PAYMENT_GATEWAY_SECRET`) are not provisioned in this environment. Server-side HMAC-SHA256 verification and webhook replay defense are implemented and verified in isolated sandbox mode; sandbox simulation flags are strictly blocked (`403`) in live production.
3. **Live SMS / DLT Credentials (Twilio):** Unchanged external blocker from earlier phases; sandbox OTP mode remains strictly isolated from live production.

---

## 6. Next Step

Phase 13 is complete, verified, committed, and pushed on `upgrade/13-contractor-workforce`. Stopping here and awaiting explicit user approval before starting Phase 14.
