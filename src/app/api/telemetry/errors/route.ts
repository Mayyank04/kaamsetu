/**
 * KAAMSETU 2.0 — Redacted Structured Error Reporting Endpoint (POST /api/telemetry/errors)
 *
 * Accepts bounded, IP-rate-limited client/boundary error beacons, scrubs PII & secret
 * patterns, and emits structured JSON telemetry for log drains.
 * Security boundary: Untrusted browser beacons are capped at "warn" | "error" severity
 * and NEVER trigger outbound critical SRE paging webhooks (prevents alert-fatigue &
 * webhook amplification abuse).
 */

import { NextResponse } from "next/server";
import { z } from "zod";
import { createApiHandler, parseJsonBody } from "@/server/http/api-handler";
import { createSuccessResponse } from "@/lib/errors";
import { dispatchOperationalAlert } from "@/lib/observability/ops-monitor";
import { validatePublicUtilityRateLimit } from "@/lib/security/rate-limiter";
import { extractClientIp } from "@/server/auth/cookie";

export const dynamic = "force-dynamic";

const errorBeaconSchema = z.object({
  component: z.string().trim().min(1).max(80).default("client-boundary"),
  route: z.string().trim().max(160).optional(),
  errorName: z.string().trim().min(1).max(80).default("RuntimeError"),
  message: z.string().trim().min(1).max(600),
  digest: z.string().trim().max(80).optional(),
  severity: z.enum(["warn", "error", "critical"]).default("error"),
});

export const POST = createApiHandler(
  async (request) => {
    const clientIp = extractClientIp(request);
    const rate = await validatePublicUtilityRateLimit("api:telemetry:errors", clientIp, 20, 60);
    if (!rate.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "RATE_LIMITED",
            message: rate.reason || "Too many telemetry reports. Please retry shortly.",
          },
        },
        {
          status: rate.statusCode || 429,
          headers: {
            "Cache-Control": "private, no-store, max-age=0, must-revalidate",
            ...(rate.remainingSeconds ? { "Retry-After": String(rate.remainingSeconds) } : {}),
          },
        }
      );
    }

    const input = await parseJsonBody(request, errorBeaconSchema, { maxBytes: 8 * 1024 });

    // Never allow untrusted browser beacons to escalate severity to "critical" or trigger external paging webhooks
    const boundedSeverity: "warn" | "error" = input.severity === "warn" ? "warn" : "error";

    const alertRes = await dispatchOperationalAlert(
      {
        fingerprint: `beacon:${input.component}:${input.errorName}`,
        component: input.component,
        severity: boundedSeverity,
        title: input.errorName,
        message: input.message,
        route: input.route,
        metadata: {
          digest: input.digest || null,
          source: "telemetry_error_beacon",
        },
      },
      { allowExternalWebhook: false }
    );

    return createSuccessResponse({
      recorded: true,
      correlationId: alertRes.payload.correlationId,
      alertDispatched: alertRes.dispatched,
      deduplicated: alertRes.deduplicated,
    });
  },
  {
    route: "/api/telemetry/errors",
    cacheControl: "private, no-store, max-age=0, must-revalidate",
  }
);
