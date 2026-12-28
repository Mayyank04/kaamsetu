import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/auth/server";
import { handleApiError, RateLimitError } from "@/lib/error/handler";
import { validateIdentityExportRateLimit } from "@/lib/security/rate-limiter";
import { extractClientIp } from "@/server/auth/cookie";
import { PrivacyService } from "@/server/services/privacy.service";

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser();
    const clientIp = extractClientIp(request);

    const rateLimit = await validateIdentityExportRateLimit(user.id, clientIp);
    if (!rateLimit.allowed) {
      throw new RateLimitError(rateLimit.reason || "Export rate limit reached. Try again later.");
    }

    const download = request.nextUrl.searchParams.get("download") === "1";
    const result = await PrivacyService.exportUserPersonalData(user);

    if (download) {
      const payload = JSON.stringify(
        {
          sha256: result.sha256,
          ...result.archive,
        },
        null,
        2
      );
      return new NextResponse(payload, {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="kaamsetu-personal-data-${result.requestId.slice(0, 8)}.json"`,
          "Cache-Control": "no-store, max-age=0",
          "X-Content-Type-Options": "nosniff",
          "X-Export-SHA256": result.sha256,
        },
      });
    }

    return NextResponse.json(
      {
        success: true,
        data: result,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store, max-age=0",
          "X-Export-SHA256": result.sha256,
        },
      }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
