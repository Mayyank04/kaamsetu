# KAAMSETU 2.0 — PHASE 21: CI/CD RELEASE GATES, ISOLATION & BRANCH PROTECTION

- **Workflow File:** [.github/workflows/ci.yml](file:///Users/mayankgautam/Desktop/stitch_kaamsetu_digital_identity_platform/.github/workflows/ci.yml)
- **Playwright Config:** [playwright.config.ts](file:///Users/mayankgautam/Desktop/stitch_kaamsetu_digital_identity_platform/playwright.config.ts)
- **Waiver Policy:** [config/security-audit-waivers.json](file:///Users/mayankgautam/Desktop/stitch_kaamsetu_digital_identity_platform/config/security-audit-waivers.json)

---

## 1. Six-Stage GitHub Actions Release Pipeline

The prior single-job lint-and-build CI workflow has been replaced with a 6-stage dependency-graphed pipeline (`KAAMSETU Release Gate CI/CD`) running on pushes to `main`, `phase-*`, `upgrade/*`, and pull requests targeting `main`:

1. **`static-and-security-gates` (`Static Analysis, Secrets & Dependency Audit`)**
   - `npm ci`
   - `npm run check:test-env` (blocks any production host or live paid provider credentials)
   - `npm run check:secrets` (scans all git-tracked files -> `reports/qa/secret-scan.json`)
   - `npm run check:deps` (audits production dependencies against `config/security-audit-waivers.json` -> `reports/qa/dependency-audit.json`)
   - `npm run typecheck`, `npm run lint`, `npm run check:boundaries`, `npm run check:migrations:static`
   - Uploads `qa-static-security-reports` artifact (`if: always()`).
2. **`unit-security-coverage` (`Unit, Security Contracts & Coverage Thresholds`)**
   - Runs `npm run test:unit`, `npm run test:security` (including 16 crypto scenarios), and `npm run test:coverage` (`c8` thresholds `>=70%` lines, `>=75%` functions, `>=65%` branches).
   - Uploads `qa-unit-security-coverage` artifact (`unit-junit.xml`, `security-junit.xml`, `coverage/lcov.info`, `coverage/coverage-summary.json`).
3. **`postgres-integration-rls` (`Disposable PostgreSQL RLS, Concurrency & Migrations`)**
   - Provisions an ephemeral `postgres:16-alpine` service container (`kaamsetu_qa_test`, strictly local `127.0.0.1:5432`).
   - Runs `npm run check:migrations:live` (all 60 migrations on fresh & upgrade DBs + `T1–T20`) and `npm run test:integration` (parallel 8-client OTP/proof races, 5-client idempotent booking race, slot conflicts, DB financial invariants, real multi-tenant RLS).
   - Uploads `qa-postgres-integration` (`integration-junit.xml`).
4. **`build-and-budgets` (`Production Build & Per-Route JS Budgets`)**
   - Runs `npm run build` (`NODE_ENV=production`) and `npm run check:budgets` (enforces 23-route gzipped First Load JS budgets).
   - Uploads `.next/` build artifact for Stage 5.
5. **`playwright-e2e-a11y-visual-smoke` (`Playwright Smoke, E2E, WCAG 2.2 AA & Visual Regression`)**
   - Downloads `.next/`, installs Playwright Chromium (`npx playwright install --with-deps chromium`), starts production `npx next start -H 127.0.0.1 -p 3121` under strictly isolated non-production env vars, and runs all 24 Playwright tests (`smoke`, `critical-journeys`, `accessibility` Light+Dark, `visual-regression`).
   - Always (`if: always()`) uploads `qa-playwright-reports-and-traces` containing JUnit XML, JSON results, HTML report, failure screenshots, Playwright `.zip` traces, and failure videos.
6. **`release-gate` (`KAAMSETU Release Gate`)**
   - Aggregates all 5 upstream jobs into a single canonical required status check so branch protection never drifts when individual sub-jobs evolve.

---

## 2. Production-Data Isolation Guarantees

1. `scripts/check-test-env-isolation.mjs` fails closed if:
   - `KAAMSETU_DEPLOYMENT_ENV=production` or `VERCEL_ENV=production`.
   - `DATABASE_URL`, `DIRECT_URL`, `KAAMSETU_TEST_POSTGRES_URL`, or `NEXT_PUBLIC_SUPABASE_URL` targets any host outside `localhost`, `127.0.0.1`, `::1`, `postgres`, `placeholder.supabase.co`, `*.local`, `*.test`, or `*.internal`.
   - Live paid credentials (`rzp_live_*`, `sk_live_*`, `AIza*` Gemini keys, or live Twilio SIDs without `PHONE_OTP_MODE=sandbox`) are present.
2. `scripts/run-qa-suite.mjs` proactively deletes live credential env variables inherited from local developer shells before spawning any unit/security/integration/coverage test process.
3. `test/phase-21-db-concurrency-rls-integration.test.ts` asserts `assertLocalPostgresOnly()` before opening any `pg.Pool` connection.

---

## 3. Dependency Vulnerability Waiver Governance (`config/security-audit-waivers.json`)

- `npm run check:deps` scans `--omit=dev` production dependencies and **fails CI immediately** on any unwaived `high`/`critical` CVE or any expired waiver.
- Two breaking-major upstream advisories are explicitly waived until `2027-06-30` with verified engineering mitigations:
  1. **`postcss` bundled inside `next@15.5.31`** (`GHSA-qx2v-qp2m-jg93`, `GHSA-6g55-p6wh-862q`, `GHSA-fxqj-rqcc-2cmp`, `GHSA-r28c-9q8g-f849` — fix requires breaking major `next@16.x`): build-time only over first-party CSS; never parses untrusted CSS at runtime.
  2. **`zod@3.24.2`** (`GHSA-mrhx-c7xc-m3w5` — fix requires breaking major `zod@4.x`): mitigated by strict pre-parse payload byte caps (`parseJsonBody()`) and explicit collection length bounds on all API schemas.

---

## 4. Branch Protection & Required Checks Setup (External Repository-Admin Step)

> **Honest Governance Note:** The GitHub CLI (`gh`) is not installed on this workstation (`zsh: command not found: gh`), so branch protection on `Mayyank04/kaamsetu` could not be applied remotely from this environment.

Once the repository owner authenticates with `gh auth login` (or uses **GitHub → Settings → Rules → Rulesets / Branches → `main`**), enforce these exact required status checks on `main`:

```bash
gh api \
  --method PUT \
  -H "Accept: application/vnd.github+json" \
  /repos/Mayyank04/kaamsetu/branches/main/protection \
  --input - <<'EOF'
{
  "required_status_checks": {
    "strict": true,
    "contexts": [
      "Static Analysis, Secrets & Dependency Audit",
      "Unit, Security Contracts & Coverage Thresholds",
      "Disposable PostgreSQL RLS, Concurrency & Migrations",
      "Production Build & Per-Route JS Budgets",
      "Playwright Smoke, E2E, WCAG 2.2 AA & Visual Regression",
      "KAAMSETU Release Gate"
    ]
  },
  "enforce_admins": true,
  "required_pull_request_reviews": {
    "dismiss_stale_reviews": true,
    "require_code_owner_reviews": false,
    "required_approving_review_count": 1
  },
  "restrictions": null,
  "allow_force_pushes": false,
  "allow_deletions": false
}
EOF
```
