// KAAMSETU Progressive Web App Service Worker (Release-Aware, Privacy-Safe)
// - Caches immutable static shell/assets only under a release-versioned cache key.
// - Never caches authenticated HTML documents, API JSON, or private/no-store responses.
// - Falls back to precached /offline shell when a navigation fails offline.

const CACHE_PREFIX = "kaamsetu-shell-v2";
const RELEASE_TAG = (() => {
  try {
    const version = new URL(self.location.href).searchParams.get("v");
    return version && /^[a-zA-Z0-9._-]{1,40}$/.test(version) ? version : "";
  } catch {
    return "";
  }
})();
const CACHE_NAME = RELEASE_TAG ? `${CACHE_PREFIX}-${RELEASE_TAG}` : CACHE_PREFIX;
const OFFLINE_SHELL_URL = "/offline.html";
const OFFLINE_URL = "/offline";

const PRECACHE_ASSETS = [
  "/offline.html",
  "/offline",
  "/favicon.ico",
  "/manifest.json",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-512.svg",
];

// Never allow API, auth, account, admin, or role-private routes into Service Worker cache
const NON_CACHEABLE_PREFIXES = [
  "/api/",
  "/auth/",
  "/login",
  "/signup",
  "/dashboard",
  "/admin",
  "/account",
  "/contractor",
  "/institution",
  "/vendor/dashboard",
  "/vendor/settings",
  "/customer",
  "/bookings",
];

function isNonCacheablePath(pathname) {
  return NON_CACHEABLE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(prefix)
  );
}

function isCacheableStaticAsset(url) {
  if (isNonCacheablePath(url.pathname)) return false;
  return (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/fonts/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/favicon.ico" ||
    url.pathname === "/manifest.json" ||
    url.pathname === OFFLINE_SHELL_URL ||
    url.pathname === OFFLINE_URL
  );
}

function isSafeToCacheResponse(response, pathname) {
  if (!response || response.status !== 200 || response.type !== "basic") return false;
  if (response.headers.has("set-cookie")) return false;
  const cacheControl = (response.headers.get("cache-control") || "").toLowerCase();
  if (cacheControl.includes("no-store") || cacheControl.includes("private")) return false;
  const contentType = (response.headers.get("content-type") || "").toLowerCase();
  // Never store dynamic HTML documents outside the explicit unauthenticated offline fallback shells
  if (
    contentType.includes("text/html") &&
    pathname !== OFFLINE_SHELL_URL &&
    pathname !== OFFLINE_URL
  ) {
    return false;
  }
  return true;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) =>
        Promise.all(
          cacheNames
            .filter((name) => name !== CACHE_NAME)
            .map((name) => caches.delete(name))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (data.type === "SKIP_WAITING") {
    self.skipWaiting();
    return;
  }
  if (data.type === "CLEAR_AUTH_CACHES") {
    event.waitUntil(
      caches
        .keys()
        .then((names) => Promise.all(names.map((n) => caches.delete(n))))
        .then(() =>
          caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_ASSETS))
        )
        .then(() => {
          if (event.ports && event.ports[0]) {
            event.ports[0].postMessage({ cleared: true });
          }
        })
    );
  }
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;

  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (isNonCacheablePath(url.pathname)) return;

  // Never serve cached dynamic/authenticated HTML pages across deployments;
  // serve the zero-dependency offline fallback shell when genuinely offline.
  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request).catch(async () => {
        const staticShell = await caches.match(OFFLINE_SHELL_URL);
        if (staticShell) return staticShell;
        const offlineFallback = await caches.match(OFFLINE_URL);
        if (offlineFallback) return offlineFallback;
        return new Response("Offline. Please reconnect to access KAAMSETU.", {
          status: 503,
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "no-store",
          },
        });
      })
    );
    return;
  }

  if (!isCacheableStaticAsset(url)) return;

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((response) => {
        if (isSafeToCacheResponse(response, url.pathname)) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return response;
      });
    })
  );
});
