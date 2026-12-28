/**
 * KAAMSETU 2.0 — PHASE 10: WORKER DASHBOARD & DIGITAL SKILL IDENTITY REGRESSION SUITE
 *
 * Verifies:
 * 1. Real worker dashboard data (zero fake Rameshwar metrics/reviews/work records)
 * 2. Honest skill & trust tiers (self-declared never represented as institution-verified)
 * 3. Full cryptographic credential lifecycle via GET /api/verify/[registryId]:
 *    - demo/sandbox, live active, tampered payload, tampered signature, expired,
 *      suspended, revoked, missing (404), and private/unpublished (403, zero PII)
 * 4. Secure credential key rotation (HMAC-SHA256 v1 -> v2 + Ed25519 env PEM + revoked key enforcement)
 *    and refusal to self-reissue revoked or suspended credentials (409)
 * 5. Unpublished worker privacy (hidden from GET /api/workers & /api/verify/[registryId])
 *    and zero private field leakage (user_id, phone, email, password_hash) on /api/workers
 * 6. Worker profile editing, self-declared skill CRUD, magic-byte validated avatar/portfolio uploads,
 *    portfolio persistence, cross-worker 403 isolation
 * 7. Worker booking lifecycle -> real earnings & payouts with permanent platform_commission_amount = 0.00
 * 8. Anti-slop & design governance invariants across worker dashboard & public profile components
 */

import { describe, test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { NextRequest } from "next/server";

import { sendOtp, verifyOtp, __resetMemoryOtpStore } from "../src/lib/auth/otp-service";
import { __resetMemoryRateLimitStore } from "../src/lib/security/rate-limiter";
import { __setTestSession, __resetTestSession, AuthenticatedUser } from "../src/lib/auth/server";
import { localDemoStore } from "../src/lib/demo/local-demo-store";
import {
  signEd25519Credential,
  verifyEd25519Credential,
  CanonicalCredentialPayload,
} from "../src/lib/crypto/credential-signer";
import { CredentialService } from "../src/server/services/credential.service";
import { getWorkerDashboardData } from "../src/lib/supabase/db/dashboard";

import { POST as registerRoute, __getLocalFallbackAccounts } from "../src/app/api/auth/register/route";
import { POST as workerOnboardingSaveRoute } from "../src/app/api/worker/onboarding/save/route";
import { GET as workerDashboardRoute } from "../src/app/api/worker/dashboard/route";
import { PATCH as workerProfilePatchRoute } from "../src/app/api/worker/profile/route";
import { POST as workerSkillsPostRoute, DELETE as workerSkillsDeleteRoute } from "../src/app/api/worker/skills/route";
import { POST as workerPortfolioPostRoute, DELETE as workerPortfolioDeleteRoute } from "../src/app/api/worker/portfolio/route";
import { POST as workerUploadRoute } from "../src/app/api/worker/portfolio/upload/route";
import { GET as workerCredentialGetRoute, POST as workerCredentialPostRoute } from "../src/app/api/worker/credential/route";
import { PATCH as workerBookingPatchRoute } from "../src/app/api/worker/bookings/[id]/route";
import { GET as workerPayoutsGetRoute } from "../src/app/api/worker/payouts/route";
import { GET as publicVerifyRoute } from "../src/app/api/verify/[registryId]/route";
import { GET as publicWorkersGetRoute } from "../src/app/api/workers/route";

// Minimal valid 1x1 PNG binary (starts with 89 50 4E 47 0D 0A 1A 0A)
const VALID_PNG_BYTES = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);

let phoneSeq = 9200000100;
function nextPhone(): string {
  phoneSeq += 1;
  return `+91${phoneSeq}`;
}

let ipCounter = 10;
function nextIp(): string {
  ipCounter += 1;
  return `10.100.${Math.floor(ipCounter / 200) + 1}.${(ipCounter % 200) + 1}`;
}

function makeJsonReq(
  url: string,
  method: "POST" | "PATCH" | "PUT" | "DELETE" | "GET",
  body?: unknown,
  ip?: string
): NextRequest {
  return new NextRequest(url, {
    method,
    headers: {
      "Content-Type": "application/json",
      "x-forwarded-for": ip || nextIp(),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

async function createOnboardedWorker(params: {
  fullName: string;
  occupation?: string;
  isPublished?: boolean;
  skills?: string[];
}) {
  const phone = nextPhone();
  const ip = nextIp();
  const password = "StrongWorkerPass2026!";

  const sendRes = await sendOtp({
    phone,
    role: "worker",
    fullName: params.fullName,
    intent: "registration",
    termsAccepted: true,
    clientIp: ip,
  });
  assert.equal(sendRes.success, true, `sendOtp failed: ${sendRes.message}`);

  const verRes = await verifyOtp({
    phone,
    otp: sendRes.sandboxCode!,
    role: "worker",
    fullName: params.fullName,
    intent: "registration",
    deferAccountCreation: true,
    termsAccepted: true,
  });
  assert.equal(verRes.success, true, `verifyOtp failed: ${verRes.message}`);

  const regRes = await registerRoute(
    makeJsonReq(
      "http://localhost:3000/api/auth/register",
      "POST",
      {
        fullName: params.fullName,
        phone,
        verificationProof: verRes.verificationProof,
        password,
        confirmPassword: password,
        role: "worker",
        termsAccepted: true,
        privacyAccepted: true,
      },
      ip
    )
  );
  const regJson = await regRes.json();
  assert.equal(regRes.status, 201, `register failed: ${JSON.stringify(regJson)}`);

  const baseSession: AuthenticatedUser = {
    id: regJson.user.id,
    phone,
    email: null,
    emailVerified: false,
    fullName: params.fullName,
    role: "worker",
    isDemo: true,
    onboardingCompleted: false,
  };
  __setTestSession(baseSession);

  const saveRes = await workerOnboardingSaveRoute(
    makeJsonReq("http://localhost:3000/api/worker/onboarding/save", "POST", {
      fullName: params.fullName,
      occupation: params.occupation || "Residential Electrician",
      category: "Electrical",
      headline: `${params.occupation || "Residential Electrician"} in Guwahati`,
      bio: "Hands-on residential panel wiring, inverter installation, and earthing work across Guwahati.",
      yearsExperience: 6,
      city: "Guwahati",
      state: "Assam",
      pincode: "781001",
      dailyRateMin: 900,
      dailyRateMax: 1400,
      skills: params.skills || ["Domestic Panel Wiring", "Inverter Backup Setup"],
      equipmentHandled: ["Multimeter", "Clamp Meter"],
      languages: ["Assamese", "Hindi"],
      isPublished: params.isPublished ?? true,
      workerConfirmedVoice: true,
    })
  );
  const saveJson = await saveRes.json();
  assert.equal(saveRes.status, 200, `onboarding save failed: ${JSON.stringify(saveJson)}`);

  const workerProfile = saveJson.data;
  const fullSession: AuthenticatedUser = {
    ...baseSession,
    workerProfileId: workerProfile.id,
    slug: workerProfile.slug,
    onboardingCompleted: true,
  };
  __setTestSession(fullSession);

  return {
    session: fullSession,
    profile: workerProfile as {
      id: string;
      registryId: string;
      slug: string;
      fullName: string;
    },
    phone,
  };
}

describe("Phase 10 — Worker Dashboard & Digital Skill Identity", () => {
  const savedEnv: Record<string, string | undefined> = {};
  const envKeys = [
    "ACTIVE_SIGNING_KEY_VERSION",
    "CREDENTIAL_SIGNING_KEY_V1",
    "CREDENTIAL_SIGNING_KEY_V2",
    "REVOKED_SIGNING_KEY_VERSIONS",
    "CREDENTIAL_ED25519_PRIVATE_KEY_V2",
  ];

  beforeEach(() => {
    for (const k of envKeys) {
      savedEnv[k] = process.env[k];
    }
    __resetMemoryOtpStore();
    __resetMemoryRateLimitStore();
    __resetTestSession();
    __getLocalFallbackAccounts().clear();
    localDemoStore.reset();

    process.env.CREDENTIAL_SIGNING_KEY_V1 = crypto.randomBytes(32).toString("base64");
    process.env.CREDENTIAL_SIGNING_KEY_V2 = crypto.randomBytes(32).toString("base64");
    process.env.ACTIVE_SIGNING_KEY_VERSION = "v1";
    delete process.env.REVOKED_SIGNING_KEY_VERSIONS;
    delete process.env.CREDENTIAL_ED25519_PRIVATE_KEY_V2;
  });

  afterEach(() => {
    for (const k of envKeys) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
    __resetTestSession();
  });

  test("1. Newly onboarded worker gets real data with zero Rameshwar simulation leakage and honest non-institutional tier", async () => {
    const { profile } = await createOnboardedWorker({
      fullName: "Dipankar Kalita",
      occupation: "Master Carpenter",
    });

    const dashRes = await workerDashboardRoute(
      new NextRequest("http://localhost:3000/api/worker/dashboard")
    );
    assert.equal(dashRes.status, 200);
    const dashJson = await dashRes.json();
    const data = dashJson.data;

    assert.equal(data.profile.fullName, "Dipankar Kalita");
    assert.equal(data.profile.registryId, profile.registryId);
    assert.equal(data.workRecords.length, 0, "New worker must have 0 work records, not Rameshwar's");
    assert.equal(data.reviews.length, 0, "New worker must have 0 reviews, not Rameshwar's");
    assert.equal(data.portfolio.length, 0, "New worker must have 0 portfolio items");
    assert.equal(data.bookings.length, 0, "New worker must have 0 bookings");
    assert.equal(data.analytics.profileViewsThisWeek, 0);
    assert.equal(data.analytics.cardScans, 0);
    assert.notEqual(
      data.profile.kaamScore.tier,
      "Institution Verified",
      "Self-declared worker must NEVER be labeled Institution Verified"
    );
    assert.notEqual(data.profile.kaamScore.tier, "Sovereign Master");
    assert.equal(data.skills.every((s: { verificationType: string }) => s.verificationType === "self_declared"), true);
    assert.ok(data.credential, "Signed credential summary must be present");
    assert.equal(data.credential.status, "demo");
    assert.equal(data.credential.isValid, true);
    assert.equal(data.credential.keyVersion, "v1");
  });

  test("2. Public verification API truthfully distinguishes demo, live active, tampered, expired, suspended, revoked, missing, and private credentials", async () => {
    const { profile, session } = await createOnboardedWorker({
      fullName: "Bikash Das",
      isPublished: true,
    });

    // 2a. Valid sandbox/demo credential
    const demoRes = await publicVerifyRoute(
      new NextRequest(`http://localhost:3000/api/verify/${profile.registryId}`),
      { params: Promise.resolve({ registryId: profile.registryId }) }
    );
    assert.equal(demoRes.status, 200);
    assert.equal(demoRes.headers.get("cache-control"), "no-store, max-age=0");
    const demoJson = await demoRes.json();
    assert.equal(demoJson.data.status, "demo");
    assert.equal(demoJson.data.isValid, true);
    assert.equal(demoJson.data.isDemo, true);
    assert.equal(demoJson.data.worker.nsqfLevel, null, "Must never invent fake NSQF level");
    assert.equal("phone" in demoJson.data.worker, false);
    assert.equal("email" in demoJson.data.worker, false);
    assert.equal("userId" in demoJson.data.worker, false);

    // 2b. Live carrier-verified active credential
    const localWp = localDemoStore.findWorkerProfileBySlugOrId(profile.id)!;
    localDemoStore.saveWorkerProfile({
      ...localWp,
      phone_verification_status: "sms_verified",
    });
    await CredentialService.issueOrRefreshWorkerCredential({
      registryId: profile.registryId,
      workerProfileId: profile.id,
      fullName: profile.fullName,
      primaryTrade: localWp.headline,
      category: localWp.category,
      phoneVerificationStatus: "sms_verified",
      isDemo: false,
    });
    const activeRes = await publicVerifyRoute(
      new NextRequest(`http://localhost:3000/api/verify/${profile.registryId}`),
      { params: Promise.resolve({ registryId: profile.registryId }) }
    );
    const activeJson = await activeRes.json();
    assert.equal(activeRes.status, 200);
    assert.equal(activeJson.data.status, "active");
    assert.equal(activeJson.data.isValid, true);
    assert.equal(activeJson.data.isDemo, false);

    // 2c. Tampered payload detection
    const storedCred = localDemoStore.findCredentialByRegistryId(profile.registryId)!;
    localDemoStore.saveCredential({
      ...storedCred,
      payload: { ...storedCred.payload, nsqfLevel: 8 },
    });
    const tamperedPayloadRes = await publicVerifyRoute(
      new NextRequest(`http://localhost:3000/api/verify/${profile.registryId}`),
      { params: Promise.resolve({ registryId: profile.registryId }) }
    );
    const tamperedPayloadJson = await tamperedPayloadRes.json();
    assert.equal(tamperedPayloadJson.data.isValid, false);
    assert.equal(tamperedPayloadJson.data.status, "tampered");

    // 2d. Tampered signature bytes detection
    const flippedSig =
      storedCred.signature.slice(0, -2) +
      (storedCred.signature.slice(-2) === "aa" ? "bb" : "aa");
    localDemoStore.saveCredential({
      ...storedCred,
      signature: flippedSig,
    });
    const tamperedSigRes = await publicVerifyRoute(
      new NextRequest(`http://localhost:3000/api/verify/${profile.registryId}`),
      { params: Promise.resolve({ registryId: profile.registryId }) }
    );
    const tamperedSigJson = await tamperedSigRes.json();
    assert.equal(tamperedSigJson.data.isValid, false);
    assert.equal(tamperedSigJson.data.status, "tampered");

    // 2e. Expired credential detection
    await CredentialService.issueOrRefreshWorkerCredential({
      registryId: profile.registryId,
      workerProfileId: profile.id,
      fullName: profile.fullName,
      primaryTrade: localWp.headline,
      category: localWp.category,
      issuedAt: "2023-01-01T00:00:00.000Z",
      expiresAt: "2024-01-01T00:00:00.000Z",
      isDemo: false,
    });
    const expiredRes = await publicVerifyRoute(
      new NextRequest(`http://localhost:3000/api/verify/${profile.registryId}`),
      { params: Promise.resolve({ registryId: profile.registryId }) }
    );
    const expiredJson = await expiredRes.json();
    assert.equal(expiredJson.data.isValid, false);
    assert.equal(expiredJson.data.status, "expired");

    // 2f. Re-issue unexpired active credential, then test suspended detection + self-reissue blocked (409)
    await CredentialService.issueOrRefreshWorkerCredential({
      registryId: profile.registryId,
      workerProfileId: profile.id,
      fullName: profile.fullName,
      primaryTrade: localWp.headline,
      category: localWp.category,
      isDemo: false,
    });
    await CredentialService.transitionCredentialStatus(
      profile.registryId,
      "suspended",
      "Pending institutional audit"
    );
    const suspendedRes = await publicVerifyRoute(
      new NextRequest(`http://localhost:3000/api/verify/${profile.registryId}`),
      { params: Promise.resolve({ registryId: profile.registryId }) }
    );
    const suspendedJson = await suspendedRes.json();
    assert.equal(suspendedJson.data.isValid, false);
    assert.equal(suspendedJson.data.status, "suspended");

    __setTestSession(session);
    const blockedSuspendRotate = await workerCredentialPostRoute(
      makeJsonReq("http://localhost:3000/api/worker/credential", "POST", {})
    );
    assert.equal(blockedSuspendRotate.status, 409);

    // 2g. Revoked credential detection + self-reissue blocked (409)
    await CredentialService.transitionCredentialStatus(
      profile.registryId,
      "revoked",
      "Decommissioned by issuing authority"
    );
    const revokedRes = await publicVerifyRoute(
      new NextRequest(`http://localhost:3000/api/verify/${profile.registryId}`),
      { params: Promise.resolve({ registryId: profile.registryId }) }
    );
    const revokedJson = await revokedRes.json();
    assert.equal(revokedJson.data.isValid, false);
    assert.equal(revokedJson.data.status, "revoked");

    const blockedRevokeRotate = await workerCredentialPostRoute(
      makeJsonReq("http://localhost:3000/api/worker/credential", "POST", {})
    );
    assert.equal(blockedRevokeRotate.status, 409);

    // 2h. Missing credential returns 404
    const missingRes = await publicVerifyRoute(
      new NextRequest("http://localhost:3000/api/verify/IN-XX-9999-MISSING-KS"),
      { params: Promise.resolve({ registryId: "IN-XX-9999-MISSING-KS" }) }
    );
    assert.equal(missingRes.status, 404);
    const missingJson = await missingRes.json();
    assert.equal(missingJson.data.found, false);
    assert.equal(missingJson.data.status, "missing");
  });

  test("3. Secure credential key rotation (v1 -> v2 + revoked key rejection + env-backed Ed25519 key rotation)", async () => {
    // Worker A & Worker B issued under v1
    const workerA = await createOnboardedWorker({ fullName: "Pranab Gogoi" });
    const workerB = await createOnboardedWorker({ fullName: "Ranjit Bora" });

    // Rotate active signing key to v2
    process.env.ACTIVE_SIGNING_KEY_VERSION = "v2";

    // Worker A checks credential status -> sees needsRotation: true while v1 still verifies
    __setTestSession(workerA.session);
    const statusRes = await workerCredentialGetRoute();
    const statusJson = await statusRes.json();
    assert.equal(statusRes.status, 200);
    assert.equal(statusJson.data.credential.keyVersion, "v1");
    assert.equal(statusJson.data.credential.activeKeyVersion, "v2");
    assert.equal(statusJson.data.credential.needsRotation, true);

    // Worker A rotates their credential to v2
    const rotateRes = await workerCredentialPostRoute(
      makeJsonReq("http://localhost:3000/api/worker/credential", "POST", {})
    );
    const rotateJson = await rotateRes.json();
    assert.equal(rotateRes.status, 200);
    assert.equal(rotateJson.data.rotated, true);
    assert.equal(rotateJson.data.previousKeyVersion, "v1");
    assert.equal(rotateJson.data.newKeyVersion, "v2");
    assert.equal(rotateJson.data.credential.needsRotation, false);

    // Revoke v1 globally -> Worker B (still on v1) fails closed as revoked; Worker A (on v2) stays valid!
    process.env.REVOKED_SIGNING_KEY_VERSIONS = "v1";

    const verA = await CredentialService.verifyPublicCredential(workerA.profile.registryId);
    assert.equal(verA.isValid, true);
    assert.equal(verA.credential?.keyVersion, "v2");

    const verB = await CredentialService.verifyPublicCredential(workerB.profile.registryId);
    assert.equal(verB.isValid, false);
    assert.equal(verB.status, "revoked");

    // Env-backed Ed25519 asymmetric key rotation & revocation check
    const { privateKey } = crypto.generateKeyPairSync("ed25519");
    process.env.CREDENTIAL_ED25519_PRIVATE_KEY_V2 = privateKey.export({
      type: "pkcs8",
      format: "pem",
    }) as string;

    const edPayload: CanonicalCredentialPayload = {
      registryId: "IN-AS-2026-ED25-KS",
      workerProfileId: workerA.profile.id,
      fullName: "Pranab Gogoi",
      primaryTrade: "Residential Electrician",
      category: "Electrical",
      nsqfLevel: null,
      issuer: "KAAMSETU National Workforce Trust Protocol",
      issuedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      status: "active",
      keyVersion: "v2",
    };
    const edSigned = signEd25519Credential(edPayload, { keyVersion: "v2" });
    const edValid = verifyEd25519Credential(edPayload, edSigned.signature, { keyVersion: "v2" });
    assert.equal(edValid.isValid, true);
    assert.equal(edValid.status, "active");

    process.env.REVOKED_SIGNING_KEY_VERSIONS = "v1,v2";
    const edRevoked = verifyEd25519Credential(edPayload, edSigned.signature, { keyVersion: "v2" });
    assert.equal(edRevoked.isValid, false);
    assert.equal(edRevoked.status, "revoked");
  });

  test("4. Unpublished workers are strictly excluded from public discovery & QR verification; public payloads never leak private fields", async () => {
    const worker = await createOnboardedWorker({
      fullName: "Nitul Sarmah UniqueWorker",
      isPublished: true,
    });

    // While published: visible in GET /api/workers with zero private fields
    const pubSearchRes = await publicWorkersGetRoute(
      new NextRequest("http://localhost:3000/api/workers?search=Nitul%20Sarmah%20UniqueWorker")
    );
    assert.equal(pubSearchRes.status, 200);
    const pubSearchJson = await pubSearchRes.json();
    const foundPublished = pubSearchJson.data.find(
      (w: { registry_id: string }) => w.registry_id === worker.profile.registryId
    );
    assert.ok(foundPublished, "Published worker must appear in public discovery");
    assert.equal("user_id" in foundPublished, false, "user_id must never leak publicly");
    assert.equal("phone" in foundPublished, false, "phone must never leak publicly");
    assert.equal("email" in foundPublished, false, "email must never leak publicly");
    assert.equal("password_hash" in foundPublished, false);

    // Switch worker to Private Mode
    __setTestSession(worker.session);
    const unpubRes = await workerProfilePatchRoute(
      makeJsonReq("http://localhost:3000/api/worker/profile", "PATCH", {
        id: worker.profile.id,
        is_published: false,
      })
    );
    assert.equal(unpubRes.status, 200);

    // Must be completely invisible in public discovery
    const privSearchRes = await publicWorkersGetRoute(
      new NextRequest("http://localhost:3000/api/workers?search=Nitul%20Sarmah%20UniqueWorker")
    );
    const privSearchJson = await privSearchRes.json();
    const foundPrivate = privSearchJson.data.find(
      (w: { registry_id: string }) => w.registry_id === worker.profile.registryId
    );
    assert.equal(foundPrivate, undefined, "Unpublished worker MUST NOT appear in /api/workers");

    // Must return HTTP 403 privacy guard with zero PII on /api/verify/[registryId]
    const verifyPrivRes = await publicVerifyRoute(
      new NextRequest(`http://localhost:3000/api/verify/${worker.profile.registryId}`),
      { params: Promise.resolve({ registryId: worker.profile.registryId }) }
    );
    assert.equal(verifyPrivRes.status, 403);
    const verifyPrivJson = await verifyPrivRes.json();
    assert.equal(verifyPrivJson.data.status, "private");
    assert.equal(verifyPrivJson.data.worker, null);
    assert.equal(verifyPrivJson.data.credential, null);
  });

  test("5. Profile editing, honest self-declared skill CRUD, magic-byte upload security, portfolio persistence & cross-worker 403 isolation", async () => {
    const workerA = await createOnboardedWorker({ fullName: "Kamal Medhi" });
    const workerB = await createOnboardedWorker({ fullName: "Suresh Nath" });

    // Edit Worker A profile (occupation, rates, radius, availability, languages)
    __setTestSession(workerA.session);
    const editRes = await workerProfilePatchRoute(
      makeJsonReq("http://localhost:3000/api/worker/profile", "PATCH", {
        id: workerA.profile.id,
        occupation: "Industrial Solar Technician",
        headline: "Industrial Solar & Earthing Specialist",
        daily_rate_min: 1100,
        daily_rate_max: 1700,
        service_radius_km: 45,
        availability_status: "on_site",
        languages: ["Assamese", "Hindi", "Bengali"],
      })
    );
    assert.equal(editRes.status, 200);

    // Invalid rate range rejected (400)
    const badRateRes = await workerProfilePatchRoute(
      makeJsonReq("http://localhost:3000/api/worker/profile", "PATCH", {
        id: workerA.profile.id,
        daily_rate_min: 2000,
        daily_rate_max: 1000,
      })
    );
    assert.equal(badRateRes.status, 400);

    // Cross-worker profile edit rejected (403)
    const crossEditRes = await workerProfilePatchRoute(
      makeJsonReq("http://localhost:3000/api/worker/profile", "PATCH", {
        id: workerB.profile.id,
        headline: "Hijacked headline attempt",
      })
    );
    assert.equal(crossEditRes.status, 403);

    // Add self-declared skill (attempting to smuggle digilocker_verified is ignored)
    const addSkillRes = await workerSkillsPostRoute(
      makeJsonReq("http://localhost:3000/api/worker/skills", "POST", {
        worker_profile_id: workerA.profile.id,
        name: "Inverter Surge Earthing",
        category: "Solar",
        years_practiced: 4,
        verification_type: "digilocker_verified",
      })
    );
    assert.equal(addSkillRes.status, 200);
    const addSkillJson = await addSkillRes.json();
    assert.equal(addSkillJson.data.verificationType, "self_declared");
    const addedSkillId = addSkillJson.data.id as string;

    // Cross-worker skill deletion rejected (403)
    __setTestSession(workerB.session);
    const crossSkillDel = await workerSkillsDeleteRoute(
      new NextRequest(`http://localhost:3000/api/worker/skills?id=${encodeURIComponent(addedSkillId)}`, {
        method: "DELETE",
      })
    );
    assert.equal(crossSkillDel.status, 403);

    // Secure avatar upload (valid PNG accepted, spoofed JPEG header & SVG rejected)
    __setTestSession(workerA.session);
    const validAvatarForm = new FormData();
    validAvatarForm.append(
      "file",
      new File([VALID_PNG_BYTES], "portrait.png", { type: "image/png" })
    );
    validAvatarForm.append("workerProfileId", workerA.profile.id);
    validAvatarForm.append("kind", "avatar");
    const avatarUploadRes = await workerUploadRoute(
      new NextRequest("http://localhost:3000/api/worker/portfolio/upload", {
        method: "POST",
        body: validAvatarForm,
      })
    );
    assert.equal(avatarUploadRes.status, 200);
    const avatarUploadJson = await avatarUploadRes.json();
    assert.ok(String(avatarUploadJson.data.publicUrl).startsWith("data:image/png;base64,"));

    const spoofedForm = new FormData();
    spoofedForm.append(
      "file",
      new File([Buffer.from("not-really-a-jpeg-header-bytes")], "fake.jpg", {
        type: "image/jpeg",
      })
    );
    spoofedForm.append("workerProfileId", workerA.profile.id);
    const spoofedRes = await workerUploadRoute(
      new NextRequest("http://localhost:3000/api/worker/portfolio/upload", {
        method: "POST",
        body: spoofedForm,
      })
    );
    assert.equal(spoofedRes.status, 400);

    const svgForm = new FormData();
    svgForm.append(
      "file",
      new File([Buffer.from("<svg><script>alert(1)</script></svg>")], "xss.svg", {
        type: "image/svg+xml",
      })
    );
    svgForm.append("workerProfileId", workerA.profile.id);
    const svgRes = await workerUploadRoute(
      new NextRequest("http://localhost:3000/api/worker/portfolio/upload", {
        method: "POST",
        body: svgForm,
      })
    );
    assert.equal(svgRes.status, 400);

    // Portfolio item create, persistence check, cross-worker delete blocked (403), owner delete works
    const portCreateRes = await workerPortfolioPostRoute(
      makeJsonReq("http://localhost:3000/api/worker/portfolio", "POST", {
        worker_profile_id: workerA.profile.id,
        title: "Guwahati Commercial Inverter Earthing",
        category: "Solar",
        image_url: avatarUploadJson.data.publicUrl,
        description: "Copper earthing pit and 10kVA inverter installation.",
      })
    );
    assert.equal(portCreateRes.status, 200);
    const portCreateJson = await portCreateRes.json();
    const portfolioId = portCreateJson.data.id as string;

    const reloaded = await getWorkerDashboardData(workerA.profile.slug);
    assert.equal(reloaded.profile.occupation, "Industrial Solar Technician");
    assert.equal(reloaded.profile.serviceRadiusKm, 45);
    assert.equal(reloaded.profile.availabilityStatus, "on_site");
    assert.ok(reloaded.profile.avatarUrl?.startsWith("data:image/png;base64,"));
    assert.equal(reloaded.skills.some((s) => s.name === "Inverter Surge Earthing"), true);
    assert.equal(reloaded.portfolio.some((p) => p.id === portfolioId), true);

    __setTestSession(workerB.session);
    const crossPortDel = await workerPortfolioDeleteRoute(
      new NextRequest(`http://localhost:3000/api/worker/portfolio?id=${encodeURIComponent(portfolioId)}`, {
        method: "DELETE",
      })
    );
    assert.equal(crossPortDel.status, 403);

    __setTestSession(workerA.session);
    const ownerPortDel = await workerPortfolioDeleteRoute(
      new NextRequest(`http://localhost:3000/api/worker/portfolio?id=${encodeURIComponent(portfolioId)}`, {
        method: "DELETE",
      })
    );
    assert.equal(ownerPortDel.status, 200);
    const afterDel = await getWorkerDashboardData(workerA.profile.slug);
    assert.equal(afterDel.portfolio.some((p) => p.id === portfolioId), false);
  });

  test("6. Worker booking completion updates real earnings & payouts with permanent platform_commission_amount = 0.00", async () => {
    const worker = await createOnboardedWorker({ fullName: "Hiren Barman" });

    // Before any completed booking, payouts must be 0 (never fake ₹1,850!)
    __setTestSession(worker.session);
    const emptyPayoutRes = await workerPayoutsGetRoute(
      new NextRequest("http://localhost:3000/api/worker/payouts")
    );
    assert.equal(emptyPayoutRes.status, 200);
    const emptyPayoutJson = await emptyPayoutRes.json();
    assert.equal(emptyPayoutJson.payouts.length, 0);
    assert.equal(emptyPayoutJson.platformCommissionAmount, 0);

    // Seed a real customer booking assigned to this worker
    const nowIso = new Date().toISOString();
    const bookingId = crypto.randomUUID();
    localDemoStore.saveBooking({
      id: bookingId,
      booking_reference: "BK-2026-P10-001",
      customer_id: crypto.randomUUID(),
      worker_profile_id: worker.profile.id,
      service_title: "3-Phase Distribution Board Rewiring",
      description: "Replace MCBs and test earthing.",
      location_address: "Zoo Road, Guwahati",
      location_city: "Guwahati",
      location_pincode: "781003",
      scheduled_start: nowIso,
      scheduled_end: null,
      estimated_cost: 2400,
      final_cost: null,
      status: "requested",
      cancellation_reason: null,
      created_at: nowIso,
      updated_at: nowIso,
    });

    // Accept booking -> confirmed
    const acceptRes = await workerBookingPatchRoute(
      makeJsonReq(`http://localhost:3000/api/worker/bookings/${bookingId}`, "PATCH", {
        status: "confirmed",
      }),
      { params: Promise.resolve({ id: bookingId }) }
    );
    assert.equal(acceptRes.status, 200);

    // Complete booking -> completed
    const completeRes = await workerBookingPatchRoute(
      makeJsonReq(`http://localhost:3000/api/worker/bookings/${bookingId}`, "PATCH", {
        status: "completed",
      }),
      { params: Promise.resolve({ id: bookingId }) }
    );
    assert.equal(completeRes.status, 200);

    // Verify real payout & zero commission
    const payoutRes = await workerPayoutsGetRoute(
      new NextRequest("http://localhost:3000/api/worker/payouts")
    );
    assert.equal(payoutRes.status, 200);
    const payoutJson = await payoutRes.json();
    assert.equal(payoutJson.payouts.length, 1);
    assert.equal(payoutJson.payouts[0].actualPayoutAmount, 2400);
    assert.equal(payoutJson.payouts[0].platformCommissionAmount, 0);
    assert.equal(payoutJson.platformCommissionAmount, 0);

    // Verify completed booking populates real work history in worker dashboard
    const dashData = await getWorkerDashboardData(worker.profile.slug);
    assert.equal(dashData.bookings.length, 1);
    assert.equal(dashData.bookings[0].status, "completed");
    assert.equal(dashData.workRecords.length, 1);
    assert.equal(dashData.workRecords[0].projectTitle, "3-Phase Distribution Board Rewiring");
  });

  test("7. Phase 10 UI components enforce anti-slop governance (zero rounded-xl/2xl/3xl, zero legacy kaamsetu.in, zero fake demo baseline)", () => {
    const root = process.cwd();
    const filesToAudit = [
      "src/components/dashboard/analytics-overview.tsx",
      "src/components/dashboard/identity-widget.tsx",
      "src/components/dashboard/dashboard-header.tsx",
      "src/components/dashboard/profile-editor-modal.tsx",
      "src/components/dashboard/skills-manager.tsx",
      "src/components/dashboard/portfolio-manager.tsx",
      "src/components/dashboard/job-requests.tsx",
      "src/components/dashboard/availability-settings.tsx",
      "src/components/dashboard/work-history-view.tsx",
      "src/components/dashboard/reviews-view.tsx",
      "src/components/dashboard/worker-dashboard-container.tsx",
      "src/components/profile/profile-hero.tsx",
      "src/components/profile/profile-skills.tsx",
      "src/components/profile/profile-services.tsx",
      "src/components/profile/profile-portfolio.tsx",
      "src/components/profile/qr-dialog.tsx",
      "src/app/verify/[registryId]/page.tsx",
    ];

    for (const rel of filesToAudit) {
      const content = fs.readFileSync(path.join(root, rel), "utf8");
      assert.equal(
        /\brounded-(xl|2xl|3xl)\b/.test(content),
        false,
        `${rel} contains forbidden rounded-xl/2xl/3xl`
      );
      assert.equal(
        content.includes("https://kaamsetu.in"),
        false,
        `${rel} contains legacy https://kaamsetu.in URL`
      );
      assert.equal(
        content.includes("DEMO SIMULATION BASELINE"),
        false,
        `${rel} contains fake DEMO SIMULATION BASELINE copy`
      );
      assert.equal(
        content.includes("ACTIVE VERIFIED"),
        false,
        `${rel} contains hardcoded ACTIVE VERIFIED claim`
      );
    }
  });
});
