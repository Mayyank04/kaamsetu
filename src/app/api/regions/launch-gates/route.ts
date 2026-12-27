import { requireAdmin } from "@/lib/auth/server";
import { handleApiError } from "@/lib/error/handler";
import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isConfigured } from "@/lib/env";
import {
  evaluateStateLaunchGates,
  LaunchGateEvaluationInput,
  STATE_LAUNCH_STEPS_14,
} from "@/lib/regions/state-launch-gate-service";

export async function GET(req: NextRequest) {
  try {
    await requireAdmin();
  } catch (authError) {
    return handleApiError(authError);
  }

  try {
    if (!isConfigured.supabase) {
      return NextResponse.json(
        { success: false, error: "Database unavailable for state launch gates." },
        { status: 503 }
      );
    }
    const supabase = createAdminClient();
    const { searchParams } = new URL(req.url);
    const regionCode = searchParams.get("regionCode");

    let query = supabase.from("state_launch_gate_evaluations").select("*");
    if (regionCode) {
      query = query.eq("region_code", regionCode);
    }

    const { data, error } = await query.order("gate_number", { ascending: true });
    if (error) {
      return NextResponse.json(
        { error: "Failed to fetch state launch gate evaluations." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      steps14: STATE_LAUNCH_STEPS_14,
      evaluations: data || [],
    });
  } catch {
    return NextResponse.json(
      { error: "An internal server error occurred. Please try again later." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    await requireAdmin();
  } catch (authError) {
    return handleApiError(authError);
  }

  try {
    if (!isConfigured.supabase) {
      return NextResponse.json(
        { success: false, error: "Database unavailable: cannot persist launch gate evaluations." },
        { status: 503 }
      );
    }

    const body: LaunchGateEvaluationInput = await req.json();
    const decision = evaluateStateLaunchGates(body);

    const supabase = createAdminClient();
    const rows = decision.gates.map((gate) => ({
      region_code: decision.regionCode,
      gate_number: gate.gateNumber,
      gate_name: gate.gateName,
      evaluation_status: gate.passed ? "passed" : "failed",
      notes: gate.details,
      evaluated_at: new Date().toISOString(),
    }));

    const { error } = await supabase
      .from("state_launch_gate_evaluations")
      .upsert(rows, { onConflict: "region_code,gate_number" });

    if (error) {
      return NextResponse.json(
        {
          success: false,
          error: "Database write failed: state launch gate evaluations were not persisted.",
        },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      decision,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 400 });
  }
}
