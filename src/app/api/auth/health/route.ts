/**
 * KAAMSETU — PHASE 40: DATABASE READINESS & AUTH HEALTH CHECK
 * Evaluates remote PostgreSQL database connectivity, schema integrity,
 * required tables, columns, RPC functions, and configuration.
 *
 * Classification: CLASS_B_CONTROLLED_ROLLOUT
 * Permanent Financial Invariant: platform_commission_amount = 0.00
 */

import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  getDeploymentEnvironment,
  isConfigured,
  isSandboxOtpAllowed,
} from "@/lib/env";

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
  const deploymentEnv = getDeploymentEnvironment();
  const sandboxEligible = isSandboxOtpAllowed();
  const otpProviderMode = sandboxEligible
    ? "sandbox"
    : process.env.PHONE_OTP_MODE || process.env.AUTH_VERIFICATION_MODE || "sms";
  const mode = otpProviderMode;
  const providerConfigured = sandboxEligible ? true : isConfigured.twilio;

  const buildSanitizedDiagnostics = (params: {
    databaseAvailable: boolean;
    challengeStorageAvailable: boolean;
    rateLimiterAvailable: boolean;
    authReady: boolean;
  }) => ({
    deploymentEnv,
    deploymentPurpose: deploymentEnv,
    mode,
    otpProviderMode,
    providerConfigured,
    databaseAvailable: params.databaseAvailable,
    challengeStorageAvailable: params.challengeStorageAvailable,
    rateLimiterAvailable: params.rateLimiterAvailable,
    sandboxEligible,
    authReady: params.authReady,
  });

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
    const demoReady = deploymentEnv !== "production" && sandboxEligible && hasHmacSecret;
    return NextResponse.json(
      {
        status: demoReady ? "DEMO_OPERATIONAL" : "DEGRADED",
        operational: demoReady,
        code: demoReady ? "DEMO_SANDBOX_READY" : "CONFIG_INCOMPLETE",
        message: demoReady
          ? "Isolated demonstration authentication is operational via signed stateless sandbox storage."
          : "Supabase server credentials are not fully configured in the environment.",
        ...buildSanitizedDiagnostics({
          databaseAvailable: false,
          challengeStorageAvailable: demoReady,
          rateLimiterAvailable: demoReady,
          authReady: demoReady,
        }),
        checks,
        missingTables,
        missingColumns,
        missingRpcs,
        timestamp: new Date().toISOString(),
      },
      { status: demoReady ? 200 : 503 }
    );
  }

  // Fast connectivity probe (3s timeout) to prevent hanging when remote Supabase host is paused/unreachable
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!.replace(/\/$/, "");
    const probeRes = await fetch(`${supabaseUrl}/rest/v1/`, {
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
    const demoReady = deploymentEnv === "demo" && sandboxEligible && hasHmacSecret;
    return NextResponse.json(
      {
        status: demoReady ? "DEMO_OPERATIONAL" : "DEGRADED",
        operational: demoReady,
        code: demoReady ? "DEMO_SANDBOX_READY" : "DATABASE_CONNECTION_ERROR",
        message: demoReady
          ? "Isolated demonstration authentication is operational (remote database unavailable; using isolated demo storage)."
          : "Supabase database host is unreachable (DNS failure, paused project, or network timeout). Verify your Supabase project status and NEXT_PUBLIC_SUPABASE_URL.",
        details: probeErr instanceof Error ? probeErr.message : String(probeErr),
        ...buildSanitizedDiagnostics({
          databaseAvailable: false,
          challengeStorageAvailable: demoReady,
          rateLimiterAvailable: demoReady,
          authReady: demoReady,
        }),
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
      { status: demoReady ? 200 : 503 }
    );
  }

  try {
    const adminClient = createAdminClient();

    // 2. Database Tables Verification (7 Mandatory Core Tables)
    const requiredTables = [
      "profiles",
      "worker_profiles",
      "occupations",
      "skills",
      "worker_skills",
      "user_consents",
      "auth_rate_limits",
    ];

    for (const table of requiredTables) {
      try {
        const { error } = await adminClient.from(table).select("*").limit(0);
        if (!error) {
          checks.push({
            name: table,
            type: "table",
            available: true,
            status: "OK",
          });
        } else {
          missingTables.push(table);
          const isMissing =
            error.code === "PGRST205" ||
            error.message?.toLowerCase().includes("schema cache") ||
            error.message?.toLowerCase().includes("does not exist");
          checks.push({
            name: table,
            type: "table",
            available: false,
            status: isMissing ? "MISSING" : "ERROR",
            failureCategory: isMissing ? "MISSING_TABLE" : "DATABASE_CONNECTION_ERROR",
            details: `[${error.code}] ${error.message}`,
          });
        }
      } catch (err: unknown) {
        missingTables.push(table);
        checks.push({
          name: table,
          type: "table",
          available: false,
          status: "ERROR",
          failureCategory: "DATABASE_CONNECTION_ERROR",
          details: err instanceof Error ? err.message : String(err),
        });
      }
    }

    // 3. Profiles Table Columns Verification
    const profileColumns = [
      "id",
      "full_name",
      "role",
      "email",
      "phone",
      "account_status",
      "phone_verified",
    ];

    for (const col of profileColumns) {
      try {
        const { error } = await adminClient.from("profiles").select(col).limit(0);
        if (!error) {
          checks.push({
            name: `profiles.${col}`,
            type: "column",
            available: true,
            status: "OK",
          });
        } else {
          missingColumns.push(`profiles.${col}`);
          const isColMissing =
            error.code === "PGRST204" ||
            error.message?.toLowerCase().includes("could not find the column");
          checks.push({
            name: `profiles.${col}`,
            type: "column",
            available: false,
            status: isColMissing ? "MISSING" : "ERROR",
            failureCategory: isColMissing ? "MISSING_COLUMN" : "MISSING_TABLE",
            details: `[${error.code}] ${error.message}`,
          });
        }
      } catch (err: unknown) {
        missingColumns.push(`profiles.${col}`);
        checks.push({
          name: `profiles.${col}`,
          type: "column",
          available: false,
          status: "ERROR",
          failureCategory: "DATABASE_CONNECTION_ERROR",
          details: err instanceof Error ? err.message : String(err),
        });
      }
    }

    // 4. Stored Procedures (RPCs) Verification
    const { error: rpcRateErr } = await adminClient.rpc("get_rate_limit_status", {
      p_key: "healthcheck:probe",
    });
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

    const { error: rpcIncErr } = await adminClient.rpc("check_and_increment_rate_limit", {
      p_key: "healthcheck:probe",
      p_max_attempts: 100,
      p_window_seconds: 60,
      p_block_seconds: 60,
    });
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
          ...buildSanitizedDiagnostics({
            databaseAvailable: true,
            challengeStorageAvailable: false,
            rateLimiterAvailable: rateStatusOk && rateIncOk,
            authReady: false,
          }),
          missingTables,
          missingColumns,
          missingRpcs,
          checks,
          timestamp: new Date().toISOString(),
        },
        { status: 503 }
      );
    }

    const fullyReady = providerConfigured && hasHmacSecret;
    return NextResponse.json(
      {
        status: fullyReady ? "OPERATIONAL" : "DEGRADED",
        operational: fullyReady,
        code: fullyReady ? "OK" : "SMS_GATEWAY_UNAVAILABLE",
        message: fullyReady
          ? "Authentication service is operational."
          : "Database schema is healthy, but live SMS provider credentials are not configured.",
        ...buildSanitizedDiagnostics({
          databaseAvailable: true,
          challengeStorageAvailable: true,
          rateLimiterAvailable: true,
          authReady: fullyReady,
        }),
        checks,
        missingTables: [],
        missingColumns: [],
        missingRpcs: [],
        timestamp: new Date().toISOString(),
      },
      { status: fullyReady ? 200 : 503 }
    );
  } catch (err: unknown) {
    return NextResponse.json(
      {
        status: "DEGRADED",
        operational: false,
        code: "DATABASE_CONNECTION_ERROR",
        message: "Failed to establish communication with Supabase database.",
        details: err instanceof Error ? err.message : String(err),
        ...buildSanitizedDiagnostics({
          databaseAvailable: false,
          challengeStorageAvailable: false,
          rateLimiterAvailable: false,
          authReady: false,
        }),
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
