/**
 * KAAMSETU 2.0 — PHASE 23: CONTROLLED DEPLOYMENT, RELEASE-SHA VERIFICATION &
 * STAGING LOAD-TEST SAFETY REGRESSION SUITE
 */

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  evaluateCommitMatch,
  runNonDestructiveReleaseVerification,
} from "../scripts/verify-deployment-release.mjs";
import { assertAuthorizedStagingTarget } from "../scripts/staging-load-test.mjs";

describe("Phase 23 — Controlled Deployment & Release Candidate Gate Controls", () => {
  test("1. Commit SHA comparator enforces exact release-candidate parity and catches deployment drift", () => {
    const match = evaluateCommitMatch(
      "4e806dd46f77462b03986f192dc9fddbcfdddb95",
      "4e806dd46f77462b03986f192dc9fddbcfdddb95"
    );
    assert.strictEqual(match.matched, true);
    assert.strictEqual(match.deployedShort, "4e806dd");

    const drift = evaluateCommitMatch("8618540d4fc1250ca80d61553f95e345e08fcc19", "4e806dd46f77462b03986f192dc9fddbcfdddb95");
    assert.strictEqual(drift.matched, false);
    assert.strictEqual(drift.deployedShort, "8618540");
    assert.strictEqual(drift.expectedShort, "4e806dd");
  });

  test("2. Staging load-test target guard blocks production domains while permitting local/staging URLs", () => {
    assert.throws(
      () => assertAuthorizedStagingTarget("https://www.kaamsetu.cv"),
      /FORBIDDEN_LOAD_TEST_TARGET/
    );
    assert.throws(
      () => assertAuthorizedStagingTarget("https://kaamsetu.cv"),
      /FORBIDDEN_LOAD_TEST_TARGET/
    );
    assert.strictEqual(
      assertAuthorizedStagingTarget("http://127.0.0.1:3123"),
      "http://127.0.0.1:3123"
    );
    assert.strictEqual(
      assertAuthorizedStagingTarget("https://staging-preview.vercel.app"),
      "https://staging-preview.vercel.app"
    );
  });

  test("3. Non-destructive release verifier returns NO-GO when commit SHA mismatches or /api/ready returns 503 in prod mode", async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith("/api/health")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              commit: "8618540d4fc1250ca80d61553f95e345e08fcc19",
              commitShort: "8618540",
              governance: {
                platformCommissionAmount: "0.00",
                classification: "CLASS_B_CONTROLLED_ROLLOUT",
              },
              hosting: { gitBranch: "main" },
              services: { auth: { verificationMode: "sandbox" } },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.endsWith("/api/ready")) {
        return new Response(
          JSON.stringify({
            status: "NOT_READY",
            ready: false,
            checks: { database: { detail: "DNS ENOTFOUND" } },
          }),
          { status: 503, headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store" } }
        );
      }
      if (url.endsWith("/api/geo/validate")) {
        return new Response(JSON.stringify({ success: true, data: { isDispatchEligible: true } }), { status: 200 });
      }
      if (url.endsWith("/api/categories")) {
        return new Response(JSON.stringify({ success: true, data: Array.from({ length: 12 }, (_, i) => ({ slug: `c${i}` })) }), { status: 200 });
      }
      if (url.endsWith("/dashboard")) {
        return new Response(null, { status: 307, headers: { Location: "/login?redirect=/dashboard" } });
      }
      if (url.endsWith("/api/admin/overview")) {
        return new Response(JSON.stringify({ success: false }), { status: 401 });
      }
      if (url.endsWith("/api/auth/me")) {
        return new Response(JSON.stringify({ user: null }), {
          status: 200,
          headers: { "Cache-Control": "private, no-store, max-age=0, must-revalidate" },
        });
      }
      return new Response("ok", { status: 200 });
    };

    const result = await runNonDestructiveReleaseVerification({
      baseUrl: "http://127.0.0.1:3123",
      expectedSha: "4e806dd46f77462b03986f192dc9fddbcfdddb95",
      requireReadyDb: true,
      fetchImpl: mockFetch,
    });

    assert.strictEqual(result.passed, false);
    assert.strictEqual(result.goNoGoDecision, "NO-GO");
    assert.ok(result.p0Blockers.some((b) => b.includes("does not match expected RC")));
    assert.ok(result.p0Blockers.some((b) => b.includes("Readiness Probe")));
  });
});
