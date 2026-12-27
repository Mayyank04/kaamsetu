# KAAMSETU 2.0 — PHASE 08 IMPLEMENTATION & ACCEPTANCE PLAN
## Premium Homepage & Public Website Transformation

- **Branch:** `upgrade/08-public-website-redesign`
- **Base Commit SHA:** `7e016cfac4a019ccd1dede3111ab8244b2f00792` (Phase 07: Premium Design System & Shared UI Foundation)
- **Operating Classification:** `CLASS_B_CONTROLLED_ROLLOUT` (Guwahati Urban & Shillong Urban); `platform_commission_amount = 0.00` permanently preserved.

---

## 1. Audit Findings Driving Phase 08

Direct inspection of all public-facing routes identified concrete functional, UX, dark-mode, copy truthfulness, and SEO defects:

1. **Missing Dedicated `/verify` Entry Point:** Only `/verify/[registryId]` existed; visitors had no public form to look up a skill card by Registry ID or understand verification tiers before scanning.
2. **Broken Deep-Link Query Param Hydration on Discovery Entry Points:** Homepage trade cards link to `/explore?category=<slug>`, root JSON-LD `SearchAction` targets `/find-professionals?search=...`, and `sitemap.ts` lists `/find-professionals?category=<slug>`, yet neither `/find-professionals` nor `/explore` initialized filters from URL query parameters on mount.
3. **Hardcoded Legacy Domains & Missing Open Graph / Canonical Metadata:** `src/app/layout.tsx`, `how-it-works/layout.tsx`, `explore/layout.tsx`, and `find-professionals/layout.tsx` hardcoded `https://kaamsetu-neon.vercel.app` instead of `getCanonicalAppUrl()`. `layout.tsx` lacked `metadataBase`, default `openGraph`, `twitter`, and social OG image (`src/app/opengraph-image.tsx`). `PublicProfileContainer` hardcoded `https://kaamsetu.in`, and `/verify/[registryId]` fell back to `http://localhost:3000`.
4. **Hardcoded Light-Only Styles & Unverified Claims on Secondary Public Pages:**
   - `/about`, `/how-it-works`, `/privacy`, `/terms`, `/verify/[registryId]`, `/offline`, `error.tsx`, `global-error.tsx`, and `not-found.tsx` still used hardcoded `text-forest`, `border-forest/15`, `bg-ivory`, or undefined `bg-paper-grid`, causing poor contrast in Dark Mode.
   - `/offline` displayed a fabricated phone number (`1800-KAAMSETU`) and invalid `<Link><Button>` nesting.
   - `/how-it-works` claimed unverified `"pre-approved working capital loan eligibility"`, `"Ministry logo"`, and stale `"12+ Dialects"` instead of 39 languages, and used raw `<input type="range">` + raw `<table>` instead of Phase 07 `Slider` and `Table` primitives.
   - `/about` used ungrounded macro claims and kickers above headings.
   - `/not-found` pointed `"Find Professionals"` to `/explore` instead of `/find-professionals`, and `/privacy` referenced dead `/settings` instead of `/account/security`.
5. **Homepage Hierarchy Upgrade Needed:** Reorganize `src/app/page.tsx` cleanly into the exact 10-part narrative sequence (adding a live interactive **Professional Search** bar directly below the mission-led hero and dedicated **Digital Skill Identity**, **Trust & Verification**, **Controlled Rollout Availability**, and **Conversion** sections while preserving all UX regression invariants).

---

## 2. Scoped Deliverables

1. **Shared SEO Metadata Helper & Dynamic Open Graph Image:**
   - `src/lib/seo/metadata.ts` using `getCanonicalAppUrl()` for `metadataBase`, canonical URLs, Open Graph, and Twitter metadata.
   - `src/app/opengraph-image.tsx` generating a crisp `1200×630` brand-aligned social card (`#153E35`, `#E8C999`, `#F7F5F0`).
   - Update `src/app/layout.tsx` (`metadataBase`, OG/Twitter, canonical JSON-LD), `src/app/sitemap.ts` (add `/verify`), `src/app/robots.ts` (allow `/verify`), and route layouts (`about`, `how-it-works`, `explore`, `explore-professions`, `find-professionals`, `verify`, `privacy`, `terms`, `profile/[slug]`, `worker/[slug]`).
2. **Homepage (`src/app/page.tsx`) — Clear 10-Part Hierarchy:**
   1. Mission-led hero (with live `SovereignCard` specimen + constitutional strip).
   2. Interactive professional search bar (trade/keyword + city/zone selector + quick categories routing directly to `/find-professionals?search=...&city=...&category=...`).
   3. Worker and customer pathways (split editorial panel).
   4. Professional categories (search + 12 default cards + `"Show All Trades"` / `"Show Fewer Trades"` toggle).
   5. Digital skill identity explanation + illustrative profile showcase.
   6. How KAAMSETU works (4-step sequence + link to `/how-it-works`).
   7. Trust and verification explanation (honest 4-tier verification matrix + plain-language Aadhaar privacy guarantee).
   8. Controlled rollout availability (structured Phase 07 `Table` showing Guwahati Urban, Shillong Urban, and nationwide profile coverage + `₹0.00` commission).
   9. Frequently asked questions (accessible `<details>` accordion).
   10. Clear conversion actions (Create Profile, Find Professionals, Verify a Skill Card, Open Translator).
3. **Public Pages Redesign & Truthful Alignment:**
   - `src/app/about/page.tsx` (truthful mission, structural problem, 4 worker-first principles, national interoperability roadmap without claiming unlaunched partner approvals, full Light/Dark tokens).
   - `src/app/how-it-works/page.tsx` & `layout.tsx` (honest 4-step workflow, Phase 07 `Slider` & `Table` primitives, live voice extraction demo, 39 languages, zero unverified loan/Ministry claims, truthful FAQ JSON-LD).
   - `src/app/explore-professions/page.tsx` + `src/app/explore-professions/layout.tsx` & `src/app/explore/page.tsx` + `src/app/find-professionals/page.tsx` (URL query parameter hydration `?search=&city=&category=`, dark-mode token alignment on entry shells, honest error states, zero fabricated fallbacks).
   - `src/app/profile/[slug]/page.tsx`, `src/app/worker/[slug]/page.tsx`, `src/components/profile/public-profile-container.tsx` (canonical URLs, Person JSON-LD, dark-mode private-profile state).
   - `src/app/verify/page.tsx` (new public credential verification entry point with Registry ID lookup + sample demo IDs + clear explanation of verification status codes) and refined `src/app/verify/[registryId]/page.tsx` (canonical URLs, Light/Dark tokens, truthful status banners).
   - `src/app/privacy/page.tsx` & `src/app/terms/page.tsx` (clean typography, quick section navigation, Light/Dark tokens, real `/account/security` links, canonical & OG metadata).
   - `src/app/error.tsx`, `src/app/global-error.tsx`, `src/app/not-found.tsx`, `src/app/offline/page.tsx` (calm plain-language copy, removed fake `1800-KAAMSETU` number, fixed invalid `<Link><Button>` nesting, semantic Light/Dark tokens, real recovery links).
   - `src/components/layout/institutional-header.tsx` & `institutional-footer.tsx` (verify every link performs its advertised action; add `/verify` link in footer and Partner menu so credential verification is directly discoverable).
4. **Verification & Regression Coverage:**
   - `test/phase-08-public-website.test.ts` wired into `npm run test:core`.
   - Real Chrome multi-viewport (`360, 768, 1280, 1440px` + `320px` check) visual, link, Light/Dark, keyboard, heading-hierarchy, and console/CSP verification across every public route (`/`, `/about`, `/how-it-works`, `/explore-professions`, `/find-professionals`, `/verify`, `/verify/IN-RJ-2026-4029-KS`, `/privacy`, `/terms`, `/offline`, and 404).
   - Full `typecheck`, `lint`, `check:boundaries`, `test:core`, `check:migrations:live`, and clean `npm run build`.
