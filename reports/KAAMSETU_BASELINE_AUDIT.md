# KAAMSETU — REPOSITORY BASELINE AUDIT REPORT
**Generated:** November 29, 2026  
**Status:** BASELINE ESTABLISHED & VERIFIED  
**Operating Classification:** `CLASS_B_CONTROLLED_ROLLOUT` (Guwahati Urban & Shillong Urban)  
**Permanent Financial Invariant:** `platform_commission_amount = 0.00` on artisan wages  

---

## 1. System & Architecture Overview

| Parameter | Current Specification | Notes |
| :--- | :--- | :--- |
| **Framework** | Next.js 15.5.29 (App Router) | Modern React 19.0.0 Server & Client Components |
| **Runtime & Node** | Node.js v24.15.0 / npm 11.12.1 | Verified clean execution in local environment |
| **Language** | TypeScript 5.8 | Strict type checking (`npx tsc --noEmit` PASS) |
| **Styling & Design** | Tailwind CSS 3.4.17 + Radix UI + Lucide | Preserved KAAMSETU brand tokens (Forest `#153E35`, Sand `#E8C999`, Ivory `#F7F5F0`, Charcoal `#171D1A`) |
| **Typography** | Local Fonts via `@fontsource` & `next/font/local` | Plus Jakarta Sans, Noto Sans Devanagari, Bengali, Tamil, Telugu (100% network-independent) |
| **Database** | PostgreSQL via Supabase | Row-Level Security enabled, migrations in `supabase/migrations/` |
| **Authentication** | Supabase Auth + Phone OTP Service | Cryptographic verification proof, rate limiting, sandbox & carrier SMS isolation |
| **Hosting Platform** | Vercel | Production deployment at `https://kaamsetu-neon.vercel.app` |

---

## 2. Complete Route Inventory

### 2.1 Public & Customer-Facing Pages

| Route URL | Component Path | Rendering Mode | Auth Required | SEO Indexable | Primary Purpose |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `/` | `src/app/page.tsx` | Client Component (to be optimized to SSR) | No | Yes | Platform landing page, hero value proposition, search entry |
| `/find-professionals` | `src/app/find-professionals/page.tsx` | Client Component (to be optimized to SSR) | No | Yes | Category-based professional discovery marketplace |
| `/explore` | `src/app/explore/page.tsx` | Client Component | No | Yes | Skills exploration and trade category directory |
| `/explore-professions`| `src/app/explore-professions/page.tsx` | Client Component | No | Yes | Complete vocational professions directory |
| `/how-it-works` | `src/app/how-it-works/page.tsx` | Client Component | No | Yes | KAAMSCORE architecture, voice analysis simulator |
| `/about` | `src/app/about/page.tsx` | Server Component | No | Yes | Institutional mission, Class B boundaries, zero-commission charter |
| `/terms` | `src/app/terms/page.tsx` | Server Component | No | Yes | Legal terms of service, artisan rights, data sovereignty |
| `/privacy` | `src/app/privacy/page.tsx` | Server Component | No | Yes | Privacy policy, sovereign credential privacy, consent rules |
| `/translate` | `src/app/translate/page.tsx` | Client Component | No | Yes | Multilingual vernacular translation tool (39 languages) |
| `/verify/[registryId]`| `src/app/verify/[registryId]/page.tsx`| Dynamic Server Page | No | Yes | Public verification for sovereign credential cards |
| `/profile/[slug]` | `src/app/profile/[slug]/page.tsx` | Dynamic Server/Client Page | No | Conditional | Public worker skill portfolio profile |
| `/worker/[slug]` | `src/app/worker/[slug]/page.tsx` | Dynamic Server Page | No | Conditional | Worker canonical slug resolution |
| `/offline` | `src/app/offline/page.tsx` | Server Component | No | No | PWA offline fallback screen |

### 2.2 Authentication & Onboarding Routes

| Route URL | Component Path | Rendering Mode | Auth Required | SEO Indexable | Primary Purpose |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `/signup` | `src/app/signup/page.tsx` | Client Component | No | No | Worker & customer phone-verified registration |
| `/auth/register` | `src/app/auth/register/page.tsx` | Client Component | No | No | Canonical registration view |
| `/login` | `src/app/login/page.tsx` | Client Component | No | No | Canonical login view |
| `/auth/login` | `src/app/auth/login/page.tsx` | Client Component | No | No | Alternate auth login view |
| `/onboarding` | `src/app/onboarding/page.tsx` | Client Component | Optional | Yes | 12-step guided or voice artisan onboarding wizard |
| `/onboarding/voice` | `src/app/onboarding/voice/page.tsx` | Client Component | Optional | No | Voice attestation onboarding variant |

### 2.3 Authenticated Dashboards & Portals

| Route URL | Component Path | Rendering Mode | Auth Required | SEO Indexable | Primary Purpose |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `/dashboard` | `src/app/dashboard/page.tsx` | Client Component | Yes (Worker) | No | Sovereign worker credential, bookings, payout ledger |
| `/contractor/dashboard`| `src/app/contractor/dashboard/page.tsx`| Client Component | Yes (Contractor) | No | Contractor workforce dispatch, matching, subscription |
| `/vendor/dashboard` | `src/app/vendor/dashboard/page.tsx` | Client Component | Yes (Vendor) | No | Small vendor inventory, sales ledger, profile management |
| `/institution/dashboard`| `src/app/institution/dashboard/page.tsx`| Client Component | Yes (Institution) | No | Institutional cohort certification & metrics |
| `/bookings` | `src/app/bookings/page.tsx` | Client Component | Yes | No | Booking management interface |
| `/customer/bookings` | `src/app/customer/bookings/page.tsx`| Client Component | Yes (Customer) | No | Customer booking tracking & receipt |

---

## 3. Baseline Quality & Testing Status

Prior to any changes in this phase, all baseline test suites and static checks were executed:

- **TypeScript Compilation:** `npx tsc --noEmit` — **PASS (0 errors)**
- **ESLint Validation:** `npm run lint` — **PASS (0 warnings, 0 errors)**
- **Phase 53 (Secure Phone Auth):** `npm run test:phase53` — **14 / 14 PASS (100%)**
- **Phase 54 (Professional Marketplace):** `npm run test:phase54` — **19 / 19 PASS (100%)**
- **Phase 54.1 (Onboarding Modal Integration):** `npm run test:phase54.1` — **10 / 10 PASS (100%)**
- **Phase 44 (India-Wide & Accessibility):** `npm run test:phase44` — **20 / 20 PASS (100%)**
- **Total Passing Baseline Tests:** **63 / 63 PASS (100%)**

---

## 4. Key Improvement Opportunities (Website Toolkit Audit)

| Toolkit Item | Improvement Area | Baseline Status | Required Remediation |
| :--- | :--- | :--- | :--- |
| **Fix 01** | Modern Image Formats & Dimensions | Missing WebP/AVIF in `next.config.ts`, 2 raw `<img>` tags in vendor components | Add `formats: ['image/avif', 'image/webp']` to `next.config.ts`; replace raw `<img>` with Next.js `<Image>` |
| **Fix 02** | Lazy-Load Media & LCP Prioritization | Standard image loading without explicit fetchpriority | Set `priority` on above-the-fold hero images; ensure explicit dimensions |
| **Fix 03** | Code Splitting & Dynamic Imports | Modals and QR dialogs bundled in initial chunks | Dynamically import heavy dialogs (e.g. `BookingRequestDialog`, `QrDialog`) |
| **Fix 04** | Static Asset & CDN Caching Headers | Generic headers for static assets | Configure `Cache-Control: public, max-age=31536000, immutable` for static font/icon routes |
| **Fix 05** | API & Database Caching | Public endpoints `/api/categories` lack HTTP cache headers | Add `Cache-Control: public, s-maxage=3600, stale-while-revalidate=86400` to public taxonomy APIs |
| **Fix 06** | SSR & Static Generation | `/`, `/find-professionals`, `/how-it-works` use `"use client"` at root | Convert page wrappers to Server Components exporting metadata & rendering client views |
| **Fix 07** | Unique Page Titles & Meta Descriptions | Several routes rely on layout fallback metadata | Implement distinct titles, descriptions, canonical URLs, and OpenGraph cards for all public pages |
| **Fix 08** | Sitemap.xml & Robots.txt | `sitemap.ts` missing `/find-professionals`; includes `/login`; `robots.ts` lacks bot rules | Update `sitemap.ts` with all genuine public routes; exclude `/login`; add AI bot rules to `robots.ts` |
| **Fix 09** | Structured Data (JSON-LD) | No JSON-LD on homepage or discovery | Add `Organization`, `WebSite`, and `BreadcrumbList` schema in homepage and public pages |
| **Fix 10** | Heading Hierarchy (H1 -> H2 -> H3) | Some pages have multiple H1s or styling-only headings | Audit and enforce single semantic H1 and proper H2/H3 nesting |
| **Fix 11** | Mobile Core Web Vitals | Font swapping and layout shift risks | Verify zero layout shift, font display swap, and 44px touch targets |
| **Fix 12** | Create `llms.txt` | Missing | Authoritative `/llms.txt` explaining KAAMSETU mission, architecture, and public resources |
| **Fix 13** | AI-Quotable Content & FAQs | FAQ sections lacking on some public pages | Add structured FAQ section to `/about`, `/how-it-works`, `/find-professionals` |
| **Fix 14** | AI Crawler Policy | `robots.ts` has no dedicated AI search vs training crawler rules | Explicitly allow AI search crawlers (e.g. OAI-SearchBot, PerplexityBot) while protecting private routes |
| **Fix 15** | Secrets & API Key Audit | Need repo scan | Verify no private Supabase service-role keys or Twilio secrets are exposed to client |
| **Fix 16** | Server-Side Validation | Core routes validated | Ensure all public API endpoints enforce strict schema validation |
| **Fix 17** | Rate Limiting | Implemented on auth | Confirm rate limiting on OTP, login, and search endpoints |
| **Fix 18** | Supabase Row Level Security | RLS enabled on core tables | Verify RLS policies prevent cross-tenant data access |
| **Fix 19** | Security Headers & HTTPS | `next.config.ts` has CSP and HSTS | Enhance Permissions-Policy and ensure CSP compatibility with Next.js image pipeline |
| **Fix 20** | Error Tracking & Web Vitals | Basic logging | Implement Web Vitals reporting component and production error boundary |
