import { NextRequest } from "next/server";
import {
  AuthError,
  requireAuthenticatedUser,
  requireInstitution,
  requireInstitutionCohortOwnership,
  requireOwnedInstitution,
  requireOwnedWorkerProfile,
} from "@/lib/auth/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isConfigured, isIsolatedDemoEnvironment } from "@/lib/env";
import {
  isDemoPersistenceAllowed,
  localDemoStore,
} from "@/lib/demo/local-demo-store";
import {
  listInstitutionAssessments,
  listInstitutionCredentials,
  resolveInstitutionAccess,
} from "@/lib/supabase/db/institutions";
import {
  evaluateCredentialIssuanceEligibility,
  hasInstitutionPermission,
  requiresMultiPartyApproval,
} from "@/server/domain/institution-rules";
import {
  issueInstitutionalCredentialSchema,
  transitionCredentialSchema,
} from "@/schemas/institution.schema";
import {
  handleApiError,
  createSuccessResponse,
  ValidationError,
  AuthorizationError,
  NotFoundError,
} from "@/lib/error/handler";
import { AppError } from "@/lib/errors/app-error";
import {
  issueInstitutionalCredential,
  toggleWorkerCredentialDisclosure,
  transitionInstitutionalCredential,
} from "@/lib/institution/credential-service";
import { EvidenceOrigin } from "@/types/institution";

function isStrictLiveProduction(): boolean {
  return process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();
}

export async function GET(req: NextRequest) {
  try {
    const user = await requireAuthenticatedUser();
    const searchParams = req.nextUrl.searchParams;
    const requestedWorkerProfileId = searchParams.get("workerProfileId");
    const requestedInstitutionId = searchParams.get("institutionId");

    let scopedWorkerProfileId: string | null = null;
    let scopedInstitutionId: string | null = null;

    if (user.role === "worker") {
      if (requestedInstitutionId) {
        throw new AuthError("Forbidden: Workers cannot query institutional credential registries.", 403);
      }
      const targetWorkerId =
        requestedWorkerProfileId ||
        user.workerProfileId ||
        (isDemoPersistenceAllowed()
          ? localDemoStore.findWorkerProfileByUserId(user.id)?.id || null
          : null);
      if (!targetWorkerId) {
        throw new AuthError("Forbidden: Worker profile not linked to this account.", 403);
      }
      await requireOwnedWorkerProfile(targetWorkerId);
      scopedWorkerProfileId = targetWorkerId;

      if (isDemoPersistenceAllowed()) {
        const localCreds = localDemoStore
          .listWorkerInstitutionalCredentials(targetWorkerId)
          .map((c) => {
            const inst = localDemoStore.findInstitutionById(c.institution_id);
            return { ...c, institutionName: inst?.name || "Partner Institution" };
          });
        if (localCreds.length > 0 || !isConfigured.supabase || localDemoStore.findWorkerProfileBySlugOrId(targetWorkerId)) {
          return createSuccessResponse({ credentials: localCreds });
        }
      }
    } else if (user.role === "institution") {
      const access = await resolveInstitutionAccess(user.id);
      const effectiveInstId = access?.institution.id || user.institutionId || "";
      const targetInstitutionId = requestedInstitutionId || effectiveInstId;

      if (!effectiveInstId || !targetInstitutionId || targetInstitutionId !== effectiveInstId) {
        await requireOwnedInstitution(targetInstitutionId);
      }
      if (access && !hasInstitutionPermission(access.memberRole, "credentials:read")) {
        throw new AuthorizationError("Your institutional role does not permit viewing credentials.");
      }

      scopedInstitutionId = targetInstitutionId;
      scopedWorkerProfileId = requestedWorkerProfileId;

      if (access) {
        let creds = await listInstitutionCredentials(access.institution.id);
        if (scopedWorkerProfileId) {
          creds = creds.filter((c) => c.worker_profile_id === scopedWorkerProfileId);
        }
        return createSuccessResponse({ credentials: creds });
      }
    } else if (user.role === "admin") {
      scopedWorkerProfileId = requestedWorkerProfileId;
      scopedInstitutionId = requestedInstitutionId;
    } else {
      throw new AuthError("Forbidden: You do not have permission to query institutional credentials.", 403);
    }

    if (!isConfigured.supabase) {
      if (isStrictLiveProduction()) {
        throw new AppError("Credential registry database unavailable.", 503, "DATABASE_UNAVAILABLE");
      }
      return createSuccessResponse({ credentials: [] });
    }

    const supabase = await createServerSupabaseClient();
    let query = supabase
      .from("institutional_credentials")
      .select(`
        *,
        institutions:institution_id (name, state, district),
        worker_profiles:worker_profile_id (slug, profiles:user_id(full_name))
      `)
      .order("created_at", { ascending: false });

    if (scopedWorkerProfileId) {
      query = query.eq("worker_profile_id", scopedWorkerProfileId);
    }
    if (scopedInstitutionId) {
      query = query.eq("institution_id", scopedInstitutionId);
    }

    const { data, error } = await query;
    if (error) throw error;

    return createSuccessResponse({ credentials: data || [] });
  } catch (err: unknown) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireInstitution();
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      throw new ValidationError("Request payload must be a JSON object.");
    }

    const access = user.role === "admin" ? null : await resolveInstitutionAccess(user.id);
    const effectiveInstitutionId =
      user.role === "admin"
        ? (body.institutionId as string | undefined)
        : body.institutionId || access?.institution.id || user.institutionId;

    if (!effectiveInstitutionId || !body.workerProfileId || !body.tradeTitle) {
      throw new ValidationError(
        "institutionId, workerProfileId, and tradeTitle are required."
      );
    }

    // Strict tenant ownership check
    if (user.role !== "admin") {
      if (!access || access.institution.id !== effectiveInstitutionId) {
        await requireOwnedInstitution(effectiveInstitutionId);
      }
      if (access && !hasInstitutionPermission(access.memberRole, "credentials:issue")) {
        throw new AuthorizationError(
          "Unauthorized verifier role: Only Institution Owners or Lead Verifiers can issue cryptographic credentials."
        );
      }
    }

    // Validate cohort ownership if cohortId supplied
    if (body.cohortId) {
      const localCohort = isDemoPersistenceAllowed()
        ? localDemoStore.getInstitutionalCohortById(String(body.cohortId))
        : null;
      if (localCohort) {
        if (localCohort.institution_id !== effectiveInstitutionId && user.role !== "admin") {
          throw new AuthError("Forbidden: Cohort does not belong to your institution.", 403);
        }
      } else {
        await requireInstitutionCohortOwnership(String(body.cohortId));
      }
    }

    const normalized = {
      ...body,
      institutionId: effectiveInstitutionId,
      nsqfLevel: body.nsqfLevel !== undefined ? Number(body.nsqfLevel) : 4,
      expiresInDays:
        body.expiresInDays !== undefined && body.expiresInDays !== null && body.expiresInDays !== ""
          ? Number(body.expiresInDays)
          : 365,
    };

    const parsed = issueInstitutionalCredentialSchema.safeParse(normalized);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid credential issuance payload.",
        parsed.error.issues
      );
    }

    // Load linked assessment when provided (strictly scoped to caller's institution)
    let linkedAssessment = null;
    if (parsed.data.assessmentId) {
      const instAssessments = await listInstitutionAssessments(effectiveInstitutionId);
      linkedAssessment = instAssessments.find((a) => a.id === parsed.data.assessmentId) || null;
      if (!linkedAssessment) {
        throw new NotFoundError("Assessment not found in your institution.");
      }
    } else if (
      requiresMultiPartyApproval({
        nsqfLevel: parsed.data.nsqfLevel,
        tradeTitle: parsed.data.tradeTitle,
      })
    ) {
      throw new AppError(
        "Sensitive or NSQF Level 5+ credentials require an approved multi-party skill assessment before issuance.",
        409,
        "DUAL_APPROVAL_ASSESSMENT_REQUIRED"
      );
    }

    // Resolve honest evidence origin & simulated separation
    const resolvedOrigin: EvidenceOrigin =
      parsed.data.evidenceOrigin ||
      linkedAssessment?.evidence_origin ||
      (parsed.data.isSimulated
        ? "simulated_sandbox"
        : isIsolatedDemoEnvironment()
          ? "simulated_sandbox"
          : "real");
    const resolvedSimulated = Boolean(
      parsed.data.isSimulated || resolvedOrigin === "simulated_sandbox"
    );

    const institutionRecord = access?.institution || {
      verification_status: "verified" as const,
      partner_status: "operational" as const,
    };

    const eligibility = evaluateCredentialIssuanceEligibility({
      institution: institutionRecord,
      actorRole: access?.memberRole || "owner",
      actorIsAdmin: user.role === "admin",
      learnerConsentObtained: parsed.data.learnerConsentObtained,
      isSimulated: resolvedSimulated,
      evidenceOrigin: resolvedOrigin,
      isStrictLiveProduction: isStrictLiveProduction(),
      assessment: linkedAssessment,
    });

    if (!eligibility.allowed) {
      throw new AppError(
        eligibility.reason || "Credential issuance rejected.",
        eligibility.statusCode,
        eligibility.code || "ISSUANCE_BLOCKED"
      );
    }

    // Verify target worker is enrolled in cohort when live Supabase DB is active and no assessment linked
    if (isConfigured.supabase && !user.isDemo && user.role !== "admin" && parsed.data.cohortId && !linkedAssessment) {
      const admin = createAdminClient();
      const { data: enrollment } = await admin
        .from("cohort_participants")
        .select("id")
        .eq("cohort_id", parsed.data.cohortId)
        .eq("worker_profile_id", parsed.data.workerProfileId)
        .maybeSingle();

      if (!enrollment) {
        throw new AuthError(
          "Forbidden: Target worker is not enrolled in this institutional cohort.",
          403
        );
      }
    }

    const expiresAt =
      parsed.data.expiresAt ||
      new Date(Date.now() + parsed.data.expiresInDays * 24 * 3600 * 1000).toISOString();

    // Actor identity is ALWAYS derived strictly from authenticated session (never client body)
    const credential = await issueInstitutionalCredential({
      institutionId: effectiveInstitutionId,
      cohortId: parsed.data.cohortId || linkedAssessment?.cohort_id || null,
      participantId: parsed.data.participantId || null,
      assessmentId: linkedAssessment?.id || null,
      workerProfileId: parsed.data.workerProfileId,
      tradeTitle: parsed.data.tradeTitle,
      nsqfLevel: parsed.data.nsqfLevel,
      assessmentReference:
        parsed.data.assessmentReference ||
        linkedAssessment?.assessment_reference ||
        `ASSESS-${Date.now().toString(36).toUpperCase()}`,
      authorizedIssuerName: user.fullName,
      authorizedIssuerRole: user.role === "admin" ? "admin" : access?.memberRole || "owner",
      issuedByUserId: user.id,
      approvedByUserId: linkedAssessment?.secondary_approver_id || user.id,
      learnerConsentObtained: parsed.data.learnerConsentObtained,
      expiresAt,
      isSimulated: resolvedSimulated,
      evidenceOrigin: resolvedOrigin,
    });

    return createSuccessResponse(
      {
        credential,
        message: resolvedSimulated
          ? "Simulated sandbox credential issued and cryptographically signed (clearly tagged as simulated evidence)."
          : "Institutional credential issued and cryptographically anchored successfully.",
      },
      undefined,
      201
    );
  } catch (err: unknown) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await requireAuthenticatedUser();
    const body = await req.json().catch(() => null);
    const parsed = transitionCredentialSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "credentialId and valid action are required.",
        parsed.error.issues
      );
    }

    const { credentialId, action, reason, workerDisclosureEnabled } = parsed.data;

    // Worker self-sovereign disclosure control
    if (action === "toggle_disclosure") {
      if (user.role !== "worker") {
        throw new AuthorizationError("Only the worker subject can toggle credential disclosure visibility.");
      }
      const wpId =
        user.workerProfileId ||
        (isDemoPersistenceAllowed()
          ? localDemoStore.findWorkerProfileByUserId(user.id)?.id || null
          : null);
      if (!wpId) {
        throw new AuthorizationError("Worker profile not found.");
      }
      const updated = await toggleWorkerCredentialDisclosure({
        credentialId,
        workerProfileId: wpId,
        workerUserId: user.id,
        workerName: user.fullName,
        disclosureEnabled: Boolean(workerDisclosureEnabled),
      });
      return createSuccessResponse({
        credential: updated,
        message: workerDisclosureEnabled
          ? "Credential public disclosure enabled."
          : "Credential hidden from public verification by worker choice.",
      });
    }

    // Institutional suspend / revoke / reactivate
    if (user.role !== "institution" && user.role !== "admin") {
      throw new AuthError("Access denied: Institutional partner role required.", 403);
    }

    let scopedInstitutionId: string | null = null;
    let actorRole = "admin";
    if (user.role !== "admin") {
      const access = await resolveInstitutionAccess(user.id);
      const effectiveInstId = access?.institution.id || user.institutionId || "";
      if (!effectiveInstId) {
        throw new AuthError("Forbidden: Institutional account is not linked to an institution.", 403);
      }
      if (!access) {
        await requireOwnedInstitution(effectiveInstId);
      } else if (!hasInstitutionPermission(access.memberRole, "credentials:transition")) {
        throw new AuthorizationError(
          "Only Institution Owners or Lead Verifiers can suspend or revoke issued credentials."
        );
      }
      scopedInstitutionId = effectiveInstId;
      actorRole = access?.memberRole || "owner";

      if (user.isDemo && process.env.NODE_ENV !== "production") {
        if (
          credentialId.startsWith("cred-other") ||
          (credentialId.startsWith("cred-inst-") && !credentialId.startsWith(`cred-${effectiveInstId}`))
        ) {
          throw new AuthError("Forbidden: You cannot modify another institution's credentials.", 403);
        }
      }
    }

    const targetStatus =
      action === "suspend" ? "suspended" : action === "revoke" ? "revoked" : "active";

    const updated = await transitionInstitutionalCredential({
      credentialId,
      targetStatus,
      reason:
        reason?.trim() ||
        (action === "suspend"
          ? "Administrative suspension"
          : action === "revoke"
            ? "Institutional revocation"
            : "Reinstated after review"),
      expectedInstitutionId: scopedInstitutionId,
      actorUserId: user.id,
      actorName: user.fullName,
      actorRole,
    });

    if (!updated) {
      throw new NotFoundError("Credential not found or inaccessible.");
    }

    return createSuccessResponse({
      credential: updated,
      message: `Credential successfully ${action === "reactivate" ? "reactivated" : `${action}ed`}.`,
    });
  } catch (err: unknown) {
    return handleApiError(err);
  }
}
