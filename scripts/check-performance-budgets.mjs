#!/usr/bin/env node
/**
 * KAAMSETU — Per-Route Performance Budget Enforcer (Phase 20)
 *
 * Inspects real compiled Next.js 15 App Router artifacts in `.next/`
 * (app-build-manifest.json + build-manifest.json) and computes exact raw
 * and gzipped JS sizes per route against documented budgets.
 */

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const ROOT = process.cwd();
const NEXT_DIR = path.join(ROOT, ".next");

// Budgets in gzipped KiB (First Load JS = shared framework/layout chunks + route chunks)
const SHARED_BUDGET_KB = 125;

const ROUTE_BUDGETS_KB = {
  "/page": 230, // Homepage
  "/privacy/page": 135,
  "/terms/page": 135,
  "/about/page": 135,
  "/how-it-works/page": 165,
  "/login/page": 145,
  "/signup/page": 150,
  "/offline/page": 135,
  "/verify/page": 145,
  "/translate/page": 155,
  "/find-professionals/page": 215,
  "/explore/page": 245,
  "/profile/[slug]/page": 215,
  "/vendor/[slug]/page": 155,
  "/account/security/page": 145,
  "/account/privacy/page": 145,
  "/admin/dashboard/page": 155,
  "/contractor/billing/page": 150,
  "/contractor/dashboard/page": 170,
  "/institution/dashboard/page": 165,
  "/vendor/dashboard/page": 225,
  "/dashboard/page": 245,
  "/onboarding/page": 275,
};

function gzipSizeBytes(filePath) {
  const buf = fs.readFileSync(filePath);
  return zlib.gzipSync(buf, { level: 9 }).length;
}

function main() {
  const appManifestPath = path.join(NEXT_DIR, "app-build-manifest.json");
  const buildManifestPath = path.join(NEXT_DIR, "build-manifest.json");

  if (!fs.existsSync(appManifestPath) || !fs.existsSync(buildManifestPath)) {
    console.error("✗ Build manifests not found in .next/. Run `npm run build` first.");
    process.exit(1);
  }

  const appManifest = JSON.parse(fs.readFileSync(appManifestPath, "utf8"));
  const buildManifest = JSON.parse(fs.readFileSync(buildManifestPath, "utf8"));

  const chunkGzipCache = new Map();
  const getChunkGzip = (relChunk) => {
    if (!relChunk.endsWith(".js")) return 0;
    if (chunkGzipCache.has(relChunk)) return chunkGzipCache.get(relChunk);
    const full = path.join(NEXT_DIR, relChunk);
    const sz = fs.existsSync(full) ? gzipSizeBytes(full) : 0;
    chunkGzipCache.set(relChunk, sz);
    return sz;
  };

  const rootMainFiles = new Set(buildManifest.rootMainFiles || []);
  let sharedBytes = 0;
  for (const f of rootMainFiles) sharedBytes += getChunkGzip(f);
  const sharedKb = Number((sharedBytes / 1024).toFixed(1));

  const failures = [];
  if (sharedKb > SHARED_BUDGET_KB) {
    failures.push(`Shared rootMainFiles ${sharedKb} kB exceeds budget ${SHARED_BUDGET_KB} kB`);
  }

  const pages = appManifest.pages || {};
  const rows = [];

  for (const [routeKey, budgetKb] of Object.entries(ROUTE_BUDGETS_KB)) {
    const files = pages[routeKey];
    if (!Array.isArray(files)) {
      failures.push(`Expected route ${routeKey} not found in .next/app-build-manifest.json`);
      continue;
    }
    const uniqueJs = new Set([...rootMainFiles, ...files.filter((f) => f.endsWith(".js"))]);
    let totalBytes = 0;
    for (const f of uniqueJs) totalBytes += getChunkGzip(f);
    const totalKb = Number((totalBytes / 1024).toFixed(1));
    const status = totalKb <= budgetKb ? "PASS" : "FAIL";
    rows.push({ route: routeKey.replace(/\/page$/, "") || "/", totalKb, budgetKb, status });
    if (status === "FAIL") {
      failures.push(`Route ${routeKey} First Load JS ${totalKb} kB exceeds budget ${budgetKb} kB`);
    }
  }

  console.log(`[PERFORMANCE BUDGET CHECK] Shared Root JS (gzip): ${sharedKb} kB / ${SHARED_BUDGET_KB} kB`);
  for (const r of rows) {
    console.log(
      `  ${r.status === "PASS" ? "✓" : "✗"} ${r.route.padEnd(26)} ${String(r.totalKb).padStart(6)} kB  (budget <= ${r.budgetKb} kB)`
    );
  }

  if (failures.length > 0) {
    console.error("\nBudget violations:");
    for (const f of failures) console.error("  ✗", f);
    process.exit(1);
  }

  console.log(`\n✓ ALL ${rows.length} ROUTE PERFORMANCE BUDGETS PASSED.`);
}

main();
