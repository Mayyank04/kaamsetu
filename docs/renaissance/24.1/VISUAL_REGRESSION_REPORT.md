# KAAMSETU 2.0 — Phase 24.1 Visual Regression Report

**Phase:** Phase 24.1
**Evidence Status:** `VERIFIED` (Both `darwin` macOS and `linux` Ubuntu 26.04 Playwright Chromium)

---

## 1. Root Cause of Cross-OS Visual Diffs on Remote CI

In Phase 21, `playwright.config.ts` configured:
```ts
snapshotPathTemplate: "{testDir}/__screenshots__/{arg}{ext}"
maxDiffPixelRatio: 0.04
```
Sharing a single macOS-generated PNG across both macOS (`darwin`) and Ubuntu CI (`linux`) caused false visual regression failures on remote run `52735778594` and `52737270971` even though zero layout bugs existed:
- **`home-desktop-1440.png` (0.05 pixel diff):** FreeType on Ubuntu 26.04 rendered `"Master Industrial Electrician & Solar Installer"` on 1 line vs CoreText on macOS wrapping `"Installer"` onto 2 lines (22px vertical shift of the lower search card).
- **`login-mobile-360.png` (0.08 pixel diff):** `font-serif` uses Georgia on macOS (wrapping `"Sign In to\nKAAMSETU"` onto 2 lines) vs DejaVu/Liberation Serif on Ubuntu (fitting `"Sign In to KAAMSETU"` on 1 line).
- **`offline-shell-mobile-360.png` (0.11 pixel diff):** `public/offline.html` uses `system-ui` (San Francisco on macOS vs DejaVu Sans on Ubuntu, wrapping `"You appear to be\noffline"` onto 2 lines).
- **`find-professionals-desktop-1440.png` & `home-mobile-360.png`:** Already passed within `<= 0.04` across both platforms.

## 2. Visual Review & Platform-Scoped Remediation (`e49d83a`, `d10c22a`)

- **Strict threshold preserved:** `maxDiffPixelRatio: 0.04` and `animations: "disabled"` were **NOT** weakened.
- **Visual inspection completed before approval:** Every actual Linux render (`home-desktop-1440-actual.png`, `login-mobile-360-actual.png`, `offline-shell-mobile-360-actual.png`) and diff PNG was downloaded from GitHub Actions artifacts (`52735778594`, `52737270971`) and visually inspected — confirming crisp typography, zero clipping, zero overlap, zero broken icons, and exact KAAMSETU brand adherence.
- **Fix applied:** Updated `playwright.config.ts` to Playwright's standard platform-scoped template `"{testDir}/__screenshots__/{platform}/{arg}{ext}"` with verified `e2e/__screenshots__/darwin/` and `e2e/__screenshots__/linux/` baselines.

## 3. 8-Viewport Responsive Audit (`320px`–`1920px`)

Independently executed across `320`, `360`, `390`, `430`, `768`, `1024`, `1440`, and `1920px` over `12` core routes (`96 / 96` loads):
- **Horizontal Overflows:** `0 / 96`
- **Uncaught Page Errors:** `0 / 96`
