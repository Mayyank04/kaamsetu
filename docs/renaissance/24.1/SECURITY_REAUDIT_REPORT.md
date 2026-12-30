# KAAMSETU 2.0 — Phase 24.1 Security Re-Audit Report

**Phase:** Phase 24.1
**Audit Scope:** Complete `git diff origin/main...HEAD` on `hotfix/24-1-release-gate-remediation` plus repository-wide security invariants
**Evidence Status:** `VERIFIED` (Codebase & CI Controls) | `BLOCKED` (Live Cloud Production Environment Blocker `BLK-P0-02`)

---

## 1. Security Review of Every Modified File in Phase 24.1

| File Modified | Security Impact Review | Verdict |
|---|---|---|
| `src/server/domain/ai-guardrails.ts` | Removed `.unref?.()` from awaited `timeoutPromise` & retry backoff `waitTimer`; added `removeEventListener("abort", onWaitAbort)` on clean completion. Does NOT alter prompt-injection sanitization, Zod stripping, actor quotas, or timeout bounds. Fixes premature Node 22 event-loop exit and removes listener leak. | **SAFE / IMPROVED** |
| `src/lib/supabase/resilient-fetch.ts` | Removed `.unref()` from `timer` (already unconditionally cleared in `finally { clearTimeout(timer); }`). Preserves strict 4.5s production timeout and zero cross-request failure caching in production. | **SAFE / IMPROVED** |
| `scripts/verify-migrations.mjs`, `scripts/db-backup-restore-drill.mjs`, `test/phase-21-db-concurrency-rls-integration.test.ts` | Strictly local/CI disposable PostgreSQL binary discovery (`/usr/lib/postgresql/*/bin`, `/opt/homebrew/...`). Preserves `127.0.0.1` loopback-only binding, `assertLocalPostgresOnly`, and full `138/138` RLS + `SECURITY DEFINER` + zero-commission enforcement. | **SAFE** |
| `test/phase-21-api-contracts-security.test.ts` | Purely additive behavioral tests covering `GeographicAuthorizationService` (Guwahati/Shillong dispatch bounds, heavy-EPC freeze) and `resolveHonestTrustTier`. Zero assertions weakened or bypassed. | **SAFE / IMPROVED** |
| `.github/workflows/ci.yml` | Preserves least-privilege `permissions: contents: read`, strict test-env isolation (`placeholder.supabase.co`, non-production HMAC test keys), `include-hidden-files: true` + `if-no-files-found: error` on `.next/` upload, `.next/BUILD_ID` check, and fail-closed `release-gate` requiring `success` on all 5 upstream jobs. | **SAFE / IMPROVED** |
| `playwright.config.ts` & `e2e/__screenshots__/{darwin,linux}/` | Preserves strict `maxDiffPixelRatio: 0.04` and `animations: "disabled"` across platform-scoped visually verified baselines; zero relaxed tolerances or skipped assertions. | **SAFE** |

## 2. Repository-Wide Security Checkpoints

- **Secret Scan (`npm run check:secrets`):** `0` findings across `5,956+` tracked files (`0` secrets or private `.env` files in Git diff).
- **Dependency Audit (`npm run check:deps`):** `0` `package.json` or `package-lock.json` changes introduced in Phase 24.1 (`0` new vulnerabilities; `0` unwaived high/critical production advisories; `0` expired waivers).
- **Architecture & Server-Only Boundaries (`npm run check:boundaries`):** `578` files (`80` client modules), `0` cycles, `0` server-only import leaks.
- **Test-Only / Sandbox Isolation:** Sandbox OTP (`123456`) and in-memory rate-limit mock remain strictly forbidden in live production by `validateRuntimeEnvironment("production")` and `isSandboxOtpAllowed()`.
- **Remaining External Production Security Blockers (Unchanged from Phase 24 — Owner Action Required):**
  - `BLK-P0-02`: Vercel `Production` currently retains `ENABLE_IN_MEMORY_RATE_LIMIT_MOCK`, `AUTH_VERIFICATION_MODE=sandbox`, and shared Preview/Prod `DATABASE_URL` & `ED25519_ISSUER_PRIVATE_KEY_PEM`.
  - `BLK-P0-01` & `BLK-P0-03`: Production Supabase host unreachable (`ENOTFOUND`) and Twilio SMS + India TRAI DLT unconfigured.
