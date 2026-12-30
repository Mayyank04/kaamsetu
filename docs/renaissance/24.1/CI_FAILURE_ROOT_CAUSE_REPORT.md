# KAAMSETU 2.0 — Phase 24.1 CI Failure Root Cause Report

**Phase:** Phase 24.1 — Emergency CI/CD, Database, Security & Release Gate Remediation
**Branch:** `hotfix/24-1-release-gate-remediation`
**Base Commit (`origin/main`):** `7e1217dca51f68304a69e95fd6fbb04379b6053d` (Merge PR #49)
**Original Failed Workflow:** `KAAMSETU Release Gate CI/CD` (`.github/workflows/ci.yml`)
**Original Failed Workflow Run ID:** `52234470541` (`push` on `main`, `2026-12-28T05:48:49Z`; identical failure signature on PR #49 run `52234450668` and Phase 21 run `52222427928`)
**Runner Environment:** GitHub Actions `ubuntu-26.04` (`Ubuntu 26.04.1 LTS`, runner `2.338.2`), Node.js `v22.24.0`, PostgreSQL `16.16` service container (`postgres:16-alpine`) + `apt-get` host PostgreSQL binaries

---

## 1. Exact Per-Job Failure Matrix (Retrieved via `gh run view 52234470541 --log-failed`)

| Job Name | Original Job ID | Status | Exact Failed Step | Root Cause Classification | Evidence Status |
|---|---|---|---|---|---|
| Static Analysis, Secrets & Dependency Audit | `161529523209` | PASS | — | Preserved passing | `VERIFIED` |
| Production Build & Per-Route JS Budgets | `161529923891` | PASS (with silent artifact warning) | Upload `.next/` warned `No files were found` | Configuration Defect (hidden files excluded by `upload-artifact@v4`) | `VERIFIED` |
| Disposable PostgreSQL RLS, Concurrency & Migrations | `161529923868` | FAILED | Step 7: `Verify all 60 migrations on fresh & upgrade disposable Postgres (T1-T20)` | Infrastructure / Script Path Mismatch (`findPgBin()` missing Linux `/usr/lib/postgresql/*/bin`) | `VERIFIED` |
| Unit, Security Contracts & Coverage Thresholds | `161529923905` | FAILED | Step 6: `Run canonical unit regression suite (JUnit XML)` | **Real Application Defect** (`.unref()` on awaited timers in `src/server/domain/ai-guardrails.ts` causing Node 22 event-loop exit) | `VERIFIED` |
| Playwright Smoke, E2E, WCAG 2.2 AA & Visual Regression | `161530467880` | FAILED | Step 5: `Download production Next.js build artifact` (+ secondary OS font visual baselines on Linux) | Configuration Defect (`include-hidden-files: true` missing) + Test Infrastructure Defect (macOS-only visual baselines shared with Linux) | `VERIFIED` |
| KAAMSETU Release Gate | `161530617063` | FAILED | Step 2: `Verify all 5 required upstream gates succeeded` | Expected fail-closed propagation from 3 upstream job failures | `VERIFIED` |

---

## 2. Detailed Forensic Root Causes

### Failure 1 — Disposable PostgreSQL RLS, Concurrency & Migrations (`161529923868`)
- **Failed Command:** `npm run check:migrations:live` (`node scripts/verify-migrations.mjs --live`)
- **Verbatim CI Error:**
  ```text
  [STATIC MIGRATION & DRIFT CHECK] Migrations: 60 (latest: 20261227000012_phase20_performance_hot_path_indexes.sql) | Errors: 0
  ✗ Local PostgreSQL binaries (initdb/pg_ctl/psql) not found for --live mode.
  ##[error]Process completed with exit code 1.
  ```
- **Root Cause:** `scripts/verify-migrations.mjs` (`findPgBin()`, lines 19–28) only inspected `["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"]`. On Ubuntu runners (`ubuntu-26.04`), `apt-get install -y postgresql-client postgresql` installs `initdb` and `pg_ctl` into `/usr/lib/postgresql/<major>/bin`, NOT `/usr/bin`. Additionally, `scripts/db-backup-restore-drill.mjs` and `test/phase-21-db-concurrency-rls-integration.test.ts` hardcoded only versions `15–17` and missed newer versioned paths (e.g., PostgreSQL 18 on Ubuntu 26.04).
- **Fix Applied (`0337149`):** Implemented dynamic descending-version discovery across `/usr/lib/postgresql/*/bin`, `/opt/homebrew/opt/postgresql@*/bin`, standard bin directories, and `PATH` in `scripts/verify-migrations.mjs`, `scripts/db-backup-restore-drill.mjs`, and `test/phase-21-db-concurrency-rls-integration.test.ts`, plus isolated per-cluster `-k <dataDir> -h 127.0.0.1 -c listen_addresses=127.0.0.1`.

### Failure 2 — Unit, Security Contracts & Coverage Thresholds (`161529923905`)
- **Failed Command:** `npm run test:unit` (`node scripts/run-qa-suite.mjs unit`)
- **Verbatim CI Error:**
  ```text
  ℹ tests 231 | pass 218 | fail 0 | cancelled 13
  test at test/phase-16-ai-voice-translation.test.ts:272:5
  ✖ 4.1 Retries transient 503 once and succeeds (45.98628ms)
    'Promise resolution is still pending but the event loop has already resolved'
  ```
- **Root Cause:** Genuine application timer bug in `src/server/domain/ai-guardrails.ts` (`L356` `timer.unref?.()`, `L381` `waitTimer.unref?.()`). Calling `.unref()` on active awaited retry backoff and timeout `setTimeout` handles allowed Node `v22.24.0`'s isolated `node:test` worker to observe zero referenced handles and terminate the event loop prematurely before the retry backoff resolved, failing test `4.1` and cancelling all 13 subsequent tests in `phase-16`. A parallel `.unref()` existed on the awaited timeout in `src/lib/supabase/resilient-fetch.ts` (`L57–58`).
- **Fix Applied (`928d86c`, `acfff7e`):** Removed `.unref()` from active awaited timers in `src/server/domain/ai-guardrails.ts` and `src/lib/supabase/resilient-fetch.ts` (preserving strict `clearTimeout` and `removeEventListener` cleanup in `finally`/completion handlers so zero handles leak). Added genuine behavioral tests in `test/phase-21-api-contracts-security.test.ts` raising V8 critical-module line coverage from `70.31%` to `84.19%` (zero lowered thresholds).

### Failure 3 — Playwright Smoke, E2E, WCAG 2.2 AA & Visual Regression (`161530467880`)
- **Primary Failed Command:** `actions/download-artifact@v4` (`name: next-production-build`)
- **Verbatim CI Error:**
  - In `build-and-budgets` (`161529923891`): `No files were found with the provided path: .next/. No artifacts will be uploaded.`
  - In `playwright-e2e-a11y-visual-smoke` (`161530467880`): `Unable to download artifact(s): Artifact not found for name: next-production-build`
- **Primary Root Cause:** `actions/upload-artifact@v4` ignores hidden files and directories (such as `.next/`) by default unless `include-hidden-files: true` is configured.
- **Secondary Root Cause Discovered on Remote Run `52735778594` & `52737270971`:** After `.next/` downloaded cleanly, `22/24` Playwright tests passed immediately on `ubuntu-26.04`, while 3 visual snapshots (`home-desktop-1440.png` 0.05 diff, `login-mobile-360.png` 0.08 diff, `offline-shell-mobile-360.png` 0.11 diff) exceeded the strict `0.04` ratio solely because `playwright.config.ts` omitted `{platform}` in `snapshotPathTemplate`, forcing Ubuntu FreeType/DejaVu renders to compare against macOS CoreText/Georgia PNGs. All 3 Linux renders were downloaded and visually inspected before adopting platform-scoped `darwin`/`linux` baselines (`e49d83a`, `d10c22a`) without weakening `maxDiffPixelRatio: 0.04`.

### Failure 4 — KAAMSETU Release Gate (`161530617063`)
- **Root Cause:** Working as intended (fail-closed aggregator exited `1` because 3 of 5 upstream jobs reported `failure`).
- **Additional CI Trigger Gap:** `.github/workflows/ci.yml` previously omitted `"hotfix/*"` from `on.push.branches`, which was added in `be2c53d` alongside `if-no-files-found: error` and `.next/BUILD_ID` integrity verification (`55a75de`).
