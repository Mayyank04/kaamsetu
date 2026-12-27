import { describe, test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { __setTestSession, __resetTestSession, AuthenticatedUser } from "../src/lib/auth/server";
import { localDemoStore } from "../src/lib/demo/local-demo-store";
import {
  resolveEffectiveEntitlements,
  hasContractorPermission,
  validateProjectStatusTransition,
} from "../src/server/domain/contractor-rules";

import {
  GET as getOrg,
  POST as postOrg,
  PATCH as patchOrg,
} from "../src/app/api/contractor/organization/route";
import {
  GET as getTeam,
  POST as postTeam,
  PATCH as patchTeam,
  DELETE as deleteTeam,
} from "../src/app/api/contractor/team/route";
import {
  GET as getInvitations,
  POST as postInvitation,
} from "../src/app/api/contractor/invitations/route";
import { PATCH as revokeInvitation } from "../src/app/api/contractor/invitations/[id]/route";
import {
  GET as getWorkforce,
  POST as postWorkforce,
  DELETE as deleteWorkforce,
} from "../src/app/api/contractor/workforce/route";
import {
  GET as getProjects,
  POST as postProject,
} from "../src/app/api/contractor/projects/route";
import { PATCH as patchProject } from "../src/app/api/contractor/projects/[id]/route";
import {
  GET as getProjectCrew,
  POST as postProjectCrew,
  DELETE as deleteProjectCrew,
} from "../src/app/api/contractor/projects/[id]/crew/route";
import {
  GET as getContractorOpportunities,
  POST as postContractorOpportunity,
} from "../src/app/api/contractor/opportunities/route";
import { PATCH as patchContractorOpportunity } from "../src/app/api/contractor/opportunities/[id]/route";
import {
  GET as getSubscription,
  POST as postSubscription,
} from "../src/app/api/contractor/subscription/route";
import { POST as postBillingOrder } from "../src/app/api/contractor/billing/order/route";
import { POST as postBillingVerify } from "../src/app/api/contractor/billing/verify/route";
import { GET as getBillingHistory } from "../src/app/api/contractor/billing/history/route";
import { POST as postBillingCancel } from "../src/app/api/contractor/billing/cancel/route";
import { GET as getWorkerInvitations } from "../src/app/api/worker/invitations/route";
import { POST as postRespondInvitation } from "../src/app/api/worker/invitations/[id]/respond/route";
import {
  GET as getWorkerOpportunities,
  POST as postWorkerOpportunity,
} from "../src/app/api/worker/opportunities/route";

function makeReq(url: string, method = "GET", body?: unknown): NextRequest {
  const init: RequestInit = {
    method,
    headers: { "Content-Type": "application/json" },
  };
  if (body !== undefined) {
    init.body = JSON.stringify(body);
  }
  return new NextRequest(url, init as ConstructorParameters<typeof NextRequest>[1]);
}

function makeSession(overrides: Partial<AuthenticatedUser> & { id: string; role: AuthenticatedUser["role"] }): AuthenticatedUser {
  return {
    phone: "+919864000001",
    fullName: "Test User",
    isDemo: true,
    accountStatus: "active",
    isPhoneVerified: true,
    phoneVerificationStatus: "sandbox_verified",
    onboardingCompleted: true,
    ...overrides,
  };
}

describe("Phase 13 — Contractor Dashboard, Team RBAC, Multi-Tenant Isolation & Verified Entitlements", () => {
  const ownerA = makeSession({
    id: "p13-owner-a",
    role: "contractor",
    fullName: "Aarav Contractor A",
    phone: "+919864111101",
  });
  const ownerB = makeSession({
    id: "p13-owner-b",
    role: "contractor",
    fullName: "Bikash Contractor B",
    phone: "+919864111102",
  });
  const managerA = makeSession({
    id: "p13-manager-a",
    role: "contractor",
    fullName: "Meera Manager",
    phone: "+919864111103",
  });
  const supervisorA = makeSession({
    id: "p13-supervisor-a",
    role: "contractor",
    fullName: "Suresh Supervisor",
    phone: "+919864111104",
  });
  const viewerA = makeSession({
    id: "p13-viewer-a",
    role: "contractor",
    fullName: "Vikram Viewer",
    phone: "+919864111105",
  });
  const worker1 = makeSession({
    id: "p13-worker-1",
    role: "worker",
    fullName: "Ratan Bora",
    phone: "+919864111111",
    workerProfileId: "p13-wp-1",
  });
  const worker2 = makeSession({
    id: "p13-worker-2",
    role: "worker",
    fullName: "Dipak Kalita",
    phone: "+919864111112",
    workerProfileId: "p13-wp-2",
  });

  beforeEach(() => {
    localDemoStore.reset();
    __resetTestSession();

    const now = new Date().toISOString();
    // Seed registered demo accounts for team members & workers
    for (const u of [ownerA, ownerB, managerA, supervisorA, viewerA, worker1, worker2]) {
      localDemoStore.saveAccount({
        id: u.id,
        full_name: u.fullName,
        phone: u.phone!,
        email: null,
        email_verified: false,
        role: u.role,
        password_hash: "scrypt$test$hash",
        verification_method: "sandbox_otp",
        phone_verified: true,
        phone_verification_status: "sandbox_verified",
        account_status: "active",
        is_demo_account: true,
        onboarding_completed: true,
        onboarding_completed_at: now,
        created_at: now,
        updated_at: now,
      });
    }

    // Seed two published sovereign worker profiles
    localDemoStore.saveWorkerProfile({
      id: "p13-wp-1",
      user_id: worker1.id,
      slug: "ratan-bora-guwahati",
      registry_id: "KS-ASM-2026-P1301",
      full_name: worker1.fullName,
      headline: "Master Solar Electrician",
      occupation: "Solar Electrician",
      category: "Electrical",
      category_slug: "electrical",
      city: "Guwahati",
      state: "Assam",
      district: "Kamrup Metropolitan",
      locality: "Dispur",
      pincode: "781006",
      years_experience: 8,
      daily_rate_min: 1100,
      daily_rate_max: 1400,
      bio: "Experienced rooftop solar and industrial wiring technician.",
      languages: ["Assamese", "Hindi", "English"],
      skills: ["Solar Wiring", "Inverter Setup", "Earthing"],
      equipment_handled: ["Multimeter", "Solar Crimper"],
      availability_status: "available",
      phone_verification_status: "sandbox_verified",
      is_dispatch_eligible: true,
      profile_type: "worker",
      is_published: true,
      kaamscore: 710,
      kaamscore_level: 3,
      created_at: now,
      updated_at: now,
    });

    localDemoStore.saveWorkerProfile({
      id: "p13-wp-2",
      user_id: worker2.id,
      slug: "dipak-kalita-shillong",
      registry_id: "KS-MEG-2026-P1302",
      full_name: worker2.fullName,
      headline: "Commercial Plumber",
      occupation: "Plumber",
      category: "Plumbing",
      category_slug: "plumbing",
      city: "Shillong",
      state: "Meghalaya",
      district: "East Khasi Hills",
      locality: "Laitumkhrah",
      pincode: "793003",
      years_experience: 6,
      daily_rate_min: 900,
      daily_rate_max: 1200,
      bio: "Commercial plumbing and pipeline fittings.",
      languages: ["Khasi", "Hindi", "English"],
      skills: ["CPVC Plumbing", "Pump Fitting"],
      equipment_handled: ["Pipe Wrench", "Pressure Tester"],
      availability_status: "available",
      phone_verification_status: "sandbox_verified",
      is_dispatch_eligible: true,
      profile_type: "worker",
      is_published: true,
      kaamscore: 680,
      kaamscore_level: 3,
      created_at: now,
      updated_at: now,
    });
  });

  afterEach(() => {
    __resetTestSession();
  });

  test("1. Domain rules: expired, past_due, and cancelled subscriptions always revert to Starter limits", () => {
    const expiredPro = resolveEffectiveEntitlements({
      subscription_tier: "pro",
      subscription_status: "active",
      subscription_expires_at: new Date(Date.now() - 60_000).toISOString(),
      max_roster_workers: 25,
    });
    assert.strictEqual(expiredPro.isExpired, true);
    assert.strictEqual(expiredPro.isPaidActive, false);
    assert.strictEqual(expiredPro.effectiveTier, "starter");
    assert.strictEqual(expiredPro.maxRosterWorkers, 5);
    assert.strictEqual(expiredPro.maxTeamMembers, 1);

    const pastDueBusiness = resolveEffectiveEntitlements({
      subscription_tier: "business",
      subscription_status: "past_due",
      subscription_expires_at: new Date(Date.now() + 86_400_000).toISOString(),
      max_roster_workers: 100,
    });
    assert.strictEqual(pastDueBusiness.isPaidActive, false);
    assert.strictEqual(pastDueBusiness.effectiveTier, "starter");
    assert.strictEqual(pastDueBusiness.maxRosterWorkers, 5);

    assert.strictEqual(hasContractorPermission("viewer", "workforce:invite"), false);
    assert.strictEqual(hasContractorPermission("supervisor", "crew:assign"), true);
    assert.strictEqual(hasContractorPermission("supervisor", "billing:read"), false);
    assert.strictEqual(hasContractorPermission("manager", "billing:manage"), false);
    assert.strictEqual(hasContractorPermission("owner", "billing:manage"), true);

    assert.strictEqual(validateProjectStatusTransition("completed", "in_progress").allowed, false);
    assert.strictEqual(validateProjectStatusTransition("planning", "in_progress").allowed, true);
  });

  test("2. Organization lifecycle, duplicate guard, and subscription-spoofing block", async () => {
    __setTestSession(ownerA);

    // Before creation -> null dashboard
    const initialRes = await getOrg();
    assert.strictEqual(initialRes.status, 200);
    assert.strictEqual((await initialRes.json()).data, null);

    // Create organization
    const createRes = await postOrg(
      makeReq("http://localhost:3000/api/contractor/organization", "POST", {
        companyName: "Brahmaputra Solar Infra",
        businessType: "proprietorship",
        operatingCity: "Guwahati",
        operatingState: "Assam",
        gstin: "18AAAAA0000A1Z5",
      })
    );
    assert.strictEqual(createRes.status, 201);
    const created = (await createRes.json()).data;
    assert.strictEqual(created.subscription_tier, "starter");
    assert.strictEqual(created.max_roster_workers, 5);

    // Duplicate creation rejected with 409
    const dupRes = await postOrg(
      makeReq("http://localhost:3000/api/contractor/organization", "POST", {
        companyName: "Second Org Attempt",
        operatingCity: "Guwahati",
      })
    );
    assert.strictEqual(dupRes.status, 409);

    // Legitimate profile update works
    const patchRes = await patchOrg(
      makeReq("http://localhost:3000/api/contractor/organization", "PATCH", {
        companyName: "Brahmaputra Solar & Electrical LLP",
        businessType: "llp",
      })
    );
    assert.strictEqual(patchRes.status, 200);
    assert.strictEqual((await patchRes.json()).data.company_name, "Brahmaputra Solar & Electrical LLP");

    // Attempt to spoof subscription tier via PATCH -> strictly blocked 403
    const spoofRes = await patchOrg(
      makeReq("http://localhost:3000/api/contractor/organization", "PATCH", {
        companyName: "Spoofed Name",
        subscription_tier: "business",
        max_roster_workers: 500,
      })
    );
    assert.strictEqual(spoofRes.status, 403);
  });

  test("3. Subscription entitlement security: unpaid upgrades, failed payments & cross-org billing hijack all blocked", async () => {
    __setTestSession(ownerA);
    await postOrg(
      makeReq("http://localhost:3000/api/contractor/organization", "POST", {
        companyName: "Org A Billing Test",
        operatingCity: "Guwahati",
      })
    );

    __setTestSession(ownerB);
    await postOrg(
      makeReq("http://localhost:3000/api/contractor/organization", "POST", {
        companyName: "Org B Attacker",
        operatingCity: "Shillong",
      })
    );

    // Direct unpaid upgrade via /api/contractor/subscription -> 402
    __setTestSession(ownerA);
    const bypassRes = await postSubscription(
      makeReq("http://localhost:3000/api/contractor/subscription", "POST", { tier: "pro" })
    );
    assert.strictEqual(bypassRes.status, 402);

    // Billing order without explicit consent -> 400
    const noConsentRes = await postBillingOrder(
      makeReq("http://localhost:3000/api/contractor/billing/order", "POST", {
        tier: "pro",
        cycle: "monthly",
        customerConsentAgreed: false,
      })
    );
    assert.strictEqual(noConsentRes.status, 400);

    // Create legitimate order for Org A
    const orderRes = await postBillingOrder(
      makeReq("http://localhost:3000/api/contractor/billing/order", "POST", {
        tier: "pro",
        cycle: "monthly",
        customerConsentAgreed: true,
      })
    );
    assert.strictEqual(orderRes.status, 201);
    const { order, breakdown } = (await orderRes.json()).data;
    assert.strictEqual(breakdown.baseAmount, 999);
    assert.strictEqual(breakdown.gstAmount, 179.82);
    assert.strictEqual(breakdown.totalAmount, 1178.82);

    // Cross-org hijack attempt: Org B trying to verify Org A's order -> 403
    __setTestSession(ownerB);
    const hijackRes = await postBillingVerify(
      makeReq("http://localhost:3000/api/contractor/billing/verify", "POST", {
        orderReference: order.order_reference,
        gatewayOrderId: order.gateway_order_id,
        gatewayPaymentId: "pay_hijack_1",
        sandboxSimulateCapture: true,
      })
    );
    assert.strictEqual(hijackRes.status, 403);

    // Simulated payment failure on Org A -> 402, order marked failed, plan stays starter!
    __setTestSession(ownerA);
    const failRes = await postBillingVerify(
      makeReq("http://localhost:3000/api/contractor/billing/verify", "POST", {
        orderReference: order.order_reference,
        gatewayOrderId: order.gateway_order_id,
        gatewayPaymentId: "pay_fail_1",
        sandboxSimulateFailure: true,
      })
    );
    assert.strictEqual(failRes.status, 402);

    const subAfterFail = (await (await getSubscription()).json()).data;
    assert.strictEqual(subAfterFail.effectiveTier, "starter");
    assert.strictEqual(subAfterFail.maxRosterWorkers, 5);

    // Tampered HMAC signature -> 400, plan stays starter!
    const order2Res = await postBillingOrder(
      makeReq("http://localhost:3000/api/contractor/billing/order", "POST", {
        tier: "pro",
        cycle: "monthly",
        customerConsentAgreed: true,
      })
    );
    const order2 = (await order2Res.json()).data.order;

    const forgedRes = await postBillingVerify(
      makeReq("http://localhost:3000/api/contractor/billing/verify", "POST", {
        orderReference: order2.order_reference,
        gatewayOrderId: order2.gateway_order_id,
        gatewayPaymentId: "pay_forged_1",
        gatewaySignature: "deadbeef".repeat(8),
      })
    );
    assert.strictEqual(forgedRes.status, 400);
    assert.strictEqual((await (await getSubscription()).json()).data.effectiveTier, "starter");

    // Genuine server-verified sandbox capture -> 200, elevates to Pro (25 workers, 5 team seats)
    const order3Res = await postBillingOrder(
      makeReq("http://localhost:3000/api/contractor/billing/order", "POST", {
        tier: "pro",
        cycle: "monthly",
        customerConsentAgreed: true,
      })
    );
    const order3 = (await order3Res.json()).data.order;

    const verifyOk = await postBillingVerify(
      makeReq("http://localhost:3000/api/contractor/billing/verify", "POST", {
        orderReference: order3.order_reference,
        gatewayOrderId: order3.gateway_order_id,
        gatewayPaymentId: "pay_sbx_ok_1",
        sandboxSimulateCapture: true,
      })
    );
    assert.strictEqual(verifyOk.status, 200);

    const subAfterOk = (await (await getSubscription()).json()).data;
    assert.strictEqual(subAfterOk.effectiveTier, "pro");
    assert.strictEqual(subAfterOk.maxRosterWorkers, 25);
    assert.strictEqual(subAfterOk.maxTeamMembers, 5);

    const hist = (await (await getBillingHistory()).json()).data;
    assert.strictEqual(hist.length, 3);
    assert.strictEqual(hist.filter((o: { status: string }) => o.status === "captured").length, 1);
    assert.strictEqual(hist.filter((o: { status: string }) => o.status === "failed").length, 2);

    // Cancel subscription -> reverts cleanly to Starter, worker profiles untouched
    const cancelRes = await postBillingCancel();
    assert.strictEqual(cancelRes.status, 200);
    const subAfterCancel = (await (await getSubscription()).json()).data;
    assert.strictEqual(subAfterCancel.effectiveTier, "starter");
    assert.strictEqual(subAfterCancel.maxRosterWorkers, 5);
    assert.ok(localDemoStore.findWorkerProfileBySlugOrId("p13-wp-1"));
  });

  test("4. Team RBAC matrix & immediate revocation enforcement", async () => {
    __setTestSession(ownerA);
    await postOrg(
      makeReq("http://localhost:3000/api/contractor/organization", "POST", {
        companyName: "Org A Team RBAC",
        operatingCity: "Guwahati",
      })
    );

    // Starter plan (maxTeamMembers: 1 -> owner occupies seat 1) blocks adding 2nd member with 402
    const starterBlock = await postTeam(
      makeReq("http://localhost:3000/api/contractor/team", "POST", {
        phone: managerA.phone,
        memberRole: "manager",
      })
    );
    assert.strictEqual(starterBlock.status, 402);

    // Upgrade Org A via verified billing to unlock 5 team seats
    const ord = (
      await (
        await postBillingOrder(
          makeReq("http://localhost:3000/api/contractor/billing/order", "POST", {
            tier: "pro",
            cycle: "monthly",
            customerConsentAgreed: true,
          })
        )
      ).json()
    ).data.order;
    assert.strictEqual(
      (
        await postBillingVerify(
          makeReq("http://localhost:3000/api/contractor/billing/verify", "POST", {
            orderReference: ord.order_reference,
            gatewayOrderId: ord.gateway_order_id,
            gatewayPaymentId: "pay_team_1",
            sandboxSimulateCapture: true,
          })
        )
      ).status,
      200
    );

    // Add manager, supervisor, and viewer
    const addMgr = await postTeam(
      makeReq("http://localhost:3000/api/contractor/team", "POST", {
        phone: managerA.phone,
        memberRole: "manager",
      })
    );
    assert.strictEqual(addMgr.status, 201);

    const addSup = await postTeam(
      makeReq("http://localhost:3000/api/contractor/team", "POST", {
        phone: supervisorA.phone,
        memberRole: "supervisor",
      })
    );
    assert.strictEqual(addSup.status, 201);
    const supRecord = (await addSup.json()).data;

    const addView = await postTeam(
      makeReq("http://localhost:3000/api/contractor/team", "POST", {
        phone: viewerA.phone,
        memberRole: "viewer",
      })
    );
    assert.strictEqual(addView.status, 201);

    // Viewer: can read org & projects, blocked on mutations & billing
    __setTestSession(viewerA);
    assert.strictEqual((await getOrg()).status, 200);
    assert.strictEqual((await getProjects()).status, 200);
    assert.strictEqual(
      (
        await postProject(
          makeReq("http://localhost:3000/api/contractor/projects", "POST", {
            title: "Viewer Unauthorized Project",
            clientName: "Client",
            location: "Guwahati",
            startDate: "2026-12-28",
          })
        )
      ).status,
      403
    );
    assert.strictEqual(
      (
        await postInvitation(
          makeReq("http://localhost:3000/api/contractor/invitations", "POST", {
            workerProfileId: "p13-wp-1",
            proposedRole: "Electrician",
          })
        )
      ).status,
      403
    );
    assert.strictEqual((await getBillingHistory()).status, 403);

    // Supervisor: can create project, blocked on invitations & billing
    __setTestSession(supervisorA);
    const supProj = await postProject(
      makeReq("http://localhost:3000/api/contractor/projects", "POST", {
        title: "Supervisor Site Deployment",
        clientName: "Dispur Power",
        location: "Guwahati",
        startDate: "2026-12-28",
      })
    );
    assert.strictEqual(supProj.status, 201);
    assert.strictEqual(
      (
        await postInvitation(
          makeReq("http://localhost:3000/api/contractor/invitations", "POST", {
            workerProfileId: "p13-wp-1",
            proposedRole: "Electrician",
          })
        )
      ).status,
      403
    );
    assert.strictEqual((await getBillingHistory()).status, 403);

    // Manager: can read billing & post opportunities, blocked on org update, team manage & billing cancel
    __setTestSession(managerA);
    assert.strictEqual((await getBillingHistory()).status, 200);
    assert.strictEqual((await postBillingCancel()).status, 403);
    assert.strictEqual(
      (
        await patchOrg(
          makeReq("http://localhost:3000/api/contractor/organization", "PATCH", {
            companyName: "Manager Unauthorized Rename",
          })
        )
      ).status,
      403
    );
    assert.strictEqual(
      (
        await patchTeam(
          makeReq("http://localhost:3000/api/contractor/team", "PATCH", {
            memberId: supRecord.id,
            memberRole: "viewer",
          })
        )
      ).status,
      403
    );

    // Owner revokes supervisor -> supervisor immediately loses org access
    __setTestSession(ownerA);
    const revokeRes = await deleteTeam(
      makeReq(`http://localhost:3000/api/contractor/team?memberId=${supRecord.id}`, "DELETE")
    );
    assert.strictEqual(revokeRes.status, 200);

    __setTestSession(supervisorA);
    const revokedDash = await getOrg();
    assert.strictEqual((await revokedDash.json()).data, null);
    assert.strictEqual(
      (
        await postProject(
          makeReq("http://localhost:3000/api/contractor/projects", "POST", {
            title: "Revoked Supervisor Attempt",
            clientName: "X",
            location: "Guwahati",
            startDate: "2026-12-28",
          })
        )
      ).status,
      404
    );
  });

  test("5. Full two-sided consent flow, expiry/revocation, crew assignment, cascading removal & Org A vs Org B isolation", async () => {
    // Set up Org A & Org B
    __setTestSession(ownerA);
    const orgA = (
      await (
        await postOrg(
          makeReq("http://localhost:3000/api/contractor/organization", "POST", {
            companyName: "Kamrup Electrical Guild",
            operatingCity: "Guwahati",
          })
        )
      ).json()
    ).data;

    __setTestSession(ownerB);
    await postOrg(
      makeReq("http://localhost:3000/api/contractor/organization", "POST", {
        companyName: "Shillong Civil Builders",
        operatingCity: "Shillong",
      })
    );

    // Unilateral roster add without worker acceptance -> 403 WORKER_CONSENT_REQUIRED
    __setTestSession(ownerA);
    const unilateralRes = await postWorkforce(
      makeReq("http://localhost:3000/api/contractor/workforce", "POST", {
        workerProfileId: "p13-wp-1",
        projectRole: "Forced Crew Member",
      })
    );
    assert.strictEqual(unilateralRes.status, 403);

    // Send invitation #1 and revoke it before worker accepts
    const inv1 = (
      await (
        await postInvitation(
          makeReq("http://localhost:3000/api/contractor/invitations", "POST", {
            workerProfileId: "p13-wp-1",
            proposedRole: "Lead Electrician",
            proposedDailyWage: 1200,
            expiresInDays: 5,
          })
        )
      ).json()
    ).data;

    // Cross-org isolation: Org B cannot revoke Org A's invitation -> 404
    __setTestSession(ownerB);
    assert.strictEqual(
      (
        await revokeInvitation(
          makeReq(`http://localhost:3000/api/contractor/invitations/${inv1.id}`, "PATCH"),
          { params: Promise.resolve({ id: inv1.id }) }
        )
      ).status,
      404
    );

    // Owner A revokes inv1 -> Worker 1 accepting it gets 409 INVITATION_REVOKED
    __setTestSession(ownerA);
    assert.strictEqual(
      (
        await revokeInvitation(
          makeReq(`http://localhost:3000/api/contractor/invitations/${inv1.id}`, "PATCH"),
          { params: Promise.resolve({ id: inv1.id }) }
        )
      ).status,
      200
    );

    __setTestSession(worker1);
    const acceptRevoked = await postRespondInvitation(
      makeReq(`http://localhost:3000/api/worker/invitations/${inv1.id}/respond`, "POST", {
        action: "accept",
      }),
      { params: Promise.resolve({ id: inv1.id }) }
    );
    assert.strictEqual(acceptRevoked.status, 409);

    // Expired invitation check -> 410 INVITATION_EXPIRED
    localDemoStore.saveWorkforceInvitation({
      id: "inv-expired-p13",
      organization_id: orgA.id,
      worker_profile_id: "p13-wp-1",
      invited_by: ownerA.id,
      proposed_role: "Expired Role",
      proposed_daily_wage: 1000,
      message: null,
      status: "pending",
      token: "tok-expired",
      expires_at: new Date(Date.now() - 3600_000).toISOString(),
      responded_at: null,
      revoked_at: null,
      revoked_by: null,
      created_at: new Date(Date.now() - 86_400_000).toISOString(),
    });
    const acceptExpired = await postRespondInvitation(
      makeReq("http://localhost:3000/api/worker/invitations/inv-expired-p13/respond", "POST", {
        action: "accept",
      }),
      { params: Promise.resolve({ id: "inv-expired-p13" }) }
    );
    assert.strictEqual(acceptExpired.status, 410);

    // Send fresh invitation #2
    __setTestSession(ownerA);
    const inv2 = (
      await (
        await postInvitation(
          makeReq("http://localhost:3000/api/contractor/invitations", "POST", {
            workerProfileId: "p13-wp-1",
            proposedRole: "Solar Site Lead",
            proposedDailyWage: 1350,
            expiresInDays: 7,
            message: "Dispur rooftop array",
          })
        )
      ).json()
    ).data;

    // Cross-worker impersonation: Worker 2 cannot respond to Worker 1's invitation -> 403
    __setTestSession(worker2);
    const wrongWorkerRes = await postRespondInvitation(
      makeReq(`http://localhost:3000/api/worker/invitations/${inv2.id}/respond`, "POST", {
        action: "accept",
      }),
      { params: Promise.resolve({ id: inv2.id }) }
    );
    assert.strictEqual(wrongWorkerRes.status, 403);

    // Worker 1 sees pending invitation and accepts with explicit consent
    __setTestSession(worker1);
    const workerPending = (await (await getWorkerInvitations()).json()).data;
    assert.strictEqual(workerPending.length, 1);
    assert.strictEqual(workerPending[0].id, inv2.id);

    const acceptOk = await postRespondInvitation(
      makeReq(`http://localhost:3000/api/worker/invitations/${inv2.id}/respond`, "POST", {
        action: "accept",
      }),
      { params: Promise.resolve({ id: inv2.id }) }
    );
    assert.strictEqual(acceptOk.status, 200);
    const wfMember = (await acceptOk.json()).data.workforceMember;
    assert.ok(wfMember?.id);

    // Org A creates a project with staffing requirements and transitions to in_progress
    __setTestSession(ownerA);
    const projRes = await postProject(
      makeReq("http://localhost:3000/api/contractor/projects", "POST", {
        title: "Dispur Rooftop Solar Phase 1",
        clientName: "Assam Trade Tower",
        location: "Dispur, Guwahati",
        startDate: "2026-12-28",
        budget: 450000,
        staffingRequirements: [{ trade: "Solar Electrician", count: 2, dailyWageEstimate: 1350 }],
      })
    );
    assert.strictEqual(projRes.status, 201);
    const projA = (await projRes.json()).data;

    assert.strictEqual(
      (
        await patchProject(
          makeReq(`http://localhost:3000/api/contractor/projects/${projA.id}`, "PATCH", {
            status: "in_progress",
          }),
          { params: Promise.resolve({ id: projA.id }) }
        )
      ).status,
      200
    );

    // Assign consented roster member to Org A project -> 201
    const assignOk = await postProjectCrew(
      makeReq(`http://localhost:3000/api/contractor/projects/${projA.id}/crew`, "POST", {
        workforceId: wfMember.id,
        assignedRole: "Lead Solar Technician",
      }),
      { params: Promise.resolve({ id: projA.id }) }
    );
    assert.strictEqual(assignOk.status, 201);

    // Non-roster worker assignment blocked -> 403
    const assignStranger = await postProjectCrew(
      makeReq(`http://localhost:3000/api/contractor/projects/${projA.id}/crew`, "POST", {
        workforceId: "wf-nonexistent",
        assignedRole: "Unconsented Worker",
      }),
      { params: Promise.resolve({ id: projA.id }) }
    );
    assert.strictEqual(assignStranger.status, 403);

    // Post trade opportunity -> Worker 2 discovers & applies with consent -> Org A shortlists
    const oppRes = await postContractorOpportunity(
      makeReq("http://localhost:3000/api/contractor/opportunities", "POST", {
        title: "Commercial Plumbing & Fire Line Crew",
        tradeCategory: "Plumbing",
        requiredSkills: ["CPVC Plumbing"],
        locationDistrict: "Guwahati",
        expectedDurationDays: 10,
        dailyWageMin: 950,
        dailyWageMax: 1200,
      })
    );
    assert.strictEqual(oppRes.status, 201);
    const oppA = (await oppRes.json()).data.opportunity;

    __setTestSession(worker2);
    const workerOpps = (await (await getWorkerOpportunities()).json()).data.opportunities;
    assert.ok(workerOpps.some((o: { id: string }) => o.id === oppA.id));

    const applyRes = await postWorkerOpportunity(
      makeReq("http://localhost:3000/api/worker/opportunities", "POST", {
        opportunityId: oppA.id,
        workerConsentGiven: true,
      })
    );
    assert.strictEqual(applyRes.status, 201);
    const appId = (await applyRes.json()).data.application.id;

    // Duplicate apply rejected -> 409
    assert.strictEqual(
      (
        await postWorkerOpportunity(
          makeReq("http://localhost:3000/api/worker/opportunities", "POST", {
            opportunityId: oppA.id,
            workerConsentGiven: true,
          })
        )
      ).status,
      409
    );

    // Multi-tenant isolation check: Org B sees ZERO of Org A's records and cannot mutate any
    __setTestSession(ownerB);
    assert.strictEqual((await (await getWorkforce()).json()).data.length, 0);
    assert.strictEqual((await (await getInvitations()).json()).data.length, 0);
    assert.strictEqual((await (await getProjects()).json()).data.length, 0);
    assert.strictEqual((await (await getContractorOpportunities()).json()).data.opportunities.length, 0);
    assert.strictEqual(
      (
        await patchProject(
          makeReq(`http://localhost:3000/api/contractor/projects/${projA.id}`, "PATCH", {
            status: "cancelled",
          }),
          { params: Promise.resolve({ id: projA.id }) }
        )
      ).status,
      404
    );
    assert.strictEqual(
      (
        await getProjectCrew(
          makeReq(`http://localhost:3000/api/contractor/projects/${projA.id}/crew`),
          { params: Promise.resolve({ id: projA.id }) }
        )
      ).status,
      404
    );
    assert.strictEqual(
      (
        await patchContractorOpportunity(
          makeReq(`http://localhost:3000/api/contractor/opportunities/${oppA.id}`, "PATCH", {
            applicationId: appId,
            applicationStatus: "rejected",
          }),
          { params: Promise.resolve({ id: oppA.id }) }
        )
      ).status,
      404
    );

    // Org A shortlists applicant & checks real analytics
    __setTestSession(ownerA);
    assert.strictEqual(
      (
        await patchContractorOpportunity(
          makeReq(`http://localhost:3000/api/contractor/opportunities/${oppA.id}`, "PATCH", {
            applicationId: appId,
            applicationStatus: "shortlisted",
          }),
          { params: Promise.resolve({ id: oppA.id }) }
        )
      ).status,
      200
    );

    const dashA = (await (await getOrg()).json()).data;
    assert.strictEqual(dashA.analytics.activeRosterCount, 1);
    assert.strictEqual(dashA.analytics.projectStats.assignedHeadcount, 1);
    assert.strictEqual(dashA.analytics.projectStats.totalRequiredHeadcount, 2);
    assert.strictEqual(dashA.analytics.projectStats.staffingFillRatePercent, 50);
    assert.strictEqual(dashA.analytics.opportunityStats.shortlistedCount, 1);
    assert.strictEqual(dashA.analytics.financialSummary.totalDailyWageCommitmentInr, 1350);
    assert.strictEqual(dashA.analytics.financialSummary.platformWageCommissionInr, 0);

    // Remove Worker 1 -> cascades project crew release, preserves worker sovereign profile
    const removeRes = await deleteWorkforce(
      makeReq("http://localhost:3000/api/contractor/workforce?workerProfileId=p13-wp-1", "DELETE")
    );
    assert.strictEqual(removeRes.status, 200);
    const removeData = (await removeRes.json()).data;
    assert.strictEqual(removeData.removed, true);
    assert.strictEqual(removeData.releasedAssignments, 1);

    const crewAfterRemoval = (
      await (
        await getProjectCrew(
          makeReq(`http://localhost:3000/api/contractor/projects/${projA.id}/crew`),
          { params: Promise.resolve({ id: projA.id }) }
        )
      ).json()
    ).data.crew;
    assert.strictEqual(crewAfterRemoval.length, 0);
    assert.ok(localDemoStore.findWorkerProfileBySlugOrId("p13-wp-1"));
  });

  test("6. Security & DESIGN.md v3.0 static guard: zero client-side HMAC secrets, zero fake mocks, zero forbidden radii", () => {
    const viewSource = fs.readFileSync(
      path.join(process.cwd(), "src/components/dashboard/contractor-dashboard-view.tsx"),
      "utf8"
    );
    assert.ok(
      !viewSource.includes("kaamsetu-sandbox-secret-key"),
      "Client component must never embed sandbox HMAC secret"
    );
    assert.ok(
      !viewSource.includes("org-demo-aarav-001"),
      "Client component must not contain hardcoded mock org ID"
    );
    assert.ok(
      !viewSource.includes("ORD-2026-B812"),
      "Client component must not contain hardcoded fake invoice ID"
    );
    assert.ok(
      !/rounded-(xl|2xl|3xl)\b/.test(viewSource),
      "Contractor dashboard UI must strictly comply with DESIGN.md v3.0 radii (no rounded-xl/2xl/3xl)"
    );
  });
});
