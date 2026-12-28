# KAAMSETU 2.0 — PHASE 08 REPORT
## Premium Homepage & Public Website Transformation

- **Branch:** `upgrade/08-public-website-redesign`
- **Base Commit SHA:** `7e016cfac4a019ccd1dede3111ab8244b2f00792` (Phase 07)
- **Operating Classification:** `CLASS_B_CONTROLLED_ROLLOUT` (Guwahati Urban & Shillong Urban); `platform_commission_amount = 0.00` permanently preserved.

---

## 1. Executive Summary

Phase 08 applied the approved Phase 07 design system across every public-facing KAAMSETU page, structured the Homepage into the required 10-part narrative hierarchy with a working search entry bar, introduced a dedicated public credential verification entry point (`/verify`), wired URL query-parameter hydration on discovery routes, eliminated hardcoded legacy domains and fabricated/unverified claims across public copy, upgraded all system pages (`error`, `global-error`, `not-found`, `offline`), and added canonical SEO metadata, dynamic Open Graph imagery (`/opengraph-image`), updated `sitemap.xml`, `robots.txt`, and structured JSON-LD.

All **66/66** real-browser route × viewport × theme checks across **11 public routes** passed with **0** failures, **0** console/CSP errors, **0** horizontal overflow, **1** `<h1>` per page, and verified end-to-end search and verification journeys.

---

## 2. Summary of Deliverables

### 2.1 Homepage 10-Part Hierarchy (`src/app/page.tsx`)
1. **Mission-led hero:** Headline, respectful worker copy, direct CTAs (`/onboarding`, `/find-professionals`), grounded 3-item constitutional strip (`₹0.00` commission, `39` languages, `Guwahati & Shillong`), and live `SovereignCard` specimen.
2. **Professional search:** Interactive trade/keyword + service-area selector routing directly to `/find-professionals?search=...&city=...`, quick trade chips, and direct `/verify` link.
3. **Worker and customer pathways:** Two-column editorial split panel contrasting skilled workers (`/onboarding`, `/translate`) with homeowners and site contractors (`/find-professionals`, `/verify`).
4. **Professional categories:** Trade search filter + category buttons + 12 default trade cards + `"Show All Trades"` / `"Show Fewer Trades"` toggle (`aria-expanded`).
5. **Digital skill identity explanation:** Structured breakdown of the portable Registry ID, QR verification, privacy toggle, and honest badges, paired with a balanced 4-card illustrative profiles row (`FEATURED_PROFESSIONALS.slice(0, 4)`).
6. **How KAAMSETU works:** Four-step sequence linking directly to `/how-it-works`.
7. **Trust and verification explanation:** Honest 4-tier breakdown (`Self-Declared`, `Phone Verified`, `Peer Endorsed`, `Institution Verified`) plus plain-language Aadhaar privacy explanation.
8. **Controlled rollout availability:** Phase 07 `<Table>` showing exact PIN ranges (`781001–781039` Guwahati Urban, `793001–793022` Shillong Urban, and nationwide profile coverage) with `₹0.00` commission.
9. **Frequently asked questions:** Accessible `<details>` accordion covering degrees/language, commission, OTP scope, pilot zones, optional email, and QR lookup.
10. **Clear conversion actions:** Deep Forest conversion band linking to `/onboarding`, `/find-professionals`, `/verify`, and `/translate`.

### 2.2 Public Pages, Verification Entry Point & System Pages
- **Public Credential Verification (`/verify` & `/verify/[registryId]`):**
  - Created `src/app/verify/page.tsx` and `src/components/verify/verify-lookup-form.tsx` (supports Registry IDs or pasted `/verify/...` URLs; gates demo sample buttons strictly on `isDemoPersistenceAllowed()` so strict production never exposes demo buttons).
  - Updated `src/app/verify/[registryId]/page.tsx` and `src/components/verify/print-button.tsx` to use `getCanonicalAppUrl()`, Light/Dark semantic tokens, and truthful status banners (`Active`, `Demo / Sandbox`, `Expired`, `Suspended`, `Revoked`, `Integrity Check Failed`).
- **About (`src/app/about/page.tsx`):** Rebuilt with truthful mission narrative, four platform commitments, honest NCO/NSQF and partner-pending DigiLocker status, full Light/Dark contrast, and zero kickers or unverified macro claims.
- **How It Works (`src/app/how-it-works/page.tsx` & `layout.tsx`):** Replaced raw range sliders and HTML table with Phase 07 `Slider`, `Textarea`, and `Table` primitives; fixed stale `"12+ Dialects"` -> `39 Indian Languages`, removed unverified loan and `"Ministry logo"` claims, preserved live skill extraction tester, and updated `FAQPage` JSON-LD.
- **Discovery & Profile Entry Points (`explore/page.tsx`, `explore/layout.tsx`, `explore-professions/layout.tsx`, `find-professionals/page.tsx`, `find-professionals/layout.tsx`, `profile/[slug]/page.tsx`, `public-profile-container.tsx`):**
  - Added URL query hydration (`?search=&category=&city=`) in `explore/page.tsx` to match `find-professionals/page.tsx`.
  - Applied dark-mode semantic tokens to discovery headers, category grids, and private-profile state; added `Person` JSON-LD and canonical metadata on `/profile/[slug]`.
- **Legal Pages (`src/app/privacy/page.tsx`, `src/app/terms/page.tsx`):** Harmonized Light/Dark surfaces, canonical OG metadata, real `/account/security` and `/dashboard` links (`prefetch={false}`), and preserved all DPDP, zero-Aadhaar, and zero-commission guarantees.
- **Error, Not-Found & Offline Pages (`error.tsx`, `global-error.tsx`, `not-found.tsx`, `offline/page.tsx`):**
  - Reused Phase 07 `ErrorState` in `error.tsx`, added dark-mode media support in `global-error.tsx`, fixed `not-found.tsx` links (`/`, `/find-professionals`, `/verify`), removed fabricated `1800-KAAMSETU` number and invalid `<Link><Button>` nesting in `offline/page.tsx`.
- **Navigation & Footer (`institutional-header.tsx`, `institutional-footer.tsx`):** Added direct `/verify` and `/explore-professions` links; added `prefetch={false}` on links pointing to auth-protected portals (`/contractor/dashboard`, `/institution/dashboard`, `/vendor/dashboard`, `/customer/bookings`, `/account/security`, `/dashboard`) to prevent unauthenticated prefetch redirects and CSP console errors.

### 2.3 SEO Metadata, Open Graph, Sitemap & Robots
- Created `src/lib/seo/metadata.ts` (`buildPublicMetadata`) anchored to `getCanonicalAppUrl()`.
- Created `src/app/opengraph-image.tsx` generating a `1200×630` brand-aligned PNG social card (`HTTP 200`, `image/png`).
- Updated `src/app/layout.tsx`, `src/app/sitemap.ts`, `src/app/robots.ts`, and all public page layouts to eliminate hardcoded legacy domains and expose `/verify`.

---

## 3. Verification Evidence

### 3.1 Live Chrome Multi-Route, Accessibility & Visual QA (`next start` on `127.0.0.1:3108`)

Audited **11 public routes** (`/`, `/about`, `/how-it-works`, `/explore-professions`, `/find-professionals`, `/verify`, `/verify/IN-RJ-2026-4029-KS`, `/privacy`, `/terms`, `/offline`, `/nonexistent-route-check`) across `360, 768, 1280, 1440px` (Light) and `360, 1440px` (Dark):

| Check | Result | Classification |
|---|---|---|
| Total route × viewport × theme checks | **`66/66` passed (`0` failures)** | **VERIFIED** |
| Horizontal overflow (`scrollWidth > innerWidth`) | `0/66` | **VERIFIED** |
| Heading hierarchy (`h1Count === 1`) | `66/66` | **VERIFIED** |
| Broken images / missing `alt` attributes | `0/66` | **VERIFIED** |
| Dead `#` links / unlabeled visible buttons | `0/66` | **VERIFIED** |
| Console / CSP errors & uncaught page exceptions | `0/66` | **VERIFIED** |
| `/opengraph-image` / `/sitemap.xml` / `/robots.txt` | HTTP `200` (`image/png`), `/verify` included & allowed | **VERIFIED** |
| E2E Journey: Homepage search -> `/find-professionals?search=Electrician&city=Guwahati` | Navigated cleanly with `searchInputVal="Electrician"`, `cityVal="Guwahati"` | **VERIFIED** |
| E2E Journey: `/verify` lookup -> `/verify/IN-RJ-2026-4029-KS` | Navigated cleanly; worker card & `DEMO / SANDBOX SKILL CARD` banner verified | **VERIFIED** |

Visual inspection of rendered PNGs additionally caught two dark-mode contrast spots (`PrintCredentialButton` and `/find-professionals` "Browse by Profession" heading/tile icons), which were repaired and re-verified.

### 3.2 Automated Quality & Regression Gates

| Command | Result | Classification |
|---|---|---|
| `npm run typecheck` (`tsc --noEmit`) | Exit `0` (0 errors) | **VERIFIED** |
| `npm run lint` (`next lint`) | Exit `0` (0 warnings, 0 errors) | **VERIFIED** |
| `npm run check:boundaries` | `507` files, `0` cycles, `0` violations | **VERIFIED** |
| `npm run test:core` (Phases 02–08 + 37 + 50–54.1 + Rebirth + UX) | **`198/198` passed** across `87` suites (`0` failures) | **VERIFIED** |
| `npm run check:migrations:live` | Passed against disposable local PostgreSQL | **VERIFIED** |
| `npm run build` | Exit `0` (`○ /opengraph-image`, `ƒ /verify`, `ƒ /verify/[registryId]`, all routes clean) | **VERIFIED** |

---

## 4. Unchanged External Blockers

1. Remote hosted Supabase project hostname (`anwppwjlismjyovbyfmb.supabase.co`) returns `NXDOMAIN` (requires owner infrastructure restoration).
2. Live Twilio/DLT SMS credentials and ONDC signing keys remain unconfigured locally.
3. Production Vercel deployment sync requires owner authorization after review/merge.
