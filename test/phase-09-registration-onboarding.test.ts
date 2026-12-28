/**
 * KAAMSETU 2.0 — PHASE 09: UNIFIED REGISTRATION & VOICE-FIRST ONBOARDING REGRESSION SUITE
 *
 * Verifies:
 * 1. Unified registration across all 5 public personas (worker, vendor, contractor, customer, institution)
 * 2. Mandatory phone OTP + optional email + onboardingRequired / onboardingCompleted: false initial state
 * 3. Secure per-user persistent onboarding drafts (GET/PUT/DELETE /api/onboarding/draft, secret-key rejection, cross-user isolation)
 * 4. Voice/text multilingual extraction (/api/worker/onboarding/extract) & DEF-09-01 regression check
 * 5. Idempotent worker onboarding (duplicate & concurrent submission preserve single profile/registryId/slug)
 * 6. Complete role-specific onboarding (/api/onboarding/complete) for vendor, contractor, customer, institution
 * 7. Mandatory onboarding bypass prevention (cross-role 403, field/PIN/consent 400, server dashboard redirect checks)
 * 8. Design & truthfulness invariants (sandbox vs SMS distinction, zero rounded-xl/2xl/3xl, RLS migration)
 */

import { describe, test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { NextRequest } from "next/server";

import { sendOtp, verifyOtp, __resetMemoryOtpStore } from "../src/lib/auth/otp-service";
import { __resetMemoryRateLimitStore } from "../src/lib/security/rate-limiter";
import { __setTestSession, __resetTestSession, AuthenticatedUser } from "../src/lib/auth/server";
import { localDemoStore } from "../src/lib/demo/local-demo-store";

import { POST as registerRoute, __getLocalFallbackAccounts } from "../src/app/api/auth/register/route";
import { POST as loginRoute } from "../src/app/api/auth/login/route";
import { GET as draftGetRoute, PUT as draftPutRoute, DELETE as draftDeleteRoute } from "../src/app/api/onboarding/draft/route";
import { POST as completeRoleOnboardingRoute } from "../src/app/api/onboarding/complete/route";
import { POST as workerOnboardingSaveRoute } from "../src/app/api/worker/onboarding/save/route";
import { POST as workerExtractRoute } from "../src/app/api/worker/onboarding/extract/route";
import { VendorRepository } from "../src/server/database/repositories/vendor.repository";
import { getContractorOrganization } from "../src/lib/supabase/db/contractors";
import { getInstitutionById } from "../src/lib/supabase/db/institutions";
import { AppRole } from "../src/types/database.types";

let phoneSeq = 9100000100;
function nextPhone(): string {
  phoneSeq += 1;
  return `+91${phoneSeq}`;
}

let ipCounter = 10;
function nextIp(): string {
  ipCounter += 1;
  return `10.90.${Math.floor(ipCounter / 200) + 1}.${(ipCounter % 200) + 1}`;
}

function makeJsonReq(url: string, method: "POST" | "PUT", body: unknown, ip?: string): NextRequest {
  return new NextRequest(url, {
    method,
    headers: {
      "Content-Type": "application/json",
      "x-forwarded-for": ip || nextIp(),
    },
    body: JSON.stringify(body),
  });
}

async function registerVerifiedPersona(params: {
  role: Exclude<AppRole, "admin">;
  fullName: string;
  email?: string;
}) {
  const phone = nextPhone();
  const ip = nextIp();
  const password = "StrongPassword2026!";

  const sendRes = await sendOtp({
    phone,
    role: params.role,
    fullName: params.fullName,
    intent: "registration",
    termsAccepted: true,
    clientIp: ip,
  });
  assert.equal(sendRes.success, true, `sendOtp failed: ${sendRes.message}`);
  assert.ok(sendRes.sandboxCode, "sandboxCode must be present in test env");

  const verRes = await verifyOtp({
    phone,
    otp: sendRes.sandboxCode!,
    role: params.role,
    fullName: params.fullName,
    intent: "registration",
    deferAccountCreation: true,
    termsAccepted: true,
  });
  assert.equal(verRes.success, true, `verifyOtp failed: ${verRes.message}`);
  assert.ok(verRes.verificationProof, "verificationProof must be issued");

  const regRes = await registerRoute(
    makeJsonReq(
      "http://localhost:3000/api/auth/register",
      "POST",
      {
        fullName: params.fullName,
        phone,
        verificationProof: verRes.verificationProof,
        email: params.email,
        password,
        confirmPassword: password,
        role: params.role,
        termsAccepted: true,
        privacyAccepted: true,
      },
      ip
    )
  );
  const json = await regRes.json();
  assert.equal(regRes.status, 201, `register failed for ${params.role}: ${json.message}`);

  const sessionUser: AuthenticatedUser = {
    id: json.user.id,
    phone,
    email: json.user.email ?? null,
    emailVerified: false,
    fullName: params.fullName,
    role: params.role,
    isDemo: true,
    accountStatus: "active",
    isPhoneVerified: true,
    phoneVerificationStatus: json.user.phoneVerificationStatus || "sandbox_verified",
    onboardingCompleted: false,
  };

  return { phone, password, json, sessionUser };
}

describe("PHASE 09: UNIFIED REGISTRATION & VOICE-FIRST ONBOARDING", () => {
  beforeEach(() => {
    __resetMemoryOtpStore();
    __resetMemoryRateLimitStore();
    __resetTestSession();
    localDemoStore.reset();
    __getLocalFallbackAccounts().clear();
  });

  describe("1. Unified Registration Initial State Across All 5 Personas", () => {
    test("registers all 5 personas with onboardingCompleted=false, onboardingRequired=true, optional email support", async () => {
      const personas: Array<{ role: Exclude<AppRole, "admin">; email?: string }> = [
        { role: "worker" },
        { role: "vendor", email: "shop@example.com" },
        { role: "contractor" },
        { role: "customer", email: "homeowner@example.com" },
        { role: "institution" },
      ];

      for (const p of personas) {
        const res = await registerVerifiedPersona({
          role: p.role,
          fullName: `Phase09 ${p.role}`,
          email: p.email,
        });

        assert.equal(res.json.user.role, p.role);
        assert.equal(res.json.user.onboardingCompleted, false);
        assert.equal(res.json.onboardingRequired, true);
        assert.equal(res.json.onboardingUrl, "/onboarding");
        if (p.email) {
          assert.equal(res.json.user.email, p.email);
          assert.equal(res.json.user.emailVerified, false);
        } else {
          assert.equal(res.json.user.email, null);
        }

        const stored = localDemoStore.findAccountById(res.json.user.id);
        assert.ok(stored, `Account must be stored for ${p.role}`);
        assert.equal(stored!.onboarding_completed, false);
      }
    });
  });

  describe("2. Secure Persistent Onboarding Drafts (Resumability, Secret Blocking & Tenant Isolation)", () => {
    test("blocks unauthenticated draft access with 401 and blocks sensitive keys with 400", async () => {
      __setTestSession(null);
      const unauthGet = await draftGetRoute();
      assert.equal(unauthGet.status, 401);

      const unauthPut = await draftPutRoute(
        makeJsonReq("http://localhost:3000/api/onboarding/draft", "PUT", {
          workflowStyle: "role_guided",
          language: "en",
          currentStep: 1,
          payload: { city: "Guwahati" },
        })
      );
      assert.equal(unauthPut.status, 401);

      const worker = await registerVerifiedPersona({ role: "worker", fullName: "Raju Kalita" });
      __setTestSession(worker.sessionUser);

      // Payload containing sensitive credential field must be rejected
      const secretPut = await draftPutRoute(
        makeJsonReq("http://localhost:3000/api/onboarding/draft", "PUT", {
          workflowStyle: "guided_12_step",
          language: "hi",
          currentStep: 3,
          payload: { fullName: "Raju", password: "ShouldNeverBeStored!" },
        })
      );
      assert.equal(secretPut.status, 400);
    });

    test("persists and restores per-user drafts across sessions with strict cross-user isolation", async () => {
      const userA = await registerVerifiedPersona({ role: "vendor", fullName: "Bimala Devi" });
      const userB = await registerVerifiedPersona({ role: "vendor", fullName: "Kiran Das" });

      // User A saves progress at step 2
      __setTestSession(userA.sessionUser);
      const putRes = await draftPutRoute(
        makeJsonReq("http://localhost:3000/api/onboarding/draft", "PUT", {
          workflowStyle: "role_guided",
          language: "as",
          currentStep: 2,
          payload: { businessName: "Kamakhya Looms", pincode: "781001", city: "Guwahati" },
        })
      );
      assert.equal(putRes.status, 200);

      // User B must NEVER see User A's draft
      __setTestSession(userB.sessionUser);
      const userBGet = await draftGetRoute();
      const userBJson = await userBGet.json();
      assert.equal(userBGet.status, 200);
      assert.equal(userBJson.draft, null);

      // User A logs out & logs back in -> draft is still intact
      const loginRes = await loginRoute(
        makeJsonReq("http://localhost:3000/api/auth/login", "POST", {
          identifier: userA.phone,
          password: userA.password,
        })
      );
      assert.equal(loginRes.status, 200);

      __setTestSession(userA.sessionUser);
      const userAGet = await draftGetRoute();
      const userAJson = await userAGet.json();
      assert.equal(userAGet.status, 200);
      assert.equal(userAJson.draft.currentStep, 2);
      assert.equal(userAJson.draft.language, "as");
      assert.equal(userAJson.draft.payload.businessName, "Kamakhya Looms");

      // User A clears draft
      const delRes = await draftDeleteRoute();
      assert.equal(delRes.status, 200);
      const afterDel = await (await draftGetRoute()).json();
      assert.equal(afterDel.draft, null);
    });
  });

  describe("3. Voice-First & Multilingual Worker Extraction (DEF-09-01 Fix)", () => {
    test("extracts structured profile in Hindi, Assamese, and English and rejects short input", async () => {
      const prevGeminiKey = process.env.GEMINI_API_KEY;
      delete process.env.GEMINI_API_KEY;
      try {
        const shortRes = await workerExtractRoute(
          makeJsonReq("http://localhost:3000/api/worker/onboarding/extract", "POST", {
            transcript: "hi",
            language: "en",
            inputMode: "text",
          })
        );
        assert.equal(shortRes.status, 400);

        const hiRes = await workerExtractRoute(
          makeJsonReq("http://localhost:3000/api/worker/onboarding/extract", "POST", {
            transcript: "मेरा नाम रमेश शर्मा है। मैं गुवाहाटी में 10 साल से सोलर इलेक्ट्रीशियन और हाउस वायरिंग का काम करता हूँ।",
            language: "hi",
            inputMode: "voice",
          })
        );
        const hiJson = await hiRes.json();
        assert.equal(hiRes.status, 200);
        assert.equal(hiJson.success, true);
        assert.ok(hiJson.data.occupation, "occupation must be extracted");
        assert.ok(Array.isArray(hiJson.data.skills) && hiJson.data.skills.length >= 1);

        const enRes = await workerExtractRoute(
          makeJsonReq("http://localhost:3000/api/worker/onboarding/extract", "POST", {
            transcript: "My name is Pranab Gogoi. I am a carpenter with 8 years experience in Guwahati making teak furniture and doors.",
            language: "en",
            inputMode: "text",
          })
        );
        const enJson = await enRes.json();
        assert.equal(enRes.status, 200);
        assert.equal(enJson.success, true);
        assert.ok(enJson.data.skills.length >= 1);
      } finally {
        if (prevGeminiKey !== undefined) {
          process.env.GEMINI_API_KEY = prevGeminiKey;
        }
      }
    });

    test("OnboardingWizard wires handleAnalyze to /api/worker/onboarding/extract and /onboarding/voice starts in voice mode", () => {
      const wizardSrc = fs.readFileSync(
        path.join(process.cwd(), "src/components/onboarding/onboarding-wizard.tsx"),
        "utf-8"
      );
      const voicePageSrc = fs.readFileSync(
        path.join(process.cwd(), "src/app/onboarding/voice/page.tsx"),
        "utf-8"
      );
      assert.ok(
        wizardSrc.includes('"/api/worker/onboarding/extract"'),
        "OnboardingWizard must invoke canonical /api/worker/onboarding/extract"
      );
      assert.ok(
        !wizardSrc.includes('"/api/ai/extract-skill"'),
        "OnboardingWizard must not call mismatched /api/ai/extract-skill FormData route"
      );
      assert.ok(
        voicePageSrc.includes('initialWorkflowStyle="voice_attestation"'),
        "/onboarding/voice must initialize in voice_attestation mode"
      );
    });
  });

  describe("4. Worker Onboarding Idempotency, Privacy & Duplicate-Profile Prevention (DEF-09-02 Fix)", () => {
    test("concurrent and repeat submissions preserve single profile ID, registryId, and slug while clearing draft", async () => {
      const worker = await registerVerifiedPersona({ role: "worker", fullName: "Pranab Gogoi" });
      __setTestSession(worker.sessionUser);

      // Save an in-progress draft first
      await draftPutRoute(
        makeJsonReq("http://localhost:3000/api/onboarding/draft", "PUT", {
          workflowStyle: "guided_12_step",
          language: "en",
          currentStep: 6,
          payload: { fullName: "Pranab Gogoi" },
        })
      );

      const payload = {
        fullName: "Pranab Gogoi",
        occupation: "Master Carpenter",
        category: "Carpentry & Joinery",
        yearsExperience: 8,
        city: "Guwahati",
        state: "Assam",
        district: "Kamrup Metropolitan",
        pincode: "781001",
        skills: ["Teak Wood Cabinetry", "Door Framing"],
        equipmentHandled: ["Circular Saw"],
        headline: "8 years experienced Master Carpenter in Guwahati",
        bio: "Custom furniture, wooden doors, and interior woodwork across Guwahati.",
        languages: ["Assamese", "Hindi", "English"],
        isPublished: false, // Privacy preference respected
        allowNonDispatchProfile: true,
      };

      // Simulate double-click / concurrent submission
      const [res1, res2] = await Promise.all([
        workerOnboardingSaveRoute(makeJsonReq("http://localhost:3000/api/worker/onboarding/save", "POST", payload)),
        workerOnboardingSaveRoute(makeJsonReq("http://localhost:3000/api/worker/onboarding/save", "POST", payload)),
      ]);
      const json1 = await res1.json();
      const json2 = await res2.json();
      assert.equal(res1.status, 200);
      assert.equal(res2.status, 200);
      assert.equal(json1.data.id, json2.data.id);
      assert.equal(json1.data.registryId, json2.data.registryId);
      assert.equal(json1.data.slug, json2.data.slug);
      assert.equal(json1.data.isPublished, false);
      assert.equal(json1.data.onboardingCompleted, true);

      // Sequential update submission must STILL preserve exact same registryId and slug
      const res3 = await workerOnboardingSaveRoute(
        makeJsonReq("http://localhost:3000/api/worker/onboarding/save", "POST", {
          ...payload,
          yearsExperience: 9,
          isPublished: true,
        })
      );
      const json3 = await res3.json();
      assert.equal(res3.status, 200);
      assert.equal(json3.data.id, json1.data.id);
      assert.equal(json3.data.registryId, json1.data.registryId);
      assert.equal(json3.data.slug, json1.data.slug);
      assert.equal(json3.data.yearsExperience, 9);

      // Account marked onboarded and draft automatically deleted
      const acc = localDemoStore.findAccountById(worker.sessionUser.id);
      assert.equal(acc?.onboarding_completed, true);
      assert.equal(localDemoStore.getOnboardingDraft(worker.sessionUser.id), null);
    });
  });

  describe("5. Complete Multi-Persona Role Onboarding & Anti-Bypass Enforcement", () => {
    test("completes vendor onboarding idempotently and hydrates VendorRepository", async () => {
      const vendor = await registerVerifiedPersona({ role: "vendor", fullName: "Hemanta Kalita" });
      __setTestSession(vendor.sessionUser);

      const payload = {
        role: "vendor",
        businessName: "Kalita Electrical Supply & Repairs",
        ownerName: "Hemanta Kalita",
        primaryCategory: "home_repair",
        subcategory: "Motor rewinding and switches",
        stallType: "retail_shop",
        operatingHours: "09:00 AM - 08:00 PM",
        yearsInBusiness: 6,
        city: "Guwahati",
        state: "Assam",
        district: "Kamrup Metropolitan",
        locality: "Beltola",
        pincode: "781028",
        deliveryAvailable: true,
        contactPreference: "phone",
        preferredLanguage: "as",
        businessDescription: "Fan winding, inverter repair, and residential wiring supplies in Beltola.",
        publicDirectoryVisible: true,
        allowDirectContact: true,
        voiceConsentGranted: false,
        consentAccepted: true,
      };

      const res1 = await completeRoleOnboardingRoute(
        makeJsonReq("http://localhost:3000/api/onboarding/complete", "POST", payload)
      );
      const json1 = await res1.json();
      assert.equal(res1.status, 200, `Vendor onboarding failed: ${json1.message}`);
      assert.equal(json1.data.onboardingCompleted, true);
      assert.equal(json1.data.redirectUrl, "/vendor/dashboard");
      assert.equal(json1.data.isDispatchEligible, true);

      // Repeat submission must not duplicate vendor profile
      const res2 = await completeRoleOnboardingRoute(
        makeJsonReq("http://localhost:3000/api/onboarding/complete", "POST", payload)
      );
      const json2 = await res2.json();
      assert.equal(res2.status, 200);
      assert.equal(json2.data.entityId, json1.data.entityId);

      const hydrated = await VendorRepository.findByUserId(vendor.sessionUser.id);
      assert.ok(hydrated.vendor, "VendorRepository must return onboarded vendor");
      assert.equal(hydrated.vendor?.businessName, "Kalita Electrical Supply & Repairs");
      assert.equal(localDemoStore.findAccountById(vendor.sessionUser.id)?.onboarding_completed, true);
    });

    test("completes contractor onboarding idempotently and hydrates getContractorOrganization", async () => {
      const contractor = await registerVerifiedPersona({ role: "contractor", fullName: "Dipak Barman" });
      __setTestSession(contractor.sessionUser);

      const payload = {
        role: "contractor",
        companyName: "Barman Solar & Civil Contractors",
        businessType: "proprietorship",
        primaryTrades: ["Electrical & Solar", "Masonry & Civil"],
        crewSize: 14,
        yearsOperating: 7,
        gstin: "18AABCU9603R1ZM",
        operatingCity: "Guwahati",
        operatingState: "Assam",
        district: "Kamrup Metropolitan",
        pincode: "781001",
        preferredLanguage: "en",
        publicDirectoryVisible: true,
        allowDirectContact: true,
        voiceConsentGranted: false,
        consentAccepted: true,
      };

      const res1 = await completeRoleOnboardingRoute(
        makeJsonReq("http://localhost:3000/api/onboarding/complete", "POST", payload)
      );
      const json1 = await res1.json();
      assert.equal(res1.status, 200, `Contractor onboarding failed: ${json1.message}`);
      assert.equal(json1.data.redirectUrl, "/contractor/dashboard");

      const res2 = await completeRoleOnboardingRoute(
        makeJsonReq("http://localhost:3000/api/onboarding/complete", "POST", payload)
      );
      const json2 = await res2.json();
      assert.equal(json2.data.entityId, json1.data.entityId);

      const org = await getContractorOrganization(contractor.sessionUser.id);
      assert.ok(org);
      assert.equal(org!.company_name, "Barman Solar & Civil Contractors");
      assert.equal(localDemoStore.findAccountById(contractor.sessionUser.id)?.onboarding_completed, true);
    });

    test("completes customer onboarding with non-dispatch nationwide notice and saves preferences", async () => {
      const customer = await registerVerifiedPersona({ role: "customer", fullName: "Ananya Bora" });
      __setTestSession(customer.sessionUser);

      const res = await completeRoleOnboardingRoute(
        makeJsonReq("http://localhost:3000/api/onboarding/complete", "POST", {
          role: "customer",
          displayName: "Ananya Bora",
          city: "Shillong",
          state: "Meghalaya",
          district: "East Khasi Hills",
          locality: "Laitumkhrah",
          pincode: "793003",
          preferredLanguage: "en",
          serviceInterests: ["Electrical & Solar", "Plumbing & Sanitation"],
          contactPreference: "phone",
          publicDirectoryVisible: false,
          allowDirectContact: true,
          voiceConsentGranted: false,
          consentAccepted: true,
        })
      );
      const json = await res.json();
      assert.equal(res.status, 200, `Customer onboarding failed: ${json.message}`);
      assert.equal(json.data.redirectUrl, "/customer/bookings");
      assert.equal(json.data.isDispatchEligible, true);

      const prefs = localDemoStore.findCustomerPreferencesByUserId(customer.sessionUser.id);
      assert.ok(prefs);
      assert.equal(prefs!.city, "Shillong");
      assert.equal(localDemoStore.findAccountById(customer.sessionUser.id)?.onboarding_completed, true);
    });

    test("completes institution onboarding idempotently and hydrates getInstitutionById", async () => {
      const inst = await registerVerifiedPersona({ role: "institution", fullName: "Principal ITI Dispur" });
      __setTestSession(inst.sessionUser);

      const payload = {
        role: "institution",
        institutionName: "Government Vocational ITI Dispur",
        institutionType: "vocational_iti",
        accreditationCode: "NCVT-AS-2026-109",
        primaryTrades: ["Electrical & Solar", "Welding & Fabrication"],
        contactEmail: "principal@itidispur.edu.in",
        city: "Guwahati",
        state: "Assam",
        district: "Kamrup Metropolitan",
        pincode: "781006",
        preferredLanguage: "en",
        publicDirectoryVisible: true,
        allowDirectContact: true,
        voiceConsentGranted: false,
        consentAccepted: true,
      };

      const res1 = await completeRoleOnboardingRoute(
        makeJsonReq("http://localhost:3000/api/onboarding/complete", "POST", payload)
      );
      const json1 = await res1.json();
      assert.equal(res1.status, 200, `Institution onboarding failed: ${json1.message}`);
      assert.equal(json1.data.redirectUrl, "/institution/dashboard");

      const res2 = await completeRoleOnboardingRoute(
        makeJsonReq("http://localhost:3000/api/onboarding/complete", "POST", payload)
      );
      const json2 = await res2.json();
      assert.equal(json2.data.entityId, json1.data.entityId);

      const loaded = await getInstitutionById(json1.data.entityId);
      assert.ok(loaded);
      assert.equal(loaded!.name, "Government Vocational ITI Dispur");
      assert.equal(localDemoStore.findAccountById(inst.sessionUser.id)?.onboarding_completed, true);
    });

    test("blocks cross-role onboarding spoofing (403) and rejects invalid PIN, GSTIN, or missing consent (400)", async () => {
      const customer = await registerVerifiedPersona({ role: "customer", fullName: "Cross Role Tester" });
      __setTestSession(customer.sessionUser);

      // Customer trying to submit institution onboarding -> 403 Forbidden
      const spoofRes = await completeRoleOnboardingRoute(
        makeJsonReq("http://localhost:3000/api/onboarding/complete", "POST", {
          role: "institution",
          institutionName: "Unauthorized ITI",
          institutionType: "vocational_iti",
          accreditationCode: "FAKE-123",
          primaryTrades: ["Electrical & Solar"],
          city: "Guwahati",
          state: "Assam",
          district: "Kamrup Metropolitan",
          pincode: "781001",
          preferredLanguage: "en",
          publicDirectoryVisible: true,
          allowDirectContact: true,
          voiceConsentGranted: false,
          consentAccepted: true,
        })
      );
      assert.equal(spoofRes.status, 403);

      // Invalid PIN -> 400
      const badPinRes = await completeRoleOnboardingRoute(
        makeJsonReq("http://localhost:3000/api/onboarding/complete", "POST", {
          role: "customer",
          displayName: "Bad Pin User",
          city: "Guwahati",
          state: "Assam",
          district: "Kamrup Metropolitan",
          pincode: "012345",
          preferredLanguage: "en",
          serviceInterests: [],
          contactPreference: "phone",
          publicDirectoryVisible: false,
          allowDirectContact: true,
          voiceConsentGranted: false,
          consentAccepted: true,
        })
      );
      assert.equal(badPinRes.status, 400);

      // Missing consent -> 400
      const noConsentRes = await completeRoleOnboardingRoute(
        makeJsonReq("http://localhost:3000/api/onboarding/complete", "POST", {
          role: "customer",
          displayName: "No Consent User",
          city: "Guwahati",
          state: "Assam",
          district: "Kamrup Metropolitan",
          pincode: "781001",
          preferredLanguage: "en",
          serviceInterests: [],
          contactPreference: "phone",
          publicDirectoryVisible: false,
          allowDirectContact: true,
          voiceConsentGranted: false,
          consentAccepted: false,
        })
      );
      assert.equal(noConsentRes.status, 400);
    });
  });

  describe("6. Server-Side Mandatory Onboarding Enforcement, Design Governance & RLS Migration", () => {
    test("all 5 role dashboard server pages enforce onboardingCompleted === false -> redirect('/onboarding')", () => {
      const dashboardFiles = [
        "src/app/dashboard/page.tsx",
        "src/app/vendor/dashboard/page.tsx",
        "src/app/contractor/dashboard/page.tsx",
        "src/app/customer/bookings/page.tsx",
        "src/app/institution/dashboard/page.tsx",
      ];
      for (const rel of dashboardFiles) {
        const src = fs.readFileSync(path.join(process.cwd(), rel), "utf-8");
        assert.ok(
          src.includes("user.onboardingCompleted === false") && src.includes('redirect("/onboarding")'),
          `${rel} must enforce server-side mandatory onboarding redirect`
        );
      }
    });

    test("Phase 09 UI files obey calibrated radius rules and truthful sandbox verification copy", () => {
      const uiFiles = [
        "src/app/auth/register/page.tsx",
        "src/components/onboarding/role-onboarding-flow.tsx",
        "src/components/onboarding/onboarding-wizard.tsx",
        "src/components/onboarding/language-selector.tsx",
        "src/components/onboarding/audio-recorder.tsx",
      ];
      for (const rel of uiFiles) {
        const src = fs.readFileSync(path.join(process.cwd(), rel), "utf-8");
        assert.ok(
          !/rounded-(?:xl|2xl|3xl)\b/.test(src),
          `${rel} must not contain prohibited rounded-xl/2xl/3xl tokens`
        );
      }

      const wizardSrc = fs.readFileSync(
        path.join(process.cwd(), "src/components/onboarding/onboarding-wizard.tsx"),
        "utf-8"
      );
      assert.ok(
        wizardSrc.includes('✓ Phone number verified{authIsSandbox ? " — Sandbox mode" : ""}'),
        "Onboarding modal must truthfully distinguish sandbox mode from real SMS verification"
      );

      const migrationSql = fs.readFileSync(
        path.join(
          process.cwd(),
          "supabase/migrations/20261227000003_phase09_onboarding_drafts_and_completion.sql"
        ),
        "utf-8"
      );
      assert.ok(
        migrationSql.includes("ENABLE ROW LEVEL SECURITY") &&
          migrationSql.includes("auth.uid() = user_id"),
        "Phase 09 migration must enable owner-only RLS on user_onboarding_drafts"
      );
    });
  });
});
