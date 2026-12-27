# KAAMSETU 2.0 — Phase 02: Target Architecture, Dependency Graph & Consolidation Decisions

**Phase:** Phase 02 — Architecture Modernization & Repository Consolidation  
**Branch:** `upgrade/02-architecture-consolidation`  
**Base Commit:** `4aa6e026b7b6f55bcb9300bc10eb28d5aba155fb` (Phase 01 Baseline Audit on `origin/main` `b75690a`)  
**Date:** 2026-12-27

---

## 1. Architectural Direction: Strict Modular Monolith (No Microservices)

KAAMSETU is structured as a **single Next.js 15 App Router modular monolith** backed by Supabase/PostgreSQL. Splitting into microservices would add network latency, deployment fragility, and operational cost with zero benefit at `CLASS_B_CONTROLLED_ROLLOUT` scale. Instead, Phase 02 establishes **strict in-process architectural boundaries** enforced both at runtime (`assertServerOnly`) and statically in CI (`npm run check:boundaries`).

### Core Architectural Layers
1. **Presentation Layer (`src/app/**/page.tsx`, `src/components/**`, `src/features/**`):**
   - Renders SSR pages and client interactive widgets.
   - May import shared schemas (`src/schemas/**`), shared constants/types (`src/lib/config/site.ts`, `src/lib/constants/**`, `src/types/**`), and client hooks.
   - **FORBIDDEN** from importing `src/server/**`, `src/lib/supabase/admin.ts`, `src/lib/supabase/server.ts`, `src/lib/auth/server.ts`, `src/lib/auth/otp-service.ts`, or `src/lib/security/rate-limiter.ts` (directly or transitively).
2. **HTTP Edge / Thin Route Handlers (`src/app/api/**/route.ts`, `src/server/http/api-handler.ts`):**
   - Thin adapters that perform request authentication, bounded JSON/query parsing via `parseJsonBody` / `parseQueryParams` + shared Zod schemas, delegate business orchestration to `src/server/services/`, and map errors fail-closed via `createApiHandler` + `handleApiError`.
3. **Application Services Layer (`src/server/services/**`, mapped cleanly in `src/server/domains/index.ts`):**
   - Organizes all business use cases across the **10 explicit platform domains**.
   - Coordinates domain rules, repositories, and external adapters.
   - **FORBIDDEN** from importing `src/components/**` or `src/app/**`.
4. **Pure Domain Rules Layer (`src/server/domain/**`):**
   - Pure deterministic invariants (e.g., `booking-rules.ts` enforcing `platform_commission_amount === 0.00` and strict booking lifecycle transitions).
   - **FORBIDDEN** from importing repositories, HTTP handlers, services, or presentation.
5. **Persistence / Repository Layer (`src/server/database/repositories/**`):**
   - Encapsulates database reads/writes and schema-adaptive fallbacks behind typed repository classes.
   - **FORBIDDEN** from importing services, HTTP handlers, or presentation.
6. **Cross-Cutting Core (`src/lib/config/site.ts`, `src/lib/env.ts`, `src/lib/errors/`, `src/schemas/`, `src/server/logging/logger.ts`):**
   - Single canonical source of truth for validated environment variables, canonical site URL, typed error hierarchy, bounded Zod contracts, and redacted structured JSON logging.

---

## 2. Dependency Graph (Enforced by `npm run check:boundaries`)

```mermaid
flowchart TD
    UI["Presentation Layer<br/>src/app/**/page.tsx & src/components/**"]
    API["Thin HTTP Route Handlers<br/>src/app/api/**/route.ts + src/server/http/api-handler.ts"]
    DOM["10 Domain Services<br/>src/server/domains/ & src/server/services/**"]
    RULES["Pure Domain Rules<br/>src/server/domain/**"]
    REPO["Database Repositories<br/>src/server/database/repositories/**"]
    SCHEMAS["Shared Zod Schemas & Site Config<br/>src/schemas/** & src/lib/config/site.ts"]
    ERRORS["Centralized Typed Errors<br/>src/lib/errors/**"]
    GUARD["Server-Only Guard & Validated Env<br/>src/server/guard/server-only.ts & src/lib/env.ts"]
    DB["Supabase / PostgreSQL + Storage"]

    UI -->|fetch / server props| API
    UI --> SCHEMAS
    UI --> ERRORS

    API --> DOM
    API --> SCHEMAS
    API --> ERRORS
    API --> GUARD

    DOM --> RULES
    DOM --> REPO
    DOM --> SCHEMAS
    DOM --> ERRORS
    DOM --> GUARD

    RULES --> ERRORS
    REPO --> ERRORS
    REPO --> GUARD
    REPO --> DB
```

### Statically Enforced Invariants (`scripts/check-architecture-boundaries.mjs`)
- `NO_CIRCULAR_IMPORTS`: 0 cycles across the entire `src/` module graph.
- `SERVER_ONLY_BOUNDARY`: 0 direct or transitive runtime imports from any `"use client"` file into server-only modules.
- `PURE_DOMAIN_LAYER`: `src/server/domain/**` cannot import repositories, services, HTTP adapters, or presentation.
- `REPOSITORY_LAYER_DIRECTION`: `src/server/database/repositories/**` cannot import services, HTTP adapters, or presentation.
- `SERVICE_LAYER_DIRECTION`: `src/server/services/**` cannot import presentation (`src/components/**`, `src/app/**`).
- `SCHEMA_LAYER_ISOLATION`: `src/schemas/**` cannot import `src/server/**` or presentation.

---

## 3. Canonical 10-Domain Boundary Map (`src/server/domains/index.ts`)

| # | Domain | Application Services | Pure Rules / Repositories | Shared Schemas |
|---|---|---|---|---|
| 1 | **authentication** | `AuthService`, `src/server/auth/session.ts` | `src/lib/auth/server.ts`, `src/lib/auth/otp-service.ts` | `src/schemas/auth.schema.ts` |
| 2 | **workers** | `WorkerIdentityService`, `OnboardingService` | `WorkerRepository` | `src/schemas/worker.schema.ts`, `onboarding.schema.ts`, `voice.schema.ts` |
| 3 | **marketplace** | `MarketplaceService` | `MarketplaceRepository` | `src/schemas/marketplace.schema.ts` |
| 4 | **bookings** | `BookingService` | `BookingRules`, `BookingRepository` | `src/schemas/booking.schema.ts` |
| 5 | **contractors** | `ContractorService` | `ContractorRepository` | `src/schemas/administration.schema.ts` |
| 6 | **institutions** | `InstitutionService`, `CredentialService` | `InstitutionRepository` | `src/schemas/verification.schema.ts`, `administration.schema.ts` |
| 7 | **vendors** | `VendorService` | `VendorRepository` | `src/schemas/vendor.schema.ts` |
| 8 | **translation** | `TranslationDomainService` | `src/lib/translation/service.ts`, `src/lib/voice/tts-provider.ts` | `src/schemas/translation.schema.ts` |
| 9 | **payments** | `PaymentService`, `PayoutService` | `src/lib/billing/payment-service.ts`, `financial-reconciliation-service.ts` | `src/schemas/administration.schema.ts` |
| 10 | **administration** | `AdministrationService`, `GrievanceService`, `GeographicAuthorizationService` | `src/lib/geo/`, `src/lib/disputes/` | `src/schemas/administration.schema.ts` |

---

## 4. Key Architectural & Migration Decisions

1. **Runtime + Static Server-Only Enforcement Instead of npm `server-only`:**
   - The `tsx` Node test runner executes server modules outside Next.js's RSC bundler, where npm `server-only` throws unconditionally.
   - Pairing `src/server/guard/server-only.ts` (throws in any browser runtime `typeof window !== "undefined"`) with `scripts/check-architecture-boundaries.mjs` (blocks direct and transitive `"use client"` -> server-only imports in CI) provides full compile-time + runtime defense without breaking Node unit/integration tests or adding external dependencies.
2. **Non-Breaking Canonical URL Preservation:**
   - All 25 App Router pages and all 119 API routes remain mounted at their exact public URLs (`/signup`, `/auth/register`, `/login`, `/auth/login`, `/find-professionals`, `/explore`, `/explore-professions`, `/profile/[slug]`, `/worker/[slug]`, `/bookings`, `/customer/bookings`, `/onboarding`, `/onboarding/voice`).
   - Canonical SEO/app references (`sitemap.ts`, `robots.ts`, `llms.txt`, `manifest.json`, `capacitor.config.ts`, `desktop/main.cjs`, `/api/health`, `.env.example`) now converge on `https://www.kaamsetu.cv` via `src/lib/config/site.ts`, while `capacitor.config.ts` retains `kaamsetu-neon.vercel.app` in `allowNavigation` for transition compatibility.
3. **Empty-String Environment Hardening (`DEF-P1-16`):**
   - `emptyToUndefined` preprocessor added to `src/lib/env.ts` and `src/server/configuration/environment.ts`, preventing blank optional URL/key strings from crashing `NODE_ENV=production` startup.
4. **Bounded JSON Parsing (`GHSA-mrhx-c7xc-m3w5` Defense-in-Depth):**
   - `parseJsonBody()` enforces explicit `maxBytes` payload ceilings before parsing JSON or invoking Zod, mitigating memory exhaustion on oversized collections.
5. **Non-Destructive Archival of Historical Evidence:**
   - 60 legacy root `.md` reports moved via `git mv` to `docs/archive/root-reports/` and 3 initial Stitch export folders moved via `git mv` to `docs/archive/stitch-prototypes/`, keeping full Git history and preserving only the 7 canonical living Markdown docs at repository root.
6. **Safe Dead-Code Removal Only:**
   - Removed only 4 confirmed zero-reference obsolete components (`src/components/feedback/empty-state.tsx`, `src/components/feedback/error-banner.tsx`, `src/components/location/hierarchical-location-selector.tsx`, `src/components/translation/translate-button.tsx`) and confirmed unused imports; retained Radix `src/components/ui/*` primitives needed for Phase 05 UI polish.

---

## 5. Before / After Folder Structure

### Before Phase 02
```text
/
├── AGENTS.md, ARCHITECTURE.md (stale Phase 37), DESIGN.md, GEMINI.md, README.md, ...
├── CI_FONT_BUILD_FAILURE_REPAIR_REPORT.md ... (60 historical phase/Vercel reports cluttering root)
├── kaamsetu_india_s_universal_digital_skill_identity_platform/ (initial HTML prototype)
├── kaamsetu_voice_first_worker_registration_flow/ (initial HTML prototype)
├── sovereign_trust/ (superseded DESIGN.md)
├── src/
│   ├── app/api/** (inline DB queries, raw err.message leaks, ad-hoc req.json())
│   ├── components/ (included 4 dead unreferenced files)
│   ├── lib/env.ts (crashed on empty optional env strings; duplicated by unused src/server/configuration/environment.ts)
│   ├── schemas/ (5 files; missing marketplace, booking, vendor, translation, admin schemas)
│   └── server/ (partial services & 4 repos; no server-only guard; no HTTP adapter; no pure domain rules)
└── scripts/ (no boundary or circular-import verifier)
```

### After Phase 02
```text
/
├── AGENTS.md, ARCHITECTURE.md (current 2.0), CONTRIBUTING.md, DESIGN.md, GEMINI.md,
│   KAAMSETU_DESIGN_GOVERNANCE.md, README.md   (7 living docs only)
├── docs/
│   ├── archive/
│   │   ├── root-reports/        (60 historical reports preserved via git mv + README.md)
│   │   └── stitch-prototypes/   (3 initial Stitch exports preserved via git mv + README.md)
│   └── renaissance/
│       ├── 01/                  (Phase 01 independent baseline audit — 11 docs)
│       └── 02/                  (Phase 02 plan, target architecture & phase report)
├── scripts/
│   └── check-architecture-boundaries.mjs  (npm run check:boundaries — CI gated)
├── src/
│   ├── app/                     (all 25 pages + 119 API routes preserved; thinned handlers use createApiHandler)
│   ├── components/              (4 dead components removed)
│   ├── lib/
│   │   ├── config/site.ts       (single canonical domain, rollout & invariant config)
│   │   ├── env.ts               (empty-string safe Zod env validation)
│   │   └── errors/              (canonical typed AppError + ApiResponse)
│   ├── schemas/                 (10 shared domain Zod schema files)
│   └── server/
│       ├── index.ts             (server-only barrel)
│       ├── guard/server-only.ts (runtime server-only barrier)
│       ├── http/api-handler.ts  (bounded parseJsonBody, parseQueryParams, createApiHandler)
│       ├── domains/index.ts     (explicit 10-domain boundary map)
│       ├── domain/booking-rules.ts (pure framework-agnostic invariants)
│       ├── services/            (complete 10-domain application services)
│       ├── database/repositories/ (6 typed repositories under server-only guard)
│       ├── auth/                (server session facade)
│       ├── configuration/       (consolidated EnvironmentService)
│       └── logging/             (redacted StructuredLogger)
└── test/
    └── phase-02-architecture-boundaries.test.ts (automated boundary & contract regression suite)
```
