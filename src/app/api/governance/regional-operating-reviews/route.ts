import { requireAdmin } from "@/lib/auth/server";
import { handleApiError } from "@/lib/error/handler";
import { NextRequest, NextResponse } from "next/server";
import {
  evaluateRegionalOperatingStandard,
  RegionalOperatingReviewRecord,
} from "@/lib/regional/regional-operating-standard-service";
import { createAdminClient } from "@/lib/supabase/admin";
import { isConfigured, isIsolatedDemoEnvironment } from "@/lib/env";

export async function GET(req: NextRequest) {
  try {
    await requireAdmin();
  } catch (authError) {
    return handleApiError(authError);
  }

  try {
    const { searchParams } = new URL(req.url);
    const regionCode = searchParams.get("region");
    const isStrictLive = process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();

    if (!isConfigured.supabase) {
      if (isStrictLive) {
        return NextResponse.json(
          { success: false, error: "Database unavailable for regional operating reviews." },
          { status: 503 }
        );
      }
      return NextResponse.json({
        success: true,
        dataSource: "empty_unconfigured_local",
        containsSimulatedData: false,
        count: 0,
        reviews: [],
        timestamp: new Date().toISOString(),
      });
    }

    const supabase = createAdminClient();
    let query = supabase
      .from("regional_market_evaluations")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100);

    if (regionCode) {
      query = query.ilike("region_code", regionCode);
    }

    const { data, error } = await query;
    if (error) {
      return NextResponse.json(
        { success: false, error: "Failed to query regional operating review records." },
        { status: 500 }
      );
    }

    const reviews: RegionalOperatingReviewRecord[] = (data || []).map((row) => {
      const registered = Number(row.registered_workers_count || 0);
      const available = Number(row.available_workers_count || 0);
      return evaluateRegionalOperatingStandard({
        regionCode: row.region_code,
        regionName: row.region_name,
        districtName: row.district_name,
        reviewCycle: String(row.created_at || "").slice(0, 10) || "db-recorded",
        operatingStatus: row.operational_status === "active" ? "active" : "conditionally_ready",
        supply: {
          registeredWorkers: registered,
          contactableWorkers: Number(row.consenting_workers_count || 0),
          availableWorkers: available,
          verifiedWorkers: Number(row.discoverable_workers_count || 0),
          recentCompletedWork: Number(row.completed_jobs_count || 0),
          independentlyVerifiedPayments: Number(row.paid_work_count || 0),
          inactiveWorkers: Math.max(0, registered - available),
        },
        sropChecksPassed: row.mandatory_gates_satisfied ? 12 : 6,
        leadReviewer: row.evaluator_identity || "database_record",
        limitationsNotes: row.limitations_notes || undefined,
      });
    });

    return NextResponse.json({
      success: true,
      dataSource: "authoritative_database",
      containsSimulatedData: false,
      count: reviews.length,
      reviews,
      timestamp: new Date().toISOString(),
    });
  } catch {
    return NextResponse.json(
      { error: "An internal server error occurred. Please try again later." },
      { status: 500 }
    );
  }
}
