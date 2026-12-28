/**
 * KAAMSETU Desktop (Electron) Security Policy Helpers
 * Pure, testable origin, navigation, permission, and deep-link validation.
 */

const EXACT_STATIC_DEEP_LINK_ROUTES = [
  "/find-professionals",
  "/explore",
  "/translate",
  "/onboarding",
  "/how-it-works",
  "/about",
];

function parseTargetOrigin(targetUrl) {
  const parsed = new URL(targetUrl);
  if (
    parsed.protocol !== "https:" &&
    !(parsed.protocol === "http:" && (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1"))
  ) {
    throw new Error(`Disallowed KAAMSETU desktop target protocol: ${parsed.protocol}`);
  }
  return parsed.origin;
}

/**
 * Exact origin comparison (defeats prefix-spoofing such as https://www.kaamsetu.cv.evil.com).
 */
function isAllowedAppOrigin(rawUrl, allowedOrigin) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.origin === allowedOrigin;
  } catch {
    return false;
  }
}

/**
 * Only allow external browser launch for explicit HTTPS URLs outside the app origin.
 */
function isSafeExternalHttpsUrl(rawUrl, allowedOrigin) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "https:" && parsed.origin !== allowedOrigin;
  } catch {
    return false;
  }
}

/**
 * Least-privilege permission check aligned with KAAMSETU actual features:
 * - Microphone audio ONLY (voice onboarding & translator) -> allowed for app origin
 * - Geolocation (nearby professional search) -> allowed for app origin
 * - Camera / video / USB / HID / serial / notifications / untrusted origins -> DENIED
 */
function isPermissionAllowed(permission, requestingOrigin, allowedOrigin, details = {}) {
  if (!requestingOrigin || !isAllowedAppOrigin(requestingOrigin, allowedOrigin)) {
    return false;
  }
  if (permission === "geolocation") {
    return true;
  }
  if (permission === "media") {
    const mediaTypes = Array.isArray(details.mediaTypes) ? details.mediaTypes : [];
    // Explicitly deny camera/video access (matches Permissions-Policy: camera=())
    if (mediaTypes.includes("video")) {
      return false;
    }
    return mediaTypes.length === 0 || mediaTypes.every((t) => t === "audio");
  }
  return false;
}

/**
 * Validates kaamsetu:// deep links into safe relative in-app routes.
 * Returns null for malformed, traversal, or disallowed paths.
 */
function resolveDeepLinkRoute(rawDeepLink) {
  if (typeof rawDeepLink !== "string") return null;
  const trimmed = rawDeepLink.trim();
  // Reject traversal, encoded dots/slashes, userinfo, backslashes, or control characters BEFORE URL normalization
  if (
    trimmed.includes("..") ||
    /%2e/i.test(trimmed) ||
    /%2f/i.test(trimmed) ||
    trimmed.includes("\\") ||
    trimmed.includes("@") ||
    /[\r\n\t]/.test(trimmed)
  ) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "kaamsetu:") return null;
    const hostPart = parsed.hostname ? `/${parsed.hostname}` : "";
    const rawPath = `${hostPart}${parsed.pathname || ""}`.replace(/\/{2,}/g, "/");
    if (!rawPath) return null;
    const cleanPath = rawPath.length > 1 && rawPath.endsWith("/") ? rawPath.slice(0, -1) : rawPath;
    if (cleanPath === "/") return "/";
    // Exact static routes or single-segment public resource slugs only
    if (EXACT_STATIC_DEEP_LINK_ROUTES.includes(cleanPath)) {
      return `${cleanPath}${parsed.search || ""}`;
    }
    if (/^\/(profile|verify|vendor)\/[a-zA-Z0-9._-]{1,120}$/.test(cleanPath)) {
      return `${cleanPath}${parsed.search || ""}`;
    }
    return null;
  } catch {
    return null;
  }
}

module.exports = {
  parseTargetOrigin,
  isAllowedAppOrigin,
  isSafeExternalHttpsUrl,
  isPermissionAllowed,
  resolveDeepLinkRoute,
};
