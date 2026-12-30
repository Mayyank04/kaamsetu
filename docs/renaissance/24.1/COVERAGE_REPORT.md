# KAAMSETU 2.0 — Phase 24.1 Coverage Report

**Phase:** Phase 24.1
**Command Executed:** `npm run test:coverage` (`c8` V8 coverage over 10 critical security, financial, rollout, resilience & trust-tier modules)
**Evidence Status:** `VERIFIED` (Local macOS + Remote GitHub Actions Ubuntu 26.04 Node `v22.24.0`)

---

## 1. Enforced Thresholds (Unchanged — Zero Weakening)

| Metric | Required Minimum | Before Phase 24.1 | After Phase 24.1 | Margin Above Threshold | Status |
|---|---:|---:|---:|---:|---|
| **Lines** | `70.00%` | `70.31%` | **`84.19%`** | `+14.19%` | **PASS** |
| **Branches** | `65.00%` | `69.72%` | **`73.93%`** | `+8.93%` | **PASS** |
| **Functions** | `75.00%` | `85.12%` | **`95.04%`** | `+20.04%` | **PASS** |

## 2. Per-Module V8 Coverage Breakdown (Measured in Phase 24.1)

| Critical Module | Stmts | Branch | Funcs | Lines |
|---|---:|---:|---:|---:|
| `src/lib/security/sanitize.ts` | `100.00%` | `72.22%` | `100.00%` | `100.00%` |
| `src/lib/worker/trust-tier.ts` | `100.00%` | `93.54%` | `100.00%` | `100.00%` |
| `src/lib/security/csp.ts` | `98.07%` | `77.77%` | `100.00%` | `98.07%` |
| `src/lib/billing/currency-math.ts` | `94.20%` | `69.81%` | `86.95%` | `94.20%` |
| `src/lib/security/csrf.ts` | `93.78%` | `78.18%` | `81.25%` | `93.78%` |
| `src/lib/security/ssrf.ts` | `93.75%` | `78.57%` | `100.00%` | `93.75%` |
| `src/lib/network/resilient-mutation.ts` | `83.60%` | `69.44%` | `100.00%` | `83.60%` |
| `src/lib/security/redirect.ts` | `78.00%` | `73.17%` | `100.00%` | `78.00%` |
| `src/lib/geo/geographic-authorization-service.ts` | `70.41%` | `67.61%` | `100.00%` | `70.41%` |
| **All Critical Files Combined** | **`84.19%`** | **`73.93%`** | **`95.04%`** | **`84.19%`** |

## 3. Why Meaningful Behavioral Coverage Was Expanded (`acfff7e`)

Prior to Phase 24.1, total line coverage sat at `70.31%` — only `0.31%` above the `70%` gate — because `geographic-authorization-service.ts` (`38.65%`) and `trust-tier.ts` (`65.65%`) had untested branches. Commit `acfff7e` added real behavioral tests (`5.1` and `5.2` in `test/phase-21-api-contracts-security.test.ts`) exercising all 36 Indian states/UTs, PIN-code rollout resolution, heavy-EPC governance freeze, city alias normalization, and all 6 honest verification tiers.
