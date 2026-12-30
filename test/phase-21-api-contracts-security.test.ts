/**
 * KAAMSETU 2.0 — PHASE 21: BEHAVIORAL API CONTRACT, AUTH, RBAC,
 * FINANCIAL INVARIANT & TEST-ISOLATION REGRESSION SUITE
 *
 * Pure behavioral runtime assertions executing real route handlers and
 * server domain/security utilities — zero source-string inspections.
 */

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { GET as getHealthApi } from "../src/app/api/health/route";
import { GET as getCategoriesApi } from "../src/app/api/categories/route";
import { POST as postGeoValidateApi } from "../src/app/api/geo/validate/route";
import { GET as getAuthMeApi } from "../src/app/api/auth/me/route";
import { POST as postBookingsApi } from "../src/app/api/bookings/route";
import { GET as getAdminOverviewApi } from "../src/app/api/admin/overview/route";
import { GET as getAdminUsersApi } from "../src/app/api/admin/users/route";
import { GET as getAdminAuditApi } from "../src/app/api/admin/audit/route";
import { GET as getPrivacyConsentsApi } from "../src/app/api/privacy/consents/route";
import { POST as postContractorOrderApi } from "../src/app/api/contractor/billing/order/route";
import { POST as postVendorEnquiryApi } from "../src/app/api/vendor/enquiries/route";
import { __setTestSession, __resetTestSession } from "../src/lib/auth/server";
import { validateApiCsrfAndOrigin } from "../src/lib/security/csrf";
import { sanitizeRedirectUrl } from "../src/lib/security/redirect";
import {
  calculateMinorUnitGstBreakdown,
  formatInrFromPaise,
  ZERO_WORKER_COMMISSION_PAISE,
} from "../src/lib/billing/currency-math";
import { evaluateTestEnvIsolation } from "../scripts/check-test-env-isolation.mjs";
import { GeographicAuthorizationService } from "../src/lib/geo/geographic-authorization-service";
import {
  isInstitutionallyVerifiedSkill,
  isPeerVerifiedSkill,
  isSelfDeclaredSkill,
  resolveHonestTrustTier,
} from "../src/lib/worker/trust-tier";

describe("Phase 21 — Behavioral API Contracts, Auth/RBAC, Financial Invariants & Env Isolation", () => {
  describe("1. Public API Response Contracts & Cache Headers", () => {
    test("1.1 GET /api/health returns canonical zero-commission governance contract with zero secrets", async () => {
      const res = await getHealthApi();
      assert.strictEqual(res.status, 200);
      const body = await res.json();
      assert.strictEqual(body.success, true);
      assert.strictEqual(body.data.governance.platformCommissionAmount, "0.00");
      assert.strictEqual(body.data.governance.classification, "CLASS_B_CONTROLLED_ROLLOUT");
      const serialized = JSON.stringify(body);
      assert.ok(!serialized.includes("service_role"), "Health output must never expose service_role details");
    });

    test("1.2 GET /api/categories returns 12 valid profession categories with public Cache-Control", async () => {
      const res = await getCategoriesApi(new NextRequest("http://localhost:3000/api/categories"));
      assert.strictEqual(res.status, 200);
      assert.ok((res.headers.get("cache-control") || "").includes("public"));
      const body = await res.json();
      assert.strictEqual(body.success, true);
      assert.ok(Array.isArray(body.data) && body.data.length === 12);
      for (const cat of body.data) {
        assert.ok(typeof cat.slug === "string" && cat.slug.length > 0);
        assert.ok(typeof cat.title === "string" && cat.title.length > 0);
      }
    });

    test("1.3 POST /api/geo/validate enforces Guwahati & Shillong pilot dispatch rules and rejects malformed input", async () => {
      const guwahatiRes = await postGeoValidateApi(
        new NextRequest("http://localhost:3000/api/geo/validate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ city: "Guwahati", state: "Assam", pincode: "781001" }),
        })
      );
      assert.strictEqual(guwahatiRes.status, 200);
      const guwahatiJson = await guwahatiRes.json();
      assert.strictEqual(guwahatiJson.success, true);
      assert.strictEqual(guwahatiJson.data.allowed, true);
      assert.strictEqual(guwahatiJson.data.isDispatchEligible, true);

      const delhiRes = await postGeoValidateApi(
        new NextRequest("http://localhost:3000/api/geo/validate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ city: "New Delhi", state: "Delhi", pincode: "110001" }),
        })
      );
      assert.strictEqual(delhiRes.status, 200);
      const delhiJson = await delhiRes.json();
      assert.strictEqual(delhiJson.data.allowed, false);
      assert.strictEqual(delhiJson.data.isDispatchEligible, false);

      const badRes = await postGeoValidateApi(
        new NextRequest("http://localhost:3000/api/geo/validate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{not-valid-json",
        })
      );
      assert.strictEqual(badRes.status, 400);
    });

    test("1.4 GET /api/auth/me emits private no-store + Vary:Cookie even when unauthenticated", async () => {
      __resetTestSession();
      const res = await getAuthMeApi();
      const cc = res.headers.get("cache-control") || "";
      assert.ok(cc.includes("private") && cc.includes("no-store"));
      assert.ok((res.headers.get("vary") || "").toLowerCase().includes("cookie"));
      const json = await res.json();
      assert.strictEqual(json.user ?? null, null);
    });
  });

  describe("2. Authentication, RBAC & Cross-Role Fail-Closed Contracts", () => {
    test("2.1 Protected endpoints reject unauthenticated callers with HTTP 401", async () => {
      __resetTestSession();
      const reqGet = (url: string) => new NextRequest(url, { method: "GET" });
      const reqPost = (url: string, body: unknown) =>
        new NextRequest(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });

      const checks = [
        { name: "GET /api/admin/overview", res: await getAdminOverviewApi() },
        { name: "GET /api/admin/users", res: await getAdminUsersApi(reqGet("http://localhost:3000/api/admin/users")) },
        { name: "GET /api/admin/audit", res: await getAdminAuditApi(reqGet("http://localhost:3000/api/admin/audit")) },
        { name: "GET /api/privacy/consents", res: await getPrivacyConsentsApi() },
        { name: "POST /api/bookings", res: await postBookingsApi(reqPost("http://localhost:3000/api/bookings", {})) },
        { name: "POST /api/contractor/billing/order", res: await postContractorOrderApi(reqPost("http://localhost:3000/api/contractor/billing/order", {})) },
        { name: "POST /api/vendor/enquiries", res: await postVendorEnquiryApi(reqPost("http://localhost:3000/api/vendor/enquiries", {})) },
      ];

      for (const c of checks) {
        assert.strictEqual(c.res.status, 401, `${c.name} must fail closed with 401 unauthenticated`);
      }
    });

    test("2.2 Non-admin worker session is blocked with HTTP 403 on admin & contractor billing endpoints", async () => {
      __setTestSession({
        id: "21212121-2121-2121-2121-212121210001",
        phone: "+919864219999",
        fullName: "Worker Session",
        role: "worker",
        isDemo: false,
      });

      try {
        const adminOverview = await getAdminOverviewApi();
        assert.strictEqual(adminOverview.status, 403);

        const adminUsers = await getAdminUsersApi(new NextRequest("http://localhost:3000/api/admin/users"));
        assert.strictEqual(adminUsers.status, 403);

        const adminAudit = await getAdminAuditApi(new NextRequest("http://localhost:3000/api/admin/audit"));
        assert.strictEqual(adminAudit.status, 403);

        const billingOrder = await postContractorOrderApi(
          new NextRequest("http://localhost:3000/api/contractor/billing/order", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ planTier: "pro", billingCycle: "monthly" }),
          })
        );
        assert.strictEqual(billingOrder.status, 403);
      } finally {
        __resetTestSession();
      }
    });

    test("2.3 CSRF defense rejects cross-site origins & open-redirect sanitizer blocks protocol/encoded bypasses", () => {
      const evilPost = new NextRequest("https://www.kaamsetu.cv/api/bookings", {
        method: "POST",
        headers: {
          host: "www.kaamsetu.cv",
          origin: "https://evil-phish.example",
          "sec-fetch-site": "cross-site",
        },
      });
      const csrfFail = validateApiCsrfAndOrigin(evilPost);
      assert.strictEqual(csrfFail.allowed, false);

      const legitPost = new NextRequest("https://www.kaamsetu.cv/api/bookings", {
        method: "POST",
        headers: {
          host: "www.kaamsetu.cv",
          origin: "https://www.kaamsetu.cv",
          "sec-fetch-site": "same-origin",
        },
      });
      assert.strictEqual(validateApiCsrfAndOrigin(legitPost).allowed, true);

      // Open redirect bypass tests
      for (const payload of [
        "https://evil.com/phish",
        "//evil.com/phish",
        "/\\evil.com",
        "/%2f%2fevil.com",
        "/%5cevil.com",
        "/dashboard\r\nSet-Cookie: evil=1",
      ]) {
        assert.strictEqual(sanitizeRedirectUrl(payload, "/dashboard"), "/dashboard");
      }
      assert.strictEqual(sanitizeRedirectUrl("/find-professionals?city=Guwahati", "/dashboard"), "/find-professionals?city=Guwahati");
    });
  });

  describe("3. Financial Invariants & Exact Integer-Paise GST Arithmetic", () => {
    test("3.1 Bookings API rejects non-zero commission (400) and out-of-pilot dispatch (403)", async () => {
      __setTestSession({
        id: "21212121-2121-2121-2121-212121210002",
        phone: "+919864219998",
        fullName: "Customer Session",
        role: "customer",
        isDemo: false,
      });

      try {
        const commRes = await postBookingsApi(
          new NextRequest("http://localhost:3000/api/bookings", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              worker_profile_id: "w-p21",
              service_title: "Solar Inverter Setup",
              location_address: "GS Road, Guwahati",
              location_city: "Guwahati",
              location_pincode: "781001",
              scheduled_start: new Date(Date.now() + 86400000).toISOString(),
              platform_commission_amount: 1,
            }),
          })
        );
        assert.strictEqual(commRes.status, 400);

        const geoRes = await postBookingsApi(
          new NextRequest("http://localhost:3000/api/bookings", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              worker_profile_id: "w-p21",
              service_title: "Solar Inverter Setup",
              location_address: "MG Road, Bengaluru",
              location_city: "Bengaluru",
              location_state: "Karnataka",
              location_pincode: "560001",
              scheduled_start: new Date(Date.now() + 86400000).toISOString(),
              platform_commission_amount: 0,
            }),
          })
        );
        assert.strictEqual(geoRes.status, 403);
      } finally {
        __resetTestSession();
      }
    });

    test("3.2 Minor-unit paise GST arithmetic has zero floating-point drift for intra-state and inter-state", () => {
      assert.strictEqual(ZERO_WORKER_COMMISSION_PAISE, 0);

      // Intra-state Assam (code 18 -> CGST 9% + SGST 9%, IGST 0)
      const assam = calculateMinorUnitGstBreakdown({ baseAmountPaise: 99900, contractorStateCode: "18" });
      assert.strictEqual(assam.isInterstate, false);
      assert.strictEqual(assam.gstAmountPaise, 17982);
      assert.strictEqual(assam.cgstPaise + assam.sgstPaise, assam.gstAmountPaise);
      assert.strictEqual(assam.igstPaise, 0);
      assert.strictEqual(assam.totalAmountPaise, 117882);
      assert.strictEqual(formatInrFromPaise(assam.totalAmountPaise), "₹1,178.82");

      // Inter-state Meghalaya (code 17 -> IGST 18%, CGST/SGST 0)
      const meghalaya = calculateMinorUnitGstBreakdown({ baseAmountPaise: 199900, contractorStateCode: "17" });
      assert.strictEqual(meghalaya.isInterstate, true);
      assert.strictEqual(meghalaya.cgstPaise, 0);
      assert.strictEqual(meghalaya.sgstPaise, 0);
      assert.strictEqual(meghalaya.igstPaise, meghalaya.gstAmountPaise);
      assert.strictEqual(meghalaya.baseAmountPaise + meghalaya.gstAmountPaise, meghalaya.totalAmountPaise);
    });
  });

  describe("4. Test Environment Production-Data Isolation Guard", () => {
    test("4.1 Isolation guard rejects production deployment flags, live Supabase hosts, and live payment/AI keys", () => {
      const safe = evaluateTestEnvIsolation({
        NODE_ENV: "test",
        KAAMSETU_DEPLOYMENT_ENV: "local",
        PHONE_OTP_MODE: "sandbox",
        NEXT_PUBLIC_SUPABASE_URL: "https://placeholder.supabase.co",
        DATABASE_URL: "postgres://postgres@127.0.0.1:55439/postgres",
      });
      assert.strictEqual(safe.passed, true);

      const prodSupabase = evaluateTestEnvIsolation({
        NODE_ENV: "test",
        NEXT_PUBLIC_SUPABASE_URL: "https://realprodref12345.supabase.co",
      });
      assert.strictEqual(prodSupabase.passed, false);

      const liveRazorpay = evaluateTestEnvIsolation({
        NODE_ENV: "test",
        RAZORPAY_KEY_ID: "rzp_live_syntheticFixture99",
      });
      assert.strictEqual(liveRazorpay.passed, false);

      const prodDeployFlag = evaluateTestEnvIsolation({
        KAAMSETU_DEPLOYMENT_ENV: "production",
      });
      assert.strictEqual(prodDeployFlag.passed, false);
    });
  });

  describe("5. Controlled Rollout Geography & Honest Trust-Tier Resolution", () => {
    test("5.1 GeographicAuthorizationService enforces Guwahati/Shillong dispatch, nationwide discovery, and heavy EPC freeze", () => {
      const states = GeographicAuthorizationService.getAllStates();
      assert.strictEqual(states.length, 36);

      const assam = GeographicAuthorizationService.getState("AS");
      assert.strictEqual(assam?.name, "Assam");
      assert.ok(GeographicAuthorizationService.getDistrictsForState("Assam").length > 0);
      assert.ok(GeographicAuthorizationService.getCitiesForDistrict("Assam", "Kamrup Metropolitan").length > 0);
      assert.deepStrictEqual(GeographicAuthorizationService.getDistrictsForState("NonExistentState"), []);
      assert.deepStrictEqual(GeographicAuthorizationService.getCitiesForDistrict("NonExistentState", "Any"), []);

      assert.strictEqual(GeographicAuthorizationService.normalizeCity("gauhati"), "Guwahati");
      assert.strictEqual(GeographicAuthorizationService.lookupCityAlias("gauhati")?.city, "Guwahati");
      assert.strictEqual(GeographicAuthorizationService.lookupCityAlias("nonexistent_alias_xyz"), undefined);

      // Pincode lookups: Guwahati pilot, national recognized, and invalid format
      const ghyPin = GeographicAuthorizationService.lookupPincode("781001");
      assert.strictEqual(ghyPin.found, true);
      assert.strictEqual(ghyPin.state, "Assam");

      const delhiPin = GeographicAuthorizationService.lookupPincode("110001");
      assert.strictEqual(delhiPin.found, true);
      assert.strictEqual(delhiPin.capabilities.dispatch_access, false);
      assert.strictEqual(delhiPin.capabilities.booking_access, false);

      const invalidPin = GeographicAuthorizationService.lookupPincode("000123");
      assert.strictEqual(invalidPin.found, false);

      // Location search across hubs and districts
      const searchRes = GeographicAuthorizationService.searchLocations("Guwahati", 5);
      assert.ok(searchRes.some((r) => r.city === "Guwahati" && r.isAuthorizedDispatch === true));
      assert.deepStrictEqual(GeographicAuthorizationService.searchLocations("a", 5), []);

      // Validate location across invalid PIN, heavy EPC governance block, Guwahati, Shillong, and non-dispatch city
      const badPinVal = GeographicAuthorizationService.validateLocation({
        city: "Guwahati",
        state: "Assam",
        pincode: "123",
      });
      assert.strictEqual(badPinVal.status, "OUT_OF_BOUNDS");
      assert.strictEqual(badPinVal.allowed, false);

      const epcBlock = GeographicAuthorizationService.validateLocation({
        city: "Guwahati",
        state: "Assam",
        pincode: "781001",
        dispatchCategory: "heavy_epc_infrastructure",
      });
      assert.strictEqual(epcBlock.status, "BLOCKED");
      assert.strictEqual(epcBlock.isDispatchEligible, false);

      const shillongOk = GeographicAuthorizationService.validateLocation({
        city: "Shillong",
        state: "Meghalaya",
        pincode: "793001",
      });
      assert.strictEqual(shillongOk.isDispatchEligible, true);

      const mumbaiDiscoveryOnly = GeographicAuthorizationService.validateLocation({
        city: "Mumbai",
        state: "Maharashtra",
        pincode: "400001",
      });
      assert.strictEqual(mumbaiDiscoveryOnly.allowedForRegistration, true);
      assert.strictEqual(mumbaiDiscoveryOnly.isDispatchEligible, false);
    });

    test("5.2 resolveHonestTrustTier separates institutional proof, peer endorsement, carrier SMS, sandbox, and self-declared profiles", () => {
      assert.strictEqual(isInstitutionallyVerifiedSkill("digilocker_verified"), true);
      assert.strictEqual(isPeerVerifiedSkill("peer_endorsed"), true);
      assert.strictEqual(isSelfDeclaredSkill("self_declared"), true);

      const sovereign = resolveHonestTrustTier({
        totalScore: 860,
        aadhaarVerified: true,
        digiLockerLinked: false,
      });
      assert.strictEqual(sovereign.tier, "Sovereign Master");
      assert.strictEqual(sovereign.isInstitutionallyVerified, true);

      const institutional = resolveHonestTrustTier({
        totalScore: 700,
        aadhaarVerified: false,
        digiLockerLinked: true,
      });
      assert.strictEqual(institutional.tier, "Institution Verified");
      assert.strictEqual(institutional.isInstitutionallyVerified, true);

      const peer = resolveHonestTrustTier({
        totalScore: 650,
        aadhaarVerified: false,
        digiLockerLinked: false,
        peerConfirmedSkillsCount: 2,
        phoneVerificationStatus: "sandbox_verified",
      });
      assert.strictEqual(peer.tier, "Peer-Endorsed Artisan");
      assert.strictEqual(peer.isInstitutionallyVerified, false);
      assert.strictEqual(peer.isSandboxOnly, true);

      const smsOnly = resolveHonestTrustTier({
        totalScore: 600,
        aadhaarVerified: false,
        digiLockerLinked: false,
        phoneVerificationStatus: "sms_verified",
      });
      assert.strictEqual(smsOnly.tier, "Phone-Verified Profile");
      assert.strictEqual(smsOnly.isSandboxOnly, false);

      const sandboxOnly = resolveHonestTrustTier({
        totalScore: 500,
        aadhaarVerified: false,
        digiLockerLinked: false,
        phoneVerificationStatus: "sandbox_verified",
      });
      assert.strictEqual(sandboxOnly.tier, "Sandbox Test Profile");
      assert.strictEqual(sandboxOnly.isSandboxOnly, true);

      const selfDeclared = resolveHonestTrustTier({
        totalScore: 450,
        aadhaarVerified: false,
        digiLockerLinked: false,
        phoneVerificationStatus: "unverified",
      });
      assert.strictEqual(selfDeclared.tier, "Self-Declared Profile");
      assert.strictEqual(selfDeclared.isInstitutionallyVerified, false);
    });
  });
});
