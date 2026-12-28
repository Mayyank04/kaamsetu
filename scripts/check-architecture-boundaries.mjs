#!/usr/bin/env node
/**
 * KAAMSETU 2.0 — Static Architecture Boundary & Circular Import Enforcer
 *
 * Verifies:
 * 1. Zero circular imports across all TypeScript/TSX modules under `src/`.
 * 2. Strict client/server boundary: NO `"use client"` file (directly or transitively)
 *    may import server-only modules (`src/server/**`, `src/lib/supabase/admin`,
 *    `src/lib/supabase/server`, `src/lib/auth/server`, `src/lib/auth/otp-service`,
 *    `src/lib/security/rate-limiter`).
 * 3. Strict layered dependency direction:
 *    - `src/server/domain/**` (pure rules) cannot import repositories, http, services, components, or app routes.
 *    - `src/server/database/repositories/**` cannot import services, http, components, or app routes.
 *    - `src/server/services/**` cannot import presentation (`src/components/**`, `src/app/**`).
 *    - `src/schemas/**` cannot import `src/server/**`, `src/components/**`, or `src/app/**`.
 *
 * Exits 0 on pass, 1 on any architectural violation.
 */

import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const SRC_DIR = path.join(ROOT, "src");

const SERVER_ONLY_PREFIXES = [
  "src/server/",
  "src/lib/supabase/admin.ts",
  "src/lib/supabase/server.ts",
  "src/lib/auth/server.ts",
  "src/lib/auth/otp-service.ts",
  "src/lib/security/rate-limiter.ts",
  "src/lib/security/auth-rate-limiter.ts",
  "src/lib/gemini/client.ts",
  "src/lib/gemini/onboarding-extractor.ts",
  "src/lib/voice/tts-provider.ts",
  "src/lib/billing/payment-service.ts",
];

function walkTsFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkTsFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith(".d.ts")) {
      results.push(full);
    }
  }
  return results;
}

function resolveImport(fromFile, specifier) {
  let base;
  if (specifier.startsWith("@/")) {
    base = path.join(SRC_DIR, specifier.slice(2));
  } else if (specifier.startsWith(".")) {
    base = path.resolve(path.dirname(fromFile), specifier);
  } else {
    return null;
  }

  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    path.join(base, "index.ts"),
    path.join(base, "index.tsx"),
  ];
  for (const cand of candidates) {
    if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
      return cand;
    }
  }
  return null;
}

function isServerOnlyPath(relPath) {
  return SERVER_ONLY_PREFIXES.some((prefix) =>
    prefix.endsWith("/") ? relPath.startsWith(prefix) : relPath === prefix
  );
}

/**
 * Extracts runtime (non-type-only) static import/export specifiers from source text.
 */
function extractImports(sourceText) {
  // Strip single-line and multi-line comments so commented imports do not trigger false positives
  const stripped = sourceText
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

  const runtimeSpecs = [];
  const allSpecs = [];
  const stmtRegex = /(?:^|\n)\s*(import|export)\s+(type\s+)?([\s\S]*?)\s+from\s+["']([^"']+)["']/g;
  let match;
  while ((match = stmtRegex.exec(stripped))) {
    const isTypeOnly = Boolean(match[2]);
    const spec = match[4];
    allSpecs.push(spec);
    if (!isTypeOnly) {
      runtimeSpecs.push(spec);
    }
  }

  // Side-effect imports: import "..."
  const sideEffectRegex = /(?:^|\n)\s*import\s+["']([^"']+)["']/g;
  while ((match = sideEffectRegex.exec(stripped))) {
    allSpecs.push(match[1]);
    runtimeSpecs.push(match[1]);
  }

  return { runtimeSpecs, allSpecs };
}

export function runArchitectureBoundaryCheck() {
  const files = walkTsFiles(SRC_DIR);
  const runtimeGraph = new Map();
  const fullGraph = new Map();
  const clientFiles = new Set();

  for (const file of files) {
    const rel = path.relative(ROOT, file).replace(/\\/g, "/");
    const txt = fs.readFileSync(file, "utf8");
    const trimmed = txt.trimStart();
    if (trimmed.startsWith('"use client"') || trimmed.startsWith("'use client'")) {
      clientFiles.add(rel);
    }
    const { runtimeSpecs, allSpecs } = extractImports(txt);

    const resolveList = (specs) =>
      specs
        .map((s) => resolveImport(file, s))
        .filter(Boolean)
        .map((abs) => path.relative(ROOT, abs).replace(/\\/g, "/"));

    runtimeGraph.set(rel, resolveList(runtimeSpecs));
    fullGraph.set(rel, resolveList(allSpecs));
  }

  const violations = [];

  // 1. Circular Import Detection (full static graph)
  const visited = new Set();
  const inStack = new Set();
  const cycleKeys = new Set();
  const cycles = [];

  function dfsCycle(node, trail) {
    visited.add(node);
    inStack.add(node);
    for (const next of fullGraph.get(node) || []) {
      if (!visited.has(next)) {
        dfsCycle(next, [...trail, next]);
      } else if (inStack.has(next)) {
        const idx = trail.indexOf(next);
        if (idx >= 0) {
          const cycle = trail.slice(idx).concat(next);
          const key = [...cycle].sort().join("|");
          if (!cycleKeys.has(key)) {
            cycleKeys.add(key);
            cycles.push(cycle);
          }
        }
      }
    }
    inStack.delete(node);
  }

  for (const rel of fullGraph.keys()) {
    if (!visited.has(rel)) dfsCycle(rel, [rel]);
  }
  for (const cycle of cycles) {
    violations.push({
      rule: "NO_CIRCULAR_IMPORTS",
      message: `Circular import detected: ${cycle.join(" -> ")}`,
    });
  }

  // 2. Client -> Server-Only Transitive Boundary Check (runtime imports)
  for (const clientFile of clientFiles) {
    const seen = new Set([clientFile]);
    const queue = [[clientFile]];
    while (queue.length > 0) {
      const chain = queue.shift();
      const curr = chain[chain.length - 1];
      for (const next of runtimeGraph.get(curr) || []) {
        if (isServerOnlyPath(next)) {
          violations.push({
            rule: "SERVER_ONLY_BOUNDARY",
            message: `Client module imports server-only module: ${[...chain, next].join(" -> ")}`,
          });
          continue;
        }
        if (!seen.has(next)) {
          seen.add(next);
          queue.push([...chain, next]);
        }
      }
    }
  }

  // 3. Layered Architecture Direction Checks
  for (const [from, deps] of runtimeGraph.entries()) {
    for (const to of deps) {
      if (from.startsWith("src/server/domain/")) {
        if (
          to.startsWith("src/server/database/") ||
          to.startsWith("src/server/services/") ||
          to.startsWith("src/server/http/") ||
          to.startsWith("src/components/") ||
          to.startsWith("src/app/")
        ) {
          violations.push({
            rule: "PURE_DOMAIN_LAYER",
            message: `Pure domain rule '${from}' must not import '${to}'`,
          });
        }
      }

      if (from.startsWith("src/server/database/repositories/")) {
        if (
          to.startsWith("src/server/services/") ||
          to.startsWith("src/server/http/") ||
          to.startsWith("src/components/") ||
          to.startsWith("src/app/")
        ) {
          violations.push({
            rule: "REPOSITORY_LAYER_DIRECTION",
            message: `Repository '${from}' must not import '${to}'`,
          });
        }
      }

      if (from.startsWith("src/server/services/")) {
        if (to.startsWith("src/components/") || to.startsWith("src/app/")) {
          violations.push({
            rule: "SERVICE_LAYER_DIRECTION",
            message: `Service '${from}' must not import presentation '${to}'`,
          });
        }
      }

      if (from.startsWith("src/schemas/")) {
        if (
          to.startsWith("src/server/") ||
          to.startsWith("src/components/") ||
          to.startsWith("src/app/")
        ) {
          violations.push({
            rule: "SCHEMA_LAYER_ISOLATION",
            message: `Shared schema '${from}' must not import '${to}'`,
          });
        }
      }
    }
  }

  return {
    filesScanned: files.length,
    clientModulesCount: clientFiles.size,
    cyclesCount: cycles.length,
    violations,
    passed: violations.length === 0,
  };
}

// CLI entry point
if (import.meta.url === `file://${process.argv[1]}`) {
  const result = runArchitectureBoundaryCheck();
  console.log(
    `[ARCHITECTURE BOUNDARY CHECK] Scanned ${result.filesScanned} files (${result.clientModulesCount} client modules) | Cycles: ${result.cyclesCount} | Violations: ${result.violations.length}`
  );
  if (!result.passed) {
    for (const v of result.violations) {
      console.error(`  ✗ [${v.rule}] ${v.message}`);
    }
    process.exit(1);
  }
  console.log("  ✓ All dependency boundaries, server-only barriers, and acyclic graph checks passed.");
}
