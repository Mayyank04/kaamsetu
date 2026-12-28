#!/usr/bin/env node
/**
 * KAAMSETU — Repository Secret & Credential Leak Scanner (Phase 21)
 *
 * Scans all git-tracked files for leaked API keys, private keys, service-role JWTs,
 * live payment/SMS tokens, and forbidden tracked .env / keystore files.
 * Writes machine-readable JSON output to `reports/qa/secret-scan.json`.
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const REPORT_DIR = path.join(ROOT, "reports", "qa");

const FORBIDDEN_TRACKED_FILE_PATTERNS = [
  /(^|\/)\.env($|\.(local|production|development|staging)$)/i,
  /\.(pem|p12|pfx|jks|keystore)$/i,
  /(^|\/)id_(rsa|ed25519)$/i,
];

const SKIP_CONTENT_EXTS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".ico",
  ".woff",
  ".woff2",
  ".ttf",
  ".pdf",
  ".mp4",
  ".zip",
]);

const SKIP_EXACT_FILES = new Set([
  "package-lock.json",
  "scripts/check-secrets.mjs",
  "scripts/check-test-env-isolation.mjs",
]);

const SECRET_RULES = [
  {
    name: "Google/Gemini API Key",
    regex: /\bAIza[0-9A-Za-z_-]{35}\b/g,
  },
  {
    name: "AWS Access Key ID",
    regex: /\bAKIA[0-9A-Z]{16}\b/g,
  },
  {
    name: "Razorpay Live Key",
    regex: /\brzp_live_[A-Za-z0-9]{14,}\b/g,
    ignore: (match, line, relPath) =>
      relPath.startsWith("test/") &&
      /authorized|example|placeholder|synthetic|dummy|test|fixture/i.test(`${match} ${line}`),
  },
  {
    name: "Stripe Live Secret Key",
    regex: /\bsk_live_[A-Za-z0-9]{16,}\b/g,
  },
  {
    name: "GitHub Personal Access Token",
    regex: /\b(ghp_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{40,})\b/g,
  },
  {
    name: "PEM Private Key Block",
    regex: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/g,
  },
  {
    name: "Twilio Live Account SID",
    regex: /\bAC[0-9a-f]{32}\b/gi,
    ignore: (match, line) =>
      /00000000|placeholder|example|dummy|synthetic|test/i.test(line) ||
      /AC[xX*]{4,}/.test(match),
  },
  {
    name: "Supabase Service-Role JWT",
    regex: /\beyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\b/g,
    ignore: (match) => {
      try {
        const payloadB64 = match.split(".")[1];
        const json = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
        // Flag live service_role tokens unless clearly synthetic/example
        return json.role !== "service_role";
      } catch {
        return true;
      }
    },
  },
];

function main() {
  const trackedRaw = execFileSync("git", ["ls-files", "-z"], {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 20 * 1024 * 1024,
  });
  const trackedFiles = trackedRaw.split("\0").filter(Boolean);
  const findings = [];

  for (const rel of trackedFiles) {
    for (const pat of FORBIDDEN_TRACKED_FILE_PATTERNS) {
      if (pat.test(rel)) {
        findings.push({
          file: rel,
          line: 0,
          rule: "Forbidden Secret/Environment File Tracked in Git",
        });
      }
    }

    if (SKIP_EXACT_FILES.has(rel)) continue;
    const ext = path.extname(rel).toLowerCase();
    if (SKIP_CONTENT_EXTS.has(ext)) continue;

    const fullPath = path.join(ROOT, rel);
    if (!fs.existsSync(fullPath)) continue;
    const stat = fs.statSync(fullPath);
    if (!stat.isFile() || stat.size > 2 * 1024 * 1024) continue;

    const content = fs.readFileSync(fullPath, "utf8");
    const lines = content.split("\n");

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      for (const rule of SECRET_RULES) {
        rule.regex.lastIndex = 0;
        let match;
        while ((match = rule.regex.exec(line)) !== null) {
          if (rule.ignore && rule.ignore(match[0], line, rel)) continue;
          findings.push({
            file: rel,
            line: i + 1,
            rule: rule.name,
          });
        }
      }
    }
  }

  const report = {
    checkedAt: new Date().toISOString(),
    filesScanned: trackedFiles.length,
    findingsCount: findings.length,
    passed: findings.length === 0,
    findings,
  };

  fs.mkdirSync(REPORT_DIR, { recursive: true });
  fs.writeFileSync(
    path.join(REPORT_DIR, "secret-scan.json"),
    JSON.stringify(report, null, 2)
  );

  console.log(
    `[SECRET SCAN] Scanned ${trackedFiles.length} git-tracked files | Findings: ${findings.length}`
  );
  if (!report.passed) {
    for (const f of findings) {
      console.error(`  ✗ ${f.file}:${f.line} — ${f.rule}`);
    }
    process.exit(1);
  }
  console.log("✓ [SECRET SCAN] Zero exposed secrets, live keys, or tracked .env files detected.");
}

main();
