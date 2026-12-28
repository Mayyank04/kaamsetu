/**
 * KAAMSETU 2.0 — Redacted Structured Error Reporting Endpoint (POST /api/telemetry/errors)
 *
 * Accepts bounded client/boundary error beacons, scrubs PII & secret patterns,
 * emits structured JSON telemetry, and dispatches critical operational alerts
 * when OPS_ALERT_WEBHOOK_URL is configured.
 */

import { z } from "zod";
import { createApiHandler, parseJsonBody } from "@/server/http/api-handler";
import { createSuccessResponse } from "@/lib/errors";
import { dispatchOperationalAlert } from "@/lib/observability/ops-monitor";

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
    const input = await parseJsonBody(request, errorBeaconSchema, { maxBytes: 8 * 1024 });

    const alertRes = await dispatchOperationalAlert({
      fingerprint: `beacon:${input.component}:${input.errorName}:${input.route || "unknown"}`,
      component: input.component,
      severity: input.severity,
      title: input.errorName,
      message: input.message,
      route: input.route,
      metadata: {
        digest: input.digest || null,
        source: "telemetry_error_beacon",
      },
    });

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
