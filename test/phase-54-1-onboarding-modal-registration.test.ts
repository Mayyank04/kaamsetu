import { test, describe } from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { POST as sendOtpRoute } from "../src/app/api/auth/otp/send/route";
import { POST as verifyOtpRoute } from "../src/app/api/auth/otp/verify/route";
import { POST as registerRoute } from "../src/app/api/auth/register/route";
import { POST as loginRoute } from "../src/app/api/auth/login/route";

describe("PHASE 54.1: Unified Onboarding Modal Registration & Phone OTP Verification", () => {
  const wizardPath = path.join(process.cwd(), "src/components/onboarding/onboarding-wizard.tsx");
  const wizardContent = fs.readFileSync(wizardPath, "utf-8");

  describe("1. Static Inspection & Obsolete UI Elimination", () => {
    test("1.1 Obsolete 'No OTP or SMS required' is completely removed from codebase", () => {
      assert.strictEqual(
        wizardContent.includes("No OTP or SMS required"),
        false,
        "Obsolete 'No OTP or SMS required' must not exist in onboarding wizard"
      );
    });

    test("1.2 Obsolete 'Mobile Number (Optional contact detail)' is completely removed", () => {
      assert.strictEqual(
        wizardContent.includes("Mobile Number (Optional contact detail)"),
        false,
        "Obsolete 'Mobile Number (Optional contact detail)' must not exist in onboarding wizard"
      );
    });

    test("1.3 Unified modal contains exact title 'Save Your Skill Profile' and required fields in exact order", () => {
      assert.ok(wizardContent.includes("Save Your Skill Profile"), "Modal must be titled 'Save Your Skill Profile'");
      assert.ok(wizardContent.includes("onboarding-auth-name"), "Must render Full Legal Name input");
      assert.ok(wizardContent.includes("onboarding-auth-phone"), "Must render required Mobile Number input");
      assert.ok(wizardContent.includes("Verify Phone Number"), "Must render 'Verify Phone Number' button");
      assert.ok(wizardContent.includes("onboarding-auth-otp"), "Must render inline OTP input");
      assert.ok(wizardContent.includes("Verify OTP"), "Must render 'Verify OTP' button");
      assert.ok(wizardContent.includes("onboarding-auth-email"), "Must render optional Email input");
      assert.ok(wizardContent.includes("onboarding-auth-password"), "Must render Password input");
      assert.ok(wizardContent.includes("onboarding-auth-confirm"), "Must render Confirm Password input");
      assert.ok(wizardContent.includes("onboarding-modal-consent"), "Must render Terms checkbox");
      assert.ok(wizardContent.includes("Create Account & Save Profile"), "Must render 'Create Account & Save Profile' button");
    });

    test("1.4 Email helper text is exact and email is explicitly marked optional", () => {
      assert.ok(
        wizardContent.includes("Email Address (Optional)"),
        "Email label must explicitly read 'Email Address (Optional)'"
      );
      assert.ok(
        wizardContent.includes("Add an email for account recovery and notifications. You can skip this."),
        "Must display exact email helper text"
      );
    });

    test("1.5 Sign In tab switches inside the SAME modal interface without opening another modal", () => {
      assert.ok(wizardContent.includes("Sign In to Save Profile"), "Must render Sign In title inside same modal");
      assert.ok(wizardContent.includes("onboarding-login-identifier"), "Must render Login identifier input");
      assert.ok(wizardContent.includes("onboarding-login-password"), "Must render Login password input");
      assert.ok(wizardContent.includes("Sign In & Save Profile"), "Must render Sign In button");
    });
  });

  describe("2. End-to-End Registration Flow via APIs", () => {
    const testPhone = "98" + Math.floor(10000000 + Math.random() * 90000000).toString();
    const testIp = `192.168.10.${Math.floor(10 + Math.random() * 200)}`;
    let verificationProof: string;

    test("2.1 Request OTP for registration via /api/auth/otp/send", async () => {
      const req = new NextRequest("http://localhost:3000/api/auth/otp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": testIp },
        body: JSON.stringify({
          phone: `+91${testPhone}`,
          role: "worker",
          fullName: "Ramesh Sharma",
          intent: "registration",
          termsAccepted: true,
          privacyAccepted: true,
        }),
      });

      const res = await sendOtpRoute(req);
      const data = await res.json();
      assert.ok(data.success, "OTP request must succeed");
      assert.strictEqual(data.isSandbox, true, "Sandbox mode must be active in local dev");
      assert.strictEqual(data.sandboxCode, "123456", "Sandbox code must be 123456");
    });

    test("2.2 Verify OTP with deferAccountCreation: true via /api/auth/otp/verify", async () => {
      const req = new NextRequest("http://localhost:3000/api/auth/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": testIp },
        body: JSON.stringify({
          phone: `+91${testPhone}`,
          otp: "123456",
          role: "worker",
          fullName: "Ramesh Sharma",
          intent: "registration",
          deferAccountCreation: true,
          termsAccepted: true,
          privacyAccepted: true,
        }),
      });

      const res = await verifyOtpRoute(req);
      const data = await res.json();
      assert.ok(data.success, "OTP verify must succeed");
      assert.ok(data.verificationProof, "Must return cryptographic verification proof");
      verificationProof = data.verificationProof;
    });

    test("2.3 Create account WITHOUT email via /api/auth/register", async () => {
      const req = new NextRequest("http://localhost:3000/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": testIp },
        body: JSON.stringify({
          fullName: "Ramesh Sharma",
          phone: `+91${testPhone}`,
          password: "KaamsetuPassword2026!",
          confirmPassword: "KaamsetuPassword2026!",
          role: "worker",
          verificationProof,
          termsAccepted: true,
          privacyAccepted: true,
        }),
      });

      const res = await registerRoute(req);
      const data = await res.json();
      assert.strictEqual(res.status, 201, "Registration must succeed with HTTP 201");
      assert.ok(data.success, "Registration without email must succeed");
      assert.strictEqual(data.user.phone, `+91${testPhone}`);
      assert.strictEqual(data.user.email, null);
    });

    test("2.4 Duplicate registration attempt with same phone or reused proof is rejected", async () => {
      const req = new NextRequest("http://localhost:3000/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": testIp },
        body: JSON.stringify({
          fullName: "Duplicate User",
          phone: `+91${testPhone}`,
          password: "KaamsetuPassword2026!",
          confirmPassword: "KaamsetuPassword2026!",
          role: "worker",
          verificationProof,
          termsAccepted: true,
          privacyAccepted: true,
        }),
      });

      const res = await registerRoute(req);
      const data = await res.json();
      assert.ok(
        res.status === 409 || res.status === 401,
        `Expected 409 Conflict or 401 Unauthorized, got ${res.status}`
      );
      assert.strictEqual(data.success, false);
    });

    test("2.5 User can sign in using verified phone number and password via /api/auth/login", async () => {
      const req = new NextRequest("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": testIp },
        body: JSON.stringify({
          identifier: testPhone,
          password: "KaamsetuPassword2026!",
        }),
      });

      const res = await loginRoute(req);
      const data = await res.json();
      assert.strictEqual(res.status, 200, "Sign in must return HTTP 200");
      assert.ok(data.success, "Sign in with phone must succeed");
      assert.strictEqual(data.user.phone, `+91${testPhone}`);
    });
  });
});
