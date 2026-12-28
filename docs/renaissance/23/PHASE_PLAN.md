# KAAMSETU 2.0 — PHASE 23 IMPLEMENTATION & ACCEPTANCE PLAN
## Staging Validation & Controlled Production Deployment

- **Branch:** `upgrade/23-controlled-deployment`
- **Base Commit:** `4e806dd46f77462b03986f192dc9fddbcfdddb95` (Phase 22)
- **Live `origin/main` at Audit Time:** `8618540d4fc1250ca80d61553f95e345e08fcc19` (PR #48 — Phase 21 merged; Phase 22 PR pending merge)
- **Live Production URL Verified:** `https://www.kaamsetu.cv` (currently serving `8618540` in `bom1`, `/api/auth/health` returning `503 DATABASE_CONNECTION_ERROR`)

---

## Governance & Launch-Hold Criteria

Per Phase 23 mandatory rules:
1. Confirm all previous phase PRs are merged (Phases 01–21 merged; Phase 22 `4e806dd` still pending merge into `main`).
2. Build an immutable release candidate and validate it thoroughly against an **isolated staging environment** (zero shared production DB/keys, zero production mutations).
3. Never apply production database migrations or push live production traffic without explicit owner approval AND zero P0 blockers.
4. **If any P0 blocker remains, STOP the launch** and document an unambiguous `NO-GO (LAUNCH HELD)` decision with exact remediation steps and non-destructive post-deploy smoke tooling ready for authorized cutover.

---

## Phase 23 Execution Scope

1. **Deployment Verification & Controlled-Rollout Tooling (`scripts/verify-deployment-release.mjs` / `npm run ops:verify-release`):**
   - Non-destructive verifier comparing deployed `/api/health` commit SHA against expected release candidate SHA, verifying `/api/ready`, confirming `platform_commission_amount = 0.00` and Guwahati/Shillong (`781001`, `793001` allowed; `110001` blocked) dispatch boundaries, verifying auth `307 -> /login` + `401` + `private, no-store`, and writing machine-readable JSON to `reports/qa/deployment-smoke-verification.json`.
2. **Authorized Staging Load-Test Harness (`scripts/staging-load-test.mjs` / `npm run ops:load-test`):**
   - Multi-worker concurrent HTTP load driver (`20` concurrent workers × `20` rounds = `400` real HTTP requests across `/`, `/find-professionals`, `/api/health`, `/api/categories`, `POST /api/geo/validate`, `/login`) with a hard fail-closed guard refusing live production domains (`www.kaamsetu.cv`, `kaamsetu.cv`), measuring throughput (RPS), 5xx error rate, and `p50`/`p95`/`p99` latencies against Phase 22 SLOs (`<= 500ms` read p95, `< 1%` 5xx).
3. **Full Isolated Staging Release Candidate Validation:**
   - Build immutable release candidate (`NEXT_PUBLIC_APP_RELEASE` + `GIT_COMMIT`), run all 60 migrations on disposable Postgres + backup/restore drill, boot isolated staging production server (`127.0.0.1:3123`), run `ops:verify-release` + `ops:load-test` + full `npm run qa:release` (Playwright smoke/E2E/WCAG 2.2 AA/visual + DB concurrency/RLS + unit/security/coverage).
   - Run read-only non-destructive `ops:verify-release` probe against live `https://www.kaamsetu.cv` to capture exact factual SHA & P0 blocker evidence.
4. **Phase 23 Regression Tests & Go/No-Go Launch Package:**
   - `test/phase-23-controlled-deployment.test.ts`
   - `docs/renaissance/23/STAGING_VALIDATION_AND_LOAD_TEST_REPORT.md`
   - `docs/renaissance/23/PRODUCTION_DEPLOYMENT_CHECKLIST_AND_GO_NO_GO.md`
   - `docs/renaissance/23/PHASE_REPORT.md`
