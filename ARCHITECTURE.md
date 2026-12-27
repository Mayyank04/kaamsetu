# KAAMSETU 2.0 — System Architecture

> **Mission:** *Every skill deserves to be seen, even without a degree.*  
> **Operating Classification:** `CLASS_B_CONTROLLED_ROLLOUT` (Guwahati Urban, Assam & Shillong Urban, Meghalaya)  
> **Permanent Constitutional Invariant:** `platform_commission_amount = 0.00` on artisan wages  
> **Canonical Production Domain:** `https://www.kaamsetu.cv`

---

## 1. Architectural Overview

KAAMSETU is engineered as a **strictly layered Next.js 15 / React 19 / TypeScript modular monolith** backed by Supabase/PostgreSQL. Rather than fragmenting into premature microservices, domain cohesion and security isolation are enforced in-process through:

- **10 explicit server-only domain boundaries** (`src/server/domains/index.ts`)
- **Runtime server-only guards** (`src/server/guard/server-only.ts`)
- **CI-enforced static dependency-boundary and circular-import verification** (`npm run check:boundaries`)
- **Centralized bounded validation, error mapping, and redacted logging** (`src/server/http/api-handler.ts`, `src/schemas/`, `src/lib/errors/`, `src/server/logging/logger.ts`)

---

## 2. Repository Inventory (Current Verified Baseline)

| Layer | Location | Scope |
|---|---|---|
| App Router Pages & Layouts | `src/app/**/page.tsx`, `layout.tsx` | **25 pages**, **4 layouts** |
| HTTP API Route Handlers | `src/app/api/**/route.ts` | **119 route files** |
| Server Layer (10 Domains) | `src/server/` | Guard, HTTP adapters, pure domain rules, 15 services, 6 repositories, auth, env, logger |
| Shared Zod Schemas | `src/schemas/` | 10 domain validation modules (`auth`, `worker`, `onboarding`, `voice`, `verification`, `marketplace`, `booking`, `vendor`, `translation`, `administration`) |
| Shared Config & Errors | `src/lib/config/site.ts`, `src/lib/env.ts`, `src/lib/errors/` | Canonical domain, validated env, typed error hierarchy |
| UI Components | `src/components/` | 68 active components across layout, identity, onboarding, dashboard, profile, customer, vendor, translation, voice, PWA |
| Database Migrations | `supabase/migrations/` | **48 SQL migrations**, **120 tables**, **26 RPCs**, **15 triggers**, **1 storage bucket (`portfolio-images`)** |
| Multiplatform Wrappers | `public/manifest.json`, `public/sw.js`, `capacitor.config.ts`, `desktop/` | PWA + Capacitor (Android/iOS) + Electron Desktop |
| Historical Archives | `docs/archive/` | Preserved legacy root reports & initial Stitch prototypes (`git mv`) |
| Project Renaissance Docs | `docs/renaissance/` | Phase-by-phase independent audits, target architecture & verification reports |

---

## 3. Layered Dependency Rules

```text
Presentation (src/app/**/page.tsx, src/components/**)
  └── Shared Schemas & Site Config (src/schemas/**, src/lib/config/site.ts, src/lib/errors/**)
  └── HTTP Boundary (fetch -> /api/**)

Thin API Route Handlers (src/app/api/**/route.ts + src/server/http/api-handler.ts)
  └── Application Services (src/server/services/** via src/server/domains/index.ts)
        ├── Pure Domain Rules (src/server/domain/**)
        └── Repositories (src/server/database/repositories/**)
              └── Supabase / PostgreSQL (RLS + Atomic RPCs + Triggers)
```

All rules above are verified automatically by `npm run check:boundaries` (`scripts/check-architecture-boundaries.mjs`), which fails CI on any circular import, any direct or transitive `"use client"` -> server-only import, or any upward layer leak.

---

## 4. The 10 Canonical Platform Domains

1. **Authentication** (`AuthService`, `src/server/auth/session.ts`) — Phone OTP lifecycle, HMAC session cookies, RBAC guards
2. **Workers** (`WorkerIdentityService`, `OnboardingService`, `WorkerRepository`) — Skill profiles, 12-step & voice onboarding, KAAMSCORE computation
3. **Marketplace** (`MarketplaceService`, `MarketplaceRepository`) — Professional discovery, search filtering, 12 canonical service categories
4. **Bookings** (`BookingService`, `BookingRules`, `BookingRepository`) — Direct job requests, zero-commission invariant, booking status transitions
5. **Contractors** (`ContractorService`, `ContractorRepository`) — Enterprise rosters, project staffing, site compliance
6. **Institutions** (`InstitutionService`, `CredentialService`, `InstitutionRepository`) — Vocational cohorts, W3C/Ed25519 credential issuance & verification
7. **Vendors** (`VendorService`, `VendorRepository`) — Local shop/stall profiles, product catalogs, direct inquiries
8. **Translation** (`TranslationDomainService`) — 39-language translation, feedback, and TTS provider abstraction
9. **Payments** (`PaymentService`, `PayoutService`) — Contractor SaaS billing, HMAC webhook replay defense, GST ledger, zero-deduction worker payouts
10. **Administration** (`AdministrationService`, `GrievanceService`, `GeographicAuthorizationService`) — Rollout governance, dispute mediation, regional validation

---

## 5. Canonical Verification Commands

```bash
npm run typecheck         # Strict TypeScript verification (tsc --noEmit)
npm run lint              # ESLint check
npm run check:boundaries  # Circular import & server-only/layer boundary verification
npm run test:architecture # Phase 02 & Phase 37 architectural tests
npm run test:core         # Core isolated regression suite (10 suites)
npm run build             # Next.js production build
npm run check:deploy      # Environment & external provider readiness check
```

For full architectural diagrams, migration decisions, and before/after directory mappings, see [docs/renaissance/02/TARGET_ARCHITECTURE.md](./docs/renaissance/02/TARGET_ARCHITECTURE.md).
