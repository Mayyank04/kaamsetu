#!/usr/bin/env node
/**
 * KAAMSETU 2.0 — Authorized Staging Concurrent Load-Test Harness (Phase 23)
 *
 * Strictly refuses to target live production domains (www.kaamsetu.cv, kaamsetu.cv)
 * so load tests can ONLY execute against authorized isolated staging/local servers.
 * Measures exact throughput (RPS), HTTP 5xx rate, and p50/p95/p99 latencies against Phase 22 SLOs.
 */

import fs from "node:fs";
import path from "node:path";

const REPORT_DIR = path.join(process.cwd(), "reports", "qa");
const FORBIDDEN_PRODUCTION_HOSTS = new Set(["www.kaamsetu.cv", "kaamsetu.cv"]);

export function assertAuthorizedStagingTarget(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid staging load-test URL: ${rawUrl}`);
  }
  const host = parsed.hostname.toLowerCase();
  if (FORBIDDEN_PRODUCTION_HOSTS.has(host)) {
    throw new Error(
      `FORBIDDEN_LOAD_TEST_TARGET: Refusing to execute load tests against production host '${host}'. Target an isolated staging/local URL.`
    );
  }
  return parsed.origin;
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(1));
}

export async function runStagingLoadTest({
  baseUrl,
  concurrency = 20,
  iterationsPerWorker = 20,
  readP95BudgetMs = 500,
  maxErrorRatePercent = 1.0,
}) {
  const origin = assertAuthorizedStagingTarget(baseUrl);

  const scenarios = [
    { name: "GET /api/health", method: "GET", path: "/api/health" },
    { name: "GET /api/categories", method: "GET", path: "/api/categories" },
    {
      name: "POST /api/geo/validate",
      method: "POST",
      path: "/api/geo/validate",
      body: JSON.stringify({ city: "Guwahati", state: "Assam", pincode: "781001" }),
    },
    { name: "GET /", method: "GET", path: "/" },
    { name: "GET /find-professionals", method: "GET", path: "/find-professionals" },
    { name: "GET /login", method: "GET", path: "/login" },
  ];

  const latencies = [];
  const perRoute = new Map();
  let totalRequests = 0;
  let success2xx = 0;
  let server5xx = 0;
  let networkErrors = 0;

  const startedAt = Date.now();

  const worker = async (workerId) => {
    for (let i = 0; i < iterationsPerWorker; i += 1) {
      const sc = scenarios[(workerId + i) % scenarios.length];
      const t0 = performance.now();
      totalRequests += 1;
      try {
        const res = await fetch(`${origin}${sc.path}`, {
          method: sc.method,
          headers: sc.body ? { "Content-Type": "application/json" } : undefined,
          body: sc.body,
          signal: AbortSignal.timeout(8000),
        });
        await res.arrayBuffer();
        const elapsed = performance.now() - t0;
        latencies.push(elapsed);
        if (!perRoute.has(sc.name)) perRoute.set(sc.name, []);
        perRoute.get(sc.name).push(elapsed);

        if (res.status >= 200 && res.status < 300) success2xx += 1;
        else if (res.status >= 500) server5xx += 1;
      } catch {
        networkErrors += 1;
      }
    }
  };

  await Promise.all(Array.from({ length: concurrency }, (_, idx) => worker(idx)));
  const totalDurationMs = Date.now() - startedAt;

  latencies.sort((a, b) => a - b);
  const routeStats = {};
  for (const [name, list] of perRoute.entries()) {
    list.sort((a, b) => a - b);
    routeStats[name] = {
      requests: list.length,
      p50Ms: percentile(list, 50),
      p95Ms: percentile(list, 95),
      p99Ms: percentile(list, 99),
    };
  }

  const errorCount = server5xx + networkErrors;
  const errorRatePercent = Number(((errorCount / Math.max(1, totalRequests)) * 100).toFixed(2));
  const rps = Number((totalRequests / Math.max(0.001, totalDurationMs / 1000)).toFixed(1));
  const p50Ms = percentile(latencies, 50);
  const p95Ms = percentile(latencies, 95);
  const p99Ms = percentile(latencies, 99);

  const sloPassed = errorRatePercent <= maxErrorRatePercent && p95Ms <= readP95BudgetMs;

  return {
    executedAt: new Date().toISOString(),
    targetOrigin: origin,
    concurrency,
    iterationsPerWorker,
    totalRequests,
    totalDurationMs,
    requestsPerSecond: rps,
    success2xx,
    server5xx,
    networkErrors,
    errorRatePercent,
    latencyMs: { p50: p50Ms, p95: p95Ms, p99: p99Ms },
    sloBudgets: { readP95BudgetMs, maxErrorRatePercent },
    sloPassed,
    routeStats,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const url = args.find((a) => a.startsWith("--url="))?.split("=")[1] || "http://127.0.0.1:3123";
  const concurrency = Number(args.find((a) => a.startsWith("--concurrency="))?.split("=")[1] || 20);
  const iterations = Number(args.find((a) => a.startsWith("--iterations="))?.split("=")[1] || 20);

  runStagingLoadTest({ baseUrl: url, concurrency, iterationsPerWorker: iterations })
    .then((report) => {
      fs.mkdirSync(REPORT_DIR, { recursive: true });
      fs.writeFileSync(
        path.join(REPORT_DIR, "staging-load-test.json"),
        JSON.stringify(report, null, 2)
      );
      console.log(
        `[STAGING LOAD TEST] Target: ${report.targetOrigin} | ${report.totalRequests} reqs (${report.concurrency} workers) in ${report.totalDurationMs}ms | ${report.requestsPerSecond} RPS | 5xx/NetErr: ${report.errorRatePercent}% | p50=${report.latencyMs.p50}ms p95=${report.latencyMs.p95}ms p99=${report.latencyMs.p99}ms | SLO: ${report.sloPassed ? "PASS" : "FAIL"}`
      );
      if (!report.sloPassed) process.exit(1);
    })
    .catch((err) => {
      console.error("✗ Staging load test failed:", err.message);
      process.exit(1);
    });
}
