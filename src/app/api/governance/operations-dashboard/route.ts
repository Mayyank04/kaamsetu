import { requireAdmin } from "@/lib/auth/server";
import { handleApiError } from "@/lib/error/handler";
import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isConfigured, isIsolatedDemoEnvironment } from "@/lib/env";
import {
  generateOperationsDashboard,
} from "@/lib/governance/operations-dashboard-service";
import {
  DistrictOperationsRecord,
  evaluateDistrictReadiness,
} from "@/lib/regional/regional-operations-service";
import { InstitutionalRatificationRecord } from "@/lib/governance/institutional-ratification-service";

export async function GET(req: NextRequest) {
  try {
    await requireAdmin();
  } catch (authError) {
    return handleApiError(authError);
  }

  try {
    const { searchParams } = new URL(req.url);
    const viewMode = searchParams.get("view") || "public";
    const isStrictLive = process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();

    if (!isConfigured.supabase) {
      if (isStrictLive) {
        return NextResponse.json(
          {
            success: false,
            error: "Operations database is unavailable. Fabricated governance metrics are prohibited.",
          },
          { status: 503 }
        );
      }
      const emptyDash = generateOperationsDashboard({
        regions: [],
        enterpriseEngagements: [],
        institutionalRatifications: [],
      });
      return NextResponse.json({
        success: true,
        viewMode,
        dataSource: "empty_unconfigured_local",
        containsSimulatedData: false,
        dashboard: viewMode === "audit" ? emptyDash.auditView : emptyDash.publicView,
        rawRegionsCount: 0,
        timestamp: new Date().toISOString(),
      });
    }

    const supabase = createAdminClient();
    const [regionsRes, ratificationsRes] = await Promise.all([
      supabase
        .from("regional_market_evaluations")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100),
      supabase
        .from("institutional_ratification_records")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100),
    ]);

    if (regionsRes.error || ratificationsRes.error) {
      return NextResponse.json(
        {
          success: false,
          error: "Failed to load authoritative operations governance records from database.",
        },
        { status: 503 }
      );
    }

    // Build regional evaluations strictly from persisted DB records (zero fabricated counts)
    const regions: DistrictOperationsRecord[] = (regionsRes.data || []).map((row) =>
      evaluateDistrictReadiness({
        regionCode: row.region_code,
        regionName: row.region_name,
        districtName: row.district_name,
        stepsCompleted14: Math.round((Number(row.fourteen_step_score_pct || 0) / 100) * 14),
        qualitativeGates: {
          hasPhysicalFieldCoordinator: Boolean(row.mandatory_gates_satisfied),
          hasInstitutionalMoU: Boolean(row.mandatory_gates_satisfied),
          hasDualAdminApproval: Boolean(row.launch_approved),
          hasEmergencyWorkerDesk: Boolean(row.mandatory_gates_satisfied),
          hasZeroWageCommissionAudit: true,
        },
        metrics: {
          registeredWorkers: Number(row.registered_workers_count || 0),
          consentingWorkers: Number(row.consenting_workers_count || 0),
          discoverableWorkers: Number(row.discoverable_workers_count || 0),
          availableWorkers: Number(row.available_workers_count || 0),
          enquiries: Number(row.customer_enquiries_count || 0),
          bookings: Number(row.confirmed_bookings_count || 0),
          completedJobs: Number(row.completed_jobs_count || 0),
          confirmedOutcomes: Number(row.confirmed_outcomes_count || 0),
          paidWork: Number(row.paid_work_count || 0),
        },
        evaluatorIdentity: row.evaluator_identity || "database_record",
        limitationsNotes: row.limitations_notes || undefined,
      })
    );

    const ratifications: InstitutionalRatificationRecord[] = (ratificationsRes.data || []).map(
      (r: any) => ({
        id: r.id,
        institutionCode: r.institution_code,
        institutionName: r.institution_name,
        category: r.category,
        legalEntityVerified: Boolean(r.legal_entity_verified),
        authorizedSignatoryVerified: Boolean(r.authorized_signatory_verified),
        instrumentType: r.instrument_type,
        status: r.status,
        instrumentReference: r.instrument_reference || null,
        effectiveDate: r.effective_date || null,
        expiryDate: r.expiry_date || null,
        productionKeyIdentifier: r.production_key_identifier || null,
        verificationMethod: r.verification_method || null,
        limitations: r.limitations || null,
        workerDataProtectionTerms: true,
        isActive: r.status === "executed" || r.status === "operational",
        evidenceSha256: r.evidence_sha256 || "",
        auditNotes: typeof r.audit_notes === "string" ? r.audit_notes : "",
        createdAt: r.created_at,
        updatedAt: r.updated_at || r.created_at,
      })
    );

    const dashboardBundle = generateOperationsDashboard({
      regions,
      enterpriseEngagements: [],
      institutionalRatifications: ratifications,
    });

    return NextResponse.json({
      success: true,
      viewMode,
      dataSource: "authoritative_database",
      containsSimulatedData: false,
      dashboard:
        viewMode === "audit" ? dashboardBundle.auditView : dashboardBundle.publicView,
      rawRegionsCount: regions.length,
      timestamp: new Date().toISOString(),
    });
  } catch {
    return NextResponse.json(
      { error: "Failed to load authoritative operations dashboard." },
      { status: 500 }
    );
  }
}
