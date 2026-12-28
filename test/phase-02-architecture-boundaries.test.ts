/**
 * KAAMSETU 2.0 — Phase 02 Architecture Modernization & Consolidation Regression Suite
 *
 * Verifies:
 * 1. Static architecture dependency boundaries (0 circular imports, 0 client->server leaks, strict layering)
 * 2. Validated environment parsing (empty string resilience in production, canonical domain helpers)
 * 3. Centralized HTTP validation & bounded JSON body parsing (mitigating oversized payload DoS)
 * 4. Canonical 10-domain modular monolith boundaries
 * 5. Pure booking domain rules (zero-commission invariant & lifecycle state machine)
 * 6. Thin API route handlers preserve existing contracts (/api/categories, /api/workers, /api/geo/validate, /api/health)
 * 7. Historical root reports archived cleanly without destroying evidence
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";

import { runArchitectureBoundaryCheck } from "../scripts/check-architecture-boundaries.mjs";
import { parseEnvironmentConfig, emptyToUndefined } from "../src/lib/env";
import { SITE_CONFIG, getCanonicalAppUrl } from "../src/lib/config/site";
import { parseJsonBody, parseQueryParams } from "../src/server/http/api-handler";
import { PLATFORM_DOMAINS } from "../src/server/domains";
import {
  assertZeroCommission,
  normalizeBookingStatus,
  validateBookingTransition,
} from "../src/server/domain/booking-rules";
import { marketplaceCategoryQuerySchema } from "../src/schemas/marketplace.schema";
import { geoValidationRequestSchema } from "../src/schemas/administration.schema";
import { ValidationError } from "../src/lib/errors/app-error";

const ROOT = process.cwd();

describe("Phase 02 — 1. Static Dependency Boundaries & Acyclic Import Graph", () => {
  it("enforces zero circular imports, zero client->server leaks, and clean layer directions", () => {
    const result = runArchitectureBoundaryCheck();
    assert.ok(result.filesScanned > 400, `Expected >400 source files, got ${result.filesScanned}`);
    assert.strictEqual(result.cyclesCount, 0, `Circular imports found: ${JSON.stringify(result.violations)}`);
    assert.strictEqual(
      result.violations.length,
      0,
      `Boundary violations found:\n${result.violations.map((v: { rule: string; message: string }) => `[${v.rule}] ${v.message}`).join("\n")}`
    );
    assert.strictEqual(result.passed, true);
  });
});

describe("Phase 02 — 2. Validated Environment & Canonical Site Configuration", () => {
  it("normalizes empty optional env strings without crashing production startup", () => {
    assert.strictEqual(emptyToUndefined(""), undefined);
    assert.strictEqual(emptyToUndefined("   "), undefined);
    assert.strictEqual(emptyToUndefined("https://www.kaamsetu.cv"), "https://www.kaamsetu.cv");

    const parsed = parseEnvironmentConfig({
      NODE_ENV: "production",
      KAAMSETU_DEPLOYMENT_ENV: "demo",
      NEXT_PUBLIC_SUPABASE_URL: "",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "",
      SUPABASE_SERVICE_ROLE_KEY: "",
      GEMINI_API_KEY: "",
      GEMINI_MODEL: "",
      NEXT_PUBLIC_APP_URL: "",
    });

    assert.strictEqual(parsed.NEXT_PUBLIC_SUPABASE_URL, undefined);
    assert.strictEqual(parsed.GEMINI_MODEL, SITE_CONFIG.defaultGeminiModel);
    assert.strictEqual(parsed.KAAMSETU_DEPLOYMENT_ENV, "demo");
  });

  it("resolves canonical domain with fallback to https://www.kaamsetu.cv", () => {
    const prevApp = process.env.NEXT_PUBLIC_APP_URL;
    const prevVercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
    try {
      delete process.env.NEXT_PUBLIC_APP_URL;
      delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
      assert.strictEqual(getCanonicalAppUrl(), "https://www.kaamsetu.cv");

      process.env.NEXT_PUBLIC_APP_URL = "https://www.kaamsetu.cv/";
      assert.strictEqual(getCanonicalAppUrl(), "https://www.kaamsetu.cv");
    } finally {
      if (prevApp === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
      else process.env.NEXT_PUBLIC_APP_URL = prevApp;
      if (prevVercel === undefined) delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
      else process.env.VERCEL_PROJECT_PRODUCTION_URL = prevVercel;
    }
  });
});

describe("Phase 02 — 3. Centralized HTTP Validation & Bounded Payload Parsing", () => {
  it("rejects oversized JSON payloads before schema parsing", async () => {
    const hugeBody = JSON.stringify({ city: "a".repeat(2048), state: "Assam" });
    const req = new Request("http://localhost:3000/api/geo/validate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: hugeBody,
    });

    await assert.rejects(
      () => parseJsonBody(req, geoValidationRequestSchema, { maxBytes: 512 }),
      (err: unknown) => err instanceof ValidationError && err.statusCode === 400
    );
  });

  it("parses valid query parameters cleanly via shared Zod schema", () => {
    const req = new NextRequest("http://localhost:3000/api/categories?slug=electrical");
    const parsed = parseQueryParams(req, marketplaceCategoryQuerySchema);
    assert.strictEqual(parsed.slug, "electrical");
  });
});

describe("Phase 02 — 4. Canonical 10-Domain Modular Monolith & Pure Booking Rules", () => {
  it("exports all 10 required platform domain boundaries", () => {
    const expectedDomains = [
      "authentication",
      "workers",
      "marketplace",
      "bookings",
      "contractors",
      "institutions",
      "vendors",
      "translation",
      "payments",
      "administration",
    ];
    for (const domain of expectedDomains) {
      assert.ok(domain in PLATFORM_DOMAINS, `Missing required domain boundary: ${domain}`);
    }
  });

  it("enforces permanent 0.00 commission invariant and valid booking transitions", () => {
    assert.doesNotThrow(() => assertZeroCommission(0));
    assert.doesNotThrow(() => assertZeroCommission(undefined));
    assert.throws(() => assertZeroCommission(50), ValidationError);

    assert.strictEqual(normalizeBookingStatus("pending"), "requested");
    assert.strictEqual(normalizeBookingStatus("accepted"), "confirmed");

    assert.strictEqual(validateBookingTransition("requested", "confirmed").allowed, true);
    assert.strictEqual(validateBookingTransition("requested", "completed").allowed, false);
    assert.strictEqual(validateBookingTransition("completed", "cancelled").allowed, false);
    assert.strictEqual(validateBookingTransition("cancelled", "confirmed").allowed, false);
  });
});

describe("Phase 02 — 5. Thin API Routes Contract Compatibility", () => {
  it("GET /api/categories returns all 12 categories with Cache-Control", async () => {
    const { GET } = await import("../src/app/api/categories/route");
    const res = await GET(new NextRequest("http://localhost:3000/api/categories"), {});
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.success, true);
    assert.strictEqual(Array.isArray(body.data), true);
    assert.strictEqual(body.data.length, 12);
    assert.ok(res.headers.get("Cache-Control")?.includes("s-maxage=3600"));
  });

  it("POST /api/geo/validate enforces Guwahati/Shillong controlled rollout rules", async () => {
    const { POST } = await import("../src/app/api/geo/validate/route");
    const req = new NextRequest("http://localhost:3000/api/geo/validate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ city: "Guwahati", state: "Assam", pincode: "781001" }),
    });
    const res = await POST(req, {});
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.success, true);
    assert.strictEqual(body.data.allowed, true);
  });

  it("GET /api/health returns canonical domain and zero-commission governance without raw Supabase ref", async () => {
    const { GET } = await import("../src/app/api/health/route");
    const res = await GET();
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.data.governance.platformCommissionAmount, "0.00");
    assert.strictEqual(body.data.services.supabase.url, undefined);
  });
});

describe("Phase 02 — 6. Repository Consolidation & Archival Hygiene", () => {
  it("keeps only the 7 living canonical markdown files at repository root and preserves archive", () => {
    const rootMds = fs
      .readdirSync(ROOT)
      .filter((f) => f.endsWith(".md"))
      .sort();
    assert.deepStrictEqual(rootMds, [
      "AGENTS.md",
      "ARCHITECTURE.md",
      "CONTRIBUTING.md",
      "DESIGN.md",
      "GEMINI.md",
      "KAAMSETU_DESIGN_GOVERNANCE.md",
      "README.md",
    ]);

    const archivedReports = fs
      .readdirSync(path.join(ROOT, "docs/archive/root-reports"))
      .filter((f) => f.endsWith(".md") && f !== "README.md");
    assert.strictEqual(archivedReports.length, 60);
    assert.ok(fs.existsSync(path.join(ROOT, "docs/archive/stitch-prototypes/README.md")));
  });

  it("preserves all existing public route entry points without breaking URLs", () => {
    const requiredPages = [
      "src/app/page.tsx",
      "src/app/about/page.tsx",
      "src/app/how-it-works/page.tsx",
      "src/app/find-professionals/page.tsx",
      "src/app/explore/page.tsx",
      "src/app/explore-professions/page.tsx",
      "src/app/translate/page.tsx",
      "src/app/onboarding/page.tsx",
      "src/app/onboarding/voice/page.tsx",
      "src/app/signup/page.tsx",
      "src/app/auth/register/page.tsx",
      "src/app/login/page.tsx",
      "src/app/auth/login/page.tsx",
      "src/app/profile/[slug]/page.tsx",
      "src/app/worker/[slug]/page.tsx",
      "src/app/verify/[registryId]/page.tsx",
      "src/app/bookings/page.tsx",
      "src/app/customer/bookings/page.tsx",
      "src/app/dashboard/page.tsx",
      "src/app/contractor/dashboard/page.tsx",
      "src/app/institution/dashboard/page.tsx",
      "src/app/vendor/dashboard/page.tsx",
      "src/app/privacy/page.tsx",
      "src/app/terms/page.tsx",
      "src/app/offline/page.tsx",
    ];
    for (const p of requiredPages) {
      assert.ok(fs.existsSync(path.join(ROOT, p)), `Public or app route missing: ${p}`);
    }
  });
});
