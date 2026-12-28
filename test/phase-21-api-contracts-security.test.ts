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
});
