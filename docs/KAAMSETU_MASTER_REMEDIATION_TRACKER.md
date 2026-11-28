# KAAMSETU MASTER REMEDIATION TRACKER

**Document Version:** 1.0.0  
**Last Updated:** 2026-11-28  
**Governing Branch:** `phase-54-find-professionals-and-verified-identity` (Commit: `b9c578a`)  
**Operating Classification:** `CLASS_B_CONTROLLED_ROLLOUT` (Guwahati Urban & Shillong Urban)  
**Constitutional Invariant:** `platform_commission_amount = 0.00` on artisan wages  

---

## 1. Remediation Tracker Ledger

| ID | Finding | Severity | File/Area | Status | Fix | Evidence | Blocker |
|---|---|---|---|---|---|---|---|
| **REM-001** | Remote Supabase database instance missing newer migration tables (`credential_registry`, `bookings`, `reviews`, `contractor_jobs`, `custom_localities`) and extended worker columns in schema cache | **P1** | `supabase/migrations/` / Supabase Cloud DB | **EXTERNAL BLOCKER** | Run migrations `20261118000001_phase40_root_cause_master_schema.sql` through `20261127000001_phase54_marketplace_and_phone_identity.sql` on live Supabase project | `npm run check:deploy` output: 5 missing tables, 10 missing columns | Requires Supabase Dashboard / SQL Editor or PostgreSQL connection string (`DATABASE_URL`) from owner |
| **REM-002** | Live Telecom SMS OTP provider credentials (`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`) unconfigured in production | **P1** | `.env.local` / Vercel Environment Variables | **EXTERNAL BLOCKER** | Configure Twilio / carrier SMS credentials in Vercel Production; system remains fail-closed in production if `PHONE_OTP_MODE=sms` | `npm run check:deploy` reports Twilio unconfigured; live Vercel reports `mode: "sandbox"` | Requires telecom provider account from owner |
| **REM-003** | Optional external translation & identity providers (MeitY DigiLocker, Google Cloud Translate, Azure Translator, Bhashini) unconfigured | **P2** | `.env.local` / Vercel Environment Variables | **EXTERNAL BLOCKER** | Provide API keys in Vercel if needed; fallback pipeline is active via Google Gemini (`gemini-2.0-flash`) | `npm run check:deploy` optional status; Gemini API verified reachable (HTTP 200) | Optional enterprise integrations; Gemini fallback functional |
| **REM-004** | Live production deployment (`https://kaamsetu-neon.vercel.app`) running older commit `f60ad6a`; Phase 53 & 54 features not yet deployed to live Vercel | **P1** | Vercel Deployment / GitHub Remote | **PENDING DEPLOYMENT** | Merge Phase 54 branch into `main` and deploy to Vercel production after local gates pass | Live `GET /api/health` reports commit `f60ad6a454899aafd162a7f15180278a255b2dfb` | Requires PR merge and Vercel build trigger |
| **REM-005** | Phone OTP verification bypass protection on registration | **P0** | `src/app/api/auth/register/route.ts` | **VERIFIED IMPLEMENTED** | Enforced HMAC-SHA256 verification proof token contract bound to normalized phone number | `npm run test:phase54` Group 5 tests pass; missing/tampered proof rejected with 400 | None |
| **REM-006** | Unique phone identity invariant: One verified mobile number = One primary KAAMSETU identity | **P0** | `supabase/migrations/20261126000001_*.sql`, `src/app/api/auth/register/route.ts` | **VERIFIED IMPLEMENTED** | Added `uq_users_phone_number` unique index + pre-registration uniqueness check returning 409 Conflict | `npm run test:phase54` Test 5.3 passes; duplicate registration rejected | None |
| **REM-007** | Optional email handling: Users can register and use platform with email omitted or null | **P1** | `src/lib/validations/auth.schema.ts`, `src/app/api/auth/register/route.ts` | **VERIFIED IMPLEMENTED** | Nullable email schema, trimmed validation, zero fake email fabrication, login functions via phone | `npm run test:phase54` Test 5.2 passes; account created with `email: null` | None |
| **REM-008** | Dedicated Find Professionals marketplace route (`/find-professionals`) with 12 structured vocational categories | **P1** | `src/app/find-professionals/page.tsx`, `src/lib/constants/marketplace-categories.ts` | **VERIFIED IMPLEMENTED** | Built complete marketplace with 12 categories, vernacular subcategories (Hindi, Assamese, Bengali), search, location, and filters | `npm run test:phase54` Groups 1-4 pass; 14 Chrome CDP screenshots captured | None |
| **REM-009** | Restrained verified phone identity badge semantics | **P2** | `src/components/ui/verified-phone-badge.tsx` | **VERIFIED IMPLEMENTED** | Created `VerifiedPhoneBadge` rendering "Phone verified" (emerald) for SMS, "Test verified" (amber) for sandbox, null for unverified | `npm run test:phase54` Group 3 tests pass; rendered in cards and profile hero | None |
| **REM-010** | Zero platform commission on artisan wages (`platform_commission_amount = 0.00`) | **P0** | `src/components/work-orders/booking-request-dialog.tsx`, `src/app/api/health/route.ts` | **VERIFIED IMPLEMENTED** | Guaranteed 100% wage pass-through to artisan, transparent fee breakdown in booking modal | Verified in live `GET /api/health` (`"platformCommissionAmount": "0.00"`) and CDP screenshot `12_service_request_dialog_opened.png` | None |
| **REM-011** | Controlled rollout zone restriction (`CLASS_B_CONTROLLED_ROLLOUT`) | **P1** | `src/app/find-professionals/page.tsx`, `src/lib/constants/locations.ts` | **VERIFIED IMPLEMENTED** | Scoped active operations to Guwahati Urban and Shillong Urban localities | Verified in live `GET /api/health` and `test/phase-54-find-professionals.test.ts` Test 4.3 | None |
| **REM-012** | Local Next.js production build independence from external Google Fonts CDN | **P0** | `src/app/layout.tsx`, `package.json` | **VERIFIED IMPLEMENTED** | Migrated all fonts (`Plus Jakarta Sans`, `Noto Sans Devanagari`, `Bengali`, `Tamil`, `Telugu`) to `@fontsource` self-hosted packages | `npm run build` generates all 127 routes with zero font fetch network errors | None |

---

## 2. Severity Definitions

- **P0 (Critical):** Security vulnerability, data loss, authentication bypass, platform commission violation, or total production outage.
- **P1 (High):** Core user flow broken, unverified phone registration allowed, broken marketplace search/booking, or unapplied database schema.
- **P2 (Medium):** Significant usability defect, unconfigured optional external integrations with working fallbacks, or missing status indicator.
- **P3 (Low):** Minor quality, polish, documentation cleanup, or non-functional styling adjustment.

---

## 3. Remediations Policy

1. No finding is marked `VERIFIED IMPLEMENTED` without executed test evidence and reproducible command logs.
2. External blockers must specify the exact owner actions and credentials required.
