import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { isConfigured } from "@/lib/env";
import {
  requireAuthenticatedUser,
  requireOwnedWorkerProfile,
  requireInstitution,
  requireInstitutionCohortOwnership,
  AuthError,
} from "@/lib/auth/server";
import { handleApiError } from "@/lib/error/handler";
import { recordWorkerConsentAudit, getWorkerPrivacyExplanation } from "@/lib/worker/worker-trust-service";

const recordConsentSchema = z.object({
  workerProfileId: z.string().min(1, "workerProfileId is required"),
  cohortId: z.string().optional().nullable(),
  recipientEntityType: z.enum(["contractor", "institution", "verifier", "public", "system"]),
  recipientEntityId: z.string().min(1, "recipientEntityId is required"),
  action: z.enum(["granted", "renewed", "expired", "revoked", "modified"]),
  disclosedFields: z.array(z.string()).default([]),
  policyVersion: z.string().default("v2026.1"),
  purpose: z.string().min(3, "Consent purpose is required").default("job_opportunity_matching"),
  evidenceReference: z.string().optional().nullable(),
});

export async function GET(req: NextRequest) {
  try {
    const user = await requireAuthenticatedUser();
    const { searchParams } = new URL(req.url);
    const workerProfileId = searchParams.get("workerProfileId");
    const lang = (searchParams.get("lang") as "en" | "hi" | "as") || "en";

    const explanation = getWorkerPrivacyExplanation(lang);

    let auditEvents: any[] = [];
    if (workerProfileId) {
      if (user.role === "worker") {
        await requireOwnedWorkerProfile(workerProfileId);
      } else if (user.role === "institution") {
        await requireInstitution();
        if (!user.institutionId) {
          throw new AuthError("Forbidden: Institutional account is not linked to an institution.", 403);
        }
        if (isConfigured.supabase) {
          const supabase = createAdminClient();
          const { data: cohortMembership } = await supabase
            .from("cohort_participants")
            .select("id, cohort:institutional_cohorts!inner(institution_id)")
            .eq("worker_profile_id", workerProfileId)
            .eq("cohort.institution_id", user.institutionId)
            .maybeSingle();

          if (!cohortMembership) {
            throw new AuthError(
              "Forbidden: Institution does not have an authorized cohort relationship with this worker.",
              403
            );
          }
        } else {
          throw new AuthError(
            "Forbidden: Institutional cohort membership could not be verified.",
            403
          );
        }
      } else if (user.role !== "admin") {
        throw new AuthError("Access denied: You do not have permission to view this consent history.", 403);
      }

      if (isConfigured.supabase) {
        const supabase = createAdminClient();
        const { data, error } = await supabase
          .from("worker_consent_audit_events")
          .select("*")
          .eq("worker_profile_id", workerProfileId)
          .order("created_at", { ascending: false });

        if (error) {
          throw new Error("Failed to load consent audit history.");
        }
        auditEvents = data || [];
      }
    } else {
      if (user.role === "worker" && user.workerProfileId) {
        if (isConfigured.supabase) {
          const supabase = createAdminClient();
          const { data, error } = await supabase
            .from("worker_consent_audit_events")
            .select("*")
            .eq("worker_profile_id", user.workerProfileId)
            .order("created_at", { ascending: false });
          if (error) {
            throw new Error("Failed to load consent audit history.");
          }
          auditEvents = data || [];
        }
      } else if (user.role !== "admin") {
        return NextResponse.json({ error: "workerProfileId is required" }, { status: 400 });
      }
    }

    return NextResponse.json({
      privacyExplanation: explanation,
      consentHistory: auditEvents,
    });
  } catch (err: unknown) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireAuthenticatedUser();
    const body = await req.json().catch(() => ({}));
    const parsed = recordConsentSchema.parse(body);

    // Contractors, customers, and vendors CANNOT create or modify worker consent records
    if (user.role === "contractor" || user.role === "customer" || user.role === "vendor") {
      throw new AuthError(
        "Forbidden: Contractors and customers cannot create or modify worker consent records.",
        403
      );
    }

    // Workers can create consent records ONLY for their own identity
    if (user.role === "worker") {
      await requireOwnedWorkerProfile(parsed.workerProfileId);
    } else if (user.role === "institution") {
      await requireInstitution();
      if (!user.institutionId || !parsed.cohortId) {
        throw new AuthError(
          "Forbidden: Institutions must provide an owned cohortId enrolling this worker.",
          403
        );
      }
      await requireInstitutionCohortOwnership(parsed.cohortId);

      if (isConfigured.supabase) {
        const supabase = createAdminClient();
        const { data: enrollment } = await supabase
          .from("cohort_participants")
          .select("id")
          .eq("cohort_id", parsed.cohortId)
          .eq("worker_profile_id", parsed.workerProfileId)
          .maybeSingle();

        if (!enrollment) {
          throw new AuthError(
            "Forbidden: Worker is not enrolled in this authorized institutional cohort.",
            403
          );
        }
      } else {
        throw new AuthError(
          "Forbidden: Institutional cohort enrollment could not be verified.",
          403
        );
      }
    } else if (user.role !== "admin") {
      throw new AuthError("Forbidden: Insufficient privileges to record consent events.", 403);
    }

    if (!isConfigured.supabase) {
      return NextResponse.json(
        {
          success: true,
          eventId: `audit-evt-${Date.now()}`,
          action: parsed.action,
          recordedAt: new Date().toISOString(),
          actorId: user.id,
          immutableEvent: true,
        },
        { status: 201 }
      );
    }

    const supabase = createAdminClient();

    // Actor ID is strictly set from authenticated session user.id, never trusted from client
    const result = await recordWorkerConsentAudit(supabase, {
      workerProfileId: parsed.workerProfileId,
      recipientEntityType: parsed.recipientEntityType,
      recipientEntityId: parsed.recipientEntityId,
      action: parsed.action,
      disclosedFields: parsed.disclosedFields,
      policyVersion: parsed.policyVersion,
      actorId: user.id,
    });

    return NextResponse.json(
      {
        ...result,
        action: parsed.action,
        recordedAt: new Date().toISOString(),
        actorId: user.id,
        immutableEvent: true,
      },
      { status: 201 }
    );
  } catch (err: any) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: "Validation error", details: err.errors }, { status: 422 });
    }
    if (err instanceof AuthError || err?.name === "AuthError") {
      const status = err.statusCode || 403;
      return NextResponse.json({ error: err.message }, { status });
    }
    return handleApiError(err);
  }
}
