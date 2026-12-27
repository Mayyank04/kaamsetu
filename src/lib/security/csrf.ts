/**
 * KAAMSETU — CSRF Protection, Origin Validation & Hardened CORS Utility
 *
 * Edge-runtime compatible. Enforces strict same-origin / allowlisted-origin validation
 * and `Sec-Fetch-Site` defense on all cookie-authenticated mutating API requests,
 * with narrow explicit exemptions ONLY for cryptographically signed webhooks/BPP endpoints.
 */

import type { NextRequest } from "next/server";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Only server-to-server endpoints verified by independent cryptographic signatures
 * (HMAC-SHA256 / Ed25519 + replay window) are exempt from browser CSRF origin checks.
 */
export const CSRF_EXEMPT_SIGNED_ENDPOINTS = [
  "/api/contractor/billing/webhook",
  "/api/ecosystem/ondc",
] as const;

export function isCsrfExemptSignedEndpoint(pathname: string): boolean {
  return CSRF_EXEMPT_SIGNED_ENDPOINTS.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

export function getAllowedOrigins(requestOrigin?: string): Set<string> {
  const allowed = new Set<string>();

  const candidates = [
    requestOrigin,
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.NEXT_PUBLIC_SITE_URL,
    "https://kaamsetu-neon.vercel.app",
    "https://www.kaamsetu.cv",
    "https://kaamsetu.cv",
  ];

  if (process.env.NODE_ENV !== "production") {
    candidates.push(
      "http://localhost:3000",
      "http://127.0.0.1:3000",
      "http://localhost:3001"
    );
  }

  const isLocalLoopbackRequest = Boolean(
    requestOrigin &&
      /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(requestOrigin)
  );

  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const parsed = new URL(candidate);
      const isSameLoopback =
        isLocalLoopbackRequest &&
        parsed.protocol === "http:" &&
        parsed.origin.toLowerCase() === requestOrigin!.toLowerCase();
      if (
        parsed.protocol === "https:" ||
        (process.env.NODE_ENV !== "production" && parsed.protocol === "http:") ||
        isSameLoopback
      ) {
        allowed.add(parsed.origin.toLowerCase());
      }
    } catch {
      // Ignore invalid configured URLs
    }
  }

  return allowed;
}

export function isOriginAllowed(origin: string | null | undefined, requestOrigin?: string): boolean {
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    const allowed = getAllowedOrigins(requestOrigin);
    return allowed.has(parsed.origin.toLowerCase());
  } catch {
    return false;
  }
}

export interface CsrfValidationResult {
  allowed: boolean;
  code?: "CSRF_CROSS_SITE_BLOCKED" | "CSRF_ORIGIN_MISMATCH" | "CSRF_REFERER_MISMATCH" | "CSRF_MISSING_ORIGIN";
  message?: string;
}

/**
 * Validates Origin, Referer, and Sec-Fetch-Site headers for mutating `/api/*` requests.
 */
export function validateApiCsrfAndOrigin(request: Pick<NextRequest, "method" | "headers" | "nextUrl" | "cookies">): CsrfValidationResult {
  const method = request.method.toUpperCase();
  if (!MUTATING_METHODS.has(method)) {
    return { allowed: true };
  }

  const pathname = request.nextUrl.pathname;
  if (isCsrfExemptSignedEndpoint(pathname)) {
    return { allowed: true };
  }

  const hostHeader = request.headers.get("host")?.toLowerCase();
  const isLoopbackHost = Boolean(
    hostHeader && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(hostHeader)
  );
  const requestOrigin = isLoopbackHost
    ? `http://${hostHeader}`
    : request.nextUrl.origin;
  const originHeader = request.headers.get("origin");
  const refererHeader = request.headers.get("referer");
  const secFetchSite = request.headers.get("sec-fetch-site")?.toLowerCase();
  const secFetchMode = request.headers.get("sec-fetch-mode")?.toLowerCase();

  // 1. Explicitly reject cross-site browser requests unless Origin is in the strict allowlist
  if (secFetchSite === "cross-site") {
    if (!originHeader || !isOriginAllowed(originHeader, requestOrigin)) {
      return {
        allowed: false,
        code: "CSRF_CROSS_SITE_BLOCKED",
        message: "Cross-site state-changing requests are forbidden.",
      };
    }
  }

  // 2. When Origin header is supplied, it MUST match an explicitly allowlisted origin
  if (originHeader) {
    if (originHeader === "null" || !isOriginAllowed(originHeader, requestOrigin)) {
      return {
        allowed: false,
        code: "CSRF_ORIGIN_MISMATCH",
        message: "Request origin is not authorized for this endpoint.",
      };
    }
    return { allowed: true };
  }

  // 3. When Origin is absent, validate Referer origin if present
  if (refererHeader) {
    if (!isOriginAllowed(refererHeader, requestOrigin)) {
      return {
        allowed: false,
        code: "CSRF_REFERER_MISMATCH",
        message: "Request referer origin is not authorized for this endpoint.",
      };
    }
    return { allowed: true };
  }

  // 4. Reject browser-initiated cookie-authenticated mutations that stripped both Origin & Referer
  const hasAuthCookie = Boolean(
    request.cookies.get("kaamsetu_session")?.value ||
      request.cookies.getAll().some((c) => c.name.startsWith("sb-") && c.name.includes("auth-token"))
  );

  if (hasAuthCookie && secFetchMode && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    return {
      allowed: false,
      code: "CSRF_MISSING_ORIGIN",
      message: "Origin header is required for authenticated browser mutations.",
    };
  }

  return { allowed: true };
}

/**
 * Builds hardened CORS response headers. Never emits wildcard `*`.
 */
export function buildHardenedCorsHeaders(
  originHeader: string | null,
  requestOrigin?: string
): Record<string, string> {
  const headers: Record<string, string> = {
    Vary: "Origin",
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Resource-Policy": "same-origin",
  };

  if (originHeader && isOriginAllowed(originHeader, requestOrigin)) {
    headers["Access-Control-Allow-Origin"] = new URL(originHeader).origin;
    headers["Access-Control-Allow-Credentials"] = "true";
    headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, PATCH, DELETE, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization, X-Requested-With, X-Request-Id";
    headers["Access-Control-Max-Age"] = "600";
  }

  return headers;
}
