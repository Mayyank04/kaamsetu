# KAAMSETU 2.0 — Phase 24.1 Regression Test Report

**Phase:** Phase 24.1
**Evidence Status:** `VERIFIED` (Zero regressions introduced into previously passing build, budget, static analysis, secret, dependency, or earlier phase suites)

---

## 1. Complete Local & Remote Regression Matrix

| Suite / Gate | Command | Local macOS Result | Remote Ubuntu 26.04 CI Result (Run `52738219690`) | Evidence |
|---|---|---|---|---|
| Test Env Isolation | `npm run check:test-env` | PASS | PASS (`163224590194`) | `VERIFIED` |
| Secret Scanning | `npm run check:secrets` | PASS (`5,956` files, `0` findings) | PASS (`163224590194`) | `VERIFIED` |
| Dependency Audit | `npm run check:deps` | PASS (`0` unwaived high/crit, `0` expired waivers) | PASS (`163224590194`) | `VERIFIED` |
| TypeScript | `npm run typecheck` | PASS (`0` errors) | PASS (`163224590194`) | `VERIFIED` |
| ESLint | `npm run lint` | PASS (`0` errors, `0` warnings) | PASS (`163224590194`) | `VERIFIED` |
| Architecture Boundaries | `npm run check:boundaries` | PASS (`578` files, `0` cycles, `0` violations) | PASS (`163224590194`) | `VERIFIED` |
| Static Migration & Drift | `npm run check:migrations:static` | PASS (`60` migrations, `0` drift) | PASS (`163224590194`) | `VERIFIED` |
| Live PG Migrations & T1–T20 | `npm run check:migrations:live` | PASS (`60/60`, `138/138` RLS, `20/20`) | PASS (`163225173482`) | `VERIFIED` |
| Live PG Concurrency & RLS | `npm run test:integration` | PASS (`11/11`) | PASS (`163225173482`) | `VERIFIED` |
| Unit Regression Suite | `npm run test:unit` | PASS (`229` pass, `0` fail, `2` offline-gated Gemini) | PASS (`163225173518`) | `VERIFIED` |
| Security Contracts + Crypto | `npm run test:security` | PASS (`81/81` + `16/16` crypto) | PASS (`163225173518`) | `VERIFIED` |
| V8 Critical-Module Coverage | `npm run test:coverage` | PASS (`84.19%` lines / `73.93%` branches / `95.04%` funcs) | PASS (`163225173518`) | `VERIFIED` |
| Production Build | `npm run build` | PASS (Shared JS `103 kB`, Middleware `111 kB`) | PASS (`163225173491`) | `VERIFIED` |
| 23-Route JS Budgets | `npm run check:budgets` | PASS (`23/23`, Shared Root `100.3 kB / 125 kB`) | PASS (`163225173491`) | `VERIFIED` |
| Playwright E2E/A11y/Smoke/Visual | `npm run test:playwright` | PASS (`24/24`) | PASS (`163226067956`) | `VERIFIED` |
| Release Gate Aggregator | `KAAMSETU Release Gate` | N/A | PASS (`163226917900`) | `VERIFIED` |
| Backup & Restore Drill | `npm run ops:backup-drill` | PASS (`803.8 KiB`, `138/138` RLS, `exactParity: true`) | N/A (local drill) | `VERIFIED` |
| 8-Viewport Chromium Matrix | `320`–`1920px` × `12` routes | PASS (`96/96`, `0` overflows, `0` errors) | N/A (local matrix) | `VERIFIED` |

## 2. Package & Dependency Delta

- `package.json` changes in Phase 24.1: **None (`0` lines changed)**.
- `package-lock.json` changes in Phase 24.1: **None (`0` lines changed)**.
