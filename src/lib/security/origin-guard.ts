import { NextRequest, NextResponse } from "next/server";

/**
 * Defense-in-depth CSRF Origin verification for cookie-authenticated state-changing endpoints.
 * - Allows requests without an Origin header (same-origin navigation, server-side calls, unit tests).
 * - Rejects browser cross-origin mutation requests whose Origin host does not match the target Host.
 */
export function enforceSameOrigin(request: NextRequest): NextResponse | null {
  const originHeader = request.headers.get("origin");
  if (!originHeader || originHeader === "null") {
    return null;
  }

  const hostHeader =
    request.headers.get("x-forwarded-host") ||
    request.headers.get("host") ||
    request.nextUrl.host;

  if (!hostHeader) {
    return null;
  }

  try {
    const originUrl = new URL(originHeader);
    const normalizedHost = hostHeader.split(",")[0].trim().toLowerCase();
    const originHost = originUrl.host.toLowerCase();

    if (originHost === normalizedHost) {
      return null;
    }

    // Permit configured canonical app URL when proxied behind custom domains
    const appUrl = process.env.NEXT_PUBLIC_APP_URL;
    if (appUrl) {
      try {
        if (new URL(appUrl).host.toLowerCase() === originHost) {
          return null;
        }
      } catch {
        // Ignore malformed env URL
      }
    }

    return NextResponse.json(
      {
        success: false,
        code: "CSRF_ORIGIN_MISMATCH",
        message: "Cross-origin request rejected for account security.",
      },
      { status: 403 }
    );
  } catch {
    return NextResponse.json(
      {
        success: false,
        code: "CSRF_ORIGIN_MISMATCH",
        message: "Invalid request origin.",
      },
      { status: 403 }
    );
  }
}
