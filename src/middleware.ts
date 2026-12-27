import { type NextRequest, NextResponse } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";
import { sanitizeRedirectUrl } from "@/lib/security/redirect";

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
  "/vendor",
  "/identity/card",
  "/identity/edit",
  "/employer/manage",
];

// Routes reserved for guests
const AUTH_ROUTES = ["/login", "/auth/login", "/signup", "/auth/register"];

function getDashboardForRole(role: string | undefined): string {
  if (role === "contractor") return "/contractor/dashboard";
  if (role === "vendor") return "/vendor/dashboard";
  if (role === "institution") return "/institution/dashboard";
  if (role === "customer") return "/customer/bookings";
  return "/dashboard";
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // 1. Update session cookies and resolve authoritative server/HMAC role (never user_metadata)
  const { supabaseResponse, user, trustedRole } = await updateSession(request);

  // 2. Check protected route access
  const isProtected = PROTECTED_PREFIXES.some((prefix) =>
    pathname.startsWith(prefix)
  );

  if (isProtected && !user) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("redirect", sanitizeRedirectUrl(pathname, "/dashboard"));
    return NextResponse.redirect(loginUrl);
  }

  // 2b. Role-isolated portal boundary checks (authoritative trustedRole only)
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
      pathname.startsWith("/vendor") &&
      trustedRole !== "vendor" &&
      trustedRole !== "admin"
    ) {
      return NextResponse.redirect(new URL(getDashboardForRole(trustedRole), request.url));
    }
  }

  // 3. Guest routes check (redirect to proper dashboard if already authenticated)
  const isAuthRoute = AUTH_ROUTES.some((route) => pathname.startsWith(route));
  if (isAuthRoute && user) {
    return NextResponse.redirect(new URL(getDashboardForRole(trustedRole), request.url));
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - images/ or public assets with common extensions
     * - api routes (handled independently with fine-grained HTTP status codes)
     */
    "/((?!_next/static|_next/image|favicon.ico|api/|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
