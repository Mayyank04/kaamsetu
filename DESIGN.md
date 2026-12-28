# KAAMSETU DESIGN SYSTEM SPECIFICATION (DESIGN.md)

**Product Mission:** "Every skill deserves to be seen, even without a degree."  
**Domain:** Sovereign Worker Identity, Cryptographic Trust, Fair Labor Economics, Institutional Skill Infrastructure.  
**Operating Classification:** `CLASS_B_CONTROLLED_ROLLOUT` (Guwahati Urban, Assam & Shillong Urban, Meghalaya).  
**Permanent Constitutional Invariant:** `platform_commission_amount = 0.00` on artisan earnings.  
**Specification Version:** 3.0 (Phase 07 — Premium Design System & Shared UI Foundation)

---

## 1. BRAND PHILOSOPHY

KAAMSETU is built for informal artisans, master carpenters, solar electricians, masons, plumbers, small contractors, customers, and skill missions.

The platform rejects generic SaaS clichés, atmospheric gradient blur blobs, decorative glassmorphism, purple/neon dark-mode tropes, and corporate hype.

Our visual identity is rooted in **Tactile Dignity & Institutional Craftsmanship**:
- **Physical Credential Weight:** Interfaces evoke high-security guild documents, clean ledger tables, and crisp 1px structural hairlines.
- **Worker Respect:** Workers are treated as skilled craftspeople with verifiable hands-on experience, never commoditized "gig units".
- **Dignity Over Decoration:** Clear typographic hierarchy, balanced whitespace, tactile hairline boundaries, and zero decorative noise.
- **Multilingual Equality:** Indian vernacular scripts (Devanagari, Eastern Nagari / Assamese & Bengali, Tamil, Telugu, Urdu/Kashmiri RTL) receive locally hosted fonts and vertical line-height headroom so diacritics and matras never clip.

---

## 2. VISUAL DIRECTION & THEME MODES

- **Metaphor:** The Master Artisan's Registry and Guild Ledger.
- **Theme Support:** Persistent **Light / Dark / System** selection persisted via `localStorage` (`kaamsetu-theme`), initialized before first paint with a strict CSP nonce script to prevent theme hydration flicker.
- **Light Mode (Daylight Parchment — Default):** Warm Ivory canvas (`#F7F5F0`), solid white/warm card paper surfaces (`#FFFFFF` / `#FCFBF7`), Deep Forest Green primary anchor (`#153E35`), Warm Sand highlight accent (`#E8C999`), Deep Charcoal body text (`#171D1A`).
- **Dark Mode (Evening Guild Ledger):** Grounded deep forest-slate canvas (`#0D1714`), elevated forest-charcoal card surfaces (`#13221D`), Warm Ivory primary typography (`#F4F1EA`), luminous forest-sage brand ink (`#88CEBC`) for headings and links, and Warm Sand accent (`#E8C999`). Zero cold purple/black neon palettes.
- **Restrained Glass Policy:** Translucent backdrop blur (`backdrop-blur-sm`) is permitted **exclusively** on sticky navigation chrome (`InstitutionalHeader`, `MobileBottomNav`) and modal/drawer scrims (`DialogOverlay`, `DrawerOverlay`) for spatial continuity. Cards, tables, forms, and content panels must remain solid, opaque surfaces.

---

## 3. COLOR TOKENS

### 3.1 Immutable Brand Anchor Palette
| Token Name | Hex Code | Role |
|---|---|---|
| `forest` (Brand Primary) | `#153E35` | Primary institutional actions, headers, trust seals, top bar |
| `ivory` (Brand Canvas) | `#F7F5F0` | Daylight warm parchment canvas, light text on forest surfaces |
| `sand` (Brand Accent) | `#E8C999` | Highlight accent, active badges, secondary callouts, endorsement seals |
| `charcoal` (Light Ink) | `#171D1A` | Primary high-contrast body text in light mode (WCAG AAA 12.8:1 on Ivory) |

### 3.2 Semantic Surface, Ink & Status Tokens (Light vs Dark)
| Semantic Token | CSS Variable | Light Value | Dark Value | Purpose |
|---|---|---|---|---|
| `background` | `--background` | `43 30% 96%` (`#F7F5F0`) | `162 27% 7%` (`#0D1714`) | Page canvas |
| `foreground` | `--foreground` | `150 12% 10%` (`#171D1A`) | `43 29% 94%` (`#F4F1EA`) | Primary text |
| `surface` / `card` | `--card` | `0 0% 100%` (`#FFFFFF`) | `160 28% 10%` (`#13221D`) | Card & panel surface |
| `surface-elevated` | `--surface-elevated` | `45 38% 98%` (`#FCFBF7`) | `161 24% 13%` (`#192924`) | Secondary panels, callouts, split panes |
| `surface-subtle` | `--surface-subtle` | `160 18% 94%` (`#ECF3F0`) | `161 22% 16%` (`#20322C`) | Table headers, segmented wells, tag fills |
| `brand-ink` | `--brand-ink` | `167 49% 16%` (`#153E35`) | `164 43% 67%` (`#88CEBC`) | Accessible headings, active links, icons (AA/AAA) |
| `primary` | `--primary` | `167 49% 16%` (`#153E35`) | `164 45% 42%` (`#3B9B83`) | Interactive primary control fills |
| `primary-foreground` | `--primary-foreground` | `43 30% 96%` (`#F7F5F0`) | `162 35% 6%` (`#0A1512`) | Text on primary controls |
| `secondary` | `--secondary` | `36 63% 75%` (`#E8C999`) | `36 63% 75%` (`#E8C999`) | Warm sand accents |
| `muted` | `--muted` | `150 10% 92%` | `161 20% 17%` | Skeleton fills, muted containers |
| `muted-foreground` | `--muted-foreground` | `150 6% 32%` | `156 14% 72%` | Metadata, helper copy, captions (>= 6:1 contrast) |
| `border` | `--border` | `167 16% 84%` | `161 18% 22%` | 1px structural hairline boundaries |
| `border-strong` | `--border-strong` | `167 22% 72%` | `161 20% 30%` | Form inputs, interactive hover borders |
| `divider` | `--divider` | `167 16% 90%` | `161 18% 17%` | Internal row & section dividers |
| `ring` | `--ring` | `167 49% 16%` | `36 63% 75%` | 2px keyboard `focus-visible` ring |
| `status-success` | `--status-success` | `145 61% 20%` (`#14532D`) | `145 55% 64%` | Verified phone, confirmed payouts, active dispatch |
| `status-warning` | `--status-warning` | `32 81% 29%` (`#854D0E`) | `38 85% 68%` | Sandbox/test verification, pilot boundary notices |
| `status-info` | `--status-info` | `167 49% 16%` (`#153E35`) | `164 43% 67%` | Informational guidance |
| `destructive` | `--destructive` | `0 70% 35%` (`#991B1B`) | `0 78% 66%` | Validation errors, revocations, destructive actions (>= 5.1:1 dark / 8.3:1 light) |

---

## 4. TYPOGRAPHY & REGIONAL SCRIPT SYSTEM

### 4.1 Locally Hosted Fonts (`next/font/local`)
All core typefaces are preloaded locally from `src/fonts/` with zero external Google Fonts runtime dependencies:
- **Latin Display & Interface:** `Plus Jakarta Sans` (Weights `400`, `500`, `600`, `700`, `800`).
- **Devanagari (Hindi, Marathi, Nepali, Maithili, Konkani, Dogri, Bodo, Sanskrit):** `Noto Sans Devanagari` (`400`–`700`).
- **Eastern Nagari (Assamese, Bengali, Manipuri):** `Noto Sans Bengali` (`400`–`700`).
- **Tamil:** `Noto Sans Tamil` (`400`–`700`).
- **Telugu:** `Noto Sans Telugu` (`400`–`700`).
- **Data & Cryptographic Numerals:** `ui-monospace`, `SFMono-Regular`, `Menlo`, monospace paired with `tabular-nums` for wages (`₹0.00`), phone numbers, PIN codes, and credential hashes.

### 4.2 Type Scale
| Role | Desktop Size / Leading | Mobile Size / Leading | Weight | Tracking |
|---|---|---|---|---|
| **Display Hero** | `2.5rem` (40px) / `1.15` | `1.875rem` (30px) / `1.2` | `700`–`800` | `-0.025em` |
| **H1 (Page Title)** | `2.0rem` (32px) / `1.2` | `1.5rem` (24px) / `1.25` | `700` | `-0.02em` |
| **H2 (Section Header)** | `1.5rem` (24px) / `1.3` | `1.25rem` (20px) / `1.3` | `700` | `-0.015em` |
| **H3 (Card Title)** | `1.125rem` (18px) / `1.35` | `1.0rem` (16px) / `1.4` | `600`–`700` | `-0.01em` |
| **Body (Default)** | `0.9375rem` (15px) / `1.55` | `0.875rem` (14px) / `1.55` | `400` | `normal` |
| **Small / Meta** | `0.8125rem` (13px) / `1.45` | `0.75rem` (12px) / `1.45` | `500` | `normal` |
| **Micro Tag / Label** | `0.75rem` (12px) / `1.35` | `0.75rem` (12px) / `1.35` | `600` | `0.04em` |

### 4.3 Regional Script & RTL Safeguards
- Indic and RTL languages (`hi`, `as`, `bn`, `ta`, `te`, `mr`, `ur`, `ks`) automatically receive `line-height: 1.68` on body copy and `1.32` on headings via `:lang(...)` rules in `globals.css` so upper/lower vowel signs (matras) never collide or clip.
- Urdu (`ur`) and Kashmiri (`ks`) set `document.documentElement.dir = "rtl"` with logical spacing and `.rtl-flip` directional iconography.
- Accessibility text scaling (`html.text-size-large`) increases root scale to `112.5%` without triggering horizontal overflow.

---

## 5. SPACING, BREAKPOINTS, RADII & ELEVATION

### 5.1 Modular Spacing Scale (4px / 8px rhythm)
- `4px` (`1`): Micro badge gap, icon spacing.
- `8px` (`2`): Compact controls, inline chips, tag groups.
- `12px` (`3`): Input internal padding, alert inset.
- `16px` (`4`): Mobile card padding, form vertical rhythm.
- `24px` (`6`): Desktop card padding, grid gutters.
- `32px` (`8`): Major panel padding, split layouts.
- `48px`–`80px` (`12`–`20`): Section rhythm.

### 5.2 Responsive Verification Breakpoints
All shared layouts and primitives are verified across: `320px` (compact mobile), `360px` (standard Android), `390px` (modern mobile), `430px` (large mobile), `768px` (tablet portrait), `1024px` (tablet landscape / compact laptop), `1280px` (standard laptop), `1440px` (desktop), and `1920px` (wide display). Zero horizontal overflow (`scrollWidth <= innerWidth`) is required at every width.

### 5.3 Calibrated Border & Radius Standard (Reconciled v3.0)
- **Borders:** Tactile 1px borders (`border-border`, `border-border-strong`). Never stack heavy borders with heavy drop shadows.
- **Permitted Radii:**
  - `rounded-xs` (`2px`): Technical chips, monospace codes, active tab pills.
  - `rounded-sm` (`4px`): Buttons, form inputs, selects, textareas, badges, table containers, avatars.
  - `rounded-md` (`6px`): Cards, dialogs, drawers, dropdown menus, sovereign certificates.
  - `rounded-lg` (`8px`): Reserved solely for large media frames when explicitly needed.
  - `rounded-full`: Circular status dots, switches, sliders, progress tracks.
- **Prohibited:** `rounded-xl`, `rounded-2xl`, and `rounded-3xl` are strictly forbidden anywhere in `src/` (enforced by automated regression tests).

### 5.4 Elevation Rules
- `shadow-sovereign-sm`: Rest state for elevated cards.
- `shadow-sovereign-md`: Open dropdown menus, hover popovers, floating toasts.
- `shadow-sovereign-lg`: Dialogs and slide-over drawers.
- `shadow-credential-card`: Digital skill identity card highlight.
- Dark mode uses crisp hairline elevation borders (`border-border`) with subtle dark ambient shadows rather than colored glow halos.

---

## 6. SHARED UI COMPONENT CATALOG (`src/components/ui/` & `src/components/theme/`)

Every shared primitive enforces: **minimum 44px touch targets** on interactive controls, WCAG AA/AAA light & dark contrast, keyboard navigation with visible focus rings (`focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2`), and `prefers-reduced-motion` compliance.

| Component | Path | Purpose & Standards |
|---|---|---|
| `ThemeProvider` | `src/components/theme/theme-provider.tsx` | Persistent Light/Dark/System theme context (`next-themes`) with CSP `nonce` forwarding |
| `ThemeToggle` | `src/components/theme/theme-toggle.tsx` | Accessible Light/Dark/System menu & segmented controls (`44px` minimum target) |
| `Button` | `src/components/ui/button.tsx` | `default`, `secondary`, `sand`, `outline`, `ghost`, `terracotta`, `destructive`, `link`; `default`/`lg`/`icon` >= `44px` |
| `Input` & `Textarea` | `src/components/ui/input.tsx`, `textarea.tsx` | `44px` input height, semantic surface/border, `aria-invalid` error styling |
| `Select` | `src/components/ui/select.tsx` | Accessible styled native `<select>` with custom indicator, `44px` height, dark-safe options |
| `Label` | `src/components/ui/label.tsx` | High-contrast accessible form field labels |
| `Card` | `src/components/ui/card.tsx` | Solid paper container (`rounded-md`, `border-border`), semantic title & muted description |
| `Badge` & `VerifiedPhoneBadge` | `src/components/ui/badge.tsx`, `verified-phone-badge.tsx` | Honest verification tiers (`default`, `verified`, `sand`, `sovereign`, `provisional`, `info`, `outline`, `destructive`) |
| `Dialog` | `src/components/ui/dialog.tsx` | Focus-trapped modal (`rounded-md`), restrained scrim, `44px` close button |
| `Drawer` | `src/components/ui/drawer.tsx` | Radix Dialog-backed slide-over panel (`right`, `left`, `bottom`), Escape close, `44px` close button |
| `Table` | `src/components/ui/table.tsx` | Responsive scrollable data ledger with zebra striping, `tabular-nums`, sticky-ready headers |
| `Tabs` | `src/components/ui/tabs.tsx` | Keyboard arrow-navigable tabs (`min-h-[44px]`), semantic active indicator |
| `DropdownMenu` | `src/components/ui/dropdown-menu.tsx` | Accessible popover menu with calibrated `rounded-sm` items |
| `Skeleton` & Domain Skeletons | `src/components/ui/skeleton.tsx`, `domain-skeletons.tsx` | Geometry-matching skeletons (`WorkerCardSkeleton`, `ExploreGridSkeleton`, `ProfileHeroSkeleton`, `DashboardMetricsSkeleton`, `BookingCardSkeleton`, `ContractorRosterSkeleton`, `InstitutionalCohortSkeleton`) |
| `EmptyState` | `src/components/ui/empty-state.tsx` | Plain-language empty state with primary/secondary actions, zero fake placeholder data |
| `ErrorState` | `src/components/ui/error-state.tsx` | `role="alert"` actionable error boundary/view with retry action and optional error reference |
| `Switch`, `Slider`, `Progress`, `Separator`, `Avatar`, `Toaster` | `src/components/ui/` | Accessible controls harmonized across Light & Dark modes |

### Isolated Visual QA Showcase
- Route: `/design-system` (explicitly `noindex, nofollow` and excluded from `sitemap.ts` & `robots.ts`).
- Demonstrates tokens, live Light/Dark/System switching, Latin + Indic + RTL script specimens, all interactive primitives, skeletons, empty states, and error states for visual QA across all 8+ viewports.

---

## 7. NAVIGATION & BROWSER SURFACES

- **Desktop Header (`InstitutionalHeader`):** Sticky restrained-glass header (`bg-background/95 backdrop-blur-sm border-b border-border`), top announcement strip (no duplicate Sign In), primary links, role-scoped dashboard resolver, compact `ThemeToggle`, 39-language switcher, `Create Profile` primary CTA, and `Sign In` (no adjacent `Sign Up` button). Fits comfortably with zero clipping at `1024px`, `1280px`, `1440px`, and `1920px`.
- **Mobile Navigation:** Slide-over menu drawer with `ThemeToggle` segmented control, text-size toggle, 39-language grid, and `>= 44px` touch links, paired with a 4-item fixed `MobileBottomNav` (`safe-area-bottom`, `aria-current="page"`).
- **Browser Surfaces:** Text selection (`bg-sand text-forest`), input caret (`var(--ring)`), custom scrollbars (`--scrollbar-track` / `--scrollbar-thumb`), focus-visible outlines, and tabular numerals are themed consistently in both Light and Dark modes.

---

## 8. ANTI-AI DESIGN GOVERNANCE & COPY DISCIPLINE

1. **Zero Decorative AI Tropes:** No purple/black neon gradients, no floating blur orbs, no decorative frosted-glass cards, no `Sparkles` icons, no hover sliding arrows, no `rounded-xl`/`2xl`/`3xl`.
2. **Honest Evidence Only:** Never display fabricated user counts, fake testimonials, fake ratings, or unearned "Verified" labels on self-declared worker inputs. Distinguish `Phone verified` (carrier SMS) from `Test verified` (sandbox).
3. **Humanized Product Copy:** Plain, respectful, specific language for skilled workers and customers. Avoid startup hype ("revolutionize", "seamless", "synergy"), forced triads, and em dashes in UI headings/labels.
4. **Constitutional & Legal Surfaces:** Preserve permanent `₹0.00` platform commission on artisan wages, Guwahati & Shillong controlled dispatch boundaries, `/terms`, and `/privacy`.
