import { requireAdmin } from "@/lib/auth/server";
import { handleApiError } from "@/lib/error/handler";
import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  processAttestationSubmission,
  revokeAttestation,
  AttestationSubmissionInput,
} from "@/lib/governance/attestation-workflow-service";
import {
  AuthorizedVerifierRole,
  EvidenceCategory,
  EvidenceStatus,
} from "@/lib/governance/evidence-registry-service";
import * as crypto from "crypto";

export async function GET(req: NextRequest) {
  try {
    await requireAdmin();
  } catch (authError) {
    return handleApiError(authError);
  }
  try {
    const supabase = createAdminClient();
    const { searchParams } = new URL(req.url);
    const claimId = searchParams.get("claimId");
    const actorRole = searchParams.get("actorRole");

    let query = supabase.from("evidence_attestation_events").select("*");

    if (claimId) {
      query = query.eq("claim_id", claimId);
    }
    if (actorRole) {
      query = query.eq("actor_role", actorRole);
    }

    const { data, error } = await query.order("created_at", { ascending: false });

    if (error) {
      return NextResponse.json(
        { error: "An internal server error occurred. Please try again later." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      count: data?.length || 0,
      events: data || [],
    });
  } catch {
    return NextResponse.json(
      { error: "An internal server error occurred. Please try again later." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  let adminUser;
  try {
    adminUser = await requireAdmin();
  } catch (authError) {
    return handleApiError(authError);
  }

  try {
    const body = await req.json();
    const supabase = createAdminClient();

    // Actor identity is ALWAYS derived strictly from the authenticated session (never client body)
    const authenticatedActorId = adminUser.id;

    if (body.action === "revoke") {
      const { claimId, revokerRole, reason } = body;
      if (!claimId || !reason) {
        return NextResponse.json(
          { error: "claimId and reason are required for revocation" },
          { status: 400 }
        );
      }

      const revocationResult = revokeAttestation({
        claimId,
        revokedBy: authenticatedActorId,
        revokerRole: (revokerRole as AuthorizedVerifierRole) || "independent_auditor",
        reason,
      });

      const { error: evErr } = await supabase.from("evidence_attestation_events").insert({
        id: "att-" + crypto.randomBytes(6).toString("hex"),
        claim_id: revocationResult.revocationEvent.claimId,
        attestation_type: revocationResult.revocationEvent.attestationType,
        actor_id: authenticatedActorId,
        actor_role: revocationResult.revocationEvent.actorRole,
        methodology: "attestation_revocation",
        reviewed_artifacts: [],
        scope_and_limitations: "Post-verification invalidation event",
        signature_digest: revocationResult.revocationEvent.signatureDigest,
        dual_approved_by: null,
        notes: revocationResult.revocationEvent.notes,
        created_at: revocationResult.revocationEvent.timestamp,
      });
      if (evErr) {
        return NextResponse.json(
          { error: "Failed to persist attestation revocation audit event." },
          { status: 500 }
        );
      }

      const { error: recErr } = await supabase
        .from("evidence_registry_records")
        .update({
          status: "revoked",
          revocation_reason: reason,
          updated_at: new Date().toISOString(),
        })
        .eq("claim_id", claimId);
      if (recErr) {
        return NextResponse.json(
          { error: "Failed to update evidence registry revocation state." },
          { status: 500 }
        );
      }

      return NextResponse.json({
        success: true,
        action: "revoked",
        actorId: authenticatedActorId,
        result: revocationResult,
      });
    }

    if (!body.claimId || !body.category) {
      return NextResponse.json(
        { error: "claimId and category are required." },
        { status: 400 }
      );
    }

    // Fetch existing status & authoritative claim_owner
    const { data: existing, error: fetchErr } = await supabase
      .from("evidence_registry_records")
      .select("status, claim_owner")
      .eq("claim_id", body.claimId)
      .limit(1)
      .maybeSingle();

    if (fetchErr) {
      return NextResponse.json(
        { error: "Failed to verify existing evidence claim status." },
        { status: 500 }
      );
    }

    const currentStatus: EvidenceStatus = (existing?.status as EvidenceStatus) || "system_observed";

    const input: AttestationSubmissionInput = {
      claimId: body.claimId,
      category: body.category as EvidenceCategory,
      claimOwner: existing?.claim_owner || body.claimOwner || "",
      verifierIdentity: authenticatedActorId,
      verifierRole: (body.verifierRole as AuthorizedVerifierRole) || "independent_auditor",
      methodology: body.methodology || "cryptographic_audit_and_external_attestation",
      reviewedArtifacts: body.reviewedArtifacts || [],
      scopeAndLimitations:
        body.scopeAndLimitations || "Limited to provided cryptographic proof and credentials",
      notes: body.notes,
      dualApprovedBy: body.dualApprovedBy,
    };

    const decision = processAttestationSubmission(input, currentStatus);

    if (!decision.allowed) {
      const { error: rejErr } = await supabase.from("evidence_attestation_events").insert({
        id: "att-" + crypto.randomBytes(6).toString("hex"),
        claim_id: decision.event.claimId,
        attestation_type: decision.event.attestationType,
        actor_id: authenticatedActorId,
        actor_role: decision.event.actorRole,
        methodology: decision.event.methodology,
        reviewed_artifacts: decision.event.reviewedArtifacts,
        scope_and_limitations: decision.event.scopeAndLimitations,
        signature_digest: decision.event.signatureDigest,
        dual_approved_by: decision.event.dualApprovedBy,
        notes: decision.event.notes,
        created_at: decision.event.timestamp,
      });
      if (rejErr) {
        return NextResponse.json(
          { error: "Failed to record attestation conflict/rejection event." },
          { status: 500 }
        );
      }

      return NextResponse.json(
        {
          success: false,
          reason: decision.rejectionReason,
          requiresDualApproval: decision.requiresDualApproval,
        },
        { status: 422 }
      );
    }

    const { error: insErr } = await supabase.from("evidence_attestation_events").insert({
      id: "att-" + crypto.randomBytes(6).toString("hex"),
      claim_id: decision.event.claimId,
      attestation_type: decision.event.attestationType,
      actor_id: authenticatedActorId,
      actor_role: decision.event.actorRole,
      methodology: decision.event.methodology,
      reviewed_artifacts: decision.event.reviewedArtifacts,
      scope_and_limitations: decision.event.scopeAndLimitations,
      signature_digest: decision.event.signatureDigest,
      dual_approved_by: decision.event.dualApprovedBy,
      notes: decision.event.notes,
      created_at: decision.event.timestamp,
    });
    if (insErr) {
      return NextResponse.json(
        { error: "Failed to persist approved attestation audit event." },
        { status: 500 }
      );
    }

    const { error: updErr } = await supabase
      .from("evidence_registry_records")
      .update({
        status: decision.targetStatus,
        verifier_identity: authenticatedActorId,
        verifier_role: input.verifierRole,
        verification_method: input.methodology,
        verification_timestamp: decision.event.timestamp,
        updated_at: decision.event.timestamp,
      })
      .eq("claim_id", input.claimId);
    if (updErr) {
      return NextResponse.json(
        { error: "Failed to update evidence registry verification state." },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        action: "attested",
        actorId: authenticatedActorId,
        targetStatus: decision.targetStatus,
        event: decision.event,
      },
      { status: 201 }
    );
  } catch (err: unknown) {
    return handleApiError(err);
  }
}
