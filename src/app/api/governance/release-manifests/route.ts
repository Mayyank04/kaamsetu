import { requireAdmin } from "@/lib/auth/server";
import { handleApiError } from "@/lib/error/handler";
import { NextRequest, NextResponse } from "next/server";
import {
  createReleaseManifestRecord,
  validateReleaseManifest,
  ReleaseManifestInput,
} from "@/lib/release/production-transition-service";
import { createAdminClient } from "@/lib/supabase/admin";
import { isConfigured, isIsolatedDemoEnvironment } from "@/lib/env";

export async function GET() {
  try {
    await requireAdmin();
  } catch (authError) {
    return handleApiError(authError);
  }

  try {
    const isStrictLive = process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();
    if (!isConfigured.supabase) {
      if (isStrictLive) {
        return NextResponse.json(
          { success: false, error: "Release manifest database is unavailable." },
          { status: 503 }
        );
      }
      return NextResponse.json({
        success: true,
        containsSimulatedData: false,
        dbRecords: [],
        count: 0,
        timestamp: new Date().toISOString(),
      });
    }

    const supabase = createAdminClient();
    const { data: dbRecords, error } = await supabase
      .from("production_release_manifests")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      return NextResponse.json(
        { success: false, error: "Failed to load production release manifests from database." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      containsSimulatedData: false,
      dbRecords: dbRecords || [],
      count: dbRecords?.length || 0,
      timestamp: new Date().toISOString(),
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
    if (!isConfigured.supabase) {
      return NextResponse.json(
        { success: false, error: "Database unavailable: cannot persist release manifest." },
        { status: 503 }
      );
    }

    const body: ReleaseManifestInput = await req.json();
    const validation = validateReleaseManifest(body);

    if (!validation.isValid) {
      return NextResponse.json(
        { error: "Validation failed", details: validation.errors },
        { status: 400 }
      );
    }

    const manifest = createReleaseManifestRecord({
      ...body,
      approvalOwner: adminUser.id,
    });
    const supabase = createAdminClient();
    const { data, error } = await supabase
      .from("production_release_manifests")
      .insert({
        commit_sha: manifest.commitSha,
        build_artifact: manifest.buildArtifact,
        migration_version: manifest.migrationVersion,
        environment: manifest.environment,
        configuration_version: manifest.configurationVersion,
        dependency_versions: manifest.dependencyVersions,
        security_scan_result: manifest.securityScanResult,
        approval_owner: adminUser.id,
        deployment_status: manifest.deploymentStatus,
        rollback_plan: manifest.rollbackPlan,
        evidence_digest: manifest.evidenceDigest,
        notes: manifest.notes,
      })
      .select("*")
      .single();

    if (error || !data) {
      return NextResponse.json(
        { success: false, error: "Database write failed: release manifest was not persisted." },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        manifest: data,
      },
      { status: 201 }
    );
  } catch {
    return NextResponse.json(
      { error: "An internal server error occurred. Please try again later." },
      { status: 500 }
    );
  }
}
