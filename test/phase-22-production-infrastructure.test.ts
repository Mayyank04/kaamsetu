/**
 * KAAMSETU 2.0 — PHASE 22: PRODUCTION INFRASTRUCTURE & OPERATIONAL RESILIENCE SUITE
 *
 * Verifies build-vs-runtime env validation, India TRAI DLT production requirements,
 * /api/health liveness vs /api/ready fail-closed readiness, bounded retry & circuit breaker,
 * redacted operational alerting, telemetry error intake, and Vercel config integrity.
 */

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import {
  validateBuildEnvironment,
  validateRuntimeEnvironment,
} from "../src/lib/env";
import { GET as getHealthApi } from "../src/app/api/health/route";
import { GET as getReadyApi } from "../src/app/api/ready/route";
import { POST as postErrorBeaconApi } from "../src/app/api/telemetry/errors/route";
import {
  withBoundedRetry,
  BoundedRetryExhaustedError,
  CircuitBreaker,
  CircuitOpenError,
} from "../src/lib/resilience/bounded-retry";
import {
  buildRedactedAlertPayload,
  dispatchOperationalAlert,
  getAlertDeduplicationCacheSize,
  resetAlertDeduplicationCache,
  SERVICE_SLO_TARGETS,
} from "../src/lib/observability/ops-monitor";

const ROOT = process.cwd();

describe("Phase 22 — Production Infrastructure & Operational Resilience", () => {
  describe("1. Separated Build-Time vs Runtime Environment Validation", () => {
    test("1.1 Build-time validation succeeds with public URL config alone (no runtime secrets required at build)", () => {
      const res = validateBuildEnvironment({
        NEXT_PUBLIC_APP_URL: "https://www.kaamsetu.cv",
        NEXT_PUBLIC_SUPABASE_URL: "https://placeholder.supabase.co",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "placeholder-build-key",
      });
      assert.strictEqual(res.valid, true);
      assert.strictEqual(res.publicConfig.appUrlValid, true);
      assert.strictEqual(res.publicConfig.supabaseUrlValid, true);

      const badDemo = validateBuildEnvironment({
        NEXT_PUBLIC_APP_URL: "https://www.kaamsetu.cv",
        NEXT_PUBLIC_ENABLE_DEMO_AUTH: "true",
      });
      assert.strictEqual(badDemo.valid, false);
    });

    test("1.2 Production runtime validation fails closed on sandbox flags, in-memory rate limit mock, placeholder DB, and missing Twilio/India DLT", () => {
      const brokenProd = validateRuntimeEnvironment("production", {
        NODE_ENV: "production",
        KAAMSETU_DEPLOYMENT_ENV: "production",
        NEXT_PUBLIC_SUPABASE_URL: "https://placeholder.supabase.co",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "placeholder",
        SUPABASE_SERVICE_ROLE_KEY: "placeholder",
        ENABLE_IN_MEMORY_RATE_LIMIT_MOCK: "true",
        PHONE_OTP_MODE: "sandbox",
        RATE_LIMIT_HMAC_SECRET: "weak",
        CREDENTIAL_SIGNING_KEY: "weak",
      });
      assert.strictEqual(brokenProd.valid, false);
      assert.ok(brokenProd.errors.some((e) => e.includes("ENABLE_IN_MEMORY_RATE_LIMIT_MOCK")));
      assert.ok(brokenProd.errors.some((e) => e.includes("sandbox")));
      assert.ok(brokenProd.errors.some((e) => e.includes("TWILIO_ACCOUNT_SID")));
      assert.ok(brokenProd.errors.some((e) => e.includes("TRAI DLT")));

      // Fully configured compliant production runtime passes cleanly
      const validProd = validateRuntimeEnvironment("production", {
        NODE_ENV: "production",
        KAAMSETU_DEPLOYMENT_ENV: "production",
        NEXT_PUBLIC_SUPABASE_URL: "https://abc123prod.supabase.co",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key-valid-prod-fixture",
        SUPABASE_SERVICE_ROLE_KEY: "service-role-valid-prod-fixture",
        ENABLE_IN_MEMORY_RATE_LIMIT_MOCK: "false",
        PHONE_OTP_MODE: "sms",
        AUTH_VERIFICATION_MODE: "sms",
        RATE_LIMIT_HMAC_SECRET:
          "4f8c1d9e2a7b6c5d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d",
        CREDENTIAL_SIGNING_KEY:
          "9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b9c8d7e6f5a4b3c2d1e0f9a8b",
        TWILIO_ACCOUNT_SID: "AC112233445566778899aabbccddeeff",
        TWILIO_AUTH_TOKEN: "twilio-auth-token-fixture",
        TWILIO_PHONE_NUMBER: "+911234567890",
        TWILIO_DLT_ENTITY_ID: "1201159000000000001",
        TWILIO_DLT_TEMPLATE_ID: "1207169000000000002",
        OPS_ALERT_WEBHOOK_URL: "https://hooks.example.org/alerts",
      });
      assert.strictEqual(validProd.valid, true, `Expected valid prod config, got errors: ${validProd.errors.join("; ")}`);
      assert.strictEqual(validProd.providers.supabase, true);
      assert.strictEqual(validProd.providers.smsTwilio, true);
      assert.strictEqual(validProd.providers.indiaDltConfigured, true);
      assert.strictEqual(validProd.providers.opsAlertWebhook, true);
    });
  });

  describe("2. Liveness (/api/health) vs Fail-Closed Readiness (/api/ready)", () => {
    test("2.1 /api/health returns fast 200 liveness and /api/ready fails closed 503 with no-store when DB is unconfigured", async () => {
      const healthRes = await getHealthApi();
      assert.strictEqual(healthRes.status, 200);
      const healthJson = await healthRes.json();
      assert.strictEqual(healthJson.data.status, "healthy");

      const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
      process.env.NEXT_PUBLIC_SUPABASE_URL = "https://placeholder.supabase.co";
      try {
        const readyRes = await getReadyApi();
        assert.strictEqual(readyRes.status, 503, "/api/ready must fail closed with 503 when DB is placeholder/unconfigured");
        assert.ok((readyRes.headers.get("cache-control") || "").includes("no-store"));
        assert.strictEqual(readyRes.headers.get("retry-after"), "30");
        const readyJson = await readyRes.json();
        assert.strictEqual(readyJson.status, "NOT_READY");
        assert.strictEqual(readyJson.ready, false);
        assert.strictEqual(readyJson.sloTargets.availabilityMonthlyPercent, SERVICE_SLO_TARGETS.availabilityMonthlyPercent);
      } finally {
        if (prevUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
        else process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl;
      }
    });
  });

  describe("3. Bounded Retry, Timeout & Circuit Breaker Outage Resilience", () => {
    test("3.1 withBoundedRetry recovers from transient errors, respects maxAttempts, and fails fast on 4xx", async () => {
      let attempts = 0;
      const recovered = await withBoundedRetry(
        async () => {
          attempts += 1;
          if (attempts < 3) {
            const err = new Error("503 Service Unavailable") as Error & { status?: number };
            err.status = 503;
            throw err;
          }
          return "ok-after-retry";
        },
        { operationName: "transient-recovery", maxAttempts: 3, baseDelayMs: 10, maxDelayMs: 25 }
      );
      assert.strictEqual(recovered, "ok-after-retry");
      assert.strictEqual(attempts, 3);

      // Non-retryable 400 fails immediately on attempt 1
      let badReqAttempts = 0;
      await assert.rejects(
        withBoundedRetry(
          async () => {
            badReqAttempts += 1;
            const err = new Error("Bad Request") as Error & { status?: number };
            err.status = 400;
            throw err;
          },
          { operationName: "non-retryable-400", maxAttempts: 4, baseDelayMs: 10 }
        )
      );
      assert.strictEqual(badReqAttempts, 1);

      // Exhausted transient timeout throws BoundedRetryExhaustedError / final error cleanly
      let timeoutAttempts = 0;
      await assert.rejects(
        withBoundedRetry(
          async () => {
            timeoutAttempts += 1;
            await new Promise((r) => setTimeout(r, 120));
            return "too-slow";
          },
          {
            operationName: "timeout-cap",
            maxAttempts: 2,
            baseDelayMs: 10,
            attemptTimeoutMs: 50,
            totalDeadlineMs: 250,
          }
        )
      );
      assert.strictEqual(timeoutAttempts, 2);
      assert.ok(new BoundedRetryExhaustedError("probe", 2, new Error("boom")).attempts === 2);
    });

    test("3.2 CircuitBreaker transitions CLOSED -> OPEN -> HALF_OPEN -> CLOSED cleanly", async () => {
      const cb = new CircuitBreaker({
        serviceName: "supabase-probe",
        failureThreshold: 2,
        cooldownMs: 120,
      });
      assert.strictEqual(cb.getSnapshot().state, "CLOSED");

      await assert.rejects(cb.execute(async () => { throw new Error("fail-1"); }));
      await assert.rejects(cb.execute(async () => { throw new Error("fail-2"); }));
      assert.strictEqual(cb.getSnapshot().state, "OPEN");

      // Immediate call while OPEN fails fast with CircuitOpenError without invoking upstream
      let calledWhileOpen = false;
      await assert.rejects(
        cb.execute(async () => {
          calledWhileOpen = true;
          return "should-not-run";
        }),
        CircuitOpenError
      );
      assert.strictEqual(calledWhileOpen, false);

      // After cooldown, transitions to HALF_OPEN and closes on successful probe
      await new Promise((r) => setTimeout(r, 140));
      assert.strictEqual(cb.getSnapshot().state, "HALF_OPEN");
      const ok = await cb.execute(async () => "recovered");
      assert.strictEqual(ok, "recovered");
      assert.strictEqual(cb.getSnapshot().state, "CLOSED");
    });
  });

  describe("4. Redacted Operational Alerting, Error Beacon & Infrastructure Config", () => {
    test("4.1 Operational alerts strip PII/secrets, deduplicate alert storms, and validate webhook dispatch", async () => {
      resetAlertDeduplicationCache();

      const payload = buildRedactedAlertPayload({
        fingerprint: "db:outage",
        component: "auth-service",
        severity: "critical",
        title: "OTP Failure for +919876543210",
        message: "Failed for worker@kaamsetu.cv with Bearer supersecretjwtvalue12345 and token=abc123456",
        metadata: {
          phone: "+919876543210",
          email: "worker@kaamsetu.cv",
          service_role_key: "secret-should-never-appear",
        },
      });
      const serialized = JSON.stringify(payload);
      assert.ok(!serialized.includes("9876543210"), "Raw phone must be redacted");
      assert.ok(!serialized.includes("worker@kaamsetu.cv"), "Raw email must be redacted");
      assert.ok(!serialized.includes("supersecretjwtvalue12345"), "Bearer token must be redacted");
      assert.ok(!serialized.includes("secret-should-never-appear"), "Secret metadata must be redacted");

      // Without webhook URL configured -> returns honest configured=false
      const unconfigured = await dispatchOperationalAlert(
        {
          fingerprint: "unconfigured-probe",
          component: "ready",
          severity: "critical",
          title: "DB Unreachable",
          message: "ENOTFOUND",
        },
        { webhookUrlOverride: "" }
      );
      assert.strictEqual(unconfigured.configured, false);
      assert.strictEqual(unconfigured.dispatched, false);

      // With valid HTTPS webhook -> dispatches once and deduplicates second call within cooldown
      let webhookCalls = 0;
      const fakeFetch: typeof fetch = async () => {
        webhookCalls += 1;
        return new Response("ok", { status: 200 });
      };
      const first = await dispatchOperationalAlert(
        {
          fingerprint: "dedup-probe",
          component: "ready",
          severity: "critical",
          title: "DB Outage",
          message: "Timed out",
        },
        { webhookUrlOverride: "https://hooks.example.org/ops", fetchImpl: fakeFetch, cooldownMs: 60_000 }
      );
      const second = await dispatchOperationalAlert(
        {
          fingerprint: "dedup-probe",
          component: "ready",
          severity: "critical",
          title: "DB Outage",
          message: "Timed out",
        },
        { webhookUrlOverride: "https://hooks.example.org/ops", fetchImpl: fakeFetch, cooldownMs: 60_000 }
      );
      assert.strictEqual(first.dispatched, true);
      assert.strictEqual(second.deduplicated, true);
      assert.strictEqual(webhookCalls, 1);

      // Error beacon endpoint accepts bounded JSON and returns correlationId
      const beaconRes = await postErrorBeaconApi(
        new NextRequest("http://localhost:3000/api/telemetry/errors", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.10" },
          body: JSON.stringify({
            component: "error-boundary",
            route: "/find-professionals",
            errorName: "ChunkLoadError",
            message: "Failed loading chunk for +919876543210",
            severity: "critical",
          }),
        })
      );
      assert.strictEqual(beaconRes.status, 200);
      const beaconJson = await beaconRes.json();
      assert.strictEqual(beaconJson.success, true);
      assert.ok(typeof beaconJson.data.correlationId === "string");
      assert.strictEqual(
        beaconJson.data.alertDispatched,
        false,
        "Untrusted client beacons must NEVER dispatch external paging webhooks even when severity='critical'"
      );
    });

    test("4.3 Telemetry error beacon enforces IP rate limiting & ops-monitor deduplication map stays bounded", async () => {
      resetAlertDeduplicationCache();

      // Bounded deduplication cache prevents unbounded O(N) memory growth under unique-fingerprint floods
      const okFetch: typeof fetch = async () => new Response("ok", { status: 200 });
      for (let i = 0; i < 525; i += 1) {
        await dispatchOperationalAlert(
          {
            fingerprint: `flood-fp-${i}`,
            component: "server-worker",
            severity: "error",
            title: "Upstream blip",
            message: "Transient error",
          },
          { webhookUrlOverride: "https://hooks.example.org/ops", fetchImpl: okFetch, cooldownMs: 60_000 }
        );
      }
      assert.ok(
        getAlertDeduplicationCacheSize() <= 500,
        `Expected dedup cache <= 500 entries, got ${getAlertDeduplicationCacheSize()}`
      );
      resetAlertDeduplicationCache();

      // IP rate limit enforcement on POST /api/telemetry/errors (cap 20 req / 60s)
      const prevMock = process.env.ENABLE_IN_MEMORY_RATE_LIMIT_MOCK;
      process.env.ENABLE_IN_MEMORY_RATE_LIMIT_MOCK = "true";
      try {
        let throttledStatus = 0;
        for (let i = 0; i < 25; i += 1) {
          const res = await postErrorBeaconApi(
            new NextRequest("http://localhost:3000/api/telemetry/errors", {
              method: "POST",
              headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.42" },
              body: JSON.stringify({
                component: "abuse-probe",
                errorName: "FloodError",
                message: `Burst ${i}`,
                severity: "critical",
              }),
            })
          );
          if (res.status === 429) {
            throttledStatus = 429;
            break;
          }
        }
        assert.strictEqual(throttledStatus, 429, "POST /api/telemetry/errors must return 429 under burst flood");
      } finally {
        if (prevMock === undefined) delete process.env.ENABLE_IN_MEMORY_RATE_LIMIT_MOCK;
        else process.env.ENABLE_IN_MEMORY_RATE_LIMIT_MOCK = prevMock;
      }
    });

    test("4.2 vercel.json & .env.example preserve Mumbai bom1, /api/ready no-store, India DLT & alert config", () => {
      const vercelCfg = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8"));
      assert.deepStrictEqual(vercelCfg.regions, ["bom1"]);
      assert.ok(
        vercelCfg.headers.some((h: { source: string }) => h.source.includes("ready")),
        "vercel.json must enforce no-store on /api/ready"
      );

      const envExample = fs.readFileSync(path.join(ROOT, ".env.example"), "utf8");
      for (const requiredKey of [
        "TWILIO_DLT_ENTITY_ID",
        "TWILIO_DLT_TEMPLATE_ID",
        "OPS_ALERT_WEBHOOK_URL",
        "RAZORPAY_WEBHOOK_SECRET",
        "ENABLE_LIVE_PAYMENTS",
      ]) {
        assert.ok(envExample.includes(requiredKey), `.env.example missing ${requiredKey}`);
      }
    });
  });
});
