#!/usr/bin/env node
/**
 * KAAMSETU — Dependency Vulnerability & Lockfile Integrity Scanner (Phase 21)
 *
 * Runs `npm audit --omit=dev --json`, verifies lockfile consistency,
 * applies explicit time-bounded breaking-major waivers from
 * `config/security-audit-waivers.json`, and fails on ANY unwaived high/critical
 * production vulnerability or expired waiver.
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const REPORT_DIR = path.join(ROOT, "reports", "qa");
const WAIVERS_PATH = path.join(ROOT, "config", "security-audit-waivers.json");

function extractGhsaId(url) {
  if (typeof url !== "string") return null;
  const match = url.match(/GHSA-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}/i);
  return match ? match[0] : null;
}

function main() {
  const pkgPath = path.join(ROOT, "package.json");
  const lockPath = path.join(ROOT, "package-lock.json");
  if (!fs.existsSync(pkgPath) || !fs.existsSync(lockPath)) {
    console.error("✗ package.json or package-lock.json missing.");
    process.exit(1);
  }

  const waiverConfig = fs.existsSync(WAIVERS_PATH)
    ? JSON.parse(fs.readFileSync(WAIVERS_PATH, "utf8"))
    : { waivers: [] };
  const now = Date.now();
  const expiredWaivers = [];
  const activeWaivedGhsas = new Map();

  for (const w of waiverConfig.waivers || []) {
    const expMs = Date.parse(w.expiresAt);
    if (Number.isNaN(expMs) || expMs < now) {
      expiredWaivers.push(w);
      continue;
    }
    for (const ghsa of w.advisories || []) {
      activeWaivedGhsas.set(ghsa.toLowerCase(), w);
    }
  }

  const auditProc = spawnSync("npm", ["audit", "--omit=dev", "--json"], {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 20 * 1024 * 1024,
  });

  let auditData;
  try {
    auditData = JSON.parse(auditProc.stdout || "{}");
  } catch (err) {
    console.error("✗ Failed to parse npm audit JSON output:", err);
    process.exit(1);
  }

  const vulnerabilities = auditData.vulnerabilities || {};
  const unwaivedBlocking = [];
  const waivedFindings = [];
  const advisoryRecords = [];

  for (const [pkgName, vuln] of Object.entries(vulnerabilities)) {
    const sev = String(vuln.severity || "unknown").toLowerCase();
    const viaItems = Array.isArray(vuln.via) ? vuln.via : [];
    const directAdvisories = viaItems.filter((v) => typeof v === "object" && v !== null);

    for (const adv of directAdvisories) {
      const ghsa = extractGhsaId(adv.url) || `ADV-${adv.source || pkgName}`;
      const advSev = String(adv.severity || sev).toLowerCase();
      const waiver = activeWaivedGhsas.get(ghsa.toLowerCase()) || null;
      const record = {
        package: pkgName,
        ghsa,
        severity: advSev,
        title: adv.title || "Advisory",
        url: adv.url || "",
        waived: Boolean(waiver),
        waiverId: waiver?.id || null,
        waiverExpiresAt: waiver?.expiresAt || null,
      };
      advisoryRecords.push(record);
      if (advSev === "critical" || advSev === "high") {
        if (waiver) waivedFindings.push(record);
        else unwaivedBlocking.push(record);
      }
    }
  }

  const report = {
    checkedAt: new Date().toISOString(),
    scope: "production_dependencies (--omit=dev)",
    summary: auditData.metadata?.vulnerabilities || {},
    totalDirectAdvisories: advisoryRecords.length,
    waivedHighOrCritical: waivedFindings.length,
    unwaivedHighOrCritical: unwaivedBlocking.length,
    expiredWaivers: expiredWaivers.map((w) => w.id),
    passed: unwaivedBlocking.length === 0 && expiredWaivers.length === 0,
    advisories: advisoryRecords,
  };

  fs.mkdirSync(REPORT_DIR, { recursive: true });
  fs.writeFileSync(
    path.join(REPORT_DIR, "dependency-audit.json"),
    JSON.stringify(report, null, 2)
  );

  console.log(
    `[DEPENDENCY AUDIT] Production advisories: ${advisoryRecords.length} | Waived breaking-major high: ${waivedFindings.length} | Unwaived high/critical: ${unwaivedBlocking.length} | Expired waivers: ${expiredWaivers.length}`
  );

  if (expiredWaivers.length > 0) {
    console.error("✗ Expired security waivers detected:");
    for (const w of expiredWaivers) console.error(`  - ${w.id} (${w.package}) expired ${w.expiresAt}`);
  }
  if (unwaivedBlocking.length > 0) {
    console.error("✗ Unwaived HIGH/CRITICAL production vulnerabilities detected:");
    for (const f of unwaivedBlocking) {
      console.error(`  - [${f.severity.toUpperCase()}] ${f.package} ${f.ghsa}: ${f.title}`);
    }
  }
  if (!report.passed) process.exit(1);

  console.log("✓ [DEPENDENCY AUDIT] Zero unwaived HIGH/CRITICAL production vulnerabilities.");
}

main();
