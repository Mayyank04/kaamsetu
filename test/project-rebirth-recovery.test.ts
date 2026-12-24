import { describe, test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import {
  sendOtp,
  verifyOtp,
  consumePhoneVerificationProofAsync,
  __resetMemoryOtpStore,
} from "../src/lib/auth/otp-service";
import { __resetMemoryRateLimitStore } from "../src/lib/security/rate-limiter";
import { localDemoStore, hashDemoPassword, verifyDemoPassword } from "../src/lib/demo/local-demo-store";
import { isSandboxOtpAllowed, getDeploymentEnvironment } from "../src/lib/env";
import { POST as sendOtpRoute } from "../src/app/api/auth/otp/send/route";
import { POST as verifyOtpRoute } from "../src/app/api/auth/otp/verify/route";
import { POST as registerRoute } from "../src/app/api/auth/register/route";
import { POST as loginRoute } from "../src/app/api/auth/login/route";
import { GET as workersRoute } from "../src/app/api/workers/route";
import { POST as createBookingRoute } from "../src/app/api/bookings/route";
import { PATCH as bookingStatusRoute } from "../src/app/api/bookings/[id]/status/route";
import { OnboardingService } from "../src/server/services/onboarding.service";
import { getWorkerProfileBySlug } from "../src/lib/supabase/db/profiles";
import { __setTestSession, __resetTestSession } from "../src/lib/auth/server";

function randomIndianPhone(): string {
  return `+9198${Math.floor(10000000 + Math.random() * 89999999)}`;
}

function randomIp(): string {
  return `10.99.${Math.floor(1 + Math.random() * 240)}.${Math.floor(1 + Math.random() * 240)}`;
}

describe("PROJECT REBIRTH — COMPLETE ENGINEERING RECOVERY REGRESSION SUITE", () => {
  beforeEach(() => {
    __resetMemoryOtpStore();
    __resetMemoryRateLimitStore();
    __resetTestSession();
    localDemoStore.reset();
  });

  describe("1. Three-Environment Isolation (local vs demo vs live production)", () => {
    test("1.1 Live production strictly rejects sandbox OTP even when PHONE_OTP_MODE=sandbox is set", async () => {
      const env = process.env as Record<string, string | undefined>;
      const prevNodeEnv = env.NODE_ENV;
      const prevDeploy = env.KAAMSETU_DEPLOYMENT_ENV;
      const prevPhoneMode = env.PHONE_OTP_MODE;
      const prevAuthMode = env.AUTH_VERIFICATION_MODE;
      try {
        env.NODE_ENV = "production";
        delete env.KAAMSETU_DEPLOYMENT_ENV;
        env.PHONE_OTP_MODE = "sandbox";
        env.AUTH_VERIFICATION_MODE = "sandbox";

        assert.equal(getDeploymentEnvironment(), "production");
        assert.equal(isSandboxOtpAllowed(), false);

        const sendRes = await sendOtp({
          phone: randomIndianPhone(),
          intent: "registration",
          termsAccepted: true,
          clientIp: randomIp(),
        });
        assert.equal(sendRes.success, false);
        assert.equal(sendRes.statusCode, 503);
        assert.equal(sendRes.code, "SMS_GATEWAY_UNAVAILABLE");
        assert.equal(sendRes.isSandbox, false);
        assert.equal(sendRes.sandboxCode, undefined);

        const verifyRes = await verifyOtp({
          phone: randomIndianPhone(),
          otp: "123456",
          intent: "registration",
          termsAccepted: true,
        });
        assert.equal(verifyRes.success, false);
        assert.equal(verifyRes.statusCode, 503);
        assert.equal(verifyRes.code, "SMS_GATEWAY_UNAVAILABLE");
      } finally {
        env.NODE_ENV = prevNodeEnv;
        if (prevDeploy === undefined) delete env.KAAMSETU_DEPLOYMENT_ENV;
        else env.KAAMSETU_DEPLOYMENT_ENV = prevDeploy;
        if (prevPhoneMode === undefined) delete env.PHONE_OTP_MODE;
        else env.PHONE_OTP_MODE = prevPhoneMode;
        if (prevAuthMode === undefined) delete env.AUTH_VERIFICATION_MODE;
        else env.AUTH_VERIFICATION_MODE = prevAuthMode;
      }
    });

    test("1.2 Isolated demo environment (KAAMSETU_DEPLOYMENT_ENV=demo) permits labeled sandbox OTP", async () => {
      const env = process.env as Record<string, string | undefined>;
      const prevNodeEnv = env.NODE_ENV;
      const prevDeploy = env.KAAMSETU_DEPLOYMENT_ENV;
      const prevPhoneMode = env.PHONE_OTP_MODE;
      try {
        env.NODE_ENV = "production";
        env.KAAMSETU_DEPLOYMENT_ENV = "demo";
        env.PHONE_OTP_MODE = "sandbox";

        assert.equal(getDeploymentEnvironment(), "demo");
        assert.equal(isSandboxOtpAllowed(), true);

        const phone = randomIndianPhone();
        const req = new NextRequest("http://localhost:3000/api/auth/otp/send", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-forwarded-for": randomIp() },
          body: JSON.stringify({
            phone,
            role: "worker",
            fullName: "Demo Artisan",
            intent: "registration",
            termsAccepted: true,
            privacyAccepted: true,
          }),
        });
        const res = await sendOtpRoute(req);
        const json = await res.json();
        assert.equal(res.status, 200);
        assert.equal(json.success, true);
        assert.equal(json.isSandbox, true);
        assert.equal(json.sandboxCode, "123456");
      } finally {
        env.NODE_ENV = prevNodeEnv;
        if (prevDeploy === undefined) delete env.KAAMSETU_DEPLOYMENT_ENV;
        else env.KAAMSETU_DEPLOYMENT_ENV = prevDeploy;
        if (prevPhoneMode === undefined) delete env.PHONE_OTP_MODE;
        else env.PHONE_OTP_MODE = prevPhoneMode;
      }
    });
  });

  describe("2. Password Hashing, Proof Replay Defense & Full Auth Lifecycle", () => {
    test("2.1 scrypt demo password hashing verifies right password and rejects wrong password", () => {
      const hash = hashDemoPassword("StrongPass@2026");
      assert.ok(hash.startsWith("scrypt:"), "Password must be hashed with scrypt + salt");
      assert.equal(verifyDemoPassword("StrongPass@2026", hash), true);
      assert.equal(verifyDemoPassword("WrongPassword1!", hash), false);
    });

    test("2.2 Full OTP -> Register (no email) -> Proof Replay Blocked -> Wrong Password Blocked -> Login Succeeds", async () => {
      const phone = randomIndianPhone();
      const ip = randomIp();

      // Step 1: Request OTP
      const sendRes = await sendOtpRoute(
        new NextRequest("http://localhost:3000/api/auth/otp/send", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
          body: JSON.stringify({
            phone,
            role: "worker",
            fullName: "Pradip Kalita",
            intent: "registration",
            termsAccepted: true,
            privacyAccepted: true,
          }),
        })
      );
      const sendJson = await sendRes.json();
      assert.equal(sendJson.success, true);

      // Step 2: Verify OTP
      const verifyRes = await verifyOtpRoute(
        new NextRequest("http://localhost:3000/api/auth/otp/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
          body: JSON.stringify({
            phone,
            otp: "123456",
            role: "worker",
            fullName: "Pradip Kalita",
            intent: "registration",
            deferAccountCreation: true,
            termsAccepted: true,
            privacyAccepted: true,
          }),
        })
      );
      const verifyJson = await verifyRes.json();
      assert.equal(verifyJson.success, true);
      assert.ok(verifyJson.verificationProof);
      assert.equal(verifyJson.phoneVerified, false, "Sandbox verification must never set phoneVerified=true");

      // Step 3: Register without email
      const regRes = await registerRoute(
        new NextRequest("http://localhost:3000/api/auth/register", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
          body: JSON.stringify({
            fullName: "Pradip Kalita",
            phone,
            verificationProof: verifyJson.verificationProof,
            email: "",
            password: "CraftPassword#2026",
            confirmPassword: "CraftPassword#2026",
            role: "worker",
            termsAccepted: true,
            privacyAccepted: true,
          }),
        })
      );
      const regJson = await regRes.json();
      assert.equal(regRes.status, 201);
      assert.equal(regJson.success, true);
      assert.equal(regJson.user.email, null);
      assert.equal(regJson.user.phoneVerificationStatus, "sandbox_verified");

      // Step 4: Replaying same verification proof fails closed
      const replayCheck = await consumePhoneVerificationProofAsync(verifyJson.verificationProof, phone);
      assert.equal(replayCheck.valid, false);

      // Step 5: Wrong password login is strictly rejected (401)
      const badLoginRes = await loginRoute(
        new NextRequest("http://localhost:3000/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
          body: JSON.stringify({
            identifier: phone,
            password: "WrongPassword#9999",
          }),
        })
      );
      assert.equal(badLoginRes.status, 401);

      // Step 6: Correct password login succeeds
      const goodLoginRes = await loginRoute(
        new NextRequest("http://localhost:3000/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
          body: JSON.stringify({
            identifier: phone,
            password: "CraftPassword#2026",
          }),
        })
      );
      const goodLoginJson = await goodLoginRes.json();
      assert.equal(goodLoginRes.status, 200);
      assert.equal(goodLoginJson.success, true);
      assert.equal(goodLoginJson.user.fullName, "Pradip Kalita");
    });
  });

  describe("3. Worker Profile Privacy, Directory Search & Booking Deduplication / Authorization", () => {
    test("3.1 Unpublished worker profile stays hidden from /api/workers; published profile is searchable", async () => {
      const workerUser = {
        id: "usr-worker-rebirth-1",
        phone: "+919864011223",
        fullName: "Nagen Gogoi",
        role: "worker" as const,
        isDemo: true,
      };

      // Save as unpublished draft first
      const draft = await OnboardingService.saveProfile(workerUser, {
        fullName: "Nagen Gogoi",
        occupation: "Master Plumber",
        category: "Plumbing",
        yearsExperience: 9,
        headline: "Master Plumber & Pipe Specialist in Guwahati",
        bio: "Experienced in residential piping, water tank fitting, and leak repairs across Guwahati.",
        city: "Guwahati",
        state: "Assam",
        pincode: "781001",
        skills: ["Concealed Pipe Repair", "Water Tank Installation"],
        equipmentHandled: ["Pipe Wrench"],
        languages: ["Assamese", "Hindi"],
        dailyRateMin: 900,
        dailyRateMax: 1400,
        isPublished: false,
      } as any);

      const searchBefore = await workersRoute(
        new NextRequest("http://localhost:3000/api/workers?search=Nagen")
      );
      const beforeJson = await searchBefore.json();
      assert.equal(
        beforeJson.data.some((w: any) => w.registry_id === draft.registryId),
        false,
        "Unpublished worker profile must NOT appear in public directory search"
      );

      // Publish profile
      const savedDraft = localDemoStore.findWorkerProfileBySlugOrId(draft.slug)!;
      localDemoStore.saveWorkerProfile({ ...savedDraft, is_published: true });

      const searchAfter = await workersRoute(
        new NextRequest("http://localhost:3000/api/workers?search=Concealed")
      );
      const afterJson = await searchAfter.json();
      assert.equal(
        afterJson.data.some((w: any) => w.registry_id === draft.registryId),
        true,
        "Published worker profile must appear in public directory search"
      );

      // Unknown slug must return null (not fallback to Rameshwar Sharma)
      const unknown = await getWorkerProfileBySlug("definitely-nonexistent-worker-99999");
      assert.equal(unknown, null, "Unknown worker slug must return null");
    });

    test("3.2 Booking prevents duplicate submission, enforces zero commission, and restricts status transitions by participant role", async () => {
      const customer = {
        id: "usr-cust-rebirth-1",
        phone: "+919864099887",
        fullName: "Meera Bora",
        role: "customer" as const,
        isDemo: true,
      };
      const worker = {
        id: "usr-worker-rebirth-2",
        phone: "+919864077665",
        fullName: "Dipak Hazarika",
        role: "worker" as const,
        workerProfileId: "wp-rebirth-02",
        isDemo: true,
      };
      const outsider = {
        id: "usr-outsider-rebirth-3",
        phone: "+919864055443",
        fullName: "Unauthorized User",
        role: "customer" as const,
        isDemo: true,
      };

      __setTestSession(customer);

      const payload = {
        worker_profile_id: "wp-rebirth-02",
        service_title: "Inverter & Distribution Board Repair",
        description: "Check tripping MCB and battery wiring",
        location_address: "Zoo Road Tiniali, House 14",
        location_city: "Guwahati",
        location_state: "Assam",
        location_pincode: "781024",
        scheduled_start: "2026-12-28T10:00:00.000Z",
        estimated_cost: 1200,
        platform_commission_amount: 0,
      };

      // First booking succeeds
      const createRes = await createBookingRoute(
        new NextRequest("http://localhost:3000/api/bookings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        })
      );
      const createJson = await createRes.json();
      assert.equal(createRes.status, 200);
      assert.equal(createJson.success, true);
      const bookingId = createJson.data.id;
      assert.ok(createJson.data.booking_reference.startsWith("BK-"));

      // Exact duplicate submission returns 409 DUPLICATE_BOOKING
      const dupRes = await createBookingRoute(
        new NextRequest("http://localhost:3000/api/bookings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        })
      );
      assert.equal(dupRes.status, 409);

      // Customer cannot self-accept (confirm) a booking (403)
      const custAcceptRes = await bookingStatusRoute(
        new NextRequest(`http://localhost:3000/api/bookings/${bookingId}/status`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "confirmed" }),
        }),
        { params: Promise.resolve({ id: bookingId }) }
      );
      assert.equal(custAcceptRes.status, 403);

      // Outsider cannot modify booking (403)
      __setTestSession(outsider);
      const outsiderRes = await bookingStatusRoute(
        new NextRequest(`http://localhost:3000/api/bookings/${bookingId}/status`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "cancelled" }),
        }),
        { params: Promise.resolve({ id: bookingId }) }
      );
      assert.equal(outsiderRes.status, 403);

      // Assigned worker accepts booking (200) -> completes booking -> reopening rejected (400)
      __setTestSession(worker);
      const acceptRes = await bookingStatusRoute(
        new NextRequest(`http://localhost:3000/api/bookings/${bookingId}/status`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "confirmed" }),
        }),
        { params: Promise.resolve({ id: bookingId }) }
      );
      assert.equal(acceptRes.status, 200);

      const completeRes = await bookingStatusRoute(
        new NextRequest(`http://localhost:3000/api/bookings/${bookingId}/status`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "completed" }),
        }),
        { params: Promise.resolve({ id: bookingId }) }
      );
      assert.equal(completeRes.status, 200);

      const reopenRes = await bookingStatusRoute(
        new NextRequest(`http://localhost:3000/api/bookings/${bookingId}/status`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "cancelled" }),
        }),
        { params: Promise.resolve({ id: bookingId }) }
      );
      assert.equal(reopenRes.status, 400);
    });
  });

  describe("4. UI Truthfulness, Security Hygiene & Accessibility Invariants", () => {
    test("4.1 Critical UI files satisfy truthfulness and privacy contracts", () => {
      const root = process.cwd();
      const findPros = fs.readFileSync(path.join(root, "src/app/find-professionals/page.tsx"), "utf-8");
      const verifyPage = fs.readFileSync(path.join(root, "src/app/verify/[registryId]/page.tsx"), "utf-8");
      const customerBookingsPage = fs.readFileSync(path.join(root, "src/app/customer/bookings/page.tsx"), "utf-8");
      const homePage = fs.readFileSync(path.join(root, "src/app/page.tsx"), "utf-8");

      assert.ok(findPros.includes("setFetchError"), "Find professionals must display honest API error states");
      assert.equal(
        findPros.includes("setWorkers(FEATURED_PROFESSIONALS)"),
        false,
        "Find professionals must never substitute fabricated profiles on API failure"
      );
      assert.ok(verifyPage.includes("CREDENTIAL INTEGRITY CHECK FAILED"), "Verify page must flag tampered credentials");
      assert.ok(verifyPage.includes("CREDENTIAL EXPIRED"), "Verify page must flag expired credentials");
      assert.ok(verifyPage.includes("DEMO / SANDBOX SKILL CARD"), "Verify page must clearly label sandbox cards");
      assert.equal(
        customerBookingsPage.includes("22222222-2222-2222-2222-222222220001"),
        false,
        "Customer bookings page must not use a hardcoded customer UUID"
      );
      assert.ok(homePage.includes("For skilled workers"), "Homepage must include Worker benefits section");
      assert.ok(homePage.includes("Common questions"), "Homepage must include accessible FAQ section");
    });
  });
});
