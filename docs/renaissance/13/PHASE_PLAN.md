# KAAMSETU 2.0 — Project Renaissance: Phase 13 Plan
## Contractor Dashboard & Workforce Ecosystem

- **Branch:** `upgrade/13-contractor-workforce`
- **Base Commit:** `a30b6178c8b983674fae00f012c0d998ce67896d` (approved Phase 12)
- **Operating Scope:** `CLASS_B_CONTROLLED_ROLLOUT` — Guwahati Urban (Assam) & Shillong Urban (Meghalaya)
- **Permanent Invariants:**
  - `platform_commission_amount = 0.00` on artisan wages (contractors pay optional SaaS subscription fees only; worker digital identities remain permanently free).
  - Worker Self-Sovereignty: Contractors cannot unilaterally enroll workers onto a roster without explicit worker acceptance of an unexpired, unrevoked invitation.

---

## 1. Forensic Defect Register

| ID | Severity | Finding | File / Area | Remediation |
| :--- | :--- | :--- | :--- | :--- |
| **DEF-13-01** | P0 | `POST /api/contractor/subscription` directly elevates `subscription_tier` to `pro`/`business` without verified billing; `contractor-dashboard-view.tsx` hardcodes sandbox HMAC signing secret in browser JS; `POST /api/contractor/billing/verify` lacks organization ownership validation; `contractor_organizations` RLS permits authenticated owners to directly mutate subscription tier/quota columns in PostgreSQL. | `src/app/api/contractor/subscription/route.ts`, `src/app/api/contractor/billing/verify/route.ts`, `src/lib/billing/payment-service.ts`, `src/components/dashboard/contractor-dashboard-view.tsx`, `supabase/migrations/` | Add PostgreSQL trigger `prevent_contractor_subscription_spoofing`; block unpaid upgrades (`402 PAYMENT_REQUIRED`) on `/api/contractor/subscription`; bind order verification strictly to caller's organization; remove hardcoded client signing secret; enforce active/unexpired subscription entitlement across roster, project, and team operations. |
| **DEF-13-02** | P0 | `contractors.ts` and `invitations.ts` return hardcoded mock records (`org-demo-aarav-001`, `"Rameshwar Sharma"`, `"APDCL"`, `"inv-demo-1"`) and do not persist mutations in isolated demo mode; `POST /api/contractor/workforce` bypasses two-sided worker consent; `respondToWorkforceInvitation` does not enforce `expires_at` or `revoked` status; `DELETE /api/contractor/workforce` does not revoke active project crew assignments. | `src/lib/supabase/db/contractors.ts`, `src/lib/supabase/db/invitations.ts`, `src/lib/demo/local-demo-store.ts`, `src/app/api/contractor/workforce/route.ts`, `src/app/api/contractor/invitations/route.ts`, `src/app/api/worker/invitations/route.ts` | Implement full org-isolated persistence across Supabase & `localDemoStore`; block unilateral worker enrollment (`403 WORKER_CONSENT_REQUIRED`); enforce invitation expiration (`410`) and contractor revocation (`409`); cascade worker removal to revoke active crew assignments and record audit event. |
| **DEF-13-03** | P1 | Missing secure role-based organization team membership (`owner`, `manager`, `supervisor`, `viewer`), missing organization profile update endpoint, missing invitation revocation endpoint, missing project lifecycle transition & staffing-requirements endpoints, missing opportunity applicant review flow, and missing real-data workforce analytics. | `supabase/migrations/20261227000006_*`, `src/server/domain/contractor-rules.ts`, `src/app/api/contractor/*`, `src/app/api/worker/opportunities/route.ts` | Add `public.contractor_team_members` with RLS, role permission matrix (`owner`/`manager`/`supervisor`/`viewer`), `PATCH /api/contractor/organization`, `GET/POST/PATCH/DELETE /api/contractor/team`, `PATCH/DELETE /api/contractor/invitations/[id]`, `PATCH /api/contractor/projects/[id]`, `PATCH /api/contractor/opportunities/[id]`, and real-data analytics summary. |
| **DEF-13-04** | P1 | Contractor dashboard UI lacks live worker search & discovery, organization/team settings, invitation revocation, project lifecycle & crew assignment panel, job opportunities & applicant review, billing history ledger, real workforce analytics, and Dark Mode / 44px touch-target conformance. | `src/components/dashboard/contractor-dashboard-view.tsx` | Rebuild `/contractor/dashboard` with clean 6-tab accessible interface (Overview & Analytics, Workforce & Invitations, Projects & Crew, Opportunities & Applicants, Team & Organization, Subscription & Billing) conforming to `DESIGN.md` v3.0 Light/Dark tokens and `>= 44px` touch targets. |

---

## 2. Role-Based Organization Permissions & Subscription Entitlements

### Role Matrix (`contractor_team_members.member_role`)
- **`owner`**: Full control — organization profile, subscription & billing, team management, projects, crew assignment, opportunities, invitations, worker removal, analytics.
- **`manager`**: Manage projects, opportunities, invitations, crew assignment, worker removal, view analytics & billing history (cannot cancel subscription or remove owner).
- **`supervisor`**: Manage project status/crew assignments and view roster, invitations, opportunities, and analytics (cannot edit org profile, team, or billing).
- **`viewer`**: Read-only visibility across roster, projects, opportunities, and analytics (cannot mutate any resource).

### Subscription Entitlement Matrix (Effective Tier Drops to `starter` on `past_due` / `cancelled` / Expired)
- **`starter` (₹0/mo):** Max `5` active roster (+ pending invites), max `3` active projects, max `1` team member (owner only).
- **`pro` (₹999/mo + 18% GST):** Max `25` active roster (+ pending invites), max `15` active projects, max `5` team members.
- **`business` (₹2,999/mo + 18% GST):** Max `100` active roster (+ pending invites), unlimited projects, max `25` team members.

---

## 3. Verification Plan

1. `npm run check:migrations:live` (`54/54` migrations + live PostgreSQL **T14** cross-org RLS, subscription-spoofing trigger, and revoked team-member isolation).
2. `test/phase-13-contractor-workforce.test.ts` (wired into `test:core`): full contractor onboarding, org update, team RBAC, multi-org isolation (Org A vs Org B), invitation expiry & revocation, worker consent acceptance & crew assignment, worker removal revoking crew access, opportunities & worker applications, paid entitlement enforcement & failed-payment non-bypass, billing history, real analytics, and UI governance invariants.
3. Full static & regression gates (`typecheck`, `check:boundaries`, `lint`, `test:core`, `test:crypto`, `check:migrations:live`, clean `npm run build`).
4. Real headless Chrome E2E & visual audit at `1440px` and `360px` (Light & Dark modes) exercising Contractor onboarding/dashboard -> worker discovery -> invitation -> separate Worker acceptance -> project creation & crew assignment -> opportunity posting & application -> billing order / failed signature rejection / verified upgrade -> worker removal & access revocation.
