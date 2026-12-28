#!/usr/bin/env node
/**
 * KAAMSETU 2.0 — Separated Build-Time vs Runtime Environment Validator CLI (Phase 22)
 * Usage:
 *   npx tsx scripts/validate-runtime-env.mjs --mode=build
 *   npx tsx scripts/validate-runtime-env.mjs --mode=runtime --profile=production
 *
 * NEVER prints secret values; outputs redacted validation summary to stdout & reports/qa/env-validation.json.
 */

import fs from "node:fs";
import path from "node:path";
import { validateBuildEnvironment, validateRuntimeEnvironment } from "../src/lib/env";

const REPORT_DIR = path.join(process.cwd(), "reports", "qa");
const args = process.argv.slice(2);
const modeArg = args.find((a) => a.startsWith("--mode="))?.split("=")[1] || "build";
const profileArg = args.find((a) => a.startsWith("--profile="))?.split("=")[1];

function main() {
  fs.mkdirSync(REPORT_DIR, { recursive: true });

  if (modeArg === "build") {
    const res = validateBuildEnvironment(process.env);
    fs.writeFileSync(
      path.join(REPORT_DIR, "env-build-validation.json"),
      JSON.stringify({ checkedAt: new Date().toISOString(), mode: "build", ...res }, null, 2)
    );
    console.log(
      `[ENV:BUILD] Valid: ${res.valid} | Release: ${res.publicConfig.appRelease} | Errors: ${res.errors.length} | Warnings: ${res.warnings.length}`
    );
    for (const e of res.errors) console.error("  ✗", e);
    for (const w of res.warnings) console.warn("  ⚠", w);
    process.exit(res.valid ? 0 : 1);
  }

  const profile =
    profileArg === "local" || profileArg === "demo" || profileArg === "production"
      ? profileArg
      : undefined;
  const res = validateRuntimeEnvironment(profile, process.env);
  fs.writeFileSync(
    path.join(REPORT_DIR, "env-runtime-validation.json"),
    JSON.stringify({ checkedAt: new Date().toISOString(), mode: "runtime", ...res }, null, 2)
  );
  console.log(
    `[ENV:RUNTIME:${res.profile.toUpperCase()}] Valid: ${res.valid} | Errors: ${res.errors.length} | Warnings: ${res.warnings.length} | Providers: ${JSON.stringify(res.providers)}`
  );
  for (const e of res.errors) console.error("  ✗", e);
  for (const w of res.warnings) console.warn("  ⚠", w);
  process.exit(res.valid ? 0 : 1);
}

main();
