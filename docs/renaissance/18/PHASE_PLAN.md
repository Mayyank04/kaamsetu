# KAAMSETU 2.0 — PHASE 18 IMPLEMENTATION & ACCEPTANCE PLAN
## Administration, Support & Operational Governance

- **Branch:** `upgrade/18-admin-governance`
- **Base Commit:** `84351612445276d23e2de605b834d24d33c18cd4` (Phase 17)
- **Operating Scope:** `CLASS_B_CONTROLLED_ROLLOUT` (Guwahati Urban & Shillong Urban). Expansion beyond pilot zones and live payment activation remain gated behind dual administrator approval.
- **Permanent Constitutional Invariant:** `platform_commission_amount = 0.00` on artisan wages; zero fabricated governance metrics or silent false-success DB writes.

---

## 1. Confirmed Phase 18 Forensic Defect Register

| ID | Severity | Finding | Remediation |
|---|---|---|---|
| `DEF-18-01` | P0 | No administrative UI exists (`src/app/admin/` is completely missing, returning 404 on `/admin` and `/admin/dashboard`); `getDashboardPathForRole("admin")` and `middleware.ts` route admins to worker `/dashboard`. | Build restricted `/admin` & `/admin/dashboard` console adhering to `DESIGN.md` v3.0 with MFA gate; update role routing and header link for admins. |
| `DEF-18-02` | P0 | `requireAdmin()` allows unenrolled admins (`mfaEnabled === false`) to bypass MFA; several governance endpoints trust client-supplied actor IDs (`primaryApproverId`, `secondaryApproverId`, `accountableOwnerId`, `actorId`, `resolvedBy`) enabling self-approval bypass & audit spoofing. | Enforce strict MFA verification (`requireAdminMfaVerified()`) across all `/api/admin/**` operations and production `requireAdmin()`; derive actor identity strictly from authenticated session across all governance & incident endpoints. |
| `DEF-18-03` | P0 | Production governance & observability APIs (`operations-dashboard`, `regional-operating-reviews`, `ecosystem-dashboard`, `observability/integrations`, `release-manifests`, `regions/operations`, `class-a-readiness`) return fabricated worker counts (`1450`, `420`), fake EPC names, fake p95 latency benchmarks, and stale Phase 23 manifests instead of real DB/runtime records. | Replace all fabricated payloads with authoritative database queries and truthful runtime configuration states (`containsSimulatedData: false`, honest unconfigured statuses). |
| `DEF-18-04` | P0 | Silent false-success DB writes: `POST /api/governance/release-manifests`, `POST /api/regions/launch-gates`, and `completeSecondaryApproval` ignore Supabase `{ error }` results and return HTTP `200/201 success: true` even when writes fail. | Inspect `{ error }` on every DB mutation and fail closed (`500`/`503`) on persistence failure. |
| `DEF-18-05` | P1 | Missing database-backed `admin_governance_audit_logs` (tamper-evident append-only with mandatory reason), `platform_feature_flags`, generalized `admin_dual_approval_requests`, admin `abuse_reports` moderation RLS/API, account `reinstate` workflow, worker/credential moderation API, and redacted JSON/CSV exports. | Author idempotent Migration 58, pure `admin-governance-rules.ts`, `admin-governance.service.ts`, `/api/admin/{overview,users,moderation,support,governance,audit,exports}`, and `AdminGovernanceConsole` UI. |

---

## 2. Acceptance Checklist

- [ ] Migration 58 passes `npm run check:migrations:live` (`58/58` empty DB, upgrade DB preserved, `100%` RLS ON, `0` insecure `SECURITY DEFINER`, `T1–T18` PASS).
- [ ] MFA-verified admin enforcement blocks unauthenticated (`401`), non-admin roles (`403`), and admins without verified MFA (`403`) on all admin mutation routes.
- [ ] Dual approval blocks same-admin self-approval at BOTH service and PostgreSQL CHECK constraint levels.
- [ ] Mandatory reasons (`>= 10 chars`) enforced on sensitive administrative actions and persisted in append-only hash-chained `admin_governance_audit_logs`.
- [ ] Redacted administrative exports (`JSON` and `CSV`) strip raw PII/secrets, neutralize CSV formula injection, and log an immutable export audit event.
- [ ] Fabricated governance metrics and silent false-success DB writes eliminated.
- [ ] `typecheck`, `check:boundaries`, `lint`, `test:core`, `test:crypto`, `check:migrations:live`, `npm run build`, and live Headless Chrome E2E (`1440px`, `768px`, `360px` Light & Dark) all pass cleanly.
- [ ] Commit and push ONLY Phase 18 on `upgrade/18-admin-governance`, preserving untouched user files, then stop.
