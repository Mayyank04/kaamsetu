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
import { isConfigured } from "@/lib/env";
import {
  handleApiError,
  createSuccessResponse,
  ValidationError,
  NotFoundError,
} from "@/lib/error/handler";
import {
  issueInstitutionalCredential,
  suspendInstitutionalCredential,
  revokeInstitutionalCredential,
} from "@/lib/institution/credential-service";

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
      const targetWorkerId = requestedWorkerProfileId || user.workerProfileId;
      if (!targetWorkerId) {
        throw new AuthError("Forbidden: Worker profile not linked to this account.", 403);
      }
      await requireOwnedWorkerProfile(targetWorkerId);
      scopedWorkerProfileId = targetWorkerId;
    } else if (user.role === "institution") {
      const targetInstitutionId = requestedInstitutionId || user.institutionId || "";
      await requireOwnedInstitution(targetInstitutionId);
      scopedInstitutionId = targetInstitutionId;
      scopedWorkerProfileId = requestedWorkerProfileId;
    } else if (user.role === "admin") {
      scopedWorkerProfileId = requestedWorkerProfileId;
      scopedInstitutionId = requestedInstitutionId;
    } else {
      throw new AuthError("Forbidden: You do not have permission to query institutional credentials.", 403);
    }

    if (!isConfigured.supabase) {
      if (process.env.NODE_ENV === "production") {
        return handleApiError(new Error("Database unavailable"));
      }
      return createSuccessResponse({ credentials: [] });
    }

    const supabase = await createServerSupabaseClient();
    let query = supabase
      .from("institutional_credentials")
      .select(`
        *,
        institutions:institution_id (name, state, district),
        worker_profiles:worker_profile_id (full_name, primary_trade, slug)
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
    const body = await req.json();

    const targetInstitutionId =
      user.role === "admin"
        ? body.institutionId
        : body.institutionId || user.institutionId;

    if (!targetInstitutionId || !body.cohortId || !body.workerProfileId || !body.tradeTitle) {
      throw new ValidationError(
        "institutionId, cohortId, workerProfileId, and tradeTitle are required."
      );
    }

    // Strict tenant ownership: institution must own BOTH institutionId and cohortId
    await requireOwnedInstitution(targetInstitutionId);
    await requireInstitutionCohortOwnership(body.cohortId);

    // Verify target worker is enrolled in the authorized cohort when database is active
    if (isConfigured.supabase && !user.isDemo && user.role !== "admin") {
      const admin = createAdminClient();
      const { data: enrollment } = await admin
        .from("cohort_participants")
        .select("id")
        .eq("cohort_id", body.cohortId)
        .eq("worker_profile_id", body.workerProfileId)
        .maybeSingle();

      if (!enrollment) {
        throw new AuthError(
          "Forbidden: Target worker is not enrolled in this institutional cohort.",
          403
        );
      }
    }

    const credential = await issueInstitutionalCredential({
      institutionId: targetInstitutionId,
      cohortId: body.cohortId,
      participantId: body.participantId,
      workerProfileId: body.workerProfileId,
      tradeTitle: body.tradeTitle,
      nsqfLevel: Number(body.nsqfLevel) || 4,
      assessmentReference: body.assessmentReference,
      authorizedIssuerName: body.authorizedIssuerName || user.fullName,
      authorizedIssuerRole: body.authorizedIssuerRole || "Certified Evaluator",
      learnerConsentObtained: body.learnerConsentObtained ?? true,
    });

    return createSuccessResponse({
      credential,
      message: "Institutional credential issued and cryptographically anchored successfully",
    });
  } catch (err: unknown) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await requireInstitution();
    const body = await req.json();
    const { credentialId, action, reason } = body;

    if (!credentialId || !action) {
      throw new ValidationError("credentialId and action are required.");
    }

    if (action !== "suspend" && action !== "revoke") {
      throw new ValidationError(`Unsupported credential action: ${action}`);
    }

    // Non-admin institution users MUST have a linked institution and may only mutate their own credentials
    let scopedInstitutionId: string | null = null;
    if (user.role !== "admin") {
      if (!user.institutionId) {
        throw new AuthError("Forbidden: Institutional account is not linked to an institution.", 403);
      }
      await requireOwnedInstitution(user.institutionId);
      scopedInstitutionId = user.institutionId;

      if (user.isDemo && process.env.NODE_ENV !== "production") {
        if (
          credentialId.startsWith("cred-other") ||
          (credentialId.startsWith("cred-inst-") && !credentialId.startsWith(`cred-${user.institutionId}`))
        ) {
          throw new AuthError("Forbidden: You cannot modify another institution's credentials.", 403);
        }
      }
    }

    const updated =
      action === "suspend"
        ? await suspendInstitutionalCredential(
            credentialId,
            reason || "Administrative suspension",
            scopedInstitutionId
          )
        : await revokeInstitutionalCredential(
            credentialId,
            reason || "Institutional revocation",
            scopedInstitutionId
          );

    if (!updated) {
      throw new NotFoundError("Credential not found or inaccessible.");
    }

    return createSuccessResponse({
      credential: updated,
      message: `Credential successfully ${action}ed`,
    });
  } catch (err: unknown) {
    return handleApiError(err);
  }
}
