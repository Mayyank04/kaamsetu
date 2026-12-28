#!/usr/bin/env node
/**
 * KAAMSETU 2.0 — Non-Destructive Deployment Smoke & Release-SHA Verifier (Phase 23)
 *
 * Verifies any live staging or production deployment without writing or mutating user data:
 *   1. Exact deployed commit SHA comparison against expected release candidate SHA
 *   2. Liveness (/api/health), Readiness (/api/ready), and Auth Health (/api/auth/health)
 *   3. Permanent zero-commission & CLASS_B_CONTROLLED_ROLLOUT invariants
 *   4. Guwahati & Shillong dispatch eligibility vs non-pilot rejection (/api/geo/validate)
 *   5. Auth fail-closed checks (401 on /api/admin/overview, redirect on /dashboard, private no-store)
 *   6. Core public routes & PWA shell HTTP 200 verification
 *
 * Usage:
 *   node scripts/verify-deployment-release.mjs --url=http://127.0.0.1:3123 --expected-sha=<sha> [--allow-unready-db]
 */

import fs from "node:fs";
import path from "node:path";

const REPORT_DIR = path.join(process.cwd(), "reports", "qa");

export function evaluateCommitMatch(deployedCommit, expectedSha) {
  if (!expectedSha) return { checked: false, matched: true, deployedShort: String(deployedCommit || "").slice(0, 7) };
  const dep = String(deployedCommit || "").trim().toLowerCase();
  const exp = String(expectedSha).trim().toLowerCase();
  const matched =
    dep.length >= 7 &&
    exp.length >= 7 &&
    (dep === exp || dep.startsWith(exp.slice(0, 7)) || exp.startsWith(dep.slice(0, 7)));
  return {
    checked: true,
    matched,
    deployedShort: dep.slice(0, 7) || "unknown",
    expectedShort: exp.slice(0, 7),
  };
}

export async function runNonDestructiveReleaseVerification({
  baseUrl,
  expectedSha,
  requireReadyDb = true,
  fetchImpl = fetch,
}) {
  const origin = baseUrl.replace(/\/$/, "");
  const checks = [];
  const p0Blockers = [];

  async function record(name, fn) {
    const t0 = Date.now();
    try {
      const outcome = await fn();
      checks.push({
        name,
        passed: Boolean(outcome.passed),
        durationMs: Date.now() - t0,
        detail: outcome.detail || "",
        severity: outcome.severity || "P1",
      });
      if (!outcome.passed && outcome.severity === "P0") {
        p0Blockers.push(`${name}: ${outcome.detail}`);
      }
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      checks.push({
        name,
        passed: false,
        durationMs: Date.now() - t0,
        detail,
        severity: "P0",
      });
      p0Blockers.push(`${name}: ${detail}`);
    }
  }

  let deployedCommit = null;
  let deployedBranch = null;
  let deployedAuthMode = null;

  await record("Liveness & Commit SHA Match (/api/health)", async () => {
    const res = await fetchImpl(`${origin}/api/health`, { signal: AbortSignal.timeout(8000) });
    if (res.status !== 200) {
      return { passed: false, severity: "P0", detail: `Expected HTTP 200, got ${res.status}` };
    }
    const json = await res.json();
    deployedCommit = json.data?.commit || json.data?.commitShort || null;
    deployedBranch = json.data?.hosting?.gitBranch || null;
    deployedAuthMode = json.data?.services?.auth?.verificationMode || null;

    const govOk =
      json.data?.governance?.platformCommissionAmount === "0.00" &&
      json.data?.governance?.classification === "CLASS_B_CONTROLLED_ROLLOUT";
    const shaEval = evaluateCommitMatch(deployedCommit, expectedSha);

    if (!govOk) {
      return { passed: false, severity: "P0", detail: "Governance invariant mismatch on /api/health" };
    }
    if (!shaEval.matched) {
      return {
        passed: false,
        severity: "P0",
        detail: `Deployed commit ${shaEval.deployedShort} does not match expected RC ${shaEval.expectedShort}`,
      };
    }
    return {
      passed: true,
      severity: "P0",
      detail: `commit=${shaEval.deployedShort}, branch=${deployedBranch || "local"}, authMode=${deployedAuthMode}, commission=0.00`,
    };
  });

  await record("Production Readiness Probe (/api/ready)", async () => {
    const res = await fetchImpl(`${origin}/api/ready`, { signal: AbortSignal.timeout(8000) });
    const cc = res.headers.get("cache-control") || "";
    const json = await res.json().catch(() => ({}));
    if (res.status === 200 && json.ready === true) {
      return {
        passed: true,
        severity: "P0",
        detail: `READY (${json.probeDurationMs ?? "?"}ms, no-store=${cc.includes("no-store")})`,
      };
    }
    if (!requireReadyDb && res.status === 503 && json.status === "NOT_READY" && cc.includes("no-store")) {
      return {
        passed: true,
        severity: "P1",
        detail: `Fail-closed 503 NOT_READY verified cleanly in isolated no-remote-DB staging (no-store=true)`,
      };
    }
    return {
      passed: false,
      severity: "P0",
      detail: `HTTP ${res.status} (${json.status || "missing_endpoint"}): ${json.checks?.database?.detail || "Readiness probe not operational"}`,
    };
  });

  await record("Guwahati & Shillong Controlled Rollout Boundaries (/api/geo/validate)", async () => {
    const probeGeo = async (payload) => {
      const r = await fetchImpl(`${origin}/api/geo/validate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(8000),
      });
      return { status: r.status, json: await r.json().catch(() => ({})) };
    };
    const ghy = await probeGeo({ city: "Guwahati", state: "Assam", pincode: "781001" });
    const shl = await probeGeo({ city: "Shillong", state: "Meghalaya", pincode: "793001" });
    const del = await probeGeo({ city: "New Delhi", state: "Delhi", pincode: "110001" });

    const ok =
      ghy.status === 200 &&
      ghy.json?.data?.isDispatchEligible === true &&
      shl.status === 200 &&
      shl.json?.data?.isDispatchEligible === true &&
      del.status === 200 &&
      del.json?.data?.isDispatchEligible === false;
    return {
      passed: ok,
      severity: "P0",
      detail: `Guwahati=${ghy.json?.data?.isDispatchEligible}, Shillong=${shl.json?.data?.isDispatchEligible}, Delhi=${del.json?.data?.isDispatchEligible}`,
    };
  });

  await record("Categories Taxonomy API (/api/categories)", async () => {
    const res = await fetchImpl(`${origin}/api/categories`, { signal: AbortSignal.timeout(8000) });
    const json = await res.json().catch(() => ({}));
    const count = Array.isArray(json.data) ? json.data.length : 0;
    return {
      passed: res.status === 200 && count === 12,
      severity: "P1",
      detail: `HTTP ${res.status}, categories=${count}`,
    };
  });

  await record("Auth Fail-Closed & Private Cache Safety (/dashboard, /api/admin/overview, /api/auth/me)", async () => {
    const dash = await fetchImpl(`${origin}/dashboard`, {
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
    });
    const adminApi = await fetchImpl(`${origin}/api/admin/overview`, {
      signal: AbortSignal.timeout(8000),
    });
    const authMe = await fetchImpl(`${origin}/api/auth/me`, {
      signal: AbortSignal.timeout(8000),
    });
    const cc = authMe.headers.get("cache-control") || "";
    const dashRedirectOk = [302, 307].includes(dash.status) && (dash.headers.get("location") || "").includes("/login");
    const adminBlockedOk = adminApi.status === 401;
    const authNoStoreOk = cc.includes("private") && cc.includes("no-store");
    return {
      passed: dashRedirectOk && adminBlockedOk && authNoStoreOk,
      severity: "P0",
      detail: `dashboard=${dash.status}, adminApi=${adminApi.status}, authMeNoStore=${authNoStoreOk}`,
    };
  });

  await record("Public Routes & PWA Shell Smoke (/, /find-professionals, /login, /signup, /offline.html, /sw.js, /manifest.json)", async () => {
    const routes = [
      "/",
      "/find-professionals",
      "/how-it-works",
      "/login",
      "/signup",
      "/privacy",
      "/terms",
      "/verify",
      "/offline.html",
      "/sw.js",
      "/manifest.json",
    ];
    const failures = [];
    for (const p of routes) {
      const r = await fetchImpl(`${origin}${p}`, { signal: AbortSignal.timeout(8000) });
      if (r.status !== 200) failures.push(`${p}:${r.status}`);
    }
    return {
      passed: failures.length === 0,
      severity: "P0",
      detail: failures.length === 0 ? `All ${routes.length} routes returned HTTP 200` : `Failures: ${failures.join(", ")}`,
    };
  });

  const passed = checks.every((c) => c.passed);
  return {
    verifiedAt: new Date().toISOString(),
    baseUrl: origin,
    expectedSha: expectedSha || null,
    deployedCommit,
    deployedBranch,
    deployedAuthMode,
    passed,
    goNoGoDecision: passed ? "GO" : "NO-GO",
    p0Blockers,
    checks,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const url = args.find((a) => a.startsWith("--url="))?.split("=")[1] || "http://127.0.0.1:3123";
  const expectedSha = args.find((a) => a.startsWith("--expected-sha="))?.split("=")[1] || "";
  const allowUnreadyDb = args.includes("--allow-unready-db");
  const outName = args.find((a) => a.startsWith("--out="))?.split("=")[1] || "deployment-smoke-verification.json";
  const reportOnly = args.includes("--report-only");

  runNonDestructiveReleaseVerification({
    baseUrl: url,
    expectedSha,
    requireReadyDb: !allowUnreadyDb,
  }).then((report) => {
    fs.mkdirSync(REPORT_DIR, { recursive: true });
    fs.writeFileSync(path.join(REPORT_DIR, outName), JSON.stringify(report, null, 2));

    console.log(`[RELEASE VERIFY] Target: ${report.baseUrl} | Decision: ${report.goNoGoDecision}`);
    for (const c of report.checks) {
      console.log(`  ${c.passed ? "✓" : "✗"} [${c.severity}] ${c.name} (${c.durationMs}ms) — ${c.detail}`);
    }
    if (!report.passed && !reportOnly) {
      process.exit(1);
    }
  });
}
