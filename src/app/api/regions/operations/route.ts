import { requireAdmin } from "@/lib/auth/server";
import { handleApiError } from "@/lib/error/handler";
import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isConfigured } from "@/lib/env";
import {
  reportRegionalIncident,
  resolveRegionalIncident,
  suspendRegionWorkflow,
  evaluateRegionalActivationGate,
} from "@/lib/regions/regional-operations-service";
import { assertMandatoryAdminReason } from "@/server/domain/admin-governance-rules";

export async function GET(req: NextRequest) {
  try {
    await requireAdmin();
  } catch (authError) {
    return handleApiError(authError);
  }

  const { searchParams } = new URL(req.url);
  const regionCode = searchParams.get("regionCode") || "IN-AS-KMP-METRO";

  if (!isConfigured.supabase) {
    return NextResponse.json(
      { success: false, error: "Database unavailable for regional operations." },
      { status: 503 }
    );
  }

  const supabase = createAdminClient();
  const { data: region, error: regionErr } = await supabase
    .from("operational_regions")
    .select("id, region_code, status, active_incident_count, readiness_score")
    .eq("region_code", regionCode)
    .maybeSingle();

  if (regionErr) {
    return NextResponse.json({ error: "Failed to load region status." }, { status: 500 });
  }
  if (!region) {
    return NextResponse.json({ error: "Region not found" }, { status: 404 });
  }

  const { data: incidents, error: incErr } = await supabase
    .from("regional_operational_incidents")
    .select("*")
    .eq("region_id", region.id)
    .in("status", ["open", "investigating"]);

  if (incErr) {
    return NextResponse.json({ error: "Failed to load active regional incidents." }, { status: 500 });
  }

  const gate = evaluateRegionalActivationGate(
    regionCode,
    incidents?.length || 0,
    true,
    true
  );

  return NextResponse.json({
    success: true,
    containsSimulatedData: false,
    region,
    activationGate: gate,
    activeIncidents: incidents || [],
  });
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
    if (!body.regionId || !body.title || !body.incidentType || !body.details) {
      return NextResponse.json(
        { error: "Missing required fields: regionId, title, incidentType, details" },
        { status: 400 }
      );
    }

    const incident = await reportRegionalIncident({
      regionId: body.regionId,
      title: body.title,
      incidentType: body.incidentType,
      severity: body.severity || "medium",
      details: body.details,
      reportedBy: admin.id,
    });

    return NextResponse.json({ success: true, incident }, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: "An internal server error occurred. Please try again later." },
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

    if (body.action === "suspend") {
      if (!body.regionId) {
        return NextResponse.json({ error: "Missing required field: regionId" }, { status: 400 });
      }
      const reason = assertMandatoryAdminReason(body.reason, "region suspension");
      const result = await suspendRegionWorkflow({
        regionId: body.regionId,
        reason,
        actorId: admin.id,
      });

      return NextResponse.json({ success: true, result });
    }

    if (body.action === "resolve_incident") {
      if (!body.incidentId) {
        return NextResponse.json({ error: "Missing required field: incidentId" }, { status: 400 });
      }
      const notes = assertMandatoryAdminReason(body.resolutionNotes, "incident resolution");
      const result = await resolveRegionalIncident(body.incidentId, admin.id, notes);

      return NextResponse.json({ success: true, result });
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err: any) {
    if (String(err?.message || "").includes("MANDATORY_REASON_REQUIRED")) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    return NextResponse.json(
      { error: "An internal server error occurred. Please try again later." },
      { status: 500 }
    );
  }
}
