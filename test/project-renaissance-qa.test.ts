/**
 * KAAMSETU — PROJECT RENAISSANCE INDEPENDENT QA REGRESSION SUITE
 *
 * Verifies:
 * 1. Serverless stateless sandbox OTP verification across simulated cold starts
 * 2. Vercel Preview vs Production environment isolation
 * 3. Sanitized /api/auth/health 8-point diagnostics contract
 * 4. /api/opportunities search, filtering, 18+ eligibility, duplicate blocking & demo isolation
 * 5. Cross-origin CSRF guard on state-changing mutations
 * 6. Abuse reporting for opportunity listings
 */

import { describe, test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import {
  sendOtp,
  verifyOtp,
  __resetMemoryOtpStore,
} from "../src/lib/auth/otp-service";
import { __setTestSession, __resetTestSession } from "../src/lib/auth/server";
import { __resetMemoryRateLimitStore } from "../src/lib/security/rate-limiter";
import { getDeploymentEnvironment, isSandboxOtpAllowed } from "../src/lib/env";
import { localDemoStore } from "../src/lib/demo/local-demo-store";
import { enforceSameOrigin } from "../src/lib/security/origin-guard";
import { GET as healthRoute } from "../src/app/api/auth/health/route";
import {
  GET as opportunitiesGet,
  POST as opportunitiesPost,
} from "../src/app/api/opportunities/route";
import { POST as abuseReportPost } from "../src/app/api/reports/abuse/route";

describe("PROJECT RENAISSANCE — INDEPENDENT QA & SERVERLESS SANDBOX SUITE", () => {
  beforeEach(() => {
    __resetMemoryOtpStore();
    __resetMemoryRateLimitStore();
    localDemoStore.reset();
  });

  test("1. Stateless serverless sandbox OTP survives complete cold-start memory wipe", async () => {
    const phone = "+919864112233";
    const ip = "198.51.100.42";

    const sendRes = await sendOtp({
      phone,
      intent: "registration",
      role: "worker",
      fullName: "Bikash Das",
      termsAccepted: true,
      privacyAccepted: true,
      clientIp: ip,
    });
    assert.equal(sendRes.success, true);
    assert.equal(sendRes.isSandbox, true);
    assert.ok(sendRes.challengeToken, "Sandbox sendOtp must issue HMAC-signed challenge token");

    // Simulate Vercel cold start landing on a brand-new serverless container (zero RAM state)
    __resetMemoryOtpStore();

    // Wrong OTP against signed challenge token must fail and rotate attempts
    const badRes = await verifyOtp({
      phone,
      otp: "000000",
      intent: "registration",
      deferAccountCreation: true,
      challengeToken: sendRes.challengeToken,
    });
    assert.equal(badRes.success, false);
    assert.equal(badRes.code, "OTP_INVALID");
    assert.ok(badRes.updatedChallengeToken, "Failed attempt must rotate signed challenge attempts");

    // Correct sandbox OTP succeeds using rotated token and clears challenge cookie
    const goodRes = await verifyOtp({
      phone,
      otp: sendRes.sandboxCode || "123456",
      intent: "registration",
      deferAccountCreation: true,
      challengeToken: badRes.updatedChallengeToken,
    });
    assert.equal(goodRes.success, true);
    assert.equal(goodRes.clearChallengeToken, true);
    assert.ok(goodRes.verificationProof);
  });

  test("2. Vercel preview sandbox maps to demo while live production stays strictly fail-closed", () => {
    const prevNode = process.env.NODE_ENV;
    const prevVercel = process.env.VERCEL_ENV;
    const prevDeploy = process.env.KAAMSETU_DEPLOYMENT_ENV;
    const prevMode = process.env.PHONE_OTP_MODE;

    try {
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";
      delete process.env.KAAMSETU_DEPLOYMENT_ENV;
      process.env.VERCEL_ENV = "preview";
      process.env.PHONE_OTP_MODE = "sandbox";
      assert.equal(getDeploymentEnvironment(), "demo");
      assert.equal(isSandboxOtpAllowed(), true);

      // Live Vercel production must stay strictly fail-closed even if PHONE_OTP_MODE=sandbox
      process.env.VERCEL_ENV = "production";
      assert.equal(getDeploymentEnvironment(), "production");
      assert.equal(isSandboxOtpAllowed(), false);
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevNode;
      if (prevVercel === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = prevVercel;
      if (prevDeploy === undefined) delete process.env.KAAMSETU_DEPLOYMENT_ENV;
      else process.env.KAAMSETU_DEPLOYMENT_ENV = prevDeploy;
      if (prevMode === undefined) delete process.env.PHONE_OTP_MODE;
      else process.env.PHONE_OTP_MODE = prevMode;
    }
  });

  test("3. /api/auth/health exposes all 8 sanitized diagnostic fields without secret leakage", async () => {
    const res = await healthRoute();
    const json = await res.json();
    const raw = JSON.stringify(json);

    assert.ok("deploymentPurpose" in json);
    assert.ok("otpProviderMode" in json);
    assert.ok("providerConfigured" in json);
    assert.ok("databaseAvailable" in json);
    assert.ok("challengeStorageAvailable" in json);
    assert.ok("rateLimiterAvailable" in json);
    assert.ok("sandboxEligible" in json);
    assert.ok("authReady" in json);

    // Must never leak secret values
    if (process.env.RATE_LIMIT_HMAC_SECRET) {
      assert.equal(raw.includes(process.env.RATE_LIMIT_HMAC_SECRET), false);
    }
    if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
      assert.equal(raw.includes(process.env.SUPABASE_SERVICE_ROLE_KEY), false);
    }
  });

  test("4. /api/opportunities supports search/filters, enforces 18+ eligibility, and blocks duplicate applications", async () => {
    // Public GET search & city filter
    const listRes = await opportunitiesGet(
      new NextRequest("http://localhost:3000/api/opportunities?city=Guwahati&category=electrical")
    );
    assert.equal(listRes.status, 200);
    const listJson = await listRes.json();
    assert.equal(listJson.success, true);
    assert.ok(listJson.data.length >= 1);
    assert.equal(listJson.meta.isDemoDataset, true);
    assert.equal(listJson.meta.platformCommissionPercent, 0);

    const oppId = listJson.data[0].id;

    // Unauthenticated application must fail closed (401)
    __setTestSession(null);
    const unauthRes = await opportunitiesPost(
      new NextRequest("http://localhost:3000/api/opportunities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          opportunityId: oppId,
          ageEligibleConfirmed: true,
          consentGiven: true,
        }),
      })
    );
    assert.equal(unauthRes.status, 401);

    // Authenticate worker session
    __setTestSession({
      id: "usr-ren-worker-1",
      phone: "+919864556677",
      fullName: "Dipankar Kalita",
      role: "worker",
      isDemo: true,
    });

    try {
      // Reject missing 18+ confirmation
      const underageRes = await opportunitiesPost(
        new NextRequest("http://localhost:3000/api/opportunities", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            opportunityId: oppId,
            ageEligibleConfirmed: false,
            consentGiven: true,
          }),
        })
      );
      assert.equal(underageRes.status, 400);

      // Valid application succeeds (201)
      const okRes = await opportunitiesPost(
        new NextRequest("http://localhost:3000/api/opportunities", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            opportunityId: oppId,
            note: "Available from Monday with insulated toolkit.",
            ageEligibleConfirmed: true,
            consentGiven: true,
          }),
        })
      );
      assert.equal(okRes.status, 201);

      // Duplicate application blocked (409)
      const dupRes = await opportunitiesPost(
        new NextRequest("http://localhost:3000/api/opportunities", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            opportunityId: oppId,
            ageEligibleConfirmed: true,
            consentGiven: true,
          }),
        })
      );
      assert.equal(dupRes.status, 409);

      // Abuse reporting for opportunity listing succeeds
      const reportRes = await abuseReportPost(
        new NextRequest("http://localhost:3000/api/reports/abuse", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            targetType: "opportunity",
            targetId: oppId,
            reason: "Unfair or misleading wage terms",
          }),
        })
      );
      assert.equal(reportRes.status, 200);
    } finally {
      __resetTestSession();
    }
  });

  test("5. CSRF same-origin guard blocks cross-origin mutations and allows same-origin requests", () => {
    const evilReq = new NextRequest("https://www.kaamsetu.cv/api/bookings", {
      method: "POST",
      headers: {
        host: "www.kaamsetu.cv",
        origin: "https://evil-attacker.example",
      },
    });
    const blocked = enforceSameOrigin(evilReq);
    assert.ok(blocked, "Cross-origin mutation must be blocked");
    assert.equal(blocked!.status, 403);

    const goodReq = new NextRequest("https://www.kaamsetu.cv/api/bookings", {
      method: "POST",
      headers: {
        host: "www.kaamsetu.cv",
        origin: "https://www.kaamsetu.cv",
      },
    });
    assert.equal(enforceSameOrigin(goodReq), null, "Same-origin mutation must be permitted");
  });
});
