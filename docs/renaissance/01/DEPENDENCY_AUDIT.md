# KAAMSETU 2.0 — Phase 01: Dependency, Toolchain & Lockfile Audit

**Audit Date:** 2026-12-27  
**Branch:** `upgrade/01-independent-baseline-audit`  
**Base Commit:** `b75690a530343c06ceb4b9a46105ce80ec028f48` (`origin/main`)  
**Scope:** Root `package.json`, `package-lock.json`, `desktop/package.json`, `.nvmrc`, `.github/workflows/ci.yml`, `vercel.json`, and `npm audit`.

---

## 1. Executive Verdict

| Check | Status | Evidence |
|---|---|---|
| Clean Lockfile Install (`npm ci`) | **VERIFIED** | Installed 518 packages in 5s (`package-lock.json` is consistent with `package.json`). |
| TypeScript Check (`npx tsc --noEmit`) | **VERIFIED** | 0 type errors across repository. |
| ESLint (`npm run lint`) | **VERIFIED** | 0 warnings, 0 errors (emits Next.js 16 deprecation notice for `next lint`). |
| Production Build (`npm run build`) | **VERIFIED** | Compiled in 7.1s; 127 route entries (17 static `○`, 110 dynamic `ƒ`). |
| Vulnerability Audit (`npm audit`) | **FAILED** | **10 vulnerabilities** total: **1 Critical**, **2 High**, **7 Moderate** (519 audited packages). |
| Node Engine Parity | **FAILED (P2)** | `package.json` (`engines.node: "22.x"`), `.nvmrc` (`22`), Vercel Prod (`v22.24.0`), local environment (`v26.15.0` triggers `EBADENGINE` warning). |
| CI Automated Test Gate | **FAILED (P1)** | `.github/workflows/ci.yml` executes `npm ci`, `lint`, `build` only — zero tests, zero `npm audit`, zero standalone `tsc --noEmit`, and ignores `upgrade/*` push branches. |
| Desktop Sub-Package Lockfile | **FAILED (P3)** | `desktop/package.json` has no `desktop/package-lock.json`. |

---

## 2. Runtime & Toolchain Matrix

| Surface | Declared / Observed Version | Source |
|---|---|---|
| Next.js | Declared `^15.1.7`, locked/built `15.5.29` | `package.json`, `npm run build` output |
| React / React DOM | `^19.0.0` | `package.json` |
| TypeScript | `^5.7.3` | `package.json` |
| Tailwind CSS | `^3.4.17` (**NOTE:** `README.md` falsely claims Tailwind CSS 4.0) | `package.json` |
| Node Engine Contract | `22.x` (`.nvmrc`: `22`) | `package.json`, `.nvmrc` |
| Vercel Production Runtime | `v22.24.0` (`bom1`) | `GET https://www.kaamsetu.cv/api/health` |
| Local Audit Host Runtime | `v26.15.0` / `npm 11.21.3` | `node -v && npm -v` |
| Desktop Wrapper (`desktop/package.json`) | `electron: ^33.0.0`, `electron-builder: ^25.1.8` | `desktop/package.json` |

---

## 3. Direct Dependencies Inventory (`package.json`)

### 3.1 Production Dependencies (`dependencies` — 33 packages)
- **Self-hosted Indian & Latin Fonts:** `@fontsource/plus-jakarta-sans` (`^5.3.0`), `@fontsource/noto-sans-devanagari` (`^5.3.0`), `@fontsource/noto-sans-bengali` (`^5.3.0`), `@fontsource/noto-sans-tamil` (`^5.3.0`), `@fontsource/noto-sans-telugu` (`^5.3.0`)
- **Framework & UI:** `next` (`^15.1.7` -> `15.5.29`), `react` (`^19.0.0`), `react-dom` (`^19.0.0`), `next-themes` (`^0.4.4`), `framer-motion` (`^12.4.7`), `lucide-react` (`^0.475.0`), `sonner` (`^2.0.1`), `class-variance-authority` (`^0.7.1`), `clsx` (`^2.1.1`), `tailwind-merge` (`^3.0.1`), `tailwindcss-animate` (`^1.0.7`)
- **Radix Primitives (11):** `@radix-ui/react-avatar` (`^1.1.3`), `@radix-ui/react-dialog` (`^1.1.6`), `@radix-ui/react-dropdown-menu` (`^2.1.6`), `@radix-ui/react-label` (`^2.1.2`), `@radix-ui/react-progress` (`^1.1.2`), `@radix-ui/react-separator` (`^1.1.2`), `@radix-ui/react-slider` (`^1.6.1`), `@radix-ui/react-slot` (`^1.1.2`), `@radix-ui/react-switch` (`^1.4.1`), `@radix-ui/react-tabs` (`^1.1.3`), `@radix-ui/react-tooltip` (`^1.1.8`)
- **Backend, AI, DB & Validation:** `@google/genai` (`^3.3.0`), `@supabase/ssr` (`^0.5.2`), `@supabase/supabase-js` (`^2.49.1`), `pg` (`^8.23.1`), `qrcode` (`^1.5.4`), `zod` (`^3.24.2`)
- **Misplaced Dev-Only Dependency in `dependencies` (P3):** `@types/qrcode` (`^1.5.6`) is listed under `dependencies` instead of `devDependencies`. Also `pg` (`^8.23.1`) is primarily consumed by test harnesses (`test/`) rather than Next.js production runtime routes (which use `@supabase/supabase-js`).

### 3.2 Development Dependencies (`devDependencies` — 11 packages)
- `@types/node` (`^22.13.4`), `@types/pg` (`^8.23.1`), `@types/react` (`^19.0.10`), `@types/react-dom` (`^19.0.4`)
- `autoprefixer` (`^10.4.20`), `postcss` (`^8.5.2`), `tailwindcss` (`^3.4.17`)
- `eslint` (`^8.57.1` — **EOL / deprecated**), `eslint-config-next` (`^15.1.7`)
- `tsx` (`^4.23.15`), `typescript` (`^5.7.3`)
- Note: `axe-core` is present transitively inside `node_modules` (from `eslint-plugin-jsx-a11y` / toolchain), not explicitly declared in `devDependencies`. Neither `@playwright/test` nor `vitest` is installed.

---

## 4. Known Vulnerabilities (`npm audit --json`)

Executed against `package-lock.json` on 2026-12-27 (**519 packages audited**):

| Package | Severity | Direct? | Advisory / CVE Summary | Fix Path Reported by `npm audit` | Target Remediation Phase |
|---|---|---|---|---|---|
| `cross-spawn` | **CRITICAL** | Transitive (dev/build chain) | Command injection on Windows batch files & argument injection (`GHSA-ghv9-86vm-4v8m`, `GHSA-m6qr-m48x-3xhh`, `GHSA-w3gc-668g-rf8f`) | `npm audit fix` (non-breaking) | Phase 02 / Security Hardening |
| `zod` (`3.24.2`) | **HIGH** | **Direct** | Memory exhaustion while validating oversized constrained collections (`GHSA-mrhx-c7xc-m3w5`) | `zod@4.6.7` (SemVer major) or add explicit body-size & array-length caps before Zod parsing | Phase 02 (body caps) + Dedicated Upgrade Phase |
| `postcss` | **HIGH** | Transitive (via `next`) | CSS stringify XSS (`GHSA-qx2v-qp2m-jg93`) & `sourceMappingURL` path traversal / `.map` disclosure (`GHSA-6g55-p6wh-862q`, `GHSA-fxqj-rqcc-2cmp`, `GHSA-r28c-9q8g-f849`) | `next@16.5.3` (SemVer major) or patched PostCSS override | Hardening / Modernization Phase |
| `next` (`15.5.29`) | **MODERATE** | **Direct** | Transitive `postcss` advisories above | `next@16.5.3` (SemVer major) | Hardening / Modernization Phase |
| `minimatch` | **MODERATE** | Transitive (`@typescript-eslint/*`) | ReDoS via globparts amplification (`GHSA-g3hv-75wg-m249`) & `minimatch.escape()` mismatch (`GHSA-c859-jr93-m5j4`) | `npm audit fix` | Phase 02 / Tooling Upgrade |
| `@typescript-eslint/{eslint-plugin,parser,type-utils,typescript-estree,utils}` (5 pkgs) | **MODERATE** | Transitive (via `eslint-config-next`) | Transitive `minimatch` advisories | Migrate from EOL `eslint@8.57.1` to ESLint 9 flat config | Tooling / Modernization Phase |

### Deprecated Package & Lifecycle Script Warnings (`npm ci`)
- Deprecated: `eslint@8.57.1`, `glob@7.2.3`, `rimraf@3.0.2`, `inflight@1.0.6`, `node-domexception@1.0.0`, `@humanwhocodes/object-schema@2.0.3`, `@humanwhocodes/config-array@0.13.0`.
- Install scripts flagged by npm 11: `esbuild@0.28.2`, `fsevents@2.3.3`, `protobufjs@7.6.6`.

---

## 5. Scripts, Bundle & CI/CD Gaps

1. **Missing `npm run typecheck` (`package.json`) — P2:** No `"typecheck": "tsc --noEmit"` script exists.
2. **Missing Unified `npm test` (`package.json`) — P2:** 74 ad-hoc `test:*` scripts exist; 2 recent suites (`test/project-rebirth-recovery.test.ts` and `test/ux-landing-header-regression.test.ts`) are not registered in `package.json`.
3. **CI Runs Zero Tests (`.github/workflows/ci.yml:1-35`) — P1:**
   - Runs `npm ci`, `npm run lint`, and `npm run build` with placeholder env vars only.
   - Runs zero automated tests, zero `npm audit`, and only triggers push runs on `["main", "phase-*"]` (ignoring `upgrade/*`).
   - 24 `test:phase40`–`test:phase54.1` scripts pass `--env-file=.env.local`, breaking headless CI where `.env.local` is absent.
4. **Heavy Client Bundles on Core Routes (`npm run build`) — P2:**
   - Shared First Load JS: `102 kB`, Edge Middleware: `109 kB`.
   - Heaviest pages: `/onboarding` (`251 kB`), `/onboarding/voice` (`251 kB`), `/explore` (`246 kB`), `/explore-professions` (`246 kB`), `/` (`219 kB`), `/dashboard` (`217 kB`), `/vendor/dashboard` (`217 kB`), `/profile/[slug]` (`200 kB`).
   - Webpack emits 3 `PackFileCacheStrategy` large-string serialization warnings (`128kiB`, `115kiB`, `272kiB`).
5. **Misplaced / Unpinned Dependencies — P3:**
   - `@types/qrcode` in `dependencies` instead of `devDependencies`.
   - `desktop/package.json` lacks a lockfile (`desktop/package-lock.json`).
   - `next-themes` (`^0.4.4`) is installed, yet dark/system theme switcher is not exposed in the live header UI.

---

## 6. Defect Summary (Dependencies & Tooling)

| ID | Severity | File / Area | Finding | Target Remediation Phase |
|---|---|---|---|---|
| DEP-01 | **P1** | `package-lock.json` (`cross-spawn`, `zod`, `postcss`) | 10 `npm audit` vulnerabilities (1 Critical, 2 High, 7 Moderate), including direct `zod` DoS | Phase 02 / Security Hardening |
| DEP-02 | **P1** | `.github/workflows/ci.yml:1-35` | CI executes zero tests, zero vulnerability scans, and excludes `upgrade/*` push branches | Phase 02 / CI & Test Infrastructure |
| DEP-03 | **P2** | `package.json` | Missing `typecheck` and unified `test` scripts; 24 scripts hardcode `--env-file=.env.local`; 2 suites unregistered | Phase 02 / Test Infrastructure |
| DEP-04 | **P2** | `package.json` (`eslint@8.57.1`) | EOL ESLint 8 and deprecated `next lint` | Modernization / Hardening Phase |
| DEP-05 | **P3** | `package.json` (`@types/qrcode`) & `desktop/package.json` | Dev types in `dependencies`; missing `desktop/package-lock.json`; unused `next-themes` switcher | Cleanup / Modernization Phase |
