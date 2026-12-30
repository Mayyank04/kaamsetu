# KAAMSETU 2.0 — Phase 24.1 Unit Test Remediation Report

**Phase:** Phase 24.1
**Evidence Status:** `VERIFIED` (Local macOS + Remote GitHub Actions Ubuntu 26.04 Node `v22.24.0`)

---

## 1. Root Cause of Remote Unit Failure (`161529923905`)

On GitHub Actions (`ubuntu-26.04`, Node.js `v22.24.0`), `npm run test:unit` previously produced `pass 218 | fail 0 | cancelled 13` because `test/phase-16-ai-voice-translation.test.ts:272` (`4.1 Retries transient 503 once and succeeds`) terminated with:
```text
'Promise resolution is still pending but the event loop has already resolved'
```
Inspection of `src/server/domain/ai-guardrails.ts` identified the exact application bug:
- `timer.unref?.()` on line 356 (inside `timeoutPromise`)
- `waitTimer.unref?.()` on line 381 (inside retry backoff wait)

Unreferencing timers that an `async` operation actively `await`s lets the Node.js 22 event loop exit when no other referenced handles exist in the worker process, prematurely aborting in-flight retry backoffs and timeouts. A matching `.unref()` existed on the awaited timeout in `src/lib/supabase/resilient-fetch.ts` (`L57–58`).

## 2. Remediation Applied (`928d86c`)

- Removed `.unref?.()` from both active awaited `setTimeout` handles in `src/server/domain/ai-guardrails.ts` and added explicit `options.signal?.removeEventListener("abort", onWaitAbort)` cleanup when `waitTimer` resolves cleanly (`finally` already clears `timer`).
- Removed `.unref()` from `timer` in `src/lib/supabase/resilient-fetch.ts` (`finally` unconditionally calls `clearTimeout(timer)`).
- Left background periodic cleanup `cleanupInterval.unref()` in `src/lib/security/auth-rate-limiter.ts` untouched (appropriate for an unawaited background interval).

## 3. Verified Unit Test Results

- **Zero tests disabled, deleted, or weakened.**
- **Command:** `npm run test:unit` (`21` test files, `reports/qa/unit-junit.xml`)
- **Result:** `231` tests (`229` passed, `0` failed, `0` cancelled; `2` pre-existing live paid-Gemini network tests explicitly gated offline when `GEMINI_API_KEY` is stripped by `scripts/run-qa-suite.mjs`).
- **Remote GitHub Actions Node `v22.24.0` Verification:** `Unit, Security Contracts & Coverage Thresholds` passed (`success`) in `33s`–`35s` on runs `52735778594` (`163216987126`) and `52737270971` (`163221891884`).
