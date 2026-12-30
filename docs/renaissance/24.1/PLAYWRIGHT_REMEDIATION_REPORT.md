# KAAMSETU 2.0 — Phase 24.1 Playwright Remediation Report

**Phase:** Phase 24.1
**Evidence Status:** `VERIFIED` (24/24 PASS locally on macOS `darwin` AND 24/24 PASS remotely on GitHub Actions `ubuntu-26.04` in run `52738219690`, job `163226067956`, 1m 30s)

---

## 1. Two-Layer Root Cause Diagnosis

1. **Primary Failure (Run `52234470541`, Job `161530467880`):**
   - `build-and-budgets` uploaded `path: .next/` via `actions/upload-artifact@v4` without `include-hidden-files: true`. `upload-artifact@v4` silently ignores hidden folders/files by default (`No files were found with the provided path: .next/`), causing Playwright's `download-artifact@v4` step to fail immediately with `Artifact not found for name: next-production-build`.
2. **Secondary Failure Uncovered on First Remote Playwright Run (`52735778594` & `52737270971`):**
   - Once `.next/` downloaded cleanly, **22/24** tests passed immediately on Ubuntu 26.04 (`14/14` WCAG 2.2 AA Light/Dark, `4/4` E2E journeys, `3/3` production smoke suites, `1/3` visual suites).
   - 3 visual baselines (`home-desktop-1440.png` 0.05 diff, `login-mobile-360.png` 0.08 diff, `offline-shell-mobile-360.png` 0.11 diff) exceeded the strict `0.04` threshold solely because `playwright.config.ts` omitted `{platform}` from `snapshotPathTemplate`, forcing Linux FreeType/DejaVu renders against macOS CoreText/Georgia baselines.

## 2. Remediations Applied (`be2c53d`, `55a75de`, `e49d83a`, `d10c22a`)

- `.github/workflows/ci.yml`: Added `include-hidden-files: true` and `if-no-files-found: error` on `next-production-build` upload, plus an explicit `.next/BUILD_ID` integrity check in Playwright right after download.
- `playwright.config.ts` & `e2e/__screenshots__/{darwin,linux}/`: Adopted Playwright's canonical platform-scoped path `"{testDir}/__screenshots__/{platform}/{arg}{ext}"` while keeping `maxDiffPixelRatio: 0.04` and `animations: "disabled"` untouched. Every Linux baseline was visually inspected from downloaded CI diff artifacts before approval.

## 3. Verified Suite Results (`24 / 24 PASS`, `0` Skipped, `0` Flaky)

- **WCAG 2.2 AA Accessibility (`e2e/accessibility.spec.ts`):** `14 / 14` PASS (7 routes × Light & Dark)
- **Critical End-to-End Journeys (`e2e/critical-journeys.spec.ts`):** `4 / 4` PASS (Homepage search + trade toggle + URL-synced Find Professionals, unified inline phone OTP + optional email registration, Dark Mode reload persistence + keyboard skip-link focus, honest unknown Registry ID verification)
- **Production Smoke & Security Headers (`e2e/smoke.spec.ts`):** `3 / 3` PASS (public routes `200` + `0` page errors + `0` horizontal overflow, unauthenticated `/dashboard` → `/login` redirect + `private, no-store` auth headers, PWA manifest/icons/SW/`offline.html`)
- **Visual Regression Baselines (`e2e/visual-regression.spec.ts`):** `3 / 3` PASS across 5 screenshots on both `darwin` and `linux`
- **Additional 8-Viewport Matrix (`320`, `360`, `390`, `430`, `768`, `1024`, `1440`, `1920px` × `12` routes):** `96 / 96` loads, `0` horizontal overflows, `0` page errors.
