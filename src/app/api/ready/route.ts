/**
 * KAAMSETU 2.0 — Dedicated Production Readiness Endpoint (GET /api/ready)
 *
 * Distinct from fast liveness (/api/health): evaluates runtime configuration safety
 * and live database connectivity within a strict 2.5s timeout budget.
 * Fails closed with HTTP 503 whenever required config or DB connectivity is degraded.
 * Never exposes secret values or raw credentials.
 */

import { NextResponse } from "next/server";
import { validateRuntimeEnvironment, getDeploymentEnvironment } from "@/lib/env";
import { assertAllowedExternalUrl } from "@/lib/security/ssrf";
import { createAdminClient } from "@/lib/supabase/admin";
import { SERVICE_SLO_TARGETS } from "@/lib/observability/ops-monitor";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0, must-revalidate",
  Vary: "Cookie",
};

export async function GET() {
  const startedAt = Date.now();
  const profile = getDeploymentEnvironment();
  const commitSha = process.env.VERCEL_GIT_COMMIT_SHA || process.env.GIT_COMMIT || "local-build";
  const envCheck = validateRuntimeEnvironment(profile);

  const checks: Record<
    string,
    { status: "ok" | "degraded" | "unconfigured"; latencyMs?: number; detail?: string }
  > = {
    runtimeEnv: {
      status: envCheck.valid ? "ok" : "degraded",
      ...(envCheck.errors.length > 0 ? { detail: `${envCheck.errors.length} runtime configuration violation(s)` } : {}),
    },
    database: {
      status: "unconfigured",
    },
  };

  let dbReady = false;

  if (envCheck.providers.supabase && process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    const dbStart = Date.now();
    try {
      const baseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/$/, "");
      const probeUrl = assertAllowedExternalUrl(
        `${baseUrl}/rest/v1/`,
        ["*.supabase.co"],
        "ReadinessSupabaseProbe"
      );
      const probeRes = await fetch(probeUrl, {
        method: "GET",
        headers: {
          apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
        },
        signal: AbortSignal.timeout(SERVICE_SLO_TARGETS.readinessProbeTimeoutMs),
      });

      if (!probeRes.ok && probeRes.status >= 500) {
        throw new Error(`PostgREST HTTP ${probeRes.status}`);
      }

      const admin = createAdminClient();
      const [profilesRes, bookingsRes] = await Promise.all([
        admin.from("profiles").select("id").limit(0),
        admin.from("bookings").select("id").limit(0),
      ]);

      if (profilesRes.error || bookingsRes.error) {
        checks.database = {
          status: "degraded",
          latencyMs: Date.now() - dbStart,
          detail: "Core schema tables unavailable or pending migration.",
        };
      } else {
        dbReady = true;
        checks.database = {
          status: "ok",
          latencyMs: Date.now() - dbStart,
        };
      }
    } catch {
      checks.database = {
        status: "degraded",
        latencyMs: Date.now() - dbStart,
        detail: "Database host unreachable or timed out within 2500ms budget.",
      };
    }
  } else {
    checks.database = {
      status: "unconfigured",
      detail: "Supabase credentials are not configured for live connectivity.",
    };
  }

  const ready = envCheck.valid && dbReady;
  const probeDurationMs = Date.now() - startedAt;

  return NextResponse.json(
    {
      status: ready ? "READY" : "NOT_READY",
      ready,
      profile,
      commitShort: commitSha.slice(0, 7),
      probeDurationMs,
      sloTargets: {
        availabilityMonthlyPercent: SERVICE_SLO_TARGETS.availabilityMonthlyPercent,
        apiReadP95Ms: SERVICE_SLO_TARGETS.apiReadP95Ms,
        apiWriteP95Ms: SERVICE_SLO_TARGETS.apiWriteP95Ms,
      },
      checks,
      providers: envCheck.providers,
      configErrorsCount: envCheck.errors.length,
      configWarningsCount: envCheck.warnings.length,
      timestamp: new Date().toISOString(),
    },
    {
      status: ready ? 200 : 503,
      headers: ready ? NO_STORE_HEADERS : { ...NO_STORE_HEADERS, "Retry-After": "30" },
    }
  );
}
