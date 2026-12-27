# KAAMSETU 2.0 — Phase 02 Implementation & Acceptance Plan

**Phase:** Phase 02 — Architecture Modernization & Repository Consolidation  
**Branch:** `upgrade/02-architecture-consolidation`  
**Base Commit:** `4aa6e026b7b6f55bcb9300bc10eb28d5aba155fb` (branched from approved Phase 01 audit on `origin/main` `b75690a`)  
**Date:** 2026-12-27

---

## 1. Objective & Scope Guardrails

Consolidate KAAMSETU's modular-monolith architecture using the Phase 01 baseline findings **without breaking any existing public URL, API contract, database table/migration compatibility, or user workflow**, and without introducing unnecessary microservices or over-abstraction.

### In Scope
1. **Validated Environment & Canonical Config Consolidation:** Fix empty-string production startup crash in `src/lib/env.ts`, unify `src/server/configuration/environment.ts` and `src/lib/env.ts`, centralize canonical site/domain/invariant config in `src/lib/config/site.ts`, align `sitemap.ts`, `robots.ts`, `llms.txt`, `manifest.json`, `capacitor.config.ts`, `desktop/main.cjs`, and `/api/health`.
2. **Server-Only Boundaries & Dependency-Graph Guardrails:** Introduce `src/server/guard/server-only.ts` across privileged server services/repos/clients, and build `scripts/check-architecture-boundaries.mjs` (`npm run check:boundaries`) to statically enforce zero circular imports and zero client->server leaks.
3. **Centralized API Contract, Validation & Error Layer:** Introduce `src/server/http/api-handler.ts` (`parseJsonBody` with byte-size limit, `parseQueryParams`, `createApiHandler`), consolidate missing domain Zod schemas in `src/schemas/`, and remove raw error leaks from refactored routes.
4. **10 Clear Domain Boundaries & Thin Route Handlers:** Establish and complete domain services, domain rules, and repositories across all 10 platform domains (`authentication`, `workers`, `marketplace`, `bookings`, `contractors`, `institutions`, `vendors`, `translation`, `payments`, `administration`), and thin out representative heavy route handlers while keeping 100% URL & JSON compatibility.
5. **Dead Code Removal & Historical Report Archiving:** Archive the 60 historical root report `.md` files into `docs/archive/root-reports/` and 3 initial Stitch prototype folders into `docs/archive/stitch-prototypes/` using `git mv` (preserving full git history & evidence); remove confirmed unused imports and genuinely obsolete zero-reference files without breaking any test or UI component.
6. **Canonical Tooling & CI:** Add `npm run typecheck`, `npm run check:boundaries`, `npm run test:architecture`, and `npm run test:core` to `package.json`; move `@types/qrcode` to `devDependencies`; update `.github/workflows/ci.yml` to run typecheck, lint, boundary check, core tests, and build across `main`, `phase-*`, and `upgrade/*`.
7. **Documentation & Verification:** Update `ARCHITECTURE.md`, write `docs/renaissance/02/TARGET_ARCHITECTURE.md` and `docs/renaissance/02/PHASE_REPORT.md`, add `test/phase-02-architecture-boundaries.test.ts`, and verify full build, tests, and real browser navigation.

### Explicitly Out of Scope (Reserved for Later Phases)
- Breaking auth/OTP security & session redesign (Phase 03)
- Broad UI/UX redesign or visual overhaul (Phase 05)
- Destructive database migrations or production deployments

---

## 2. Acceptance Criteria
- [ ] `npm run typecheck` exits `0`
- [ ] `npm run lint` exits `0`
- [ ] `npm run check:boundaries` exits `0` (0 circular imports, 0 client->server violations, 0 layer violations)
- [ ] `npm run build` succeeds with all existing public URLs intact
- [ ] `npm run test:core` & `npm run test:architecture` pass 100% (including all Phase 37, 53, 54, 54.1, Rebirth & new Phase 02 architecture tests)
- [ ] Zero regressions on existing passing Phase 01 test suites
- [ ] Real Chrome verification confirms public routes load with 0 new console/page/HTTP errors
- [ ] Clean diff committed on `upgrade/02-architecture-consolidation`, pushed, and stopped for approval
