# KAAMSETU 2.0 — PHASE 21: TEST SUITE CONSOLIDATION & COVERAGE ARCHITECTURE

- **Branch:** `upgrade/21-testing-ci-cd`
- **Verification Date:** 2026-12-28
- **Zero-Deletion Policy:** All 94 pre-existing test files in `test/` were preserved intact; 2 new behavioral Phase 21 suites (`test/phase-21-db-concurrency-rls-integration.test.ts` and `test/phase-21-api-contracts-security.test.ts`) plus 4 Playwright browser suites in `e2e/` were added.

---

## 1. Canonical QA Command Hierarchy (`package.json`)

Every release gate executes cleanly via standardized npm scripts under isolated non-production environment controls (`scripts/run-qa-suite.mjs` + `scripts/check-test-env-isolation.mjs`):

| Canonical Command | Purpose | Runner / Engine | Machine-Readable Output |
|---|---|---|---|
| `npm run check:test-env` | Blocks accidental test execution against production DBs or live paid keys | Node 22 ESM | `reports/qa/test-env-isolation.json` |
| `npm run check:secrets` | Scans all git-tracked files for leaked API keys, private keys, live tokens, `.env*` | Node 22 ESM | `reports/qa/secret-scan.json` |
| `npm run check:deps` | Audits production dependencies (`--omit=dev`) with time-bounded waiver enforcement | Node 22 + `npm audit` | `reports/qa/dependency-audit.json` |
| `npm run typecheck` | Strict TypeScript compilation check (`tsc --noEmit`) | TypeScript `5.7` | stdout/exit code |
| `npm run lint` | ESLint static analysis (`next lint`) | ESLint + Next rules | stdout/exit code |
| `npm run check:boundaries` | Dependency layer direction, server-only barriers & cycle detection | Node 22 AST/import graph | stdout/exit code |
| `npm run check:migrations:static` | Migration ordering, PII guard & TypeScript DB schema alignment | Node 22 | stdout/exit code |
| `npm run check:migrations:live` | Fresh empty-DB + legacy upgrade-DB execution of all 60 migrations (`T1–T20`) | Disposable PostgreSQL | stdout/exit code |
| `npm run test:unit` | Consolidated isolated unit & domain regression suite (21 suites) | `tsx --test` (`node:test`) | `reports/qa/unit-junit.xml` |
| `npm run test:security` | Auth, RBAC, AppSec, Financial, Admin, Privacy, API Contracts & 16 Crypto scenarios | `tsx --test` + `tsx` | `reports/qa/security-junit.xml` |
| `npm run test:integration` | Disposable PostgreSQL concurrency races, transactions, financial invariants & real RLS | `tsx --test` + `pg.Pool` | `reports/qa/integration-junit.xml` |
| `npm run test:coverage` | V8 coverage enforcement across critical security, financial & resilience modules | `c8` + `tsx --test` | `reports/qa/coverage/lcov.info`, `coverage-summary.json` |
| `npm run check:budgets` | Per-route gzipped First Load JS budgets across 23 critical routes | Node 22 + `zlib` | stdout/exit code |
| `npm run test:smoke` | Production-mode smoke tests (12 routes Desktop + 360px Mobile, redirects, headers, PWA) | Playwright Chromium | `reports/qa/playwright-junit.xml`, `playwright-results.json` |
| `npm run test:e2e` | Critical end-to-end user journeys (search/filter, signup UI, theme persistence, verify, keyboard) | Playwright Chromium | `reports/qa/playwright-junit.xml`, `playwright-results.json` |
| `npm run test:a11y` | Automated WCAG 2.2 AA scans across 7 key routes in BOTH Light & Dark themes (14 runs) | Playwright + `@axe-core/playwright` | `reports/qa/playwright-junit.xml`, `playwright-html/` |
| `npm run test:visual` | Deterministic visual regression baselines (`5` Desktop/Mobile snapshots, `animations: "disabled"`) | Playwright Chromium | `e2e/__screenshots__/`, `reports/qa/playwright-artifacts/` |
| `npm run qa:release` | Full end-to-end local release gate chaining all static, DB, unit, security, coverage, build, budget & Playwright suites | All above | All `reports/qa/*` |

---

## 2. Historical Test Suite Consolidation Map (96 Files in `test/`)

No historical test files were deleted. All files are cleanly classified:

1. **Canonical Unit Bucket (`npm run test:unit` — 21 files, 229 deterministic assertions):**
   - Renaissance architecture, UI, public web, onboarding, worker, marketplace, booking, contractor, institution, vendor, AI/voice, and performance suites (`phase-02`, `phase-07`–`phase-16`, `phase-20`).
   - Core pre-Renaissance regression guardrails (`phase-37`, `phase-50`, `phase-51`, `phase-52`, `phase-53`, `phase-54`, `phase-54-1`, `project-rebirth-recovery`, `ux-landing-header-regression`).
   - *Skip accounting:* Exactly 2 tests in `phase-16-ai-voice-translation.test.ts` (`6.4` live Gemini translation, `7.2` live Gemini TTS) are explicitly gated when `GEMINI_API_KEY` is absent in isolated CI so automated tests never invoke paid external APIs. Zero critical deterministic tests are skipped.
2. **Canonical Security & Contract Bucket (`npm run test:security` — 7 files + crypto suite, 68 + 16 = 84 assertions, 0 skipped):**
   - `phase-04-authentication-security.test.ts`
   - `phase-05-authorization-isolation.test.ts`
   - `phase-06-application-security.test.ts`
   - `phase-17-financial-integrity.test.ts`
   - `phase-18-admin-governance.test.ts`
   - `phase-19-privacy-accessibility.test.ts`
   - `phase-21-api-contracts-security.test.ts` (100% runtime behavioral HTTP/handler & domain assertions)
   - `credential-signature.test.ts` (16 cryptographic HMAC/rotation/tamper scenarios)
3. **Canonical Disposable PostgreSQL Integration Bucket (`npm run test:integration` — 2 files, 11 suites/tests, 0 skipped):**
   - `phase-03-database-integrity.test.ts` (60 migrations empty-DB + upgrade-DB + catalog security + `T1–T20`)
   - `phase-21-db-concurrency-rls-integration.test.ts` (8-client parallel OTP consumption race, 8-client parallel verification-proof replay race, 5-client parallel idempotent booking creation race, slot-conflict transaction check, DB zero-commission/paise/append-only checks, and real multi-tenant PostgreSQL RLS queries via `SET LOCAL ROLE authenticated`)
4. **Preserved Historical Pre-Renaissance Verification Scripts (66 files in `test/`):**
   - Retained in-place (`phase-13-national-operations.test.ts` through `phase-49-translation-acceptance.test.ts`, plus specialized recovery scripts like `rate-limiter.test.ts`, `rls-integration.test.ts`, `network-resilience.test.ts`, `ai-accuracy-ground-truth.test.ts`) to preserve complete project history and allow targeted ad-hoc execution via existing `test:phase*` scripts without bloating every PR gate with redundant legacy source-string checks.

---

## 3. Justified Code-Coverage Thresholds (`npm run test:coverage`)

Enforced via V8 instrumentation (`c8`) on critical deterministic security, financial, resilience, and geographic-authorization modules (`--lines=70 --functions=75 --branches=65`):

| Module | Lines | Functions | Branches | Rationale |
|---|---:|---:|---:|---|
| `src/lib/security/sanitize.ts` | **100.00%** | **100.00%** | **72.22%** | XSS/JSON-LD/PostgREST/filename sanitization boundary |
| `src/lib/security/csp.ts` | **98.07%** | **100.00%** | **77.77%** | Per-request cryptographic nonce CSP generation |
| `src/lib/billing/currency-math.ts` | **94.20%** | **86.95%** | **69.81%** | Exact integer-paise INR/GST math & zero-commission constant |
| `src/lib/security/csrf.ts` | **93.78%** | **81.25%** | **78.18%** | Cross-site origin/referer/CORS mutation enforcement |
| `src/lib/security/ssrf.ts` | **93.75%** | **100.00%** | **78.57%** | Outbound URL allowlist & private-IP/metadata blocking |
| `src/lib/network/resilient-mutation.ts` | **83.60%** | **100.00%** | **69.44%** | Offline-reconnect idempotency key persistence & transient detection |
| `src/lib/security/redirect.ts` | **78.00%** | **100.00%** | **73.17%** | Open-redirect protocol/encoded/CRLF defense |
| `src/lib/worker/trust-tier.ts` | **65.65%** | **53.84%** | **52.94%** | Honest worker verification tier resolution |
| `src/lib/geo/geographic-authorization-service.ts` | **38.65%** | **62.50%** | **51.06%** | Guwahati/Shillong controlled rollout & Indian PIN/state registry (large static district lookup table accounts for unexecuted district branches) |
| **Total Critical Scope** | **70.31%** (`>= 70%`) | **85.12%** (`>= 75%`) | **69.72%** (`>= 65%`) | **PASS** — outputs `reports/qa/coverage/lcov.info` & `coverage-summary.json` |
