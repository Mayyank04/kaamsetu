# KAAMSETU 2.0 — PROJECT RENAISSANCE
## Phase 11 Implementation & Acceptance Plan — Professional Discovery & Marketplace Excellence

**Branch:** `upgrade/11-professional-marketplace`  
**Base Commit SHA:** `682d7ac1c3add11bdb4333019da65139df11b2d4` (Phase 10 approved head)  
**Operating Classification:** `CLASS_B_CONTROLLED_ROLLOUT` (Guwahati Urban & Shillong Urban)  
**Permanent Constitutional Invariant:** `platform_commission_amount = 0.00` on artisan wages.

---

## 1. Confirmed Forensic Audit Findings (Phase 11)

| Defect ID | Severity | Area / Files | Confirmed Root Cause | Target Remediation |
|---|---|---|---|---|
| `DEF-11-01` | P0 | `src/lib/supabase/db/profiles.ts`, `src/lib/demo/local-demo-store.ts`, `src/app/explore/page.tsx`, `supabase/migrations/20261227000001_*.sql` | Suspended or deleted worker accounts (`profiles.account_status !== 'active'`) still appear in `public_worker_profiles`, `getPublishedWorkerProfiles`, and `localDemoStore.listPublishedWorkerProfiles()`. `/explore` preloads `FEATURED_PROFESSIONALS` on mount and silently retains fabricated cards on `/api/workers` outage. | Filter `account_status === 'active'` in `public_worker_profiles` SQL view, Supabase discovery query (`profiles!inner`), and `localDemoStore`; enforce strict fail-closed HTTP `503` on database outage in live production (zero fabricated worker fallback); render honest loading, empty, and error+retry states in both `/find-professionals` and `/explore`. |
| `DEF-11-02` | P1 | `src/app/find-professionals/page.tsx`, `src/app/explore/page.tsx`, `src/components/identity/professional-card.tsx` | `/find-professionals` hardcodes `"Institution Verified"` for every worker with `kaamscore < 820` and defaults missing scores to `750`; `ProfessionalCard` unconditionally renders `<TrustBadge type="peer_verified" />` and `[DEMO RECORD]` on every worker regardless of backing records; `/explore` overstates DigiLocker credentials in its footer banner. | Compute truthful trust tiers via `resolveHonestTrustTier()` everywhere; display Aadhaar, DigiLocker, Phone Verified, and Peer Endorsed badges **only** when backed by authoritative fields; label sample cards `[SAMPLE DEMO]` only when `isDemoRecord === true`; display clear availability pills (`Available Now`, `On-Site`, `Unavailable`) on cards. |
| `DEF-11-03` | P1 | `src/schemas/marketplace.schema.ts`, `src/app/api/workers/route.ts`, `src/server/services/marketplace.service.ts`, `src/lib/constants/marketplace-categories.ts`, `src/app/find-professionals/page.tsx`, `src/app/explore/page.tsx` | `/api/workers` lacks server-side `sort`, true `totalCount`, pagination metadata (`page`, `limit`, `offset`, `hasMore`, `nextOffset`, `nextCursor`), and `rolloutScope` enforcement; `searchCategories()` ignores `assameseTitle` and `bengaliTitle`; free-text search doesn't resolve localized category/subcategory terms or `full_name` in DB mode; `/find-professionals` and `/explore` do not synchronize filter/sort/page state back to URL query parameters and have no pagination/load-more controls. | Add server-side `sort` (`recommended`, `score`, `experience`, `rate_asc`, `rate_desc`, `availability`), cursor/offset pagination (`totalCount`, `hasMore`, `nextOffset`, `nextCursor`), localized Assamese/Bengali/Hindi category & subcategory matching, rollout geography tagging (`isDispatchEligible`, `rolloutZone`, `rolloutScope`), and full bidirectional URL query synchronization + Load More / pagination UI. |
| `DEF-11-04` | P1 | `supabase/migrations/` | `worker_profiles` lacks partial composite indexes for published marketplace discovery (`category_slug`, `city`, `availability_status`, `kaamscore DESC`, `years_experience DESC`), GIN indexes for `languages`/`subcategories`, and an index on `profiles(account_status)`. | Add idempotent migration `20261227000004_phase11_marketplace_search_indexes.sql` hardening `public_worker_profiles` (`account_status = 'active'`) and adding partial B-tree + GIN search indexes, verified via `npm run check:migrations:live`. |
| `DEF-11-05` | P2 | `src/app/find-professionals/page.tsx`, `src/app/explore/page.tsx`, `src/components/identity/professional-card.tsx` | Hardcoded light-only classes (`text-charcoal`, `bg-forest/5`, `h-8` controls) degrade Dark Mode contrast and violate `>= 44px` mobile touch target governance. | Harmonize `/find-professionals`, `/explore`, and `ProfessionalCard` with Phase 07 Light/Dark semantic tokens (`DESIGN.md` v3.0), `>= 44px` interactive controls, `ExploreGridSkeleton` loading, `EmptyState`, and `ErrorState` with retry. |

---

## 2. Controlled Rollout & Discovery Contract

- **12 Canonical Categories:** Preserve all 12 categories (`electrical`, `plumbing`, `carpentry-furniture`, `home-repair-maintenance`, `cleaning-housekeeping`, `ac-appliance-repair`, `automotive`, `beauty-personal-care`, `tailoring-fashion`, `construction-labour`, `transport-delivery`, `other-skilled-services`) with English, Hindi, Assamese, and Bengali localized search.
- **Controlled Rollout Geography (`CLASS_B_CONTROLLED_ROLLOUT`):**
  - Guwahati Urban (Assam, PIN `781001–781039`) & Shillong Urban (Meghalaya, PIN `793001–793022`) are marked `isDispatchEligible: true` (`Active Pilot Zone`).
  - Locations outside Guwahati/Shillong remain transparently labeled `Discovery Only — Outside Pilot` and never misrepresent commercial dispatch availability.
  - Permission-based geolocation gracefully handles granted (Guwahati, Shillong, or outside-pilot notice) and denied states without blocking manual city/PIN selection.
- **Privacy & Consent Enforcement:**
  - Only `is_published = true` AND `account_status = 'active'` profiles appear in discovery or public `/profile/[slug]` / `/worker/[slug]`.
  - Suspended, deleted, or unpublished workers return 403/hidden on `/profile/[slug]` and `/verify/[registryId]` and never appear in `GET /api/workers`.
  - Zero private PII (`user_id`, `phone`, `email`, `password_hash`, `aadhaar_hash`, `mfa_*`) ever leaves the discovery API.

---

## 3. Acceptance & Verification Matrix

- **Automated Verification:**
  - `npm run typecheck`, `npm run check:boundaries`, `npm run lint`
  - `npm run check:migrations:live` (empty DB + upgrade DB including new `20261227000004` migration + active-account `public_worker_profiles` check)
  - `npm run test:core` (all 218 existing tests + new `test/phase-11-professional-marketplace.test.ts` testing 12-category validation, Hindi/Assamese/Bengali search, sorting, cursor/offset pagination, controlled rollout geography, suspended/deleted/unpublished exclusion, live-production DB outage fail-closed `503` without fabricated workers, zero unearned badges, and empty-result behavior)
  - Clean `npm run build`
- **Real Headless Chrome E2E (`next start` in isolated demo mode):**
  - `/find-professionals`: localized search (`नलसाज` / `বৈদ্যুতিক` / `"Electrician"`), category & subcategory filtering, URL query persistence across full reload, sorting, pagination/Load More, permission-based geolocation fallback, direct profile link (`/profile/[slug]`), and booking CTA (`BookingRequestDialog`), plus empty-result state and simulated DB outage (`503`) error + retry UI.
  - `/explore` & `/explore-professions`: verify zero fabricated preload on outage, honest badges, and Light/Dark visual parity at `360px` and `1440px` with `0` console errors and `0` horizontal overflow.
