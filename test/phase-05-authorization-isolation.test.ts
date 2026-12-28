/**
 * KAAMSETU 2.0 — PHASE 05: RBAC, OBJECT-LEVEL AUTHORIZATION & MULTI-TENANT ISOLATION SUITE
 *
 * Verifies horizontal and vertical privilege escalation defenses and cross-tenant isolation
 * across all six roles (worker, customer, contractor, institution, vendor, admin) + unauthenticated:
 * 1. Authoritative server-side role resolution (zero user_metadata authorization dependency)
 * 2. Hardened ownership guards (no null-tenant or demo bypasses)
 * 3. Institution A vs Institution B isolation (credentials, signatories, cohorts, progress, metrics, outcomes)
 * 4. Contractor A vs Contractor B isolation (cross-region staffing, project crew, payment ledger)
 * 5. ONDC cryptographic Ed25519 verification fail-closed + replay rejection
 * 6. Identity export, consent audit, moderation appeals, and opportunity feedback scoping
 * 7. Bookings anti-self-booking, state-machine transition integrity, and review ownership
 * 8. Worker resource ownership (profile, portfolio, upload, correction, skills, onboarding)
 * 9. Vendor draft isolation & vertical admin escalation defenses (including MFA gate)
 */

import { describe, test, afterEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";

process.env.RATE_LIMIT_HMAC_SECRET =
  process.env.RATE_LIMIT_HMAC_SECRET || "kaamsetu-phase05-test-hmac-secret-32-chars";
process.env.ENABLE_IN_MEMORY_RATE_LIMIT_MOCK = "true";

import {
  __setTestSession,
  __resetTestSession,
  AuthenticatedUser,
  requireAdmin,
  requireOwnedInstitution,
  requireOwnedContractorOrg,
  requireOwnedWorkerProfile,
  requireOwnedVendor,
  requireInstitutionCohortOwnership,
  requireResourceOwnership,
} from "../src/lib/auth/server";
import { localDemoStore } from "../src/lib/demo/local-demo-store";
import { OndcAdapter } from "../src/lib/ecosystem/ondc/ondc-adapter";

// Route handlers under verification
import {
  GET as getInstCredentials,
  POST as postInstCredentials,
  PATCH as patchInstCredentials,
} from "../src/app/api/institution/credentials/route";
import {
  GET as getInstSignatories,
  POST as postInstSignatories,
} from "../src/app/api/institution/signatories/route";
import { GET as getInstCohorts } from "../src/app/api/institution/cohorts/route";
import { POST as postCohortProgress } from "../src/app/api/institution/cohorts/[id]/progress/route";
import { GET as getInstMetrics } from "../src/app/api/institution/metrics/route";
import { POST as postSandboxVerify } from "../src/app/api/institution/sandbox/verify/route";
import {
  GET as getWorkerOutcomes,
  POST as postWorkerOutcomes,
  PATCH as patchWorkerOutcomes,
} from "../src/app/api/worker/outcomes/route";
import {
  GET as getCrossRegionStaffing,
  POST as postCrossRegionStaffing,
} from "../src/app/api/staffing/cross-region/route";
import {
  GET as getProjectCrew,
  POST as postProjectCrew,
  DELETE as deleteProjectCrew,
} from "../src/app/api/contractor/projects/[id]/crew/route";
import {
  GET as getPaymentsLedger,
  POST as postPaymentsLedger,
} from "../src/app/api/payments/ledger/route";
import { POST as postOndcGateway } from "../src/app/api/ecosystem/ondc/route";
import { POST as postIdentityExportV2 } from "../src/app/api/v2/identity/export/route";
import {
  GET as getConsentAudit,
  POST as postConsentAudit,
} from "../src/app/api/worker/consent-audit/route";
import { GET as getModerationAppeals } from "../src/app/api/disputes/moderation/route";
import { GET as getOpportunityFeedback } from "../src/app/api/opportunity/feedback/route";
import { POST as postBookings } from "../src/app/api/bookings/route";
import { PATCH as patchBookingStatus } from "../src/app/api/bookings/[id]/status/route";
import { PATCH as patchWorkerBooking } from "../src/app/api/worker/bookings/[id]/route";
import { POST as postReviews } from "../src/app/api/reviews/route";
import { PATCH as patchWorkerProfile } from "../src/app/api/worker/profile/route";
import {
  POST as postPortfolio,
  DELETE as deletePortfolio,
} from "../src/app/api/worker/portfolio/route";
import { POST as postPortfolioUpload } from "../src/app/api/worker/portfolio/upload/route";
import { POST as postProfileCorrection } from "../src/app/api/worker/profile/correction/route";
import { POST as postWorkerSkill } from "../src/app/api/worker/skills/route";
import { POST as postOnboardingSave } from "../src/app/api/worker/onboarding/save/route";
import {
  GET as getVendorDraft,
  POST as postVendorDraft,
  DELETE as deleteVendorDraft,
} from "../src/app/api/vendor/draft/route";
import { GET as getOpsDashboard } from "../src/app/api/governance/operations-dashboard/route";
import { GET as getRegionsGov } from "../src/app/api/regions/governance/route";
import { GET as getBillingExceptions } from "../src/app/api/billing/exceptions/route";
import { GET as getInstOnboarding } from "../src/app/api/institution/onboarding/route";

const ROOT = process.cwd();

function makeReq(
  url: string,
  method: "GET" | "POST" | "PATCH" | "DELETE" = "GET",
  body?: Record<string, unknown>,
  headers?: Record<string, string>
): NextRequest {
  return new NextRequest(url, {
    method,
    headers: { "Content-Type": "application/json", ...(headers || {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

// Personas
const workerA: AuthenticatedUser = {
  id: "p05-worker-a",
  phone: "+919800000101",
  fullName: "Worker A",
  role: "worker",
  isDemo: true,
  workerProfileId: "w-pro-A",
  slug: "worker-a-guwahati",
};

const workerB: AuthenticatedUser = {
  id: "p05-worker-b",
  phone: "+919800000102",
  fullName: "Worker B",
  role: "worker",
  isDemo: true,
  workerProfileId: "w-pro-B",
  slug: "worker-b-shillong",
};

const workerUnlinked: AuthenticatedUser = {
  id: "p05-worker-unlinked",
  phone: "+919800000103",
  fullName: "Worker Without Profile",
  role: "worker",
  isDemo: true,
  workerProfileId: null,
};

const customerC: AuthenticatedUser = {
  id: "p05-customer-c",
  phone: "+919800000201",
  fullName: "Customer C",
  role: "customer",
  isDemo: true,
};

const customerD: AuthenticatedUser = {
  id: "p05-customer-d",
  phone: "+919800000202",
  fullName: "Customer D",
  role: "customer",
  isDemo: true,
};

const contractorA: AuthenticatedUser = {
  id: "p05-contractor-a",
  phone: "+919800000301",
  fullName: "Contractor A",
  role: "contractor",
  isDemo: true,
  contractorOrgId: "org-contractor-A",
};

const contractorUnlinked: AuthenticatedUser = {
  id: "p05-contractor-unlinked",
  phone: "+919800000302",
  fullName: "Contractor Unlinked",
  role: "contractor",
  isDemo: true,
  contractorOrgId: null,
};

const instA: AuthenticatedUser = {
  id: "p05-inst-a",
  phone: "+919800000401",
  fullName: "Institution A",
  role: "institution",
  isDemo: true,
  institutionId: "inst-A",
};

const instUnlinked: AuthenticatedUser = {
  id: "p05-inst-unlinked",
  phone: "+919800000402",
  fullName: "Institution Unlinked",
  role: "institution",
  isDemo: true,
  institutionId: null,
};

const vendorA: AuthenticatedUser = {
  id: "p05-vendor-a",
  phone: "+919800000501",
  fullName: "Vendor A",
  role: "vendor",
  isDemo: true,
  vendorId: "vendor-A",
};

const adminUnverifiedMfa: AuthenticatedUser = {
  id: "p05-admin-mfa-pending",
  phone: "+919800000901",
  fullName: "Admin Pending MFA",
  role: "admin",
  isDemo: true,
  mfaEnabled: true,
  mfaVerified: false,
};

const adminVerified: AuthenticatedUser = {
  id: "p05-admin-ok",
  phone: "+919800000902",
  fullName: "Admin Verified",
  role: "admin",
  isDemo: true,
  mfaEnabled: true,
  mfaVerified: true,
};

describe("PHASE 05: RBAC, OBJECT-LEVEL AUTHORIZATION & MULTI-TENANT ISOLATION", () => {
  afterEach(() => {
    __resetTestSession();
  });

  describe("1. Authoritative Role Resolution & Zero user_metadata Trust", () => {
    test("1.1 Core auth & middleware files never authorize using client-editable user_metadata", () => {
      const serverTs = fs.readFileSync(path.join(ROOT, "src/lib/auth/server.ts"), "utf8");
      const loginTs = fs.readFileSync(path.join(ROOT, "src/app/api/auth/login/route.ts"), "utf8");
      const middlewareTs = fs.readFileSync(path.join(ROOT, "src/middleware.ts"), "utf8");
      const supaMwTs = fs.readFileSync(path.join(ROOT, "src/lib/supabase/middleware.ts"), "utf8");

      assert.ok(!serverTs.includes("user_metadata?.actual_role"), "server.ts must not trust user_metadata.actual_role");
      assert.ok(!loginTs.includes("meta.actual_role"), "login route must not trust user_metadata.actual_role");
      assert.ok(!middlewareTs.includes("user_metadata?.role"), "middleware.ts must not trust user_metadata.role");
      assert.ok(!supaMwTs.includes("user_metadata:"), "supabase middleware must not mirror role into user_metadata");
    });

    test("1.2 Ownership guards reject null-tenant and cross-tenant callers even in demo mode", async () => {
      // Null tenant IDs must NEVER bypass ownership
      __setTestSession(instUnlinked);
      await assert.rejects(() => requireOwnedInstitution("inst-A"), { statusCode: 403 });
      await assert.rejects(() => requireInstitutionCohortOwnership("cohort-inst-A-1"), { statusCode: 403 });

      __setTestSession(contractorUnlinked);
      await assert.rejects(() => requireOwnedContractorOrg("org-contractor-A"), { statusCode: 403 });

      __setTestSession(workerUnlinked);
      await assert.rejects(() => requireOwnedWorkerProfile("w-pro-A"), { statusCode: 403 });

      // Cross-tenant mismatches must reject
      __setTestSession(instA);
      await assert.rejects(() => requireOwnedInstitution("inst-B"), { statusCode: 403 });
      await assert.rejects(() => requireInstitutionCohortOwnership("cohort-other-1"), { statusCode: 403 });
      await assert.rejects(() => requireInstitutionCohortOwnership("cohort-inst-B-1"), { statusCode: 403 });
      assert.strictEqual((await requireOwnedInstitution("inst-A")).id, instA.id);

      __setTestSession(contractorA);
      await assert.rejects(() => requireOwnedContractorOrg("org-contractor-B"), { statusCode: 403 });
      assert.strictEqual((await requireOwnedContractorOrg("org-contractor-A")).id, contractorA.id);

      __setTestSession(workerA);
      await assert.rejects(() => requireOwnedWorkerProfile("w-pro-B"), { statusCode: 403 });
      await assert.rejects(() => requireResourceOwnership("worker_profiles", "w-pro-B", "worker_profile_id"), { statusCode: 403 });
      assert.strictEqual((await requireOwnedWorkerProfile("w-pro-A")).id, workerA.id);

      __setTestSession(vendorA);
      await assert.rejects(() => requireOwnedVendor("vendor-B"), { statusCode: 403 });
      assert.strictEqual((await requireOwnedVendor("vendor-A")).id, vendorA.id);
    });

    test("1.3 requireAdmin enforces MFA verification when MFA is enabled", async () => {
      __setTestSession(adminUnverifiedMfa);
      await assert.rejects(() => requireAdmin(), { statusCode: 403 });

      __setTestSession(adminVerified);
      assert.strictEqual((await requireAdmin()).id, adminVerified.id);
    });
  });

  describe("2. Institution Multi-Tenant Isolation (Institution A vs Institution B)", () => {
    test("2.1 /api/institution/credentials blocks unauthenticated, wrong roles, cross-institution issuance & revocation", async () => {
      __setTestSession(null);
      assert.strictEqual((await getInstCredentials(makeReq("http://localhost:3000/api/institution/credentials"))).status, 401);

      for (const nonInst of [customerC, contractorA, vendorA]) {
        __setTestSession(nonInst);
        assert.strictEqual(
          (await getInstCredentials(makeReq("http://localhost:3000/api/institution/credentials?institutionId=inst-A"))).status,
          403
        );
        assert.strictEqual(
          (await postInstCredentials(makeReq("http://localhost:3000/api/institution/credentials", "POST", {
            institutionId: "inst-A",
            cohortId: "cohort-inst-A-1",
            workerProfileId: "w-pro-A",
            tradeTitle: "Solar Electrician",
          }))).status,
          403
        );
      }

      // Worker A cannot read Worker B's or Institution A's credentials
      __setTestSession(workerA);
      assert.strictEqual((await getInstCredentials(makeReq("http://localhost:3000/api/institution/credentials?workerProfileId=w-pro-B"))).status, 403);
      assert.strictEqual((await getInstCredentials(makeReq("http://localhost:3000/api/institution/credentials?institutionId=inst-A"))).status, 403);

      // Institution A cannot read, issue, or revoke Institution B's credentials
      __setTestSession(instA);
      assert.strictEqual((await getInstCredentials(makeReq("http://localhost:3000/api/institution/credentials?institutionId=inst-B"))).status, 403);
      assert.strictEqual(
        (await postInstCredentials(makeReq("http://localhost:3000/api/institution/credentials", "POST", {
          institutionId: "inst-B",
          cohortId: "cohort-inst-B-1",
          workerProfileId: "w-pro-A",
          tradeTitle: "Solar Electrician",
        }))).status,
        403
      );
      assert.strictEqual(
        (await postInstCredentials(makeReq("http://localhost:3000/api/institution/credentials", "POST", {
          institutionId: "inst-A",
          cohortId: "cohort-other-99",
          workerProfileId: "w-pro-A",
          tradeTitle: "Solar Electrician",
        }))).status,
        403
      );
      assert.strictEqual(
        (await patchInstCredentials(makeReq("http://localhost:3000/api/institution/credentials", "PATCH", {
          credentialId: "cred-inst-B-001",
          action: "revoke",
          reason: "Unauthorized cross-tenant revoke",
        }))).status,
        403
      );

      // Unlinked institution (institutionId: null) cannot read or mutate
      __setTestSession(instUnlinked);
      assert.strictEqual((await getInstCredentials(makeReq("http://localhost:3000/api/institution/credentials?institutionId=inst-A"))).status, 403);
      assert.strictEqual(
        (await patchInstCredentials(makeReq("http://localhost:3000/api/institution/credentials", "PATCH", {
          credentialId: "cred-inst-A-001",
          action: "suspend",
        }))).status,
        403
      );
    });

    test("2.2 /api/institution/signatories, cohorts, progress & metrics enforce strict institution ownership", async () => {
      // Null institutionId bypass eliminated (SEC-07)
      __setTestSession(instUnlinked);
      assert.strictEqual((await getInstSignatories(makeReq("http://localhost:3000/api/institution/signatories?institutionId=inst-A"))).status, 403);
      assert.strictEqual(
        (await postInstSignatories(makeReq("http://localhost:3000/api/institution/signatories", "POST", {
          institutionId: "inst-A",
          fullName: "Fake Evaluator",
          designation: "Director",
        }))).status,
        403
      );
      assert.strictEqual((await getInstCohorts(makeReq("http://localhost:3000/api/institution/cohorts"))).status, 403);
      assert.strictEqual((await getInstMetrics(makeReq("http://localhost:3000/api/institution/metrics"))).status, 403);

      // Institution A rejected on Institution B resources
      __setTestSession(instA);
      assert.strictEqual((await getInstSignatories(makeReq("http://localhost:3000/api/institution/signatories?institutionId=inst-B"))).status, 403);
      assert.strictEqual((await getInstCohorts(makeReq("http://localhost:3000/api/institution/cohorts?institutionId=inst-B"))).status, 403);
      assert.strictEqual(
        (await postCohortProgress(
          makeReq("http://localhost:3000/api/institution/cohorts/cohort-other-1/progress", "POST", {
            participantId: "part-1",
            moduleName: "Module 1",
          }),
          { params: Promise.resolve({ id: "cohort-other-1" }) }
        )).status,
        403
      );
    });

    test("2.3 /api/worker/outcomes enforces cohort ownership and worker self-sovereignty on consent opt-in", async () => {
      __setTestSession(instA);
      assert.strictEqual((await getWorkerOutcomes(makeReq("http://localhost:3000/api/worker/outcomes"))).status, 400);
      assert.strictEqual((await getWorkerOutcomes(makeReq("http://localhost:3000/api/worker/outcomes?cohortId=cohort-other-1"))).status, 403);
      assert.strictEqual(
        (await postWorkerOutcomes(makeReq("http://localhost:3000/api/worker/outcomes", "POST", {
          cohortId: "cohort-other-1",
          workerProfileId: "w-pro-A",
        }))).status,
        403
      );
      assert.strictEqual(
        (await patchWorkerOutcomes(makeReq("http://localhost:3000/api/worker/outcomes", "PATCH", {
          cohortId: "cohort-other-1",
          workerProfileId: "w-pro-A",
          outcomeTrackingOptedIn: false,
        }))).status,
        403
      );

      // Worker A cannot toggle Worker B's opt-in
      __setTestSession(workerA);
      assert.strictEqual(
        (await patchWorkerOutcomes(makeReq("http://localhost:3000/api/worker/outcomes", "PATCH", {
          workerProfileId: "w-pro-B",
          outcomeTrackingOptedIn: false,
        }))).status,
        403
      );

      // Customer / Contractor / Vendor cannot mutate outcomes
      for (const nonOwner of [customerC, contractorA, vendorA]) {
        __setTestSession(nonOwner);
        assert.strictEqual(
          (await patchWorkerOutcomes(makeReq("http://localhost:3000/api/worker/outcomes", "PATCH", {
            workerProfileId: "w-pro-A",
            outcomeTrackingOptedIn: false,
          }))).status,
          403
        );
      }
    });

    test("2.4 /api/institution/sandbox/verify returns 400 on missing identifier (not 500)", async () => {
      const res = await postSandboxVerify(makeReq("http://localhost:3000/api/institution/sandbox/verify", "POST", {}));
      assert.strictEqual(res.status, 400);
    });
  });

  describe("3. Contractor, Staffing & Project Crew Multi-Tenant Isolation", () => {
    test("3.1 /api/staffing/cross-region blocks non-contractors and cross-org queries/offers", async () => {
      __setTestSession(null);
      assert.strictEqual((await getCrossRegionStaffing(makeReq("http://localhost:3000/api/staffing/cross-region?organizationId=org-contractor-A"))).status, 401);

      for (const wrongRole of [customerC, vendorA, instA]) {
        __setTestSession(wrongRole);
        assert.strictEqual(
          (await getCrossRegionStaffing(makeReq("http://localhost:3000/api/staffing/cross-region?organizationId=org-contractor-A"))).status,
          403
        );
        assert.strictEqual(
          (await postCrossRegionStaffing(makeReq("http://localhost:3000/api/staffing/cross-region", "POST", {
            organizationId: "org-contractor-A",
            workerProfileId: "w-pro-A",
          }))).status,
          403
        );
      }

      // Contractor A cannot read or dispatch offers for Contractor B's org
      __setTestSession(contractorA);
      assert.strictEqual(
        (await getCrossRegionStaffing(makeReq("http://localhost:3000/api/staffing/cross-region?organizationId=org-contractor-B"))).status,
        403
      );
      assert.strictEqual(
        (await postCrossRegionStaffing(makeReq("http://localhost:3000/api/staffing/cross-region", "POST", {
          organizationId: "org-contractor-B",
          workerProfileId: "w-pro-A",
          dailyWage: 1200,
        }))).status,
        403
      );

      // Unlinked contractor cannot dispatch offers
      __setTestSession(contractorUnlinked);
      assert.strictEqual(
        (await postCrossRegionStaffing(makeReq("http://localhost:3000/api/staffing/cross-region", "POST", {
          organizationId: "org-contractor-A",
          workerProfileId: "w-pro-A",
          dailyWage: 1200,
        }))).status,
        403
      );
    });

    test("3.2 /api/contractor/projects/[id]/crew rejects wrong roles and cross-org projects with 404 (no existence leak)", async () => {
      __setTestSession(null);
      assert.strictEqual(
        (await getProjectCrew(makeReq("http://localhost:3000/api/contractor/projects/proj-1/crew"), {
          params: Promise.resolve({ id: "proj-1" }),
        })).status,
        401
      );

      __setTestSession(workerA);
      assert.strictEqual(
        (await getProjectCrew(makeReq("http://localhost:3000/api/contractor/projects/proj-1/crew"), {
          params: Promise.resolve({ id: "proj-1" }),
        })).status,
        403
      );

      __setTestSession(contractorA);
      assert.strictEqual(
        (await getProjectCrew(makeReq("http://localhost:3000/api/contractor/projects/proj-other-99/crew"), {
          params: Promise.resolve({ id: "proj-other-99" }),
        })).status,
        404
      );
      assert.strictEqual(
        (await postProjectCrew(
          makeReq("http://localhost:3000/api/contractor/projects/proj-other-99/crew", "POST", {
            workforceId: "wf-1",
            assignedRole: "Lead Electrician",
          }),
          { params: Promise.resolve({ id: "proj-other-99" }) }
        )).status,
        404
      );
      assert.strictEqual(
        (await deleteProjectCrew(
          makeReq("http://localhost:3000/api/contractor/projects/proj-other-99/crew?assignmentId=assign-1", "DELETE"),
          { params: Promise.resolve({ id: "proj-other-99" }) }
        )).status,
        404
      );
    });
  });

  describe("4. Payment Ledger, Zero Commission & ONDC Ed25519 Fail-Closed Verification", () => {
    test("4.1 /api/payments/ledger blocks unauthorized roles, cross-worker/org queries, and non-zero commission", async () => {
      __setTestSession(null);
      assert.strictEqual((await getPaymentsLedger(makeReq("http://localhost:3000/api/payments/ledger?workerProfileId=w-pro-A"))).status, 401);

      for (const unauthorized of [customerC, vendorA, instA]) {
        __setTestSession(unauthorized);
        assert.strictEqual((await getPaymentsLedger(makeReq("http://localhost:3000/api/payments/ledger?workerProfileId=w-pro-A"))).status, 403);
        assert.strictEqual(
          (await postPaymentsLedger(makeReq("http://localhost:3000/api/payments/ledger", "POST", {
            workerProfileId: "w-pro-A",
            employerDeclaredAmount: 1000,
            workerAgreedAmount: 1000,
            amountInvoiced: 1000,
            amountPaid: 1000,
          }))).status,
          403
        );
      }

      // Worker A cannot read Worker B's ledger or write settlements
      __setTestSession(workerA);
      assert.strictEqual((await getPaymentsLedger(makeReq("http://localhost:3000/api/payments/ledger?workerProfileId=w-pro-B"))).status, 403);
      assert.strictEqual(
        (await postPaymentsLedger(makeReq("http://localhost:3000/api/payments/ledger", "POST", {
          workerProfileId: "w-pro-A",
          employerDeclaredAmount: 1000,
          workerAgreedAmount: 1000,
          amountInvoiced: 1000,
          amountPaid: 1000,
        }))).status,
        403
      );

      // Contractor A cannot query org B or submit non-zero platform commission
      __setTestSession(contractorA);
      assert.strictEqual(
        (await getPaymentsLedger(makeReq("http://localhost:3000/api/payments/ledger?organizationId=org-contractor-B&workerProfileId=w-pro-A"))).status,
        403
      );
      assert.strictEqual(
        (await postPaymentsLedger(makeReq("http://localhost:3000/api/payments/ledger", "POST", {
          contractorOrganizationId: "org-contractor-B",
          workerProfileId: "w-pro-A",
          employerDeclaredAmount: 1000,
          workerAgreedAmount: 1000,
          amountInvoiced: 1000,
          amountPaid: 1000,
          platformCommissionAmount: 0,
        }))).status,
        403
      );
      assert.strictEqual(
        (await postPaymentsLedger(makeReq("http://localhost:3000/api/payments/ledger", "POST", {
          contractorOrganizationId: "org-contractor-A",
          workerProfileId: "w-pro-A",
          employerDeclaredAmount: 1000,
          workerAgreedAmount: 1000,
          amountInvoiced: 1000,
          amountPaid: 1000,
          platformCommissionAmount: 150,
        }))).status,
        400
      );
    });

    test("4.2 /api/ecosystem/ondc fails closed without configured Ed25519 keys, verifies real Ed25519 signatures, and rejects replays", async () => {
      const prevKeys = process.env.ONDC_TRUSTED_PUBLIC_KEYS;
      const prevKey = process.env.ONDC_TRUSTED_PUBLIC_KEY;
      const prevBypass = process.env.ONDC_ALLOW_SANDBOX_SIGNATURE;

      try {
        delete process.env.ONDC_TRUSTED_PUBLIC_KEYS;
        delete process.env.ONDC_TRUSTED_PUBLIC_KEY;
        delete process.env.ONDC_ALLOW_SANDBOX_SIGNATURE;

        const payload = {
          context: {
            domain: "nic2004:services:household",
            country: "IND",
            city: "std:0361",
            action: "search",
            core_version: "1.2.0",
            bap_id: "buyer.example.org",
            bap_uri: "https://buyer.example.org",
            bpp_id: "kaamsetu.org",
            bpp_uri: "https://kaamsetu.org/api/ecosystem/ondc",
            transaction_id: `tx-p05-${Date.now()}`,
            message_id: `msg-p05-${Date.now()}`,
            timestamp: new Date().toISOString(),
          },
          message: {},
        };

        // 1. Missing Authorization header -> 401
        const missingRes = await postOndcGateway(makeReq("http://localhost:3000/api/ecosystem/ondc", "POST", payload));
        assert.strictEqual(missingRes.status, 401);

        // 2. Regex-only forged signature without configured Ed25519 key -> 503 fail-closed
        const fakeSig = Buffer.alloc(64, 0xaa).toString("base64");
        const unconfiguredRes = await postOndcGateway(
          makeReq("http://localhost:3000/api/ecosystem/ondc", "POST", payload, {
            authorization: `Signature keyId="buyer.example.org|k1|ed25519",signature="${fakeSig}"`,
          })
        );
        assert.strictEqual(unconfiguredRes.status, 503);

        // 3. Configure a genuine Ed25519 keypair and test forged vs genuine vs replay
        const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
        const publicPem = publicKey.export({ type: "spki", format: "pem" }).toString();
        process.env.ONDC_TRUSTED_PUBLIC_KEYS = JSON.stringify({
          "buyer.example.org|k1|ed25519": publicPem,
        });

        const rawBody = JSON.stringify(payload);
        // Forged signature against real key -> 401
        const forgedRes = await postOndcGateway(
          new NextRequest("http://localhost:3000/api/ecosystem/ondc", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              authorization: `Signature keyId="buyer.example.org|k1|ed25519",signature="${fakeSig}"`,
            },
            body: rawBody,
          })
        );
        assert.strictEqual(forgedRes.status, 401);

        // Valid Ed25519 signature -> 200 ACK
        const digest = crypto.createHash("blake2b512").update(rawBody).digest();
        const validSig = crypto.sign(null, digest, privateKey).toString("base64");
        const validRes = await postOndcGateway(
          new NextRequest("http://localhost:3000/api/ecosystem/ondc", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              authorization: `Signature keyId="buyer.example.org|k1|ed25519",signature="${validSig}"`,
            },
            body: rawBody,
          })
        );
        assert.strictEqual(validRes.status, 200);

        // Exact same transaction_id:message_id replayed -> 409 NACK
        const replayRes = await postOndcGateway(
          new NextRequest("http://localhost:3000/api/ecosystem/ondc", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              authorization: `Signature keyId="buyer.example.org|k1|ed25519",signature="${validSig}"`,
            },
            body: rawBody,
          })
        );
        assert.strictEqual(replayRes.status, 409);

        // Production mode without configured key in OndcAdapter.verifyIncomingSignature directly -> fail closed
        const env = process.env as Record<string, string | undefined>;
        const prevNodeEnv = env.NODE_ENV;
        delete process.env.ONDC_TRUSTED_PUBLIC_KEYS;
        try {
          env.NODE_ENV = "production";
          const prodCheck = OndcAdapter.verifyIncomingSignature(
            `Signature keyId="buyer.example.org|k1|ed25519",signature="${fakeSig}"`,
            rawBody,
            new Date().toISOString()
          );
          assert.strictEqual(prodCheck.isValid, false);
          assert.strictEqual(prodCheck.errorCode, "10006");
        } finally {
          env.NODE_ENV = prevNodeEnv;
        }
      } finally {
        if (prevKeys === undefined) delete process.env.ONDC_TRUSTED_PUBLIC_KEYS;
        else process.env.ONDC_TRUSTED_PUBLIC_KEYS = prevKeys;
        if (prevKey === undefined) delete process.env.ONDC_TRUSTED_PUBLIC_KEY;
        else process.env.ONDC_TRUSTED_PUBLIC_KEY = prevKey;
        if (prevBypass === undefined) delete process.env.ONDC_ALLOW_SANDBOX_SIGNATURE;
        else process.env.ONDC_ALLOW_SANDBOX_SIGNATURE = prevBypass;
      }
    });
  });

  describe("5. Identity Export, Consent Audit, Moderation Appeals & Feedback Isolation", () => {
    test("5.1 /api/v2/identity/export blocks cross-org contractors, unauthorized institutions, customers & vendors", async () => {
      __setTestSession(contractorA);
      assert.strictEqual(
        (await postIdentityExportV2(makeReq("http://localhost:3000/api/v2/identity/export", "POST", {
          workerProfileId: "w-pro-B",
          contractorOrganizationId: "org-contractor-B",
        }))).status,
        403
      );
      assert.strictEqual(
        (await postIdentityExportV2(makeReq("http://localhost:3000/api/v2/identity/export", "POST", {
          workerProfileId: "w-pro-B",
        }))).status,
        403
      );

      __setTestSession(instA);
      assert.strictEqual(
        (await postIdentityExportV2(makeReq("http://localhost:3000/api/v2/identity/export", "POST", {
          cohortId: "cohort-other-1",
          workerProfileId: "w-pro-A",
        }))).status,
        403
      );

      for (const blocked of [customerC, vendorA]) {
        __setTestSession(blocked);
        assert.strictEqual(
          (await postIdentityExportV2(makeReq("http://localhost:3000/api/v2/identity/export", "POST", {
            workerProfileId: "w-pro-A",
          }))).status,
          403
        );
      }
    });

    test("5.2 /api/worker/consent-audit blocks institution consent forgery without cohort ownership & vendor/customer injection", async () => {
      __setTestSession(instA);
      assert.strictEqual(
        (await postConsentAudit(makeReq("http://localhost:3000/api/worker/consent-audit", "POST", {
          workerProfileId: "w-pro-B",
          recipientEntityType: "institution",
          recipientEntityId: "inst-A",
          action: "granted",
        }))).status,
        403
      );
      assert.strictEqual(
        (await postConsentAudit(makeReq("http://localhost:3000/api/worker/consent-audit", "POST", {
          workerProfileId: "w-pro-B",
          cohortId: "cohort-other-1",
          recipientEntityType: "institution",
          recipientEntityId: "inst-A",
          action: "granted",
        }))).status,
        403
      );

      __setTestSession(vendorA);
      assert.strictEqual(
        (await postConsentAudit(makeReq("http://localhost:3000/api/worker/consent-audit", "POST", {
          workerProfileId: "w-pro-A",
          recipientEntityType: "public",
          recipientEntityId: "vendor-A",
          action: "granted",
        }))).status,
        403
      );

      __setTestSession(workerA);
      assert.strictEqual(
        (await getConsentAudit(makeReq("http://localhost:3000/api/worker/consent-audit?workerProfileId=w-pro-B"))).status,
        403
      );
    });

    test("5.3 /api/disputes/moderation & /api/opportunity/feedback enforce caller scoping", async () => {
      __setTestSession(workerA);
      assert.strictEqual(
        (await getModerationAppeals(makeReq("http://localhost:3000/api/disputes/moderation?workerProfileId=w-pro-B"))).status,
        403
      );

      __setTestSession(customerC);
      assert.strictEqual(
        (await getModerationAppeals(makeReq("http://localhost:3000/api/disputes/moderation"))).status,
        403
      );

      // /api/opportunity/feedback GET previously lacked auth completely
      __setTestSession(null);
      assert.strictEqual(
        (await getOpportunityFeedback(makeReq("http://localhost:3000/api/opportunity/feedback?opportunityId=opp-1"))).status,
        401
      );
      __setTestSession(workerA);
      assert.strictEqual(
        (await getOpportunityFeedback(makeReq("http://localhost:3000/api/opportunity/feedback"))).status,
        400
      );
    });
  });

  describe("6. Bookings, Reviews, Worker Resource Ownership & Vendor Isolation", () => {
    test("6.1 Bookings block self-booking, cross-participant status mutations, and illegal state skips", async () => {
      __setTestSession(workerA);
      const selfBookingRes = await postBookings(
        makeReq("http://localhost:3000/api/bookings", "POST", {
          worker_profile_id: "w-pro-A",
          service_title: "Self-booking attempt",
          location_address: "Zoo Road, Guwahati",
          location_city: "Guwahati",
          location_state: "Assam",
          location_pincode: "781001",
          scheduled_start: new Date(Date.now() + 86400000).toISOString(),
          estimated_cost: 1200,
        })
      );
      assert.strictEqual(selfBookingRes.status, 400);
      const selfBookingJson = await selfBookingRes.json();
      assert.strictEqual(selfBookingJson.code, "SELF_BOOKING_FORBIDDEN");

      // Seed isolated local demo booking: customerC -> workerA
      const demoNow = new Date().toISOString();
      const demoBooking = localDemoStore.saveBooking({
        id: `bk-p05-${Date.now()}`,
        booking_reference: `KST-P05-${Date.now()}`,
        customer_id: customerC.id,
        worker_profile_id: "w-pro-A",
        service_title: "Phase 05 Electrical Inspection",
        description: "Test booking isolation",
        location_address: "GS Road, Guwahati",
        location_city: "Guwahati",
        scheduled_start: new Date(Date.now() + 86400000).toISOString(),
        scheduled_end: null,
        estimated_cost: 1500,
        final_cost: null,
        platform_commission_amount: 0,
        status: "requested",
        cancellation_reason: null,
        created_at: demoNow,
        updated_at: demoNow,
      });

      // Unrelated customerD and workerB cannot mutate status
      __setTestSession(customerD);
      assert.strictEqual(
        (await patchBookingStatus(
          makeReq(`http://localhost:3000/api/bookings/${demoBooking.id}/status`, "PATCH", { status: "cancelled" }),
          { params: Promise.resolve({ id: demoBooking.id }) }
        )).status,
        403
      );

      __setTestSession(workerB);
      assert.strictEqual(
        (await patchWorkerBooking(
          makeReq(`http://localhost:3000/api/worker/bookings/${demoBooking.id}`, "PATCH", { status: "confirmed" }),
          { params: Promise.resolve({ id: demoBooking.id }) }
        )).status,
        403
      );

      // Assigned workerA CANNOT skip directly from requested -> completed
      __setTestSession(workerA);
      assert.strictEqual(
        (await patchBookingStatus(
          makeReq(`http://localhost:3000/api/bookings/${demoBooking.id}/status`, "PATCH", { status: "completed" }),
          { params: Promise.resolve({ id: demoBooking.id }) }
        )).status,
        400
      );
      assert.strictEqual(
        (await patchWorkerBooking(
          makeReq(`http://localhost:3000/api/worker/bookings/${demoBooking.id}`, "PATCH", { status: "completed" }),
          { params: Promise.resolve({ id: demoBooking.id }) }
        )).status,
        400
      );

      // Customer C cannot review an uncompleted booking, and Customer D cannot review Customer C's booking
      __setTestSession(customerD);
      assert.strictEqual(
        (await postReviews(makeReq("http://localhost:3000/api/reviews", "POST", {
          booking_id: demoBooking.id,
          worker_profile_id: "w-pro-A",
          rating: 5,
          comment: "Cross-customer review forgery",
        }))).status,
        403
      );

      __setTestSession(customerC);
      assert.strictEqual(
        (await postReviews(makeReq("http://localhost:3000/api/reviews", "POST", {
          booking_id: demoBooking.id,
          worker_profile_id: "w-pro-A",
          rating: 5,
          comment: "Premature review before completion",
        }))).status,
        400
      );

      // Legitimate progression: workerA confirms -> completes, then terminal mutation blocked
      __setTestSession(workerA);
      assert.strictEqual(
        (await patchWorkerBooking(
          makeReq(`http://localhost:3000/api/worker/bookings/${demoBooking.id}`, "PATCH", { status: "confirmed" }),
          { params: Promise.resolve({ id: demoBooking.id }) }
        )).status,
        200
      );
      assert.strictEqual(
        (await patchBookingStatus(
          makeReq(`http://localhost:3000/api/bookings/${demoBooking.id}/status`, "PATCH", { status: "completed" }),
          { params: Promise.resolve({ id: demoBooking.id }) }
        )).status,
        200
      );
      assert.strictEqual(
        (await patchBookingStatus(
          makeReq(`http://localhost:3000/api/bookings/${demoBooking.id}/status`, "PATCH", { status: "cancelled" }),
          { params: Promise.resolve({ id: demoBooking.id }) }
        )).status,
        400
      );
    });

    test("6.2 Worker resources (profile, portfolio, upload, correction, skills, onboarding) enforce ownership & role", async () => {
      __setTestSession(workerA);

      assert.strictEqual(
        (await patchWorkerProfile(makeReq("http://localhost:3000/api/worker/profile", "PATCH", {
          id: "w-pro-B",
          headline: "Hijacked headline attempt",
        }))).status,
        403
      );

      assert.strictEqual(
        (await postPortfolio(makeReq("http://localhost:3000/api/worker/portfolio", "POST", {
          worker_profile_id: "w-pro-B",
          title: "Injected Portfolio Project",
          image_url: "https://example.com/photo.jpg",
        }))).status,
        403
      );

      assert.strictEqual(
        (await deletePortfolio(makeReq("http://localhost:3000/api/worker/portfolio?id=port-other-1", "DELETE"))).status,
        403
      );

      assert.strictEqual(
        (await postProfileCorrection(makeReq("http://localhost:3000/api/worker/profile/correction", "POST", {
          workerProfileId: "w-pro-B",
          fieldName: "years_experience",
          correctionReason: "Tampering with Worker B",
        }))).status,
        403
      );

      assert.strictEqual(
        (await postWorkerSkill(makeReq("http://localhost:3000/api/worker/skills", "POST", {
          worker_profile_id: "w-pro-B",
          name: "Solar Panel Wiring",
        }))).status,
        403
      );

      // Portfolio upload: truncated 8-byte WEBP must be rejected (400), and cross-worker PNG rejected (403)
      const shortWebpForm = new FormData();
      shortWebpForm.append("file", new File([new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0])], "short.webp", { type: "image/webp" }));
      shortWebpForm.append("workerProfileId", "w-pro-A");
      const shortWebpRes = await postPortfolioUpload(
        new NextRequest("http://localhost:3000/api/worker/portfolio/upload", { method: "POST", body: shortWebpForm })
      );
      assert.strictEqual(shortWebpRes.status, 400);

      const validPngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
      const crossPngForm = new FormData();
      crossPngForm.append("file", new File([validPngBytes], "work.png", { type: "image/png" }));
      crossPngForm.append("workerProfileId", "w-pro-B");
      const crossPngRes = await postPortfolioUpload(
        new NextRequest("http://localhost:3000/api/worker/portfolio/upload", { method: "POST", body: crossPngForm })
      );
      assert.strictEqual(crossPngRes.status, 403);

      // Non-worker roles cannot mint a worker skill profile via onboarding save
      for (const nonWorker of [customerC, contractorA, instA, vendorA]) {
        __setTestSession(nonWorker);
        assert.strictEqual(
          (await postOnboardingSave(makeReq("http://localhost:3000/api/worker/onboarding/save", "POST", {}))).status,
          403
        );
      }
    });

    test("6.3 /api/vendor/draft enforces strict vendor/admin role isolation", async () => {
      __setTestSession(null);
      assert.strictEqual((await getVendorDraft()).status, 401);

      for (const nonVendor of [workerA, customerC, contractorA, instA]) {
        __setTestSession(nonVendor);
        assert.strictEqual((await getVendorDraft()).status, 403);
        assert.strictEqual((await postVendorDraft(new Request("http://localhost:3000/api/vendor/draft", { method: "POST", body: JSON.stringify({ draftStep: 1 }) }))).status, 403);
        assert.strictEqual((await deleteVendorDraft()).status, 403);
      }

      __setTestSession(vendorA);
      assert.strictEqual((await getVendorDraft()).status, 200);
      assert.strictEqual((await postVendorDraft(new Request("http://localhost:3000/api/vendor/draft", { method: "POST", body: JSON.stringify({ draftStep: 2 }) }))).status, 200);
      assert.strictEqual((await deleteVendorDraft()).status, 200);
    });
  });

  describe("7. Vertical Privilege Escalation Defense (Administrative Endpoints)", () => {
    test("7.1 All non-admin personas and unverified-MFA admins receive 403 on administrative APIs", async () => {
      const nonAdmins = [workerA, customerC, contractorA, instA, vendorA, adminUnverifiedMfa];

      for (const actor of nonAdmins) {
        __setTestSession(actor);
        assert.strictEqual(
          (await getOpsDashboard(makeReq("http://localhost:3000/api/governance/operations-dashboard"))).status,
          403,
          `${actor.role} must be blocked on operations-dashboard`
        );
        assert.strictEqual((await getRegionsGov(makeReq("http://localhost:3000/api/regions/governance"))).status, 403, `${actor.role} must be blocked on regions/governance`);
        assert.strictEqual((await getBillingExceptions(makeReq("http://localhost:3000/api/billing/exceptions"))).status, 403, `${actor.role} must be blocked on billing/exceptions`);
        assert.strictEqual((await getInstOnboarding(makeReq("http://localhost:3000/api/institution/onboarding"))).status, 403, `${actor.role} must be blocked on institution/onboarding`);
      }
    });
  });
});
