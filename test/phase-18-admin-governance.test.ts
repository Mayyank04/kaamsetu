/**
 * KAAMSETU 2.0 — Phase 18 Automated Test Suite
 * Administration, Support & Operational Governance
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";

import {
  assertDistinctAdminApprovers,
  assertMandatoryAdminReason,
  computeAdminAuditDigest,
  escapeSafeCsvCell,
  maskEmailForAdminExport,
  maskPhoneForAdminExport,
  redactAdminExportRecord,
  requiresDualApproval,
  serializeRedactedCsv,
  validateAdminAccountAction,
  verifyAdminAuditChain,
} from "../src/server/domain/admin-governance-rules";
import {
  __setTestSession,
  type AuthenticatedUser,
  getDashboardPathForRole,
  requireAdminMfaVerified,
} from "../src/lib/auth/server";
import { localDemoStore } from "../src/lib/demo/local-demo-store";
import { GET as getAdminOverview } from "../src/app/api/admin/overview/route";
import { GET as getAdminUsers, POST as postAdminUsers } from "../src/app/api/admin/users/route";
import { POST as postAdminModeration } from "../src/app/api/admin/moderation/route";
import { POST as postAdminSupport } from "../src/app/api/admin/support/route";
import { POST as postAdminGovernance } from "../src/app/api/admin/governance/route";
import { GET as getAdminAudit } from "../src/app/api/admin/audit/route";
import { GET as getAdminExports } from "../src/app/api/admin/exports/route";
import { GET as getOpsDashboard } from "../src/app/api/governance/operations-dashboard/route";
import { GET as getEcosystemObs } from "../src/app/api/observability/ecosystem-dashboard/route";

function makeReq(url: string, method = "GET", body?: Record<string, unknown>) {
  return new NextRequest(url, {
    method,
    headers: { "Content-Type": "application/json", Origin: "http://localhost:3000" },
    body: body ? JSON.stringify(body) : undefined,
  });
}

function makeUser(overrides: Partial<AuthenticatedUser>): AuthenticatedUser {
  return {
    id: overrides.id || "u-p18-default",
    email: overrides.email ?? "user@example.com",
    fullName: overrides.fullName || "Test User",
    role: overrides.role || "worker",
    phone: overrides.phone || "+919864180000",
    isPhoneVerified: true,
    phoneVerificationStatus: "sandbox_verified",
    mfaEnabled: overrides.mfaEnabled ?? false,
    mfaVerified: overrides.mfaVerified ?? false,
    isDemo: true,
    ...overrides,
  };
}

const adminPrimary = makeUser({
  id: "admin-p18-primary",
  role: "admin",
  fullName: "Primary Admin",
  mfaEnabled: true,
  mfaVerified: true,
});

const adminSecondary = makeUser({
  id: "admin-p18-secondary",
  role: "admin",
  fullName: "Secondary Admin",
  mfaEnabled: true,
  mfaVerified: true,
});

const adminWithoutMfa = makeUser({
  id: "admin-p18-nomfa",
  role: "admin",
  fullName: "Unenrolled Admin",
  mfaEnabled: false,
  mfaVerified: false,
});

const workerUser = makeUser({
  id: "worker-p18-user",
  role: "worker",
  fullName: "Ratan Das",
  phone: "+919864180099",
});

function seedDemoFixtures() {
  const nowIso = new Date().toISOString();
  localDemoStore.saveAccount({
    id: adminPrimary.id,
    email: "admin1@kaamsetu.internal",
    email_verified: true,
    full_name: adminPrimary.fullName,
    phone: "+919864180001",
    role: "admin",
    password_hash: "scrypt$fake$secret_should_never_export",
    account_status: "active",
    phone_verification_status: "sandbox_verified",
    verification_method: "sandbox_otp",
    phone_verified: true,
    is_demo_account: true,
    mfa_enabled: true,
    mfa_encrypted_secret: "enc:totp_secret_must_never_leak",
    created_at: nowIso,
    updated_at: nowIso,
  });
  localDemoStore.saveAccount({
    id: adminSecondary.id,
    email: "admin2@kaamsetu.internal",
    email_verified: true,
    full_name: adminSecondary.fullName,
    phone: "+919864180002",
    role: "admin",
    password_hash: "scrypt$fake$secret2",
    account_status: "active",
    phone_verification_status: "sandbox_verified",
    verification_method: "sandbox_otp",
    phone_verified: true,
    is_demo_account: true,
    mfa_enabled: true,
    created_at: nowIso,
    updated_at: nowIso,
  });
  localDemoStore.saveAccount({
    id: workerUser.id,
    email: "ratan.das@example.com",
    email_verified: false,
    full_name: workerUser.fullName,
    phone: "+919864180099",
    role: "worker",
    password_hash: "scrypt$fake$worker_secret",
    account_status: "active",
    phone_verification_status: "sandbox_verified",
    verification_method: "sandbox_otp",
    phone_verified: true,
    is_demo_account: true,
    created_at: nowIso,
    updated_at: nowIso,
  });
  localDemoStore.saveWorkerProfile({
    id: "wp-p18-01",
    user_id: workerUser.id,
    registry_id: "IN-AS-2026-1801-KS",
    slug: "ratan-das-p18",
    full_name: workerUser.fullName,
    occupation: "Electrician",
    category: "Electrical",
    category_slug: "electrical",
    headline: "Residential Electrician",
    bio: "Licensed residential wiring specialist in Guwahati.",
    years_experience: 6,
    daily_rate_min: 800,
    daily_rate_max: 1200,
    city: "Guwahati",
    state: "Assam",
    district: "Kamrup Metropolitan",
    locality: "Dispur",
    pincode: "781006",
    languages: ["Assamese", "Hindi"],
    skills: [],
    work_records: [],
    portfolio_items: [],
    reviews: [],
    equipment_handled: [],
    kaamscore: 72,
    kaamscore_level: 3,
    is_published: true,
    availability_status: "available",
    phone_verification_status: "sandbox_verified",
    is_dispatch_eligible: true,
    profile_type: "worker",
    created_at: nowIso,
    updated_at: nowIso,
  });
}

test("1. Pure admin governance rules: mandatory reasons, dual approval, hash chain, PII redaction & CSV formula defense", () => {
  assert.throws(() => assertMandatoryAdminReason("too short"), /MANDATORY_REASON_REQUIRED/);
  assert.equal(assertMandatoryAdminReason("  Valid detailed reason for audit  "), "Valid detailed reason for audit");

  assert.throws(() => assertDistinctAdminApprovers("adm-1", "adm-1"), /DUAL_APPROVAL_SELF_APPROVAL_BLOCKED/);
  assert.doesNotThrow(() => assertDistinctAdminApprovers("adm-1", "adm-2"));

  assert.equal(requiresDualApproval({ flagKey: "live_payment_gateway_activation" }), true);
  assert.equal(requiresDualApproval({ flagKey: "voice_onboarding" }), false);

  // Account action rules block self-suspension & deleted-account reinstatement
  assert.equal(
    validateAdminAccountAction({
      actorAdminId: "adm-1",
      targetUserId: "adm-1",
      currentStatus: "active",
      action: "suspend",
    }).allowed,
    false
  );
  assert.equal(
    validateAdminAccountAction({
      actorAdminId: "adm-1",
      targetUserId: "u-2",
      currentStatus: "deleted",
      action: "reinstate",
    }).allowed,
    false
  );

  // SHA-256 hash chain detects tampering
  const d1 = computeAdminAuditDigest({
    actorUserId: "adm-1",
    actorRole: "admin",
    mfaVerified: true,
    action: "account_suspended",
    targetType: "user",
    targetId: "u-2",
    reason: "Confirmed impersonation report",
    createdAt: "2026-12-27T10:00:00.000Z",
    prevEntryDigest: null,
  });
  const d2 = computeAdminAuditDigest({
    actorUserId: "adm-1",
    actorRole: "admin",
    mfaVerified: true,
    action: "account_reinstated",
    targetType: "user",
    targetId: "u-2",
    reason: "Identity verified with field coordinator",
    createdAt: "2026-12-27T11:00:00.000Z",
    prevEntryDigest: d1,
  });

  const validChain = verifyAdminAuditChain([
    {
      id: "e1",
      actorUserId: "adm-1",
      actorRole: "admin",
      mfaVerified: true,
      action: "account_suspended",
      targetType: "user",
      targetId: "u-2",
      reason: "Confirmed impersonation report",
      createdAt: "2026-12-27T10:00:00.000Z",
      prevEntryDigest: null,
      entryDigest: d1,
    },
    {
      id: "e2",
      actorUserId: "adm-1",
      actorRole: "admin",
      mfaVerified: true,
      action: "account_reinstated",
      targetType: "user",
      targetId: "u-2",
      reason: "Identity verified with field coordinator",
      createdAt: "2026-12-27T11:00:00.000Z",
      prevEntryDigest: d1,
      entryDigest: d2,
    },
  ]);
  assert.equal(validChain.valid, true);

  const tamperedChain = verifyAdminAuditChain([
    {
      id: "e1",
      actorUserId: "adm-1",
      actorRole: "admin",
      mfaVerified: true,
      action: "account_suspended",
      targetType: "user",
      targetId: "u-2",
      reason: "TAMPERED REASON",
      createdAt: "2026-12-27T10:00:00.000Z",
      prevEntryDigest: null,
      entryDigest: d1,
    },
  ]);
  assert.equal(tamperedChain.valid, false);
  assert.equal(tamperedChain.brokenAtId, "e1");

  // Redaction strips secrets and masks phone/email; CSV neutralizes formula injection
  assert.equal(maskPhoneForAdminExport("+919864180099"), "+••-••••••0099");
  assert.equal(maskEmailForAdminExport("ratan.das@example.com"), "ra***@example.com");
  const redacted = redactAdminExportRecord({
    id: "u1",
    full_name: "=CMD|' /C calc'!A0",
    phone: "+919864180099",
    email: "ratan.das@example.com",
    password_hash: "secret_hash",
    mfa_encrypted_secret: "totp_secret",
    aadhaar_hash: "aadhaar_raw",
  });
  assert.equal("password_hash" in redacted, false);
  assert.equal("mfa_encrypted_secret" in redacted, false);
  assert.equal("aadhaar_hash" in redacted, false);
  assert.equal(redacted.phone, "+••-••••••0099");
  assert.equal(escapeSafeCsvCell("=SUM(A1:A2)"), "'=SUM(A1:A2)");
  const csv = serializeRedactedCsv([redacted]);
  assert.match(csv, /'=CMD/);
});

test("2. Admin authorization, MFA verification enforcement & privilege escalation defense", async () => {
  assert.equal(getDashboardPathForRole("admin"), "/admin/dashboard");

  // Unauthenticated -> 401
  __setTestSession(null);
  assert.equal((await getAdminOverview()).status, 401);

  // Non-admin worker -> 403 on all admin routes
  __setTestSession(workerUser);
  assert.equal((await getAdminOverview()).status, 403);
  assert.equal((await getAdminUsers(makeReq("http://localhost:3000/api/admin/users"))).status, 403);
  assert.equal((await getAdminAudit(makeReq("http://localhost:3000/api/admin/audit"))).status, 403);
  assert.equal(
    (await getAdminExports(makeReq("http://localhost:3000/api/admin/exports?dataset=users&reason=unauthorized+probe"))).status,
    403
  );

  // Admin WITHOUT enrolled/verified MFA -> 403 ADMIN_MFA_REQUIRED!
  __setTestSession(adminWithoutMfa);
  await assert.rejects(() => requireAdminMfaVerified(), { statusCode: 403 });
  assert.equal((await getAdminOverview()).status, 403);

  // Admin WITH verified MFA -> 200
  __setTestSession(adminPrimary);
  assert.equal((await getAdminOverview()).status, 200);
  __setTestSession(null);
});

test("3. Full admin governance workflows: suspend/reinstate, moderation, incident lifecycle, dual approval & redacted export", async () => {
  seedDemoFixtures();
  __setTestSession(adminPrimary);

  // Short reason (< 10 chars) rejected with 400
  const badReasonRes = await postAdminUsers(
    makeReq("http://localhost:3000/api/admin/users", "POST", {
      targetType: "user",
      targetId: workerUser.id,
      action: "suspend",
      reason: "bad",
    })
  );
  assert.equal(badReasonRes.status, 400);

  // Suspend -> Reinstate worker account with mandatory reason
  const suspRes = await postAdminUsers(
    makeReq("http://localhost:3000/api/admin/users", "POST", {
      targetType: "user",
      targetId: workerUser.id,
      action: "suspend",
      reason: "Suspending account pending verification of duplicate phone report",
    })
  );
  assert.equal(suspRes.status, 200);
  assert.equal(localDemoStore.findAccountById(workerUser.id)?.account_status, "suspended");

  const reinRes = await postAdminUsers(
    makeReq("http://localhost:3000/api/admin/users", "POST", {
      targetType: "user",
      targetId: workerUser.id,
      action: "reinstate",
      reason: "Identity verified directly with field coordinator — reinstating account",
    })
  );
  assert.equal(reinRes.status, 200);
  assert.equal(localDemoStore.findAccountById(workerUser.id)?.account_status, "active");

  // Worker profile moderation (unpublish -> republish)
  const unpubRes = await postAdminModeration(
    makeReq("http://localhost:3000/api/admin/moderation", "POST", {
      targetType: "worker_profile",
      targetId: "wp-p18-01",
      action: "unpublish",
      reason: "Temporarily hiding profile during safety complaint investigation",
    })
  );
  assert.equal(unpubRes.status, 200);
  assert.equal(localDemoStore.findWorkerProfileBySlugOrId("wp-p18-01")?.is_published, false);

  // Security incident create & advance stage (detected -> triaged)
  const incCreate = await postAdminSupport(
    makeReq("http://localhost:3000/api/admin/support", "POST", {
      queueType: "security_incident_create",
      title: "Suspicious OTP velocity spike detected",
      incidentType: "credential_fraud",
      severity: "high",
      notificationRequired: false,
      reason: "Opening formal incident after elevated OTP rate-limit alerts",
    })
  );
  assert.equal(incCreate.status, 200);
  const incJson = await incCreate.json();
  const incidentId = incJson.data.incident.id;

  const incTriage = await postAdminSupport(
    makeReq("http://localhost:3000/api/admin/support", "POST", {
      queueType: "security_incident_progress",
      incidentId,
      toStage: "triaged",
      containmentSteps: "Confirmed rate limiter blocked automated requests cleanly",
      reason: "Triaged incident and verified no accounts were compromised",
    })
  );
  assert.equal(incTriage.status, 200);

  // High-impact feature flag automatically creates pending Dual Approval instead of toggling directly!
  const critFlagRes = await postAdminGovernance(
    makeReq("http://localhost:3000/api/admin/governance", "POST", {
      kind: "feature_flag",
      flagKey: "emergency_registration_freeze",
      isEnabled: true,
      reason: "Requesting temporary registration freeze for incident containment drill",
    })
  );
  assert.equal(critFlagRes.status, 200);
  const critJson = await critFlagRes.json();
  assert.equal(critJson.data.status, "pending_dual_approval");
  assert.equal(localDemoStore.findFeatureFlag("emergency_registration_freeze")?.is_enabled, false);
  const approvalId = critJson.data.dualApprovalRequest.id;

  // Primary admin attempting self-approval MUST BE BLOCKED (403)!
  const selfApproveRes = await postAdminGovernance(
    makeReq("http://localhost:3000/api/admin/governance", "POST", {
      kind: "dual_approval_decide",
      approvalId,
      decision: "approved",
      reason: "Attempting unauthorized self approval by primary admin",
    })
  );
  assert.equal(selfApproveRes.status, 403);
  assert.equal(localDemoStore.findFeatureFlag("emergency_registration_freeze")?.is_enabled, false);

  // Distinct Secondary MFA-verified admin approves -> executes change!
  __setTestSession(adminSecondary);
  const secondApproveRes = await postAdminGovernance(
    makeReq("http://localhost:3000/api/admin/governance", "POST", {
      kind: "dual_approval_decide",
      approvalId,
      decision: "approved",
      reason: "Independent secondary administrator verified containment drill justification",
    })
  );
  assert.equal(secondApproveRes.status, 200);
  assert.equal(localDemoStore.findFeatureFlag("emergency_registration_freeze")?.is_enabled, true);

  // Redacted CSV export strips password_hash & masks phone/email and logs audit entry
  const csvRes = await getAdminExports(
    makeReq(
      "http://localhost:3000/api/admin/exports?dataset=users&format=csv&reason=Quarterly+governance+audit+review"
    )
  );
  assert.equal(csvRes.status, 200);
  const csvText = await csvRes.text();
  assert.equal(csvText.includes("secret_should_never_export"), false);
  assert.equal(csvText.includes("+919864180099"), false);
  assert.match(csvText, /\+••-••••••0099/);

  // Audit log query returns verified intact SHA-256 chain
  const auditRes = await getAdminAudit(makeReq("http://localhost:3000/api/admin/audit"));
  assert.equal(auditRes.status, 200);
  const auditJson = await auditRes.json();
  assert.equal(auditJson.data.chainIntegrity.valid, true);
  assert.ok(auditJson.data.totalCount >= 7);

  __setTestSession(null);
});

test("4. Production governance & observability APIs contain zero fabricated benchmarks or fake worker counts", async () => {
  __setTestSession(adminPrimary);
  const obsRes = await getEcosystemObs();
  assert.equal(obsRes.status, 200);
  const obsJson = await obsRes.json();
  assert.equal(obsJson.containsSimulatedData, false);
  const obsStr = JSON.stringify(obsJson);
  assert.equal(obsStr.includes("p95LatencyMs"), false);
  assert.equal(obsStr.includes("Brahmaputra Infrastructure"), false);

  const opsRes = await getOpsDashboard(makeReq("http://localhost:3000/api/governance/operations-dashboard"));
  const opsStr = await opsRes.text();
  assert.equal(opsStr.includes("1450"), false);
  assert.equal(opsStr.includes("Rajesh Baruah"), false);
  __setTestSession(null);

  // Static check: DESIGN.md v3.0 forbids rounded-xl/2xl/3xl in admin console
  const consoleSrc = fs.readFileSync(
    path.join(process.cwd(), "src/components/admin/admin-governance-console.tsx"),
    "utf8"
  );
  assert.equal(/rounded-(xl|2xl|3xl)/.test(consoleSrc), false);
});
