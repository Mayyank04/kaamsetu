# KAAMSETU 2.0 — PHASE 21 IMPLEMENTATION & ACCEPTANCE PLAN
## Complete Automated QA & CI/CD Engineering

- **Branch:** `upgrade/21-testing-ci-cd`
- **Base Commit:** `1975390c2fcdca5f9570b867f38ae166c4d47110` (Phase 20)
- **Scope:** Replace single-job lint/build/core CI with comprehensive multi-stage release gates covering static analysis, secret/dependency scanning, production-data isolation enforcement, unit + security + coverage thresholds, disposable PostgreSQL RLS/concurrency/transaction integration tests, Playwright production-mode smoke/E2E/WCAG 2.2 AA accessibility/visual regression tests, machine-readable JUnit/JSON/LCOV reports, and failure trace/screenshot CI artifacts.

---

## Baseline Audit Findings

1. **Current CI (`.github/workflows/ci.yml`):** Single `verify` job (`typecheck`, `lint`, `check:boundaries`, `check:migrations:static`, `test:core`, `build`). Missing: live PostgreSQL RLS & concurrency integration job, Playwright E2E/a11y/visual/smoke job, `check:budgets` gate, secret scan, dependency audit, code coverage thresholds, test-environment production isolation check, machine-readable reports, and CI artifact uploads.
2. **Test Suite Inventory:** 94 test files in `test/` (28 active in `test:core` + 66 legacy/specialized scripts) with fragmented `test:phase*` npm scripts and no canonical `test:unit`, `test:integration`, `test:security`, `test:e2e`, `test:a11y`, `test:visual`, `test:smoke`, or `test:coverage` hierarchy.
3. **Playwright & Accessibility Automation:** Not installed (`@playwright/test` and `@axe-core/playwright` missing from `devDependencies`).
4. **Branch Protection Governance:** `gh` CLI is not installed on this workstation; branch protection ruleset JSON and exact `gh api` / GitHub UI setup instructions will be documented cleanly as an authorized repository-owner step.

---

## Phase 21 Implementation Plan

1. **Tooling & Environment Hygiene:**
   - Install `@playwright/test`, `@axe-core/playwright`, and `c8` as `devDependencies` (keeping production dependencies untouched), install Chromium for Playwright, and add ephemeral report folders (`reports/qa/`, `playwright-report/`, `test-results/`) to `.gitignore`.
   - Audit & resolve safe non-breaking production vulnerabilities reported by `npm audit --omit=dev` (or document any breaking major-upgrade blockers transparently).
2. **Test Environment Isolation, Secret & Dependency Scanners:**
   - `scripts/check-test-env-isolation.mjs` (`npm run check:test-env`): Hard-fails if automated test environments point at production Supabase/Postgres URLs or carry live Twilio/Razorpay/Gemini production credentials.
   - `scripts/check-secrets.mjs` (`npm run check:secrets`): Scans all git-tracked files for exposed secrets, tokens, service-role keys, private keys, and accidental `.env*` files, writing `reports/qa/secret-scan.json`.
   - `scripts/check-dependencies.mjs` (`npm run check:deps`): Validates lockfile integrity and runs `npm audit --omit=dev`, writing machine-readable `reports/qa/dependency-audit.json` and failing on unacknowledged `critical`/`high` production CVEs.
3. **Behavioral DB Concurrency, Transaction & RLS Integration Suite (`test/phase-21-db-concurrency-rls-integration.test.ts`):**
   - Boots a dedicated disposable local PostgreSQL instance (or connects to CI's disposable `postgres:16-alpine` container — NEVER production!) applying all 60 migrations cleanly.
   - Executes real parallel multi-connection concurrency races (`pg.Pool` + `Promise.all`) proving:
     - Concurrent OTP verification race (8 parallel clients -> exactly 1 `VERIFIED`, 7 `ALREADY_CONSUMED`).
     - Concurrent verification-proof consumption race (8 parallel clients -> exactly 1 consumed, 7 rejected).
     - Concurrent idempotent booking creation race (5 parallel clients with identical `Idempotency-Key` -> 1 DB row created, 4 replays) + overlapping confirmed-slot conflict rejection.
   - Executes real PostgreSQL RLS negative tests across `profiles`, `bookings`, `user_sessions`, `user_consents`, `privacy_data_requests`, `worker_privacy_settings`, `contractor_organizations`, `contractor_projects`, `institutions`, `assessment_evidence_items`, `institutional_credentials`, `vendors`, `vendor_enquiries`, and `admin_audit_logs`.
   - Verifies database-level financial invariants (`platform_commission_amount = 0.00` CHECK across bookings/enquiries/payouts, integer paise equality CHECK, immutable `financial_audit_logs`).
4. **Behavioral API Contract, Auth, RBAC & Financial Regression Suite (`test/phase-21-api-contracts-security.test.ts`):**
   - Runtime execution tests (zero source-string assertions) validating API response envelopes, HTTP status codes, auth `401`, cross-role `403`, CSRF origin protection, open-redirect defense, zero-commission rejection, paise arithmetic precision, and webhook HMAC/replay guards.
5. **Playwright E2E, Production Smoke, WCAG 2.2 AA Accessibility & Visual Regression (`playwright.config.ts`, `e2e/`):**
   - `e2e/smoke.spec.ts`: Production-mode smoke tests across all key public routes, API health/categories, auth route protection (`307 -> /login`), `Cache-Control: private, no-store`, and `0px` horizontal overflow (desktop & mobile).
   - `e2e/critical-journeys.spec.ts`: Homepage -> search -> `/find-professionals` filter/URL sync, "Show All Trades" toggle, `/onboarding` + `/signup` unified phone + optional email registration UI, Light/Dark theme persistence across reload, `/verify` unknown-ID lookup, and keyboard-only navigation.
   - `e2e/accessibility.spec.ts`: Real `@axe-core/playwright` WCAG 2.2 AA scans across key routes in Light and Dark themes asserting zero critical/serious violations.
   - `e2e/visual-regression.spec.ts`: Real Playwright `toHaveScreenshot()` baselines with `animations: "disabled"` across key desktop & mobile screens.
6. **Canonical npm Scripts, Coverage Thresholds & Machine-Readable Reports (`package.json`, `scripts/run-qa-suite.mjs`):**
   - Canonical commands: `typecheck`, `lint`, `test:unit`, `test:integration`, `test:security`, `test:e2e`, `test:a11y`, `test:visual`, `test:smoke`, `test:coverage`, `check:secrets`, `check:deps`, `check:test-env`, `qa:release`.
   - Consolidate historical test suites without deleting any existing file (documented in `docs/renaissance/21/TEST_SUITE_CONSOLIDATION.md`).
   - Emit JUnit XML + JSON + LCOV coverage reports to `reports/qa/` with justified thresholds enforced on critical domain/security/financial modules.
7. **Comprehensive Multi-Stage GitHub Actions CI/CD (`.github/workflows/ci.yml`):**
   - 6-job pipeline: `static-and-security-gates`, `unit-security-coverage`, `postgres-integration-rls` (disposable `postgres:16-alpine`), `build-and-budgets`, `playwright-e2e-a11y-visual-smoke`, and `release-gate` aggregator, uploading JUnit/JSON/LCOV reports plus Playwright failure screenshots, traces, and HTML reports on every run.

---

## Acceptance Criteria

- Zero failing or silently skipped critical tests across unit, integration, security, coverage, smoke, E2E, accessibility, and visual regression gates.
- Disposable Postgres concurrency, transaction, financial invariant, and cross-tenant RLS suites verified live.
- Production-mode Playwright tests verified locally with machine-readable JUnit/JSON/HTML reports generated cleanly.
- Test environments provably blocked from targeting production databases or live paid API keys.
- All previously approved Phase 02–20 test suites remain green (`0` regressions).
