import { describe, test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { __setTestSession, __resetTestSession, AuthenticatedUser } from "../src/lib/auth/server";
import { localDemoStore } from "../src/lib/demo/local-demo-store";
import {
  hasInstitutionPermission,
  requiresMultiPartyApproval,
  evaluateAssessmentDecision,
  evaluateCredentialIssuanceEligibility,
} from "../src/server/domain/institution-rules";

import {
  GET as getOrg,
  POST as postOrg,
  PATCH as patchOrg,
} from "../src/app/api/institution/organization/route";
import {
  GET as getMembers,
  POST as postMember,
  PATCH as patchMember,
  DELETE as deleteMember,
} from "../src/app/api/institution/members/route";
import {
  GET as getSignatories,
  POST as postSignatory,
} from "../src/app/api/institution/signatories/route";
import {
  GET as getCohorts,
  POST as postCohort,
} from "../src/app/api/institution/cohorts/route";
import {
  GET as getParticipants,
  POST as postParticipant,
} from "../src/app/api/institution/cohorts/[id]/participants/route";
import {
  GET as getAssessments,
  POST as postAssessment,
} from "../src/app/api/institution/assessments/route";
import { PATCH as patchAssessment } from "../src/app/api/institution/assessments/[id]/route";
import {
  GET as getEvidence,
  POST as postEvidence,
} from "../src/app/api/institution/assessments/[id]/evidence/route";
import {
  GET as getCredentials,
  POST as postCredential,
  PATCH as patchCredential,
} from "../src/app/api/institution/credentials/route";
import { GET as getAudit } from "../src/app/api/institution/audit/route";
import { GET as getMetrics } from "../src/app/api/institution/metrics/route";
import { POST as postSandboxVerify } from "../src/app/api/institution/sandbox/verify/route";
import { GET as getPublicVerify } from "../src/app/api/verify/[registryId]/route";
import { issueInstitutionalCredential } from "../src/lib/institution/credential-service";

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

function makeSession(
  overrides: Partial<AuthenticatedUser> & { id: string; role: AuthenticatedUser["role"] }
): AuthenticatedUser {
  return {
    phone: "+919864200001",
    fullName: "Test Actor",
    isDemo: true,
    accountStatus: "active",
    isPhoneVerified: true,
    phoneVerificationStatus: "sandbox_verified",
    onboardingCompleted: true,
    ...overrides,
  };
}

describe("Phase 14 — Institution Dashboard, Verifier RBAC, Multi-Party Attestation & Cryptographic Verification", () => {
  const ownerA = makeSession({
    id: "p14-inst-owner-a",
    role: "institution",
    fullName: "Dr. Pranjal Deka (Owner A)",
    phone: "+919864210001",
  });
  const leadVerifierA = makeSession({
    id: "p14-inst-lead-a",
    role: "institution",
    fullName: "Sunita Barua (Lead Verifier A)",
    phone: "+919864210002",
  });
  const assessorA = makeSession({
    id: "p14-inst-assessor-a",
    role: "institution",
    fullName: "Ranjit Kalita (Assessor A)",
    phone: "+919864210003",
  });
  const auditorA = makeSession({
    id: "p14-inst-auditor-a",
    role: "institution",
    fullName: "Mousumi Das (Auditor A)",
    phone: "+919864210004",
  });
  const ownerB = makeSession({
    id: "p14-inst-owner-b",
    role: "institution",
    fullName: "Nikhil Lyngdoh (Owner B)",
    phone: "+919864210005",
  });
  const worker1 = makeSession({
    id: "p14-worker-1",
    role: "worker",
    fullName: "Dipankar Borah",
    phone: "+919864210011",
    workerProfileId: "p14-wp-1",
  });
  const worker2 = makeSession({
    id: "p14-worker-2",
    role: "worker",
    fullName: "Hemen Gogoi",
    phone: "+919864210012",
    workerProfileId: "p14-wp-2",
  });
  const customer1 = makeSession({
    id: "p14-customer-1",
    role: "customer",
    fullName: "Ritu Sharma",
    phone: "+919864210021",
  });

  beforeEach(() => {
    localDemoStore.reset();
    __resetTestSession();

    const now = new Date().toISOString();
    // Seed accounts & worker profiles in isolated local store
    for (const s of [ownerA, leadVerifierA, assessorA, auditorA, ownerB, worker1, worker2, customer1]) {
      localDemoStore.saveAccount({
        id: s.id,
        full_name: s.fullName,
        phone: s.phone!,
        email: null,
        email_verified: false,
        role: s.role,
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

    localDemoStore.saveWorkerProfile({
      id: "p14-wp-1",
      user_id: worker1.id,
      slug: "dipankar-borah-solar",
      registry_id: "KS-ASM-2026-P1401",
      full_name: worker1.fullName,
      occupation: "Solar Photovoltaic & High-Voltage Technician",
      headline: "Solar PV Specialist",
      category: "Electrical",
      category_slug: "electrical",
      city: "Guwahati",
      state: "Assam",
      district: "Kamrup Metropolitan",
      locality: "Dispur",
      pincode: "781001",
      years_experience: 6,
      daily_rate_min: 1100,
      daily_rate_max: 1500,
      bio: "Solar photovoltaic and inverter commissioning technician.",
      languages: ["Assamese", "Hindi", "English"],
      skills: ["Solar PV", "Inverter Commissioning", "Earthing"],
      equipment_handled: ["Multimeter", "Clamp Meter"],
      availability_status: "available",
      phone_verification_status: "sandbox_verified",
      is_dispatch_eligible: true,
      profile_type: "worker",
      is_published: true,
      kaamscore: 760,
      kaamscore_level: 3,
      created_at: now,
      updated_at: now,
    });

    localDemoStore.saveWorkerProfile({
      id: "p14-wp-2",
      user_id: worker2.id,
      slug: "hemen-gogoi-carpenter",
      registry_id: "KS-MEG-2026-P1402",
      full_name: worker2.fullName,
      occupation: "Cabinet Maker & Joinery",
      headline: "Master Carpenter",
      category: "Carpentry",
      category_slug: "carpentry",
      city: "Shillong",
      state: "Meghalaya",
      district: "East Khasi Hills",
      locality: "Laitumkhrah",
      pincode: "793001",
      years_experience: 8,
      daily_rate_min: 1000,
      daily_rate_max: 1300,
      bio: "Experienced architectural carpentry and joinery craftsperson.",
      languages: ["Khasi", "English", "Hindi"],
      skills: ["Joinery", "Cabinet Making"],
      equipment_handled: ["Router", "Planer"],
      availability_status: "available",
      phone_verification_status: "sandbox_verified",
      is_dispatch_eligible: true,
      profile_type: "worker",
      is_published: true,
      kaamscore: 720,
      kaamscore_level: 3,
      created_at: now,
      updated_at: now,
    });
  });

  afterEach(() => {
    __resetTestSession();
    localDemoStore.reset();
  });

  // ── 1. DOMAIN RULES & MULTI-PARTY GOVERNANCE INVARIANTS ────────────────────
  test("Domain RBAC matrix, sensitive NSQF>=5 detection, and conflict-of-interest guards", () => {
    // Permission matrix
    assert.equal(hasInstitutionPermission("owner", "members:manage"), true);
    assert.equal(hasInstitutionPermission("owner", "credentials:issue"), true);
    assert.equal(hasInstitutionPermission("lead_verifier", "credentials:issue"), true);
    assert.equal(hasInstitutionPermission("lead_verifier", "assessments:secondary_approve"), true);
    assert.equal(hasInstitutionPermission("lead_verifier", "members:manage"), false);
    assert.equal(hasInstitutionPermission("assessor", "assessments:primary_review"), true);
    assert.equal(hasInstitutionPermission("assessor", "assessments:secondary_approve"), false);
    assert.equal(hasInstitutionPermission("assessor", "credentials:issue"), false);
    assert.equal(hasInstitutionPermission("auditor", "audit:read"), true);
    assert.equal(hasInstitutionPermission("auditor", "assessments:write"), false);
    assert.equal(hasInstitutionPermission("auditor", "evidence:submit"), false);

    // Multi-party sensitivity detection
    assert.equal(requiresMultiPartyApproval({ nsqfLevel: 5, tradeTitle: "Carpentry" }), true);
    assert.equal(requiresMultiPartyApproval({ nsqfLevel: 4, tradeTitle: "Solar High-Voltage Wiring" }), true);
    assert.equal(requiresMultiPartyApproval({ nsqfLevel: 3, tradeTitle: "Tailoring", isSensitiveAttestation: true }), true);
    assert.equal(requiresMultiPartyApproval({ nsqfLevel: 3, tradeTitle: "Tailoring" }), false);

    // Conflicting self-approval blocked
    const selfConflict = evaluateAssessmentDecision({
      action: "secondary_approve",
      actorUserId: "u-1",
      actorRole: "owner",
      assessment: {
        status: "primary_approved",
        requires_dual_approval: true,
        primary_reviewer_id: "u-1",
        secondary_approver_id: null,
        worker_consent_granted: true,
        evidenceCount: 1,
      },
    });
    assert.equal(selfConflict.allowed, false);
    assert.equal(selfConflict.statusCode, 409);
    assert.equal(selfConflict.code, "CONFLICT_SELF_APPROVAL");

    // Unverified institution cannot issue live real badges
    const unverifiedLive = evaluateCredentialIssuanceEligibility({
      institution: { verification_status: "in_review", partner_status: "pilot_proposal" },
      actorRole: "owner",
      learnerConsentObtained: true,
      isSimulated: false,
      evidenceOrigin: "real",
      isStrictLiveProduction: false,
      assessment: {
        status: "approved",
        requires_dual_approval: true,
        primary_reviewer_id: "u-1",
        secondary_approver_id: "u-2",
        worker_consent_granted: true,
        evidence_origin: "real",
      },
    });
    assert.equal(unverifiedLive.allowed, false);
    assert.equal(unverifiedLive.statusCode, 403);
    assert.equal(unverifiedLive.code, "INSTITUTION_NOT_AUTHORIZED_FOR_LIVE_BADGES");

    // Simulated evidence cannot issue a real badge
    const simToReal = evaluateCredentialIssuanceEligibility({
      institution: { verification_status: "verified", partner_status: "operational" },
      actorRole: "owner",
      learnerConsentObtained: true,
      isSimulated: false,
      evidenceOrigin: "real",
      isStrictLiveProduction: false,
      assessment: {
        status: "approved",
        requires_dual_approval: false,
        primary_reviewer_id: "u-1",
        secondary_approver_id: null,
        worker_consent_granted: true,
        evidence_origin: "simulated_sandbox",
      },
    });
    assert.equal(simToReal.allowed, false);
    assert.equal(simToReal.statusCode, 409);

    // Simulated issuance strictly blocked in live production
    const simInProd = evaluateCredentialIssuanceEligibility({
      institution: { verification_status: "verified", partner_status: "operational" },
      actorRole: "owner",
      learnerConsentObtained: true,
      isSimulated: true,
      evidenceOrigin: "simulated_sandbox",
      isStrictLiveProduction: true,
      assessment: null,
    });
    assert.equal(simInProd.allowed, false);
    assert.equal(simInProd.statusCode, 403);
  });

  // ── 2. INSTITUTION ONBOARDING, ANTI-SPOOFING & VERIFIER REVOCATION ─────────
  test("Institution onboarding blocks verification spoofing and enforces verifier RBAC + immediate revocation", async () => {
    __setTestSession(ownerA);

    // Attempt to self-assign verified status -> 403
    const spoofRes = await postOrg(
      makeReq("http://localhost/api/institution/organization", "POST", {
        name: "Guwahati ITI & Solar Guild",
        institutionType: "vocational_iti",
        state: "Assam",
        district: "Kamrup Metropolitan",
        contactEmail: "principal@guwahati-iti.example",
        verificationStatus: "verified",
      })
    );
    assert.equal(spoofRes.status, 403);

    // Valid onboarding -> 201, starts in_review
    const createRes = await postOrg(
      makeReq("http://localhost/api/institution/organization", "POST", {
        name: "Guwahati ITI & Solar Guild",
        institutionType: "vocational_iti",
        state: "Assam",
        district: "Kamrup Metropolitan",
        city: "Guwahati",
        accreditationCode: "NCVT-AS-014",
        primaryTrades: ["Solar PV", "Electrical"],
        contactEmail: "principal@guwahati-iti.example",
      })
    );
    assert.equal(createRes.status, 201);
    const createdJson = await createRes.json();
    const instA = createdJson.data;
    assert.equal(instA.verification_status, "in_review");
    assert.equal(instA.partner_status, "pilot_proposal");

    // Duplicate registration blocked -> 409
    const dupRes = await postOrg(
      makeReq("http://localhost/api/institution/organization", "POST", {
        name: "Duplicate Guild",
        institutionType: "vocational_iti",
        state: "Assam",
        district: "Kamrup Metropolitan",
        contactEmail: "dup@guwahati-iti.example",
      })
    );
    assert.equal(dupRes.status, 409);

    // Profile PATCH spoofing partnerStatus -> 403
    const patchSpoof = await patchOrg(
      makeReq("http://localhost/api/institution/organization", "PATCH", {
        name: "Guwahati ITI Updated",
        partnerStatus: "operational",
      })
    );
    assert.equal(patchSpoof.status, 403);

    // Add authorized verifiers: leadVerifierA, assessorA, auditorA
    const addLead = await postMember(
      makeReq("http://localhost/api/institution/members", "POST", {
        phone: leadVerifierA.phone,
        designation: "Chief Examination Controller",
        memberRole: "lead_verifier",
      })
    );
    assert.equal(addLead.status, 201);

    const addAssessor = await postMember(
      makeReq("http://localhost/api/institution/members", "POST", {
        phone: assessorA.phone,
        designation: "Practical Trade Assessor",
        memberRole: "assessor",
      })
    );
    assert.equal(addAssessor.status, 201);

    const addAuditor = await postMember(
      makeReq("http://localhost/api/institution/members", "POST", {
        phone: auditorA.phone,
        designation: "External Compliance Auditor",
        memberRole: "auditor",
      })
    );
    assert.equal(addAuditor.status, 201);
    const auditorMemberId = (await addAuditor.json()).data.id;

    // Non-owner cannot add members or update institution profile
    __setTestSession(leadVerifierA);
    const leadAddDenied = await postMember(
      makeReq("http://localhost/api/institution/members", "POST", {
        phone: ownerB.phone,
        memberRole: "assessor",
      })
    );
    assert.equal(leadAddDenied.status, 403);

    const leadPatchOrgDenied = await patchOrg(
      makeReq("http://localhost/api/institution/organization", "PATCH", {
        name: "Unauthorized Rename",
      })
    );
    assert.equal(leadPatchOrgDenied.status, 403);

    // Active auditor can read audit log, cannot create cohort/assessment
    __setTestSession(auditorA);
    const auditorAuditOk = await getAudit();
    assert.equal(auditorAuditOk.status, 200);

    const auditorCohortDenied = await postCohort(
      makeReq("http://localhost/api/institution/cohorts", "POST", {
        name: "Unauthorized Cohort",
        trade: "Electrical",
        targetCapacity: 20,
        startDate: "2026-12-28",
      })
    );
    assert.equal(auditorCohortDenied.status, 403);

    // Owner immediately revokes auditorA
    __setTestSession(ownerA);
    const revokeAud = await deleteMember(
      makeReq(`http://localhost/api/institution/members?memberId=${auditorMemberId}`, "DELETE")
    );
    assert.equal(revokeAud.status, 200);

    // Revoked auditor immediately loses all institutional access
    __setTestSession(auditorA);
    const revokedAuditRes = await getAudit();
    assert.equal(revokedAuditRes.status, 404);
    const revokedMembersRes = await getMembers();
    assert.equal(revokedMembersRes.status, 404);
  });

  // ── 3. FULL MULTI-PARTY ASSESSMENT, RESTRICTED EVIDENCE, ISSUANCE, VERIFICATION, DISCLOSURE & REVOCATION ──
  test("End-to-end multi-party assessment, restricted evidence vault, cryptographic verification, disclosure control & terminal revocation", async () => {
    // 1. Setup Inst A with Owner A, Lead Verifier A, Assessor A, Signatory, Cohort, Enrolled Worker 1
    __setTestSession(ownerA);
    const instARes = await postOrg(
      makeReq("http://localhost/api/institution/organization", "POST", {
        name: "Assam Skill Certification Institute",
        institutionType: "state_mission",
        state: "Assam",
        district: "Kamrup Metropolitan",
        contactEmail: "cert@assam-skill.example",
      })
    );
    assert.equal(instARes.status, 201);
    const instA = (await instARes.json()).data;

    await postMember(
      makeReq("http://localhost/api/institution/members", "POST", {
        phone: leadVerifierA.phone,
        designation: "Lead Verifier",
        memberRole: "lead_verifier",
      })
    );
    await postMember(
      makeReq("http://localhost/api/institution/members", "POST", {
        phone: assessorA.phone,
        designation: "Field Assessor",
        memberRole: "assessor",
      })
    );

    const sigRes = await postSignatory(
      makeReq("http://localhost/api/institution/signatories", "POST", {
        institutionId: instA.id,
        fullName: "Dr. Pranjal Deka",
        designation: "Director of Certification",
      })
    );
    assert.equal(sigRes.status, 201);

    const cohortRes = await postCohort(
      makeReq("http://localhost/api/institution/cohorts", "POST", {
        name: "Guwahati Solar PV Batch 2026-Q4",
        trade: "Solar Photovoltaic Technician",
        targetCapacity: 25,
        startDate: "2026-12-01",
      })
    );
    assert.equal(cohortRes.status, 201);
    const cohortA = (await cohortRes.json()).data;

    const enrollRes = await postParticipant(
      makeReq(`http://localhost/api/institution/cohorts/${cohortA.id}/participants`, "POST", {
        workerProfileId: "p14-wp-1",
        consent: true,
      }),
      { params: Promise.resolve({ id: cohortA.id }) }
    );
    assert.equal(enrollRes.status, 200);

    // 2. Assessor A creates sensitive NSQF 5 REAL assessment & attaches restricted evidence
    __setTestSession(assessorA);
    const assessRes = await postAssessment(
      makeReq("http://localhost/api/institution/assessments", "POST", {
        cohortId: cohortA.id,
        workerProfileId: "p14-wp-1",
        tradeTitle: "Solar Photovoltaic High-Voltage Wiring",
        nsqfLevel: 5,
        assessmentReference: "ASSESS-GUW-2026-501",
        evidenceOrigin: "real",
        workerConsentGranted: true,
        score: 91,
        practicalPassed: true,
      })
    );
    assert.equal(assessRes.status, 201);
    const assessment = (await assessRes.json()).data.assessment;
    assert.equal(assessment.requires_dual_approval, true);
    assert.equal(assessment.status, "submitted");

    const evPost = await postEvidence(
      makeReq(`http://localhost/api/institution/assessments/${assessment.id}/evidence`, "POST", {
        evidenceType: "practical_rubric",
        title: "Practical Inverter Commissioning Rubric",
        artifactSummary: "Scored 91/100 on live 5kW grid-tie commissioning safety checklist.",
        evidenceOrigin: "real",
        workerDisclosureAllowed: true,
      }),
      { params: Promise.resolve({ id: assessment.id }) }
    );
    assert.equal(evPost.status, 201);
    const evidenceItem = (await evPost.json()).data.evidence;
    assert.ok(evidenceItem.artifact_sha256 && evidenceItem.artifact_sha256.length === 64);

    // 3. Restricted Evidence Vault Access Checks:
    // Worker 1 (subject) can read -> 200
    __setTestSession(worker1);
    const evWorker1 = await getEvidence(
      makeReq(`http://localhost/api/institution/assessments/${assessment.id}/evidence`),
      { params: Promise.resolve({ id: assessment.id }) }
    );
    assert.equal(evWorker1.status, 200);
    assert.equal((await evWorker1.json()).data.evidence.length, 1);

    // Worker 2 (unrelated) blocked -> 403
    __setTestSession(worker2);
    const evWorker2 = await getEvidence(
      makeReq(`http://localhost/api/institution/assessments/${assessment.id}/evidence`),
      { params: Promise.resolve({ id: assessment.id }) }
    );
    assert.equal(evWorker2.status, 403);

    // Customer blocked -> 403
    __setTestSession(customer1);
    const evCustomer = await getEvidence(
      makeReq(`http://localhost/api/institution/assessments/${assessment.id}/evidence`),
      { params: Promise.resolve({ id: assessment.id }) }
    );
    assert.equal(evCustomer.status, 403);

    // 4. Multi-Party Approval Workflow & Conflicting Approval Blocks:
    // Assessor A grants primary approval -> primary_approved
    __setTestSession(assessorA);
    const primaryRes = await patchAssessment(
      makeReq(`http://localhost/api/institution/assessments/${assessment.id}`, "PATCH", {
        action: "primary_approve",
        notes: "Verified practical wiring, earthing, and isolation switches.",
      }),
      { params: Promise.resolve({ id: assessment.id }) }
    );
    assert.equal(primaryRes.status, 200);
    assert.equal((await primaryRes.json()).data.assessment.status, "primary_approved");

    // Assessor A cannot grant secondary approval (role + self-approval conflict)
    const assessorSecondaryBlocked = await patchAssessment(
      makeReq(`http://localhost/api/institution/assessments/${assessment.id}`, "PATCH", {
        action: "secondary_approve",
        notes: "Self-approval attempt",
      }),
      { params: Promise.resolve({ id: assessment.id }) }
    );
    assert.ok(assessorSecondaryBlocked.status === 403 || assessorSecondaryBlocked.status === 409);

    // Test owner self-approval conflict on a separate NSQF 5 assessment
    __setTestSession(ownerA);
    const selfAssessRes = await postAssessment(
      makeReq("http://localhost/api/institution/assessments", "POST", {
        workerProfileId: "p14-wp-1",
        tradeTitle: "Industrial Electrical Safety",
        nsqfLevel: 5,
        assessmentReference: "ASSESS-SELF-001",
        evidenceOrigin: "simulated_sandbox",
        workerConsentGranted: true,
        score: 88,
        practicalPassed: true,
      })
    );
    const selfAssess = (await selfAssessRes.json()).data.assessment;
    // Primary approve without any evidence attached -> blocked (400/409 EVIDENCE_REQUIRED)
    const noEvPrimary = await patchAssessment(
      makeReq(`http://localhost/api/institution/assessments/${selfAssess.id}`, "PATCH", {
        action: "primary_approve",
      }),
      { params: Promise.resolve({ id: selfAssess.id }) }
    );
    assert.ok(noEvPrimary.status === 400 || noEvPrimary.status === 409);

    // Attach simulated sandbox evidence to selfAssess
    const selfEv = await postEvidence(
      makeReq(`http://localhost/api/institution/assessments/${selfAssess.id}/evidence`, "POST", {
        evidenceType: "exam_sheet",
        title: "Simulated Safety Exam Sheet",
        artifactSummary: "Sandbox practical safety walkthrough score sheet for testing.",
        evidenceOrigin: "simulated_sandbox",
      }),
      { params: Promise.resolve({ id: selfAssess.id }) }
    );
    assert.equal(selfEv.status, 201);

    const ownerPrimaryOk = await patchAssessment(
      makeReq(`http://localhost/api/institution/assessments/${selfAssess.id}`, "PATCH", {
        action: "primary_approve",
      }),
      { params: Promise.resolve({ id: selfAssess.id }) }
    );
    assert.equal(ownerPrimaryOk.status, 200);
    const ownerSelfSecondary = await patchAssessment(
      makeReq(`http://localhost/api/institution/assessments/${selfAssess.id}`, "PATCH", {
        action: "secondary_approve",
      }),
      { params: Promise.resolve({ id: selfAssess.id }) }
    );
    assert.equal(ownerSelfSecondary.status, 409);
    const conflictJson = await ownerSelfSecondary.json();
    assert.equal(conflictJson.error?.code, "CONFLICT_SELF_APPROVAL");

    // Owner A attempting to issue credential BEFORE secondary approval -> 409
    const prematureIssue = await postCredential(
      makeReq("http://localhost/api/institution/credentials", "POST", {
        institutionId: instA.id,
        assessmentId: assessment.id,
        workerProfileId: "p14-wp-1",
        tradeTitle: assessment.trade_title,
        nsqfLevel: 5,
        learnerConsentObtained: true,
        isSimulated: false,
        evidenceOrigin: "real",
      })
    );
    assert.ok(prematureIssue.status === 403 || prematureIssue.status === 409);

    // Lead Verifier A (distinct user!) grants independent secondary approval -> approved
    __setTestSession(leadVerifierA);
    const secondaryRes = await patchAssessment(
      makeReq(`http://localhost/api/institution/assessments/${assessment.id}`, "PATCH", {
        action: "secondary_approve",
        notes: "Independent review confirmed practical rubric & earthing test.",
      }),
      { params: Promise.resolve({ id: assessment.id }) }
    );
    assert.equal(secondaryRes.status, 200);
    const approvedAssess = (await secondaryRes.json()).data.assessment;
    assert.equal(approvedAssess.status, "approved");
    assert.equal(approvedAssess.primary_reviewer_id, assessorA.id);
    assert.equal(approvedAssess.secondary_approver_id, leadVerifierA.id);

    // 5. Unauthorized Badge Issuance Blocks:
    // 5a. Unverified institution ('in_review') CANNOT issue 'real' live credential -> 403
    __setTestSession(ownerA);
    const unverifiedLiveAttempt = await postCredential(
      makeReq("http://localhost/api/institution/credentials", "POST", {
        institutionId: instA.id,
        assessmentId: assessment.id,
        workerProfileId: "p14-wp-1",
        tradeTitle: assessment.trade_title,
        nsqfLevel: 5,
        learnerConsentObtained: true,
        isSimulated: false,
        evidenceOrigin: "real",
      })
    );
    assert.equal(unverifiedLiveAttempt.status, 403);
    assert.equal(
      (await unverifiedLiveAttempt.json()).error?.code,
      "INSTITUTION_NOT_AUTHORIZED_FOR_LIVE_BADGES"
    );

    // 5b. Approve simulated assessment by second distinct verifier and issue clearly-tagged SIMULATED credential
    __setTestSession(leadVerifierA);
    await patchAssessment(
      makeReq(`http://localhost/api/institution/assessments/${selfAssess.id}`, "PATCH", {
        action: "secondary_approve",
      }),
      { params: Promise.resolve({ id: selfAssess.id }) }
    );

    // Assessor CANNOT issue even simulated credential -> 403
    __setTestSession(assessorA);
    const assessorIssueDenied = await postCredential(
      makeReq("http://localhost/api/institution/credentials", "POST", {
        institutionId: instA.id,
        assessmentId: selfAssess.id,
        workerProfileId: "p14-wp-1",
        tradeTitle: selfAssess.trade_title,
        nsqfLevel: 5,
        learnerConsentObtained: true,
        isSimulated: true,
        evidenceOrigin: "simulated_sandbox",
      })
    );
    assert.equal(assessorIssueDenied.status, 403);

    // Simulated credential issued by Lead Verifier A -> 201, clearly tagged simulated, ignores spoofed issuer name
    __setTestSession(leadVerifierA);
    const simIssueRes = await postCredential(
      makeReq("http://localhost/api/institution/credentials", "POST", {
        institutionId: instA.id,
        assessmentId: selfAssess.id,
        workerProfileId: "p14-wp-1",
        tradeTitle: selfAssess.trade_title,
        nsqfLevel: 5,
        learnerConsentObtained: true,
        isSimulated: true,
        evidenceOrigin: "simulated_sandbox",
        authorizedIssuerName: "SPOOFED MINISTER",
      })
    );
    assert.equal(simIssueRes.status, 201);
    const simCred = (await simIssueRes.json()).data.credential;
    assert.equal(simCred.is_simulated, true);
    assert.equal(simCred.evidence_origin, "simulated_sandbox");
    assert.equal(simCred.authorized_issuer_name, leadVerifierA.fullName);
    assert.equal(simCred.issued_by_user_id, leadVerifierA.id);

    // Public verification of simulated credential marks it as 'demo' (NEVER live 'active')
    const simPublicVerify = await getPublicVerify(
      makeReq(`http://localhost/api/verify/${simCred.credential_identifier}`),
      { params: Promise.resolve({ registryId: simCred.credential_identifier }) }
    );
    assert.equal(simPublicVerify.status, 200);
    const simPublicBody = await simPublicVerify.json();
    assert.equal(simPublicBody.data.status, "demo");
    assert.equal(simPublicBody.data.isDemo, true);

    // 5c. Governance verifies Inst A -> now real credential issuance works ONLY with worker consent
    localDemoStore.saveInstitution({
      ...localDemoStore.findInstitutionById(instA.id)!,
      verification_status: "verified",
      partner_status: "operational",
    });

    // Worker 1 temporarily withdraws assessment consent -> issuance blocked 403
    __setTestSession(worker1);
    const withdrawConsent = await patchAssessment(
      makeReq(`http://localhost/api/institution/assessments/${assessment.id}`, "PATCH", {
        action: "toggle_worker_consent",
        workerConsentGranted: false,
      }),
      { params: Promise.resolve({ id: assessment.id }) }
    );
    assert.equal(withdrawConsent.status, 200);

    __setTestSession(ownerA);
    const blockedNoConsent = await postCredential(
      makeReq("http://localhost/api/institution/credentials", "POST", {
        institutionId: instA.id,
        assessmentId: assessment.id,
        workerProfileId: "p14-wp-1",
        tradeTitle: assessment.trade_title,
        nsqfLevel: 5,
        learnerConsentObtained: true,
        isSimulated: false,
        evidenceOrigin: "real",
      })
    );
    assert.equal(blockedNoConsent.status, 403);
    assert.equal((await blockedNoConsent.json()).error?.code, "WORKER_CONSENT_REQUIRED");

    // Worker 1 re-grants consent -> Owner A issues REAL cryptographically signed credential
    __setTestSession(worker1);
    await patchAssessment(
      makeReq(`http://localhost/api/institution/assessments/${assessment.id}`, "PATCH", {
        action: "toggle_worker_consent",
        workerConsentGranted: true,
      }),
      { params: Promise.resolve({ id: assessment.id }) }
    );

    __setTestSession(ownerA);
    const realIssueRes = await postCredential(
      makeReq("http://localhost/api/institution/credentials", "POST", {
        institutionId: instA.id,
        assessmentId: assessment.id,
        workerProfileId: "p14-wp-1",
        tradeTitle: assessment.trade_title,
        nsqfLevel: 5,
        learnerConsentObtained: true,
        isSimulated: false,
        evidenceOrigin: "real",
        expiresInDays: 365,
      })
    );
    assert.equal(realIssueRes.status, 201);
    const realCred = (await realIssueRes.json()).data.credential;
    assert.equal(realCred.is_simulated, false);
    assert.equal(realCred.evidence_origin, "real");
    assert.ok(realCred.credential_identifier.startsWith("KST-INST-"));
    assert.ok(realCred.integrity_signature.length >= 32);
    assert.ok(realCred.canonical_payload_hash && realCred.canonical_payload_hash.length === 64);
    assert.equal(realCred.issued_by_user_id, ownerA.id);

    // 6. Cryptographic Verification (Valid, Tampered, Expired, Worker Private, Suspended, Terminal Revoked)
    const verifyValidRes = await postSandboxVerify(
      makeReq("http://localhost/api/institution/sandbox/verify", "POST", {
        credentialIdentifier: realCred.credential_identifier,
      })
    );
    assert.equal(verifyValidRes.status, 200);
    assert.equal(verifyValidRes.headers.get("cache-control"), "no-store, max-age=0");
    const validVerify = (await verifyValidRes.json()).data.verification;
    assert.equal(validVerify.isValid, true);
    assert.ok(
      validVerify.status === "issued" || validVerify.status === "active" || validVerify.status === "verified"
    );
    assert.equal(validVerify.signatureVerified, true);
    assert.equal(validVerify.isSimulated, false);

    // Public /api/verify/[registryId] also verifies KST-INST-...
    const publicValidRes = await getPublicVerify(
      makeReq(`http://localhost/api/verify/${realCred.credential_identifier}`),
      { params: Promise.resolve({ registryId: realCred.credential_identifier }) }
    );
    assert.equal(publicValidRes.status, 200);
    const publicValid = (await publicValidRes.json()).data;
    assert.equal(publicValid.status, "active");
    assert.equal(publicValid.isValid, true);
    assert.equal(publicValid.worker?.primaryTrade, assessment.trade_title);

    // 6a. Tamper detection: mutate trade_title without updating signature -> detected as 'tampered'
    const originalTrade = realCred.trade_title;
    localDemoStore.saveInstitutionalCredential({
      ...localDemoStore.getInstitutionalCredentialById(realCred.id)!,
      trade_title: "Tampered Master Surgeon",
    });
    const tamperRes = await postSandboxVerify(
      makeReq("http://localhost/api/institution/sandbox/verify", "POST", {
        credentialIdentifier: realCred.credential_identifier,
      })
    );
    const tamperBody = (await tamperRes.json()).data.verification;
    assert.equal(tamperBody.isValid, false);
    assert.equal(tamperBody.status, "tampered");
    localDemoStore.saveInstitutionalCredential({
      ...localDemoStore.getInstitutionalCredentialById(realCred.id)!,
      trade_title: originalTrade,
    });

    // 6b. Expiration enforcement:
    // First confirm mutating expires_at without re-signing is caught as 'tampered' (canonical payload binds expiresAt)
    const originalExpiry = realCred.expires_at;
    localDemoStore.saveInstitutionalCredential({
      ...localDemoStore.getInstitutionalCredentialById(realCred.id)!,
      expires_at: new Date(Date.now() - 86400 * 1000).toISOString(),
    });
    const tamperedExpiryRes = await postSandboxVerify(
      makeReq("http://localhost/api/institution/sandbox/verify", "POST", {
        credentialIdentifier: realCred.credential_identifier,
      })
    );
    assert.equal((await tamperedExpiryRes.json()).data.verification.status, "tampered");
    localDemoStore.saveInstitutionalCredential({
      ...localDemoStore.getInstitutionalCredentialById(realCred.id)!,
      expires_at: originalExpiry,
    });

    // Now test a genuinely signed credential whose signed expiresAt has elapsed -> detected as 'expired'
    const pastExpiredCred = await issueInstitutionalCredential({
      institutionId: instA.id,
      workerProfileId: "p14-wp-1",
      tradeTitle: "Expired Solar Safety Refresher",
      nsqfLevel: 3,
      assessmentReference: "ASSESS-EXPIRED-001",
      authorizedIssuerName: ownerA.fullName,
      authorizedIssuerRole: "owner",
      issuedByUserId: ownerA.id,
      learnerConsentObtained: true,
      expiresAt: new Date(Date.now() - 3600 * 1000).toISOString(),
      isSimulated: false,
      evidenceOrigin: "real",
    });
    const expiredRes = await postSandboxVerify(
      makeReq("http://localhost/api/institution/sandbox/verify", "POST", {
        credentialIdentifier: pastExpiredCred.credential_identifier,
      })
    );
    const expiredBody = (await expiredRes.json()).data.verification;
    assert.equal(expiredBody.isValid, false);
    assert.equal(expiredBody.status, "expired");
    assert.equal(expiredBody.signatureVerified, true);

    // 6c. Worker Disclosure Control: Worker 2 blocked, Worker 1 toggles private -> redacted & 403 public
    __setTestSession(worker2);
    const w2ToggleDenied = await patchCredential(
      makeReq("http://localhost/api/institution/credentials", "PATCH", {
        credentialId: realCred.id,
        action: "toggle_disclosure",
        workerDisclosureEnabled: false,
      })
    );
    assert.equal(w2ToggleDenied.status, 403);

    __setTestSession(worker1);
    const w1HideRes = await patchCredential(
      makeReq("http://localhost/api/institution/credentials", "PATCH", {
        credentialId: realCred.id,
        action: "toggle_disclosure",
        workerDisclosureEnabled: false,
      })
    );
    assert.equal(w1HideRes.status, 200);

    const hiddenVerify = await getPublicVerify(
      makeReq(`http://localhost/api/verify/${realCred.credential_identifier}`),
      { params: Promise.resolve({ registryId: realCred.credential_identifier }) }
    );
    assert.equal(hiddenVerify.status, 403);
    const hiddenBody = await hiddenVerify.json();
    assert.equal(hiddenBody.data.status, "private");
    assert.equal(hiddenBody.data.worker, null);

    // Worker 1 restores public disclosure
    await patchCredential(
      makeReq("http://localhost/api/institution/credentials", "PATCH", {
        credentialId: realCred.id,
        action: "toggle_disclosure",
        workerDisclosureEnabled: true,
      })
    );

    // 6d. Suspend -> Reactivate -> Terminal Revoke (and verify cannot reactivate after revoke)
    __setTestSession(ownerA);
    const suspRes = await patchCredential(
      makeReq("http://localhost/api/institution/credentials", "PATCH", {
        credentialId: realCred.id,
        action: "suspend",
        reason: "Routine audit review",
      })
    );
    assert.equal(suspRes.status, 200);
    const suspVerify = (
      await (
        await postSandboxVerify(
          makeReq("http://localhost/api/institution/sandbox/verify", "POST", {
            credentialIdentifier: realCred.credential_identifier,
          })
        )
      ).json()
    ).data.verification;
    assert.equal(suspVerify.isValid, false);
    assert.equal(suspVerify.status, "suspended");

    const reactRes = await patchCredential(
      makeReq("http://localhost/api/institution/credentials", "PATCH", {
        credentialId: realCred.id,
        action: "reactivate",
        reason: "Audit cleared",
      })
    );
    assert.equal(reactRes.status, 200);

    const revRes = await patchCredential(
      makeReq("http://localhost/api/institution/credentials", "PATCH", {
        credentialId: realCred.id,
        action: "revoke",
        reason: "Replaced by recertification",
      })
    );
    assert.equal(revRes.status, 200);

    const revVerify = (
      await (
        await postSandboxVerify(
          makeReq("http://localhost/api/institution/sandbox/verify", "POST", {
            credentialIdentifier: realCred.credential_identifier,
          })
        )
      ).json()
    ).data.verification;
    assert.equal(revVerify.isValid, false);
    assert.equal(revVerify.status, "revoked");

    // Revoked is terminal -> reactivation must fail with 409
    const illegalReact = await patchCredential(
      makeReq("http://localhost/api/institution/credentials", "PATCH", {
        credentialId: realCred.id,
        action: "reactivate",
        reason: "Should fail",
      })
    );
    assert.equal(illegalReact.status, 409);

    // 7. Audit History & Institution-Scoped Analytics
    const auditRes = await getAudit();
    assert.equal(auditRes.status, 200);
    const auditEvents = (await auditRes.json()).data.events;
    const eventTypes = new Set(auditEvents.map((e: { event_type: string }) => e.event_type));
    assert.ok(eventTypes.has("assessment_created"));
    assert.ok(eventTypes.has("evidence_submitted"));
    assert.ok(eventTypes.has("primary_approved"));
    assert.ok(eventTypes.has("approval_conflict_blocked"));
    assert.ok(eventTypes.has("secondary_approved"));
    assert.ok(eventTypes.has("credential_issued"));
    assert.ok(eventTypes.has("credential_suspended"));
    assert.ok(eventTypes.has("credential_reactivated"));
    assert.ok(eventTypes.has("credential_revoked"));
    assert.ok(eventTypes.has("disclosure_toggled"));
  });

  // ── 4. CROSS-INSTITUTION ISOLATION (INST A vs INST B) & REAL SCOPED ANALYTICS ──
  test("Cross-institution isolation strictly separates cohorts, assessments, evidence, credentials, audit & analytics", async () => {
    // Inst A registers & creates cohort + assessment + evidence + simulated credential
    __setTestSession(ownerA);
    const instA = (
      await (
        await postOrg(
          makeReq("http://localhost/api/institution/organization", "POST", {
            name: "Guwahati Electrical Guild",
            institutionType: "vocational_iti",
            state: "Assam",
            district: "Kamrup Metropolitan",
            contactEmail: "a@guild.example",
          })
        )
      ).json()
    ).data;

    const cohortA = (
      await (
        await postCohort(
          makeReq("http://localhost/api/institution/cohorts", "POST", {
            name: "Inst A Cohort",
            trade: "Carpentry",
            targetCapacity: 20,
            startDate: "2026-12-01",
          })
        )
      ).json()
    ).data;

    const assessA = (
      await (
        await postAssessment(
          makeReq("http://localhost/api/institution/assessments", "POST", {
            cohortId: cohortA.id,
            workerProfileId: "p14-wp-1",
            tradeTitle: "Carpentry Joinery",
            nsqfLevel: 3,
            assessmentReference: "INSTA-REF-01",
            evidenceOrigin: "simulated_sandbox",
            workerConsentGranted: true,
            score: 85,
            practicalPassed: true,
          })
        )
      ).json()
    ).data.assessment;

    await postEvidence(
      makeReq(`http://localhost/api/institution/assessments/${assessA.id}/evidence`, "POST", {
        evidenceType: "practical_rubric",
        title: "Inst A Private Evidence",
        artifactSummary: "Confidential joinery rubric",
        evidenceOrigin: "simulated_sandbox",
      }),
      { params: Promise.resolve({ id: assessA.id }) }
    );

    await patchAssessment(
      makeReq(`http://localhost/api/institution/assessments/${assessA.id}`, "PATCH", {
        action: "primary_approve",
      }),
      { params: Promise.resolve({ id: assessA.id }) }
    );

    const credA = (
      await (
        await postCredential(
          makeReq("http://localhost/api/institution/credentials", "POST", {
            institutionId: instA.id,
            assessmentId: assessA.id,
            workerProfileId: "p14-wp-1",
            tradeTitle: "Carpentry Joinery",
            nsqfLevel: 3,
            learnerConsentObtained: true,
            isSimulated: true,
            evidenceOrigin: "simulated_sandbox",
          })
        )
      ).json()
    ).data.credential;

    // Inst B registers separately
    __setTestSession(ownerB);
    const instBRes = await postOrg(
      makeReq("http://localhost/api/institution/organization", "POST", {
        name: "Shillong Artisan Council",
        institutionType: "polytechnic",
        state: "Meghalaya",
        district: "East Khasi Hills",
        contactEmail: "b@shillong.example",
      })
    );
    assert.equal(instBRes.status, 201);

    // Inst B sees ZERO of Inst A's data across every list & analytics endpoint
    const bCohorts = await (await getCohorts(makeReq("http://localhost/api/institution/cohorts"))).json();
    assert.equal(bCohorts.data.length, 0);

    const bAssess = await (await getAssessments()).json();
    assert.equal(bAssess.data.assessments.length, 0);

    const bCreds = await (await getCredentials(makeReq("http://localhost/api/institution/credentials"))).json();
    assert.equal(bCreds.data.credentials.length, 0);

    const bAudit = await (await getAudit()).json();
    assert.equal(bAudit.data.events.length, 0);

    const bMetrics = await (await getMetrics(makeReq("http://localhost/api/institution/metrics"))).json();
    assert.equal(bMetrics.data.analytics.activeCohortsCount, 0);
    assert.equal(bMetrics.data.analytics.credentials.total, 0);
    assert.equal(bMetrics.data.aggregateMetrics.credentialsIssued, 0);

    // Inst B attempting cross-tenant reads/writes against Inst A -> strictly blocked (403/404)
    const crossCohortQuery = await getCohorts(
      makeReq(`http://localhost/api/institution/cohorts?institutionId=${instA.id}`)
    );
    assert.equal(crossCohortQuery.status, 403);

    const crossParticipants = await getParticipants(
      makeReq(`http://localhost/api/institution/cohorts/${cohortA.id}/participants`),
      { params: Promise.resolve({ id: cohortA.id }) }
    );
    assert.equal(crossParticipants.status, 403);

    const crossEvidence = await getEvidence(
      makeReq(`http://localhost/api/institution/assessments/${assessA.id}/evidence`),
      { params: Promise.resolve({ id: assessA.id }) }
    );
    assert.equal(crossEvidence.status, 403);

    const crossReview = await patchAssessment(
      makeReq(`http://localhost/api/institution/assessments/${assessA.id}`, "PATCH", {
        action: "reject",
        reason: "Cross-tenant sabotage",
      }),
      { params: Promise.resolve({ id: assessA.id }) }
    );
    assert.ok(crossReview.status === 403 || crossReview.status === 404);

    const crossRevoke = await patchCredential(
      makeReq("http://localhost/api/institution/credentials", "PATCH", {
        credentialId: credA.id,
        action: "revoke",
        reason: "Cross-tenant sabotage",
      })
    );
    assert.ok(crossRevoke.status === 403 || crossRevoke.status === 404);

    // Inst A's analytics reflect ONLY Inst A's real counts (1 cohort, 1 assessment, 1 simulated credential)
    __setTestSession(ownerA);
    const aMetrics = await (await getMetrics(makeReq("http://localhost/api/institution/metrics"))).json();
    assert.equal(aMetrics.data.analytics.activeCohortsCount, 1);
    assert.equal(aMetrics.data.analytics.assessments.total, 1);
    assert.equal(aMetrics.data.analytics.credentials.simulatedCount, 1);
    assert.equal(aMetrics.data.analytics.credentials.realCount, 0);
  });

  // ── 5. STATIC SECURITY, TRANSACTIONAL WRITE & DESIGN GOVERNANCE INVARIANTS ──
  test("Governance attestation route derives actor from session, checks DB errors, and UI complies with DESIGN.md v3.0", () => {
    const root = process.cwd();

    const attestationsSrc = fs.readFileSync(
      path.join(root, "src/app/api/governance/attestations/route.ts"),
      "utf-8"
    );
    assert.ok(
      attestationsSrc.includes("requireAdmin()"),
      "Governance attestation route must authenticate via requireAdmin()"
    );
    assert.ok(
      attestationsSrc.includes("adminUser.id"),
      "Governance attestation actor must be derived from authenticated session"
    );
    assert.ok(
      !attestationsSrc.includes("body.verifierIdentity") && !attestationsSrc.includes("body.revokedBy"),
      "Governance attestation route must not trust client-supplied verifierIdentity/revokedBy"
    );
    assert.ok(
      attestationsSrc.includes("if (evErr)") && attestationsSrc.includes("if (recErr)"),
      "Governance attestation route must verify DB errors before returning success"
    );

    const instDbSrc = fs.readFileSync(
      path.join(root, "src/lib/supabase/db/institutions.ts"),
      "utf-8"
    );
    assert.ok(
      !instDbSrc.includes("DEMO_INSTITUTIONS"),
      "Hardcoded DEMO_INSTITUTIONS mock array must stay eliminated"
    );

    const dashboardSrc = fs.readFileSync(
      path.join(root, "src/components/dashboard/institution-dashboard-view.tsx"),
      "utf-8"
    );
    assert.ok(
      !/rounded-(xl|2xl|3xl)/.test(dashboardSrc),
      "Institution dashboard must obey DESIGN.md v3.0 calibrated radius rules (no rounded-xl/2xl/3xl)"
    );
    assert.ok(
      !dashboardSrc.includes("bg-white") && !dashboardSrc.includes("bg-gray-"),
      "Institution dashboard must use semantic Light/Dark tokens instead of hardcoded bg-white/bg-gray"
    );

    const workerDashSrc = fs.readFileSync(
      path.join(root, "src/components/dashboard/worker-dashboard-container.tsx"),
      "utf-8"
    );
    assert.ok(
      workerDashSrc.includes("toggle_disclosure"),
      "Worker dashboard must expose institutional credential disclosure controls"
    );
  });
});
