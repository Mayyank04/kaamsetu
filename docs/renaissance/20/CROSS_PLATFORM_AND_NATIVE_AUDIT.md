# KAAMSETU 2.0 — PHASE 20: PWA, CACHING SAFETY, CROSS-PLATFORM & NATIVE AUDIT

- **Branch:** `upgrade/20-performance-platform`
- **Verification Date:** 2026-12-28
- **Honesty Standard:** Web/PWA behaviors were verified live against the production Next.js server in Headless Chrome `159.0.8154.113`. Native Android, iOS, and Electron binaries have **NOT** been compiled, signed, or verified on physical devices in this web-only environment; all native findings and packaging blockers are documented transparently below.

---

## 1. Release-Aware PWA & Cache Safety Audit

### 1.1 PWA Installability & Manifest (`public/manifest.json`)
- **Identity:** `"id": "/"`, `"start_url": "/"`, `"scope": "/"`, `"display": "standalone"`, `"theme_color": "#153E35"`, `"background_color": "#F7F5F0"`.
- **Icons (all verified HTTP 200 with valid binary headers and `Cache-Control: public, max-age=31536000, immutable`):**
  - `/icons/icon-192.png` (`192×192`, `image/png`, `purpose: "any"`, 5.2 KB) — also wired to `apple-touch-icon` in `src/app/layout.tsx` for iOS Safari Home Screen installation.
  - `/icons/icon-512.png` (`512×512`, `image/png`, `purpose: "any"`, 15 KB).
  - `/icons/icon-maskable-512.png` (`512×512`, `image/png`, `purpose: "maskable"`, full-bleed `#153E35` with centered safe-zone `KS` mark, 12 KB).
  - `/icons/icon-512.svg` (`any`, `image/svg+xml`, preserved for crisp vector rendering).

### 1.2 Release-Aware Service Worker & Auth Cache Isolation (`public/sw.js` & `src/components/pwa/pwa-register.tsx`)
- **Zero HTTP Caching of `/sw.js`:** `next.config.ts` serves `/sw.js` with `Cache-Control: no-cache, no-store, must-revalidate` and `Service-Worker-Allowed: /`; `PwaRegister` registers `/sw.js?v=${NEXT_PUBLIC_APP_RELEASE}` with `{ scope: "/", updateViaCache: "none" }` immediately even if hydrated after `window.load`.
- **Release Cache Invalidation:** `public/sw.js` derives `CACHE_NAME = "kaamsetu-shell-v2-<release>"` from `?v=` (verified live as `kaamsetu-shell-v2-v2-p20`) and purges all prior release caches on `activate`.
- **Strict Private/Authenticated Exclusion:**
  - `NON_CACHEABLE_PREFIXES` unconditionally bypasses `/api/`, `/auth/`, `/login`, `/signup`, `/dashboard`, `/admin`, `/account`, `/contractor`, `/institution`, `/vendor/dashboard`, `/vendor/settings`, `/customer`, `/bookings`.
  - `isSafeToCacheResponse()` rejects any response containing `Set-Cookie`, `Cache-Control: private` or `no-store`, non-`200`, non-`basic`, or `text/html` outside the explicit unauthenticated offline fallback shells (`/offline.html`, `/offline`).
  - **Live Verification Result:** Navigating to `/` and `/login` populated 36 immutable static assets + offline shells in `kaamsetu-shell-v2-v2-p20` with **0** authenticated, `/login`, or `/api/*` entries (`authLeakPaths: []`).
- **Shared-Device Logout Hygiene:** `useAuth().logout()` sends `{ type: "CLEAR_AUTH_CACHES" }` to `navigator.serviceWorker.controller` and purges pending `kaamsetu_pending_mutation:*` keys from `sessionStorage`. Verified live via `MessageChannel` returning `{ cleared: true }`.
- **Verified Offline Fallback & Reconnection UX:**
  - Going offline triggers `[data-testid="pwa-network-status"]` (`role="status"`, `aria-live="polite"`) displaying `"You are offline — Saved drafts stay on this device. Actions will not be duplicated when you reconnect."`
  - Navigating to an uncached route (`/about`) while both Page and Service Worker CDP targets are offline serves `public/offline.html` (zero JS, 100% CSP-compliant, Light/Dark adaptive) rendering `"You appear to be offline"` with 44px `Retry Connection` and `Return Home` controls.
  - Restoring network displays `"Back online. You can safely continue or retry pending actions."`

### 1.3 Server-Side HTTP Caching Verification (Live `next start`)

| Endpoint / Route | Verified `Cache-Control` | Verified `Vary` | Safety Verdict |
|---|---|---|---|
| `/sw.js` | `no-cache, no-store, must-revalidate` | `Accept-Encoding` | **PASS** — never serves stale worker |
| `/manifest.json` | `public, max-age=86400, stale-while-revalidate=604800` | `Accept-Encoding` | **PASS** — public static metadata |
| `/icons/*.png` | `public, max-age=31536000, immutable` | — | **PASS** — immutable brand assets |
| `/api/categories` | `public, s-maxage=3600, stale-while-revalidate=86400` | `Origin, rsc, ...` | **PASS** — public static taxonomy only |
| `/api/auth/me` | `private, no-store, max-age=0, must-revalidate` | `Cookie, rsc, ...` | **PASS** — never cached publicly or privately |
| `/api/auth/health` | `private, no-store, max-age=0, must-revalidate` | `Cookie, rsc, ...` | **PASS** — never cached |
| `/login` (and protected SSR HTML) | `private, no-store, max-age=0, must-revalidate` | `rsc, ..., Accept-Encoding` | **PASS** — `no-store` forbids CDN/proxy/browser storage per RFC 9111* |

*\*Note: Next.js 15 App Router overwrites `Vary` on SSR HTML documents internally, while preserving `Cache-Control: private, no-store, max-age=0, must-revalidate` from both `src/middleware.ts` and `next.config.ts`. Per RFC 9111 §5.2.2.5, `no-store` strictly prohibits storage in any shared or private cache regardless of `Vary`.*

---

## 2. Offline -> Reconnect Duplicate-Mutation Prevention

- **Primitive (`src/lib/network/resilient-mutation.ts`):**
  - `getOrCreatePendingMutationKey(scope, payloadFingerprint)` hashes the normalized request payload and persists an idempotency key in `sessionStorage` (`kaamsetu_pending_mutation:<scope>:<hash>`) with a 30-minute TTL.
  - `isTransientNetworkFailure(error, status)` distinguishes offline drops, `TypeError: Failed to fetch`, `408`, `429`, and `5xx` from terminal validation failures (`400`/`403`/`404`).
  - `clearPendingMutationKey(...)` removes the key only once the server confirms a terminal 2xx response, `409 DUPLICATE_BOOKING`, or non-transient 4xx validation error.
- **Wired User Flows:**
  - `src/components/profile/booking-request-dialog.tsx` -> sends stable `Idempotency-Key` header + `idempotency_key` body to `/api/bookings` (backed by DB atomic RPC `create_booking_atomic`).
  - `src/components/vendor/public-vendor-enquiry-form.tsx` -> replaced the broken timestamp-per-click key (`venq-${vendor.id}-${Date.now()}`) with persistent `getOrCreatePendingMutationKey("venq", fingerprint)` so reconnect retries cannot create duplicate vendor enquiries.

---

## 3. Cross-Browser Compatibility Matrix (Honest Host Posture)

| Browser Engine | Host Status | Verification Executed | Findings & Notes |
|---|---|---|---|
| **Chromium** (`Google Chrome 159.0.8154.113`) | Installed & Automated | **VERIFIED LIVE** (Desktop `1440×900`, Low-End Android `360×800` 4x CPU Fast 3G & Slow 3G, PWA SW registration, dual-target offline fallback, reconnect banner, logout cache clear) | 0 console errors, 0 unexpected 5xx, 0 horizontal overflow, `CLS <= 0.0005`, offline fallback renders cleanly. |
| **WebKit** (`Safari 26.6`, `safaridriver`) | Installed on macOS; Remote Automation disabled by OS setting | **PARTIALLY AUDITED (Static + Live Driver Probe)** — `safaridriver` returned `"You must enable 'Allow remote automation' in the Developer section of Safari Settings"`. | Added PNG `apple-touch-icon` (`/icons/icon-192.png`) and `viewportFit: "cover"` + `appleWebApp` metadata for iOS Safari; zero non-standard Chromium-only CSS/APIs required for core flows (voice input falls back cleanly to manual text input when Web Speech API is absent). **Requires interactive Safari/iOS WebKit QA session once Remote Automation or physical iOS device is enabled.** |
| **Gecko** (`Firefox`) | **NOT INSTALLED ON HOST** | **NOT EXECUTED (Host Blocker)** | Firefox binary not present in `/Applications/`. Core web standards used (`next/font/local`, standard CSS custom properties, Fetch API, standard Service Worker API); **requires dedicated Firefox desktop/Android QA pass in CI or QA workstation before declaring Gecko sign-off.** |

---

## 4. Permission-to-Feature Alignment Matrix

Every permission across Web (`next.config.ts`), Android (`mobile/android/AndroidManifest.xml`), iOS (`mobile/ios/Info.plist`), and Electron (`desktop/security-policy.cjs`) matches an actual shipped feature:

| Permission / Capability | Actual Feature in KAAMSETU | Web (`Permissions-Policy`) | Android (`AndroidManifest.xml`) | iOS (`Info.plist`) | Electron (`desktop/security-policy.cjs`) |
|---|---|---|---|---|---|
| **Microphone (Audio)** | Voice-first skill onboarding & multilingual speech translation (`/onboarding`, `/translate`, `/explore`) | `microphone=(self)` | `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS`, `hardware.microphone required="false"` | `NSMicrophoneUsageDescription`, `NSSpeechRecognitionUsageDescription` | Allowed (`media` with `audio` only, strictly on `ALLOWED_ORIGIN`) |
| **Geolocation (Coarse)** | Optional client-side Guwahati/Shillong bounding box filter on `/find-professionals` (coordinates never sent to servers) | `geolocation=(self)` | `ACCESS_COARSE_LOCATION`, `hardware.location* required="false"` | `NSLocationWhenInUseUsageDescription` | Allowed (`geolocation`, strictly on `ALLOWED_ORIGIN`) |
| **Camera / Video** | **NOT USED** (avatar & portfolio uploads use standard OS `<input type="file">`) | `camera=()` (**DENIED**) | **ABSENT** (zero `CAMERA` permission) | **ABSENT** (zero `NSCameraUsageDescription`) | **EXPLICITLY DENIED** (`mediaTypes.includes("video") -> false`) |
| **USB / HID / Serial / Notifications** | **NOT USED** | Blocked by default | **ABSENT** | **ABSENT** | **EXPLICITLY DENIED** |

---

## 5. Native Wrapper Security Audit & Hardening

### 5.1 Electron Desktop Wrapper (`desktop/main.cjs`, `desktop/security-policy.cjs`, `desktop/preload.cjs`)
- **Fixed Origin Prefix Spoofing:** Replaced `!url.startsWith(ALLOWED_ORIGIN)` (bypassable via `https://www.kaamsetu.cv.evil.com`) with strict `new URL(rawUrl).origin === ALLOWED_ORIGIN`.
- **Locked Navigation & Popups:** Added `will-navigate` listener blocking navigation outside `ALLOWED_ORIGIN`, changed `setWindowOpenHandler` to deny all secondary Electron windows unconditionally (opening external `https://` links only via `shell.openExternal`), and blocked `<webview>` attachment via `will-attach-webview`.
- **Hardened `webPreferences`:** Explicitly enforced `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`, `allowRunningInsecureContent: false`, `webviewTag: false`, `navigateOnDragDrop: false`.
- **Least-Privilege Session Permission Handlers:** Added `session.defaultSession.setPermissionRequestHandler` and `setPermissionCheckHandler` allowing ONLY `media` (`audio` only) and `geolocation` for `ALLOWED_ORIGIN`.
- **Deep-Link Sanitizer (`kaamsetu://`):** Rejects `..`, `%2e`, `%2f`, `\`, `@`, control chars, `/admin` routes, and multi-segment traversal paths before URL normalization.
- **Minimal Preload Bridge:** `desktop/preload.cjs` exposes only `{ isElectron: true, platform: process.platform }` — zero Node APIs, zero IPC channels.

### 5.2 Capacitor Android & iOS Wrappers (`capacitor.config.ts`, `mobile/android/AndroidManifest.xml`, `mobile/ios/Info.plist`)
- **Canonical Production Host Alignment:** Updated `AndroidManifest.xml` App Links (`android:autoVerify="true"`) from stale preview host `kaamsetu-neon.vercel.app` to `www.kaamsetu.cv` and `kaamsetu.cv`; gated preview host in `capacitor.config.ts` `allowNavigation` behind explicit opt-in `KAAMSETU_ALLOW_PREVIEW_HOST === "true"`.
- **Low-End Android Compatibility:** Declared `android.hardware.microphone`, `android.hardware.location`, and `android.hardware.location.network` as `android:required="false"` so entry-level Android devices are not excluded on Google Play.
- **Transport & Backup Security:** Preserved `android:usesCleartextTraffic="false"`, `android:allowBackup="false"`, `allowMixedContent: false`, `webContentsDebuggingEnabled: false`.

---

## 6. Native Packaging Requirements & Unresolved Blockers

> **EXPLICIT READINESS DISCLAIMER:** KAAMSETU native mobile (Android APK/AAB, iOS IPA) and desktop (macOS DMG/PKG, Windows NSIS/MSIX, Linux AppImage) applications are **NOT verified ready for store publication**. Only their configuration files, manifests, and Electron security policy logic have been audited and unit-tested.

| Target Platform | Required Tooling & Infrastructure (Not Present in Web Repo) | External Sign-Off / Deployment Blockers |
|---|---|---|
| **Android (Capacitor)** | `@capacitor/core`, `@capacitor/cli`, `@capacitor/android`, JDK 17+, Android SDK / Gradle (`npx cap add android`), physical low-end Android test device (Android 10–14, 2–3 GB RAM). | Release keystore generation & secure secret storage; publishing `https://www.kaamsetu.cv/.well-known/assetlinks.json` with production SHA-256 signing certificate fingerprint for App Links; Google Play Console review & Data Safety declaration. |
| **iOS (Capacitor)** | `@capacitor/ios`, macOS Xcode 16+, CocoaPods / SwiftPM, Apple Developer Program membership, physical iPhone/iPad test device. | Signing certificates & provisioning profiles; publishing `https://www.kaamsetu.cv/.well-known/apple-app-site-association` for Universal Links; App Store Guideline 4.2 minimum-functionality review (thin web wrappers risk rejection unless offline/native value is demonstrated). |
| **Desktop (Electron)** | `electron`, `electron-builder` or Electron Forge in a dedicated desktop packaging workspace (intentionally kept out of Next.js web `package.json`), macOS/Windows/Linux build runners. | Apple Developer ID signing + notarization (`notarytool`); Windows EV/Authenticode code signing certificate; auto-updater signing infrastructure; manual desktop QA on macOS & Windows. |
