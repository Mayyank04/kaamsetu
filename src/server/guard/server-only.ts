/**
 * KAAMSETU — Server-Only Runtime Boundary Guard
 *
 * Enforces a hard runtime boundary around privileged server modules (database admin clients,
 * authentication/OTP internals, cryptographic signing, rate limiting, and repositories)
 * while remaining fully compatible with both Next.js Server/Route runtimes and Node/tsx test runners.
 *
 * Static compile-time enforcement is paired with `scripts/check-architecture-boundaries.mjs`
 * (`npm run check:boundaries`), which fails CI if any `"use client"` module directly or
 * transitively imports a server-only file.
 */

export function assertServerOnly(moduleName: string): void {
  if (typeof window !== "undefined") {
    throw new Error(
      `SECURITY BOUNDARY VIOLATION: Server-only module '${moduleName}' cannot be imported or executed in a browser/client bundle.`
    );
  }
}

assertServerOnly("src/server/guard/server-only");
