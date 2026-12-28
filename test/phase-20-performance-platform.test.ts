import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import {
  buildMutationStorageKey,
  clearPendingMutationKey,
  generateIdempotencyKey,
  getOrCreatePendingMutationKey,
  isTransientNetworkFailure,
} from "../src/lib/network/resilient-mutation";

const ROOT = process.cwd();
const require = createRequire(import.meta.url);
const readFile = (relPath: string) => fs.readFileSync(path.join(ROOT, relPath), "utf8");

describe("Phase 20 — Performance, PWA & Cross-Platform Compatibility", () => {
  describe("1. Unused Dependencies, Local Font Preloading & Code Splitting", () => {
    test("1.1 Unused runtime dependencies (framer-motion, tooltip, redundant @fontsource/*) are removed", () => {
      const pkg = JSON.parse(readFile("package.json"));
      const deps = Object.keys(pkg.dependencies || {});
      for (const unused of [
        "framer-motion",
        "@radix-ui/react-tooltip",
        "@fontsource/plus-jakarta-sans",
        "@fontsource/noto-sans-devanagari",
        "@fontsource/noto-sans-bengali",
        "@fontsource/noto-sans-tamil",
        "@fontsource/noto-sans-telugu",
      ]) {
        assert.ok(!deps.includes(unused), `Unused dependency ${unused} must not remain in package.json`);
      }
      assert.strictEqual(
        pkg.scripts["check:budgets"],
        "node scripts/check-performance-budgets.mjs",
        "Per-route performance budget script must be registered"
      );
    });

    test("1.2 Local fonts preload only Latin Plus Jakarta Sans; Indic scripts load on demand with display:swap", () => {
      const layout = readFile("src/app/layout.tsx").replace(/\/\/.*$/gm, "");
      const preloadTrueMatches = layout.match(/preload:\s*true/g) || [];
      const preloadFalseMatches = layout.match(/preload:\s*false/g) || [];
      assert.strictEqual(
        preloadTrueMatches.length,
        1,
        "Only the primary Latin UI typeface should preload on initial navigation"
      );
      assert.strictEqual(
        preloadFalseMatches.length,
        4,
        "All 4 regional Indic localFont() bundles must set preload: false to avoid Slow-3G contention"
      );
    });

    test("1.3 Heavy modals & workspaces use next/dynamic code splitting and qrcode loads dynamically", () => {
      const header = readFile("src/components/layout/institutional-header.tsx");
      const profile = readFile("src/components/profile/public-profile-container.tsx");
      const workerDash = readFile("src/components/dashboard/worker-dashboard-container.tsx");
      const explore = readFile("src/app/explore/page.tsx");
      const qrGen = readFile("src/lib/qr/generate.ts");
      const qrDialog = readFile("src/components/profile/qr-dialog.tsx");

      assert.ok(header.includes('import dynamic from "next/dynamic"'));
      assert.ok(header.includes("isTranslationDialogOpen &&"));
      assert.ok(profile.includes('import dynamic from "next/dynamic"'));
      assert.ok(profile.includes("isBookingOpen &&"));
      assert.ok(profile.includes("isQROpen &&"));
      assert.ok(workerDash.includes('import dynamic from "next/dynamic"'));
      assert.ok(workerDash.includes("isEditModalOpen &&"));
      assert.ok(explore.includes('import dynamic from "next/dynamic"'));
      assert.ok(qrGen.includes('import("qrcode")'), "qrcode must be loaded lazily via dynamic import");
      assert.ok(!qrDialog.includes('import QRCode from "qrcode"'), "QRDialog must not statically import qrcode");
    });

    test("1.4 Institutional cohorts query batches cohort_participants (zero N+1 loop) & health probes run in parallel", () => {
      const instDb = readFile("src/lib/supabase/db/institutions.ts");
      assert.ok(
        instDb.includes('.in("cohort_id", cohortIds)'),
        "getInstitutionCohorts must batch cohort_participants in a single .in() query"
      );
      const authHealth = readFile("src/app/api/auth/health/route.ts");
      assert.ok(
        authHealth.includes("Promise.all(["),
        "/api/auth/health must parallelize table, column, and RPC schema checks"
      );
    });
  });

  describe("2. Release-Aware PWA, Auth Cache Isolation & Manifest Completeness", () => {
    test("2.1 Manifest defines raster 192px, 512px, maskable-512px PNGs alongside SVG icon", () => {
      const manifest = JSON.parse(readFile("public/manifest.json"));
      assert.strictEqual(manifest.id, "/");
      const iconSrcs = manifest.icons.map((i: { src: string }) => i.src);
      for (const rel of [
        "/icons/icon-192.png",
        "/icons/icon-512.png",
        "/icons/icon-maskable-512.png",
        "/icons/icon-512.svg",
      ]) {
        assert.ok(iconSrcs.includes(rel), `Manifest missing ${rel}`);
        const diskPath = path.join(ROOT, "public", rel);
        assert.ok(fs.existsSync(diskPath), `Missing icon asset on disk: ${rel}`);
        const buf = fs.readFileSync(diskPath);
        if (rel.endsWith(".png")) {
          // Verify real PNG magic signature (89 50 4E 47 0D 0A 1A 0A)
          assert.deepStrictEqual(
            Array.from(buf.subarray(0, 8)),
            [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
            `${rel} must be a valid PNG image`
          );
        }
      }
      assert.ok(
        manifest.icons.some(
          (i: { src: string; purpose?: string }) =>
            i.src === "/icons/icon-maskable-512.png" && i.purpose === "maskable"
        ),
        "Maskable 512px icon must declare purpose=maskable"
      );
    });

    test("2.2 Service Worker uses release-aware cache key, excludes auth/API/private routes, and clears on logout", () => {
      const sw = readFile("public/sw.js");
      assert.ok(sw.includes("kaamsetu-shell-v2"), "Preserve canonical cache prefix");
      assert.ok(sw.includes('searchParams.get("v")'), "Service worker must derive release tag from ?v=");
      assert.ok(sw.includes("CLEAR_AUTH_CACHES"), "Service worker must handle logout cache invalidation");
      assert.ok(sw.includes("SKIP_WAITING"), "Service worker must support explicit release activation");
      assert.ok(sw.includes("set-cookie"), "Service worker must never cache Set-Cookie responses");
      assert.ok(sw.includes("no-store") && sw.includes("private"), "Service worker must honor private/no-store headers");
      assert.ok(sw.includes("/offline.html"), "Service worker must precache zero-JS /offline.html shell");
      const offlineHtml = readFile("public/offline.html");
      assert.ok(offlineHtml.includes("You appear to be offline"));
      assert.ok(!offlineHtml.includes("<script") && !offlineHtml.includes("onclick="), "offline.html must be 100% CSP-compliant with zero inline scripts");
      const offlineRoute = readFile("src/app/offline/page.tsx");
      assert.ok(!offlineRoute.includes('"use client"'), "/offline route must remain a Server Component so offline navigation never stalls on missing client chunks");
      for (const blocked of ["/api/", "/dashboard", "/admin", "/account", "/contractor", "/institution", "/customer"]) {
        assert.ok(sw.includes(`"${blocked}"`), `Service worker must exclude ${blocked} from caching`);
      }

      const nextCfg = readFile("next.config.ts");
      assert.ok(nextCfg.includes('source: "/sw.js"'), "next.config.ts must disable HTTP caching for /sw.js");
      assert.ok(nextCfg.includes("no-cache, no-store, must-revalidate"));

      const register = readFile("src/components/pwa/pwa-register.tsx");
      assert.ok(register.includes('updateViaCache: "none"'));
      assert.ok(register.includes("/sw.js?v="));
      assert.ok(register.includes('document.readyState === "complete"'));

      const useAuth = readFile("src/lib/auth/use-auth.tsx");
      assert.ok(useAuth.includes('cache: "no-store"'));
      assert.ok(useAuth.includes("CLEAR_AUTH_CACHES"));
    });

    test("2.3 Middleware and /api/auth/me enforce private, no-store + Vary: Cookie on authenticated surfaces", () => {
      const middleware = readFile("src/middleware.ts");
      assert.ok(middleware.includes("private, no-store, max-age=0, must-revalidate"));
      assert.ok(middleware.includes('"Vary", "Cookie"'));

      const authMe = readFile("src/app/api/auth/me/route.ts");
      assert.ok(authMe.includes("private, no-store, max-age=0, must-revalidate"));
    });
  });

  describe("3. Offline Reconnection & Duplicate Mutation Prevention", () => {
    test("3.1 Pending mutation key persists across offline retry and clears on terminal completion", () => {
      const store = new Map<string, string>();
      const fakeStorage = {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      };

      const fp = JSON.stringify(["worker-1", "Solar Panel Wiring", "781001", "2027-01-10", "09:00", 1500]);
      const firstKey = getOrCreatePendingMutationKey("bk-idem", fp, fakeStorage);
      assert.ok(firstKey.startsWith("bk-idem-"));

      // Simulated offline drop -> reconnect retry with identical form payload MUST reuse exact same key
      const retryKey = getOrCreatePendingMutationKey("bk-idem", fp, fakeStorage);
      assert.strictEqual(retryKey, firstKey, "Retry after reconnect must reuse identical idempotency key");

      // Different payload gets a distinct key
      const otherFp = JSON.stringify(["worker-1", "Inverter Setup", "781001", "2027-01-12", "14:00", 2200]);
      const otherKey = getOrCreatePendingMutationKey("bk-idem", otherFp, fakeStorage);
      assert.notStrictEqual(otherKey, firstKey);

      // Once confirmed by server, clearing key allows subsequent separate requests to get fresh keys
      clearPendingMutationKey("bk-idem", fp, fakeStorage);
      assert.strictEqual(store.has(buildMutationStorageKey("bk-idem", fp)), false);
      const nextKey = getOrCreatePendingMutationKey("bk-idem", fp, fakeStorage);
      assert.notStrictEqual(nextKey, firstKey);

      // Transient network error classification
      assert.strictEqual(isTransientNetworkFailure(new TypeError("Failed to fetch")), true);
      assert.strictEqual(isTransientNetworkFailure(null, 503), true);
      assert.strictEqual(isTransientNetworkFailure(null, 429), true);
      assert.strictEqual(isTransientNetworkFailure(null, 400), false);
      assert.strictEqual(isTransientNetworkFailure(null, 403), false);
      assert.ok(generateIdempotencyKey("test").startsWith("test-"));
    });

    test("3.2 Booking dialog and Vendor enquiry form wire resilient-mutation idempotency guards", () => {
      const bookingDialog = readFile("src/components/profile/booking-request-dialog.tsx");
      const vendorForm = readFile("src/components/vendor/public-vendor-enquiry-form.tsx");

      assert.ok(bookingDialog.includes("getOrCreatePendingMutationKey"));
      assert.ok(bookingDialog.includes("clearPendingMutationKey"));
      assert.ok(bookingDialog.includes("isTransientNetworkFailure"));

      assert.ok(vendorForm.includes("getOrCreatePendingMutationKey"));
      assert.ok(vendorForm.includes("clearPendingMutationKey"));
      assert.ok(!vendorForm.includes("venq-${vendor.id}-${Date.now()}"), "Timestamp-per-click keys break offline retry deduplication");
    });
  });

  describe("4. Electron Desktop & Capacitor Native Security Hardening", () => {
    test("4.1 Electron security policy defeats origin prefix spoofing, denies camera, and sanitizes deep links", () => {
      const policy = require(path.join(ROOT, "desktop/security-policy.cjs"));
      const allowed = policy.parseTargetOrigin("https://www.kaamsetu.cv");
      assert.strictEqual(allowed, "https://www.kaamsetu.cv");

      // Exact origin match (blocks prefix spoof attack!)
      assert.strictEqual(policy.isAllowedAppOrigin("https://www.kaamsetu.cv/find-professionals", allowed), true);
      assert.strictEqual(policy.isAllowedAppOrigin("https://www.kaamsetu.cv.evil.com/phish", allowed), false);
      assert.strictEqual(policy.isAllowedAppOrigin("http://www.kaamsetu.cv/", allowed), false);
      assert.strictEqual(policy.isAllowedAppOrigin("javascript:alert(1)", allowed), false);
      assert.strictEqual(policy.isAllowedAppOrigin("file:///etc/passwd", allowed), false);

      // External browser launch strictly HTTPS only
      assert.strictEqual(policy.isSafeExternalHttpsUrl("https://example.org/docs", allowed), true);
      assert.strictEqual(policy.isSafeExternalHttpsUrl("http://insecure.example.org", allowed), false);
      assert.strictEqual(policy.isSafeExternalHttpsUrl("file:///Applications/Calculator.app", allowed), false);

      // Least-privilege permissions: mic audio + geolocation allowed ONLY on app origin; camera/video/USB denied
      assert.strictEqual(
        policy.isPermissionAllowed("media", "https://www.kaamsetu.cv/translate", allowed, { mediaTypes: ["audio"] }),
        true
      );
      assert.strictEqual(
        policy.isPermissionAllowed("media", "https://www.kaamsetu.cv/translate", allowed, { mediaTypes: ["video"] }),
        false,
        "Camera/video must be denied (aligned with Permissions-Policy: camera=())"
      );
      assert.strictEqual(
        policy.isPermissionAllowed("media", "https://www.kaamsetu.cv/translate", allowed, { mediaTypes: ["audio", "video"] }),
        false
      );
      assert.strictEqual(
        policy.isPermissionAllowed("geolocation", "https://www.kaamsetu.cv/find-professionals", allowed),
        true
      );
      assert.strictEqual(
        policy.isPermissionAllowed("geolocation", "https://www.kaamsetu.cv.evil.com/", allowed),
        false
      );
      assert.strictEqual(
        policy.isPermissionAllowed("usb", "https://www.kaamsetu.cv/", allowed),
        false
      );
      assert.strictEqual(
        policy.isPermissionAllowed("notifications", "https://www.kaamsetu.cv/", allowed),
        false
      );

      // Deep-link route sanitization
      assert.strictEqual(policy.resolveDeepLinkRoute("kaamsetu://find-professionals?city=Guwahati"), "/find-professionals?city=Guwahati");
      assert.strictEqual(policy.resolveDeepLinkRoute("kaamsetu://verify/IN-AS-2026-0001-KS"), "/verify/IN-AS-2026-0001-KS");
      assert.strictEqual(policy.resolveDeepLinkRoute("kaamsetu://admin/dashboard"), null);
      assert.strictEqual(policy.resolveDeepLinkRoute("kaamsetu://profile/../../etc/passwd"), null);
      assert.strictEqual(policy.resolveDeepLinkRoute("https://evil.com/find-professionals"), null);

      // Electron main window security flags
      const mainCjs = readFile("desktop/main.cjs");
      for (const flag of [
        "contextIsolation: true",
        "nodeIntegration: false",
        "sandbox: true",
        "webSecurity: true",
        "allowRunningInsecureContent: false",
        "webviewTag: false",
        "navigateOnDragDrop: false",
        "will-attach-webview",
        "will-navigate",
        "setPermissionRequestHandler",
        "setPermissionCheckHandler",
      ]) {
        assert.ok(mainCjs.includes(flag), `desktop/main.cjs missing security control: ${flag}`);
      }
    });

    test("4.2 Capacitor Android/iOS manifests align permissions to real features (zero camera, optional hardware flags, canonical host)", () => {
      const androidManifest = readFile("mobile/android/AndroidManifest.xml");
      const iosPlist = readFile("mobile/ios/Info.plist");
      const cap = readFile("capacitor.config.ts");

      // Zero camera permission anywhere (matches Permissions-Policy: camera=())
      assert.ok(!androidManifest.includes("android.permission.CAMERA"), "Android manifest must not request unused CAMERA permission");
      assert.ok(!iosPlist.includes("NSCameraUsageDescription"), "iOS Info.plist must not declare unused camera usage");

      // Low-end Android hardware compatibility
      assert.ok(androidManifest.includes('android:name="android.hardware.microphone" android:required="false"'));
      assert.ok(androidManifest.includes('android:name="android.hardware.location.network" android:required="false"'));
      assert.ok(androidManifest.includes('android:usesCleartextTraffic="false"'));
      assert.ok(androidManifest.includes('android:allowBackup="false"'));

      // Canonical domain (not stale preview URL)
      assert.ok(androidManifest.includes('android:host="www.kaamsetu.cv"'));
      assert.ok(!androidManifest.includes("kaamsetu-neon.vercel.app"));
      assert.ok(cap.includes("allowMixedContent: false"));
      assert.ok(cap.includes("webContentsDebuggingEnabled: false"));
      assert.ok(cap.includes("KAAMSETU_ALLOW_PREVIEW_HOST"));
    });
  });
});
