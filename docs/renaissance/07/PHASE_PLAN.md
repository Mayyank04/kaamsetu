# KAAMSETU 2.0 — PHASE 07 IMPLEMENTATION & ACCEPTANCE PLAN
## Premium Design System & Shared UI Foundation

- **Branch:** `upgrade/07-premium-design-system`
- **Base Commit SHA:** `68f3a21e9a5459452bfd2e747661d5a2470bb0fc` (Phase 06: Application Security Hardening)
- **Operating Scope:** `CLASS_B_CONTROLLED_ROLLOUT` (Guwahati Urban & Shillong Urban); `platform_commission_amount = 0.00` permanently preserved.

---

## 1. Baseline Browser Findings Driving Phase 07 Scope

Before editing any UI file, baseline production screenshots (`next start` on `127.0.0.1:3107`) were captured across 9 viewports (`320, 360, 390, 430, 768, 1024, 1280, 1440, 1920px`) using real headless Chrome:

1. **P0 Production CSP Nonce Hydration Regression (reproduced across all viewports):**
   - Baseline `src/middleware.ts` emitted `script-src 'self' 'nonce-...' 'strict-dynamic'`, while `RootLayout` was statically prerendered without reading `x-nonce` and `src/lib/supabase/middleware.ts` did not explicitly forward cloned request headers into `NextResponse.next({ request: { headers } })`.
   - Result: 43 CSP console errors per page load in production mode, leaving `/` stuck on `src/app/loading.tsx`.
   - **Remediation:** Wire official Next.js 15 dynamic nonce propagation (`requestHeaders` in `updateSession` + `await headers()` in `RootLayout`), passing `nonce` to both JSON-LD `<script>` and `<ThemeProvider nonce={nonce}>` (anti-flicker `next-themes` script) with zero `'unsafe-inline'` scripts.
2. **Header Clipping at 1024px (`clippedHeaderItems: 1`):**
   - At `1024px` (`lg`), desktop primary navigation links plus all right utility buttons exceeded container width, slicing the right-hand `"Sign In"` control (`"Sig"`).
   - **Remediation:** Tune responsive spacing and utility collapse between `1024px` (`lg`) and `1280px` (`xl`) so every navigation control fits cleanly with zero clipping across all widths.
3. **Sub-44px Header Touch Targets (`768px` & desktop controls):**
   - Text-size button (`A`) measured under 40px wide at `768px`, and multiple header controls used `min-h-[40px]` instead of `min-h-[44px]`.
   - **Remediation:** Standardize interactive controls to minimum `44px × 44px` touch ergonomics.
4. **`DESIGN.md` Internal Contradictions & Missing Dark Mode / Shared Primitives:**
   - `DESIGN.md` v2.1 prohibited `rounded-xl`/`rounded-2xl`/`rounded-3xl` in §8/§25 while still referencing `rounded-xl` (§12) and `rounded-2xl` (§15).
   - `next-themes@0.4.4` was installed and referenced in `sonner.tsx`, yet `<ThemeProvider>` was never mounted and no Light/Dark/System selector existed.
   - Missing shared UI foundation primitives: `Select`, `Drawer`, `Table`, `EmptyState`, `ErrorState`, `ThemeToggle`, and an isolated visual QA showcase (`/design-system`).
   - Hardcoded light-only `caret-color`, scrollbar colors, and static hex text colors (`charcoal`, `forest`) caused low contrast in dark mode.

---

## 2. Scoped Deliverables

1. **Governance Reconciliation:** Update `DESIGN.md` to v3.0 resolving radius contradictions and codifying Light + Dark semantic tokens, regional-script typography, 44px touch targets, reduced-motion, and restrained glass boundaries.
2. **Semantic Token System & Zero-Flicker Theme Architecture:**
   - `src/app/globals.css` & `tailwind.config.ts`: Preserve `#153E35`, `#F7F5F0`, `#E8C999`, `#171D1A` in Light Mode; define harmonious forest-slate Dark Mode tokens (`#0D1714` canvas, `#13221D` cards, `#F4F1EA` text, `#88CEBC` luminous brand ink, `#E8C999` warm sand accent).
   - `src/components/theme/theme-provider.tsx` & `src/components/theme/theme-toggle.tsx`: Persistent Light/Dark/System selector via `next-themes`, strict CSP nonce compatibility, zero hydration flicker.
   - Regional script typography support (local `Plus Jakarta Sans` + Indic `Noto Sans` Devanagari, Bengali/Assamese, Tamil, Telugu + RTL `ur`/`ks` line-height safeguards).
3. **Shared UI Foundation (`src/components/ui/`):**
   - Refine `button`, `input`, `textarea`, `label`, `card`, `badge`, `dialog`, `tabs`, `dropdown-menu`, `skeleton`, `domain-skeletons`, `separator`, `switch`, `slider`, `progress`, `sonner`.
   - Create `select.tsx`, `drawer.tsx`, `table.tsx`, `empty-state.tsx`, `error-state.tsx` using existing installed dependencies (zero new npm packages).
4. **Responsive Navigation & Shell (`src/components/layout/`, `src/app/loading.tsx`, `src/app/page.tsx`):**
   - Refine `institutional-header.tsx` (theme switcher, 1024px/1280px fit, 44px targets, restrained sticky surface, dark mode), `mobile-bottom-nav.tsx`, `institutional-footer.tsx`, and `loading.tsx` (geometry-based skeleton replacing generic spinner).
   - Ensure `/` renders with crisp WCAG AA/AAA contrast in both Light and Dark modes without changing product copy or breaking UX regression assertions.
5. **Isolated Component Showcase for Visual QA:**
   - `/design-system` (`robots: { index: false, follow: false }` + `robots.ts` disallow) displaying tokens, Light/Dark/System toggle, multilingual typography & RTL, all shared UI components, skeletons, empty states, and error states with zero fabricated metrics or badges.
6. **Verification & Regression Coverage:**
   - `test/phase-07-design-system.test.ts` wired into `npm run test:core`.
   - After-change Chrome verification & screenshot inspection across `320, 360, 390, 430, 768, 1024, 1280, 1440, 1920px` in both Light and Dark modes (`0` horizontal overflow, `0` clipped header controls, `0` CSP/console errors).
   - Full `typecheck`, `lint`, `check:boundaries`, `test:core`, and clean production `build`.

---

## 3. Acceptance Criteria

- [ ] Brand colors `#153E35`, `#F7F5F0`, `#E8C999`, `#171D1A` preserved exactly in Light Mode; cohesive warm forest-slate Dark Mode implemented with WCAG AA/AAA contrast.
- [ ] Persistent Light / Dark / System theme selector works without hydration flicker and passes strict nonce CSP with `0` browser console errors.
- [ ] Local typography renders Latin + Devanagari, Bengali/Assamese, Tamil, Telugu, and RTL Urdu cleanly without clipping or overflow.
- [ ] Zero `rounded-xl`, `rounded-2xl`, `rounded-3xl`, zero `Sparkles`, zero decorative blur blobs, zero fabricated metrics/badges, zero new npm dependencies.
- [ ] All shared primitives (`Button`, `Input`, `Textarea`, `Select`, `Card`, `Badge`, `Dialog`, `Drawer`, `Table`, `Tabs`, `Skeleton`, `EmptyState`, `ErrorState`, `ThemeToggle`) refined/created and demonstrated on `/design-system`.
- [ ] Before/after screenshots captured and visually inspected across `320, 360, 390, 430, 768, 1024, 1440, 1920px` (plus `1280px`), confirming zero overflow and minimum 44px touch targets.
- [ ] All Phase 01–07 automated tests, typecheck, lint, boundary check, and clean production build pass.
