/**
 * KAAMSETU — PHASE 40: DATABASE READINESS & AUTH HEALTH CHECK
 * Evaluates remote PostgreSQL database connectivity, schema integrity,
 * required tables, columns, RPC functions, and configuration.
 *
 * Classification: CLASS_B_CONTROLLED_ROLLOUT
 * Permanent Financial Invariant: platform_commission_amount = 0.00
 */

import { NextResponse } from "next/server";
import { assertAllowedExternalUrl } from "@/lib/security/ssrf";
import { createAdminClient } from "@/lib/supabase/admin";
import { isConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

export type HealthCheckType = "config" | "table" | "column" | "rpc";
export type HealthFailureCategory =
  | "DATABASE_CONNECTION_ERROR"
  | "MISSING_TABLE"
  | "MISSING_COLUMN"
  | "MISSING_RPC"
  | "CONFIG_INCOMPLETE";

export interface DetailedHealthCheck {
  name: string;
  type: HealthCheckType;
  available: boolean;
  status: "OK" | "MISSING" | "ERROR";
  failureCategory?: HealthFailureCategory;
  details?: string;
}

export async function GET() {
  const checks: DetailedHealthCheck[] = [];
  const missingTables: string[] = [];
  const missingColumns: string[] = [];
  const missingRpcs: string[] = [];

  // 1. Core Server-Side Configuration Verification
  const hasSupabaseUrl = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      !process.env.NEXT_PUBLIC_SUPABASE_URL.includes("placeholder")
  );
  const hasServiceKey = Boolean(
    process.env.SUPABASE_SERVICE_ROLE_KEY &&
      !process.env.SUPABASE_SERVICE_ROLE_KEY.includes("placeholder")
  );
  const hasHmacSecret = Boolean(
    process.env.RATE_LIMIT_HMAC_SECRET && process.env.RATE_LIMIT_HMAC_SECRET.length >= 32
  );
  const hasTwilio =
    Boolean(process.env.TWILIO_ACCOUNT_SID && !process.env.TWILIO_ACCOUNT_SID.includes("placeholder")) &&
    Boolean(process.env.TWILIO_AUTH_TOKEN && !process.env.TWILIO_AUTH_TOKEN.includes("placeholder")) &&
    Boolean(process.env.TWILIO_PHONE_NUMBER);
  const hasEmailProvider = Boolean(
    (process.env.SMTP_HOST && !process.env.SMTP_HOST.includes("placeholder")) ||
      (process.env.RESEND_API_KEY && !process.env.RESEND_API_KEY.includes("placeholder"))
  );
  const mode = process.env.PHONE_OTP_MODE || process.env.AUTH_VERIFICATION_MODE || "sms";
  const deploymentEnv =
    process.env.KAAMSETU_DEPLOYMENT_ENV ||
    (process.env.NODE_ENV === "production" ? "production" : "local");

  checks.push({
    name: "supabase_url",
    type: "config",
    available: hasSupabaseUrl,
    status: hasSupabaseUrl ? "OK" : "MISSING",
    failureCategory: hasSupabaseUrl ? undefined : "CONFIG_INCOMPLETE",
  });
  checks.push({
    name: "supabase_service_key",
    type: "config",
    available: hasServiceKey,
    status: hasServiceKey ? "OK" : "MISSING",
    failureCategory: hasServiceKey ? undefined : "CONFIG_INCOMPLETE",
  });
  checks.push({
    name: "rate_limit_hmac_secret",
    type: "config",
    available: hasHmacSecret,
    status: hasHmacSecret ? "OK" : "MISSING",
    failureCategory: hasHmacSecret ? undefined : "CONFIG_INCOMPLETE",
  });

  if (!isConfigured.supabase || !hasServiceKey) {
    return NextResponse.json(
      {
        status: "DEGRADED",
        operational: false,
        code: "CONFIG_INCOMPLETE",
        message: "Supabase server credentials are not fully configured in the environment.",
        deploymentEnv,
        mode,
        mfaSupported: true,
        smsProviderConfigured: hasTwilio,
        emailProviderConfigured: hasEmailProvider,
        checks,
        missingTables,
        missingColumns,
        missingRpcs,
        timestamp: new Date().toISOString(),
      },
      { status: 503 }
    );
  }

  // Fast connectivity probe (3s timeout) with SSRF host allowlist validation
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!.replace(/\/$/, "");
    const probeUrl = assertAllowedExternalUrl(
      `${supabaseUrl}/rest/v1/`,
      ["*.supabase.co"],
      "SupabaseHealthProbe"
    );
    const probeRes = await fetch(probeUrl, {
      method: "GET",
      headers: {
        apikey: process.env.SUPABASE_SERVICE_ROLE_KEY!,
        Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY!}`,
      },
      signal: AbortSignal.timeout(3000),
    });
    if (!probeRes.ok && probeRes.status >= 500) {
      throw new Error(`PostgREST returned HTTP ${probeRes.status}`);
    }
  } catch (probeErr: unknown) {
    return NextResponse.json(
      {
        status: "DEGRADED",
        operational: false,
        code: "DATABASE_CONNECTION_ERROR",
        message:
          "Supabase database host is unreachable (DNS failure, paused project, or network timeout). Verify your Supabase project status and NEXT_PUBLIC_SUPABASE_URL.",
        ...(process.env.NODE_ENV !== "production"
          ? { details: probeErr instanceof Error ? probeErr.message : String(probeErr) }
          : {}),
        deploymentEnv,
        mode,
        mfaSupported: true,
        smsProviderConfigured: hasTwilio,
        emailProviderConfigured: hasEmailProvider,
        checks: [
          ...checks,
          {
            name: "supabase_connectivity",
            type: "config",
            available: false,
            status: "ERROR",
            failureCategory: "DATABASE_CONNECTION_ERROR",
            details: probeErr instanceof Error ? probeErr.message : String(probeErr),
          },
        ],
        missingTables,
        missingColumns,
        missingRpcs,
        timestamp: new Date().toISOString(),
      },
      { status: 503 }
    );
  }

  try {
    const adminClient = createAdminClient();

    // 2. Database Tables Verification (7 Mandatory Core Tables — parallelized to avoid sequential RTT stalls)
    const requiredTables = [
      "profiles",
      "worker_profiles",
      "occupations",
      "skills",
      "worker_skills",
      "user_consents",
      "auth_rate_limits",
    ];

    const profileColumns = [
      "id",
      "full_name",
      "role",
      "email",
      "phone",
      "account_status",
      "phone_verified",
    ];

    const [tableResults, columnResults, rateStatusRes, rateIncRes] = await Promise.all([
      Promise.all(
        requiredTables.map(async (table) => {
          try {
            const { error } = await adminClient.from(table).select("*").limit(0);
            if (!error) {
              return {
                check: { name: table, type: "table" as const, available: true, status: "OK" as const },
                missing: null as string | null,
              };
            }
            const isMissing =
              error.code === "PGRST205" ||
              error.message?.toLowerCase().includes("schema cache") ||
              error.message?.toLowerCase().includes("does not exist");
            return {
              check: {
                name: table,
                type: "table" as const,
                available: false,
                status: isMissing ? ("MISSING" as const) : ("ERROR" as const),
                failureCategory: isMissing
                  ? ("MISSING_TABLE" as const)
                  : ("DATABASE_CONNECTION_ERROR" as const),
                details: `[${error.code}] ${error.message}`,
              },
              missing: table,
            };
          } catch (err: unknown) {
            return {
              check: {
                name: table,
                type: "table" as const,
                available: false,
                status: "ERROR" as const,
                failureCategory: "DATABASE_CONNECTION_ERROR" as const,
                details: err instanceof Error ? err.message : String(err),
              },
              missing: table,
            };
          }
        })
      ),
      Promise.all(
        profileColumns.map(async (col) => {
          try {
            const { error } = await adminClient.from("profiles").select(col).limit(0);
            if (!error) {
              return {
                check: {
                  name: `profiles.${col}`,
                  type: "column" as const,
                  available: true,
                  status: "OK" as const,
                },
                missing: null as string | null,
              };
            }
            const isColMissing =
              error.code === "PGRST204" ||
              error.message?.toLowerCase().includes("could not find the column");
            return {
              check: {
                name: `profiles.${col}`,
                type: "column" as const,
                available: false,
                status: isColMissing ? ("MISSING" as const) : ("ERROR" as const),
                failureCategory: isColMissing
                  ? ("MISSING_COLUMN" as const)
                  : ("MISSING_TABLE" as const),
                details: `[${error.code}] ${error.message}`,
              },
              missing: `profiles.${col}`,
            };
          } catch (err: unknown) {
            return {
              check: {
                name: `profiles.${col}`,
                type: "column" as const,
                available: false,
                status: "ERROR" as const,
                failureCategory: "DATABASE_CONNECTION_ERROR" as const,
                details: err instanceof Error ? err.message : String(err),
              },
              missing: `profiles.${col}`,
            };
          }
        })
      ),
      adminClient.rpc("get_rate_limit_status", { p_key: "healthcheck:probe" }),
      adminClient.rpc("check_and_increment_rate_limit", {
        p_key: "healthcheck:probe",
        p_max_attempts: 100,
        p_window_seconds: 60,
        p_block_seconds: 60,
      }),
    ]);

    for (const r of tableResults) {
      checks.push(r.check);
      if (r.missing) missingTables.push(r.missing);
    }
    for (const r of columnResults) {
      checks.push(r.check);
      if (r.missing) missingColumns.push(r.missing);
    }

    // 4. Stored Procedures (RPCs) Verification
    const rpcRateErr = rateStatusRes.error;
    const rateStatusOk = !rpcRateErr;
    if (!rateStatusOk) missingRpcs.push("get_rate_limit_status");
    checks.push({
      name: "get_rate_limit_status",
      type: "rpc",
      available: rateStatusOk,
      status: rateStatusOk ? "OK" : "MISSING",
      failureCategory: rateStatusOk ? undefined : "MISSING_RPC",
      details: rpcRateErr ? `[${rpcRateErr.code}] ${rpcRateErr.message}` : undefined,
    });

    const rpcIncErr = rateIncRes.error;
    const rateIncOk = !rpcIncErr;
    if (!rateIncOk) missingRpcs.push("check_and_increment_rate_limit");
    checks.push({
      name: "check_and_increment_rate_limit",
      type: "rpc",
      available: rateIncOk,
      status: rateIncOk ? "OK" : "MISSING",
      failureCategory: rateIncOk ? undefined : "MISSING_RPC",
      details: rpcIncErr ? `[${rpcIncErr.code}] ${rpcIncErr.message}` : undefined,
    });

    const allOperational = checks.every((c) => c.available);

    if (!allOperational) {
      return NextResponse.json(
        {
          status: "DEGRADED",
          operational: false,
          code: "SCHEMA_NOT_READY",
          message:
            "Database schema migration required: required tables, columns, or procedures are missing from Supabase. Please apply migration 20261118000001_phase40_root_cause_master_schema.sql in the Supabase Dashboard SQL Editor.",
          action: "EXECUTE_MIGRATION",
          migration: "supabase/migrations/20261118000001_phase40_root_cause_master_schema.sql",
          mode,
          missingTables,
          missingColumns,
          missingRpcs,
          checks,
          timestamp: new Date().toISOString(),
        },
        { status: 503 }
      );
    }

      return NextResponse.json(
        {
          status: "OPERATIONAL",
          operational: true,
          mode,
          mfaSupported: true,
          smsProviderConfigured: hasTwilio,
          emailProviderConfigured: hasEmailProvider,
          checks,
          missingTables: [],
          missingColumns: [],
          missingRpcs: [],
          timestamp: new Date().toISOString(),
        },
        { status: 200 }
      );
  } catch (err: unknown) {
    return NextResponse.json(
      {
        status: "DEGRADED",
        operational: false,
        code: "DATABASE_CONNECTION_ERROR",
        message: "Failed to establish communication with Supabase database.",
        details: err instanceof Error ? err.message : String(err),
        mode,
        checks,
        missingTables,
        missingColumns,
        missingRpcs,
        timestamp: new Date().toISOString(),
      },
      { status: 503 }
    );
  }
}
