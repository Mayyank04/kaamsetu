import { type NextRequest, NextResponse } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";
import { sanitizeRedirectUrl } from "@/lib/security/redirect";
import { generateCspNonce, buildContentSecurityPolicy } from "@/lib/security/csp";
import {
  buildHardenedCorsHeaders,
  isOriginAllowed,
  validateApiCsrfAndOrigin,
} from "@/lib/security/csrf";

// Routes requiring server authentication
const PROTECTED_PREFIXES = [
  "/account",
  "/dashboard",
  "/worker/dashboard",
  "/worker/settings",
  "/admin/dashboard",
  "/admin",
  "/customer/bookings",
  "/bookings",
  "/contractor/dashboard",
  "/contractor",
  "/institution/dashboard",
  "/institution",
  "/vendor/dashboard",
  "/vendor/settings",
  "/identity/card",
  "/identity/edit",
  "/employer/manage",
];

// Routes reserved for guests
const AUTH_ROUTES = ["/login", "/auth/login", "/signup", "/auth/register"];

function getDashboardForRole(role: string | undefined): string {
  if (role === "admin") return "/admin/dashboard";
  if (role === "contractor") return "/contractor/dashboard";
  if (role === "vendor") return "/vendor/dashboard";
  if (role === "institution") return "/institution/dashboard";
  if (role === "customer") return "/customer/bookings";
  return "/dashboard";
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // 0. API Guard: Hardened CORS + CSRF Origin/Referer/Sec-Fetch-Site validation
  //    Never redirects API requests to /login; route handlers still enforce fine-grained 401/403/404.
  if (pathname.startsWith("/api/")) {
    const originHeader = request.headers.get("origin");
    const corsHeaders = buildHardenedCorsHeaders(originHeader, request.nextUrl.origin);

    // Handle CORS preflight requests strictly against allowlisted origins
    if (request.method === "OPTIONS") {
      if (originHeader && !isOriginAllowed(originHeader, request.nextUrl.origin)) {
        return NextResponse.json(
          {
            success: false,
            error: {
              code: "CORS_ORIGIN_FORBIDDEN",
              message: "Origin is not permitted to access this API.",
            },
          },
          { status: 403, headers: { Vary: "Origin" } }
        );
      }
      return new NextResponse(null, { status: 204, headers: corsHeaders });
    }

    // Enforce CSRF / Origin validation on state-changing API mutations
    const csrfCheck = validateApiCsrfAndOrigin(request);
    if (!csrfCheck.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: csrfCheck.code || "CSRF_ORIGIN_MISMATCH",
            message: csrfCheck.message || "Cross-site request blocked by CSRF policy.",
          },
        },
        { status: 403, headers: corsHeaders }
      );
    }

    const apiResponse = NextResponse.next();
    for (const [key, value] of Object.entries(corsHeaders)) {
      apiResponse.headers.set(key, value);
    }
    if (pathname.startsWith("/api/auth/") || pathname.startsWith("/api/admin/") || pathname.startsWith("/api/privacy/")) {
      apiResponse.headers.set("Cache-Control", "private, no-store, max-age=0, must-revalidate");
      apiResponse.headers.set("Vary", "Cookie");
    }
    return apiResponse;
  }

  // 1. Generate per-request CSP nonce and attach to request/response headers
  const nonce = generateCspNonce();
  const isDevelopment = process.env.NODE_ENV !== "production";
  const cspHeader = buildContentSecurityPolicy({ nonce, isDevelopment });

  // Propagate nonce & CSP onto incoming request headers so Next.js 15 applies nonce to inline scripts
  request.headers.set("x-nonce", nonce);
  request.headers.set("Content-Security-Policy", cspHeader);

  // 2. Update session cookies and resolve authoritative server/HMAC role (never user_metadata)
  const { supabaseResponse, user, trustedRole } = await updateSession(request);

  // 3. Check protected route access
  const isProtected = PROTECTED_PREFIXES.some((prefix) =>
    pathname.startsWith(prefix)
  );

  if (isProtected && !user) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("redirect", sanitizeRedirectUrl(pathname, "/dashboard"));
    return NextResponse.redirect(loginUrl);
  }

  // 3b. Role-isolated portal boundary checks (authoritative trustedRole only)
  if (user) {
    if (pathname.startsWith("/admin") && trustedRole !== "admin") {
      return NextResponse.redirect(new URL(getDashboardForRole(trustedRole), request.url));
    }
    if (
      pathname.startsWith("/contractor") &&
      trustedRole !== "contractor" &&
      trustedRole !== "admin"
    ) {
      return NextResponse.redirect(new URL(getDashboardForRole(trustedRole), request.url));
    }
    if (
      pathname.startsWith("/institution") &&
      trustedRole !== "institution" &&
      trustedRole !== "admin"
    ) {
      return NextResponse.redirect(new URL(getDashboardForRole(trustedRole), request.url));
    }
    if (
      (pathname === "/vendor" ||
        pathname.startsWith("/vendor/dashboard") ||
        pathname.startsWith("/vendor/settings")) &&
      trustedRole !== "vendor" &&
      trustedRole !== "admin"
    ) {
      return NextResponse.redirect(new URL(getDashboardForRole(trustedRole), request.url));
    }
  }

  // 4. Guest routes check (redirect to proper dashboard if already authenticated)
  const isAuthRoute = AUTH_ROUTES.some((route) => pathname.startsWith(route));
  if (isAuthRoute && user) {
    return NextResponse.redirect(new URL(getDashboardForRole(trustedRole), request.url));
  }

  // 5. Attach dynamic nonce-based CSP, Cross-Origin Isolation & private non-cache headers for authenticated/protected HTML
  supabaseResponse.headers.set("Content-Security-Policy", cspHeader);
  supabaseResponse.headers.set("x-nonce", nonce);
  supabaseResponse.headers.set("Cross-Origin-Opener-Policy", "same-origin");
  supabaseResponse.headers.set("Cross-Origin-Resource-Policy", "same-origin");
  if (isProtected || user || isAuthRoute) {
    supabaseResponse.headers.set(
      "Cache-Control",
      "private, no-store, max-age=0, must-revalidate"
    );
    supabaseResponse.headers.set("Vary", "Cookie");
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    /*
     * Match all request paths (including /api/* for CSRF/CORS enforcement) except for:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - public image assets with common extensions
     */
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
