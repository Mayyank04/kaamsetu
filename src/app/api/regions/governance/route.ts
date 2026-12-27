import { requireAdmin } from "@/lib/auth/server";
import { handleApiError } from "@/lib/error/handler";
import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isConfigured } from "@/lib/env";
import {
  initiateRegionalDualApproval,
  completeSecondaryApproval,
} from "@/lib/regions/regional-governance-service";
import { assertMandatoryAdminReason } from "@/server/domain/admin-governance-rules";

export async function GET(req: NextRequest) {
  try {
    await requireAdmin();
  } catch (authError) {
    return handleApiError(authError);
  }

  try {
    if (!isConfigured.supabase) {
      return NextResponse.json(
        { success: false, error: "Database unavailable for regional dual approvals." },
        { status: 503 }
      );
    }
    const supabase = createAdminClient();
    const { searchParams } = new URL(req.url);
    const regionId = searchParams.get("regionId");

    let query = supabase
      .from("regional_dual_approvals")
      .select("*")
      .order("created_at", { ascending: false });
    if (regionId) {
      query = query.eq("region_id", regionId);
    }

    const { data, error } = await query;
    if (error) {
      return NextResponse.json(
        { error: "Failed to fetch regional dual approvals." },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, approvals: data || [] });
  } catch {
    return NextResponse.json(
      { error: "An internal server error occurred. Please try again later." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  let admin;
  try {
    admin = await requireAdmin();
  } catch (authError) {
    return handleApiError(authError);
  }

  try {
    const body = await req.json();
    const cleanReason = assertMandatoryAdminReason(body.decisionReason, "regional dual-approval initiation");
    const supabase = createAdminClient();

    // Primary approver identity is ALWAYS derived from the authenticated session (never body.primaryApproverId)
    const result = await initiateRegionalDualApproval(supabase, {
      regionId: body.regionId,
      regionCode: body.regionCode,
      targetStatus: body.targetStatus,
      primaryApproverId: admin.id,
      readinessScore: Number(body.readinessScore || 0),
      hasSignedMou: Boolean(body.hasSignedMou),
      activeIncidentCount: Number(body.activeIncidentCount || 0),
      evidenceReferences: body.evidenceReferences || {},
      decisionReason: cleanReason,
      policyVersion: body.policyVersion,
    });

    return NextResponse.json(result, { status: result.success ? 201 : 400 });
  } catch (err: any) {
    if (String(err?.message || "").includes("MANDATORY_REASON_REQUIRED")) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    return NextResponse.json(
      { error: "Failed to initiate regional dual approval." },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  let admin;
  try {
    admin = await requireAdmin();
  } catch (authError) {
    return handleApiError(authError);
  }

  try {
    const body = await req.json();
    const supabase = createAdminClient();

    // Secondary approver identity is ALWAYS derived from the authenticated session (prevents self-approval spoofing!)
    const result = await completeSecondaryApproval(supabase, {
      approvalId: body.approvalId,
      secondaryApproverId: admin.id,
      decision: body.decision,
      rejectionReason: body.rejectionReason,
    });

    return NextResponse.json(result, { status: result.success ? 200 : 400 });
  } catch {
    return NextResponse.json(
      { error: "Failed to process secondary regional approval." },
      { status: 500 }
    );
  }
}
