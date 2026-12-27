import { NextRequest } from "next/server";
import { AuthError, requireContractor } from "@/lib/auth/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isConfigured } from "@/lib/env";
import {
  handleApiError,
  createSuccessResponse,
  ValidationError,
  NotFoundError,
} from "@/lib/error/handler";
import { logger } from "@/lib/security/privacy-logger";

async function verifyOwnedProject(projectId: string, user: { id: string; role: string; contractorOrgId?: string | null; isDemo: boolean }) {
  if (!isConfigured.supabase) {
    if (process.env.NODE_ENV === "production") {
      throw new AuthError("Database service unavailable.", 503);
    }
    if (user.role !== "admin") {
      if (!user.contractorOrgId || projectId.startsWith("proj-other")) {
        throw new NotFoundError("Project not found or inaccessible.");
      }
    }
    return { id: projectId, organization_id: user.contractorOrgId || "demo-org" };
  }

  const supabase = await createServerSupabaseClient();
  const { data: project, error } = await supabase
    .from("contractor_projects")
    .select("id, organization_id, contractor_organizations!inner(owner_id)")
    .eq("id", projectId)
    .maybeSingle();

  if (error || !project) {
    throw new NotFoundError("Project not found or inaccessible.");
  }

  const ownerId = (project as unknown as { contractor_organizations?: { owner_id?: string } })
    ?.contractor_organizations?.owner_id;

  if (user.role !== "admin" && ownerId !== user.id) {
    // Return 404 to prevent leaking cross-tenant project existence
    throw new NotFoundError("Project not found or inaccessible.");
  }

  return project;
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireContractor();
    const { id: projectId } = await params;

    await verifyOwnedProject(projectId, user);

    if (!isConfigured.supabase) {
      return createSuccessResponse({
        projectId,
        crew: [],
      });
    }

    const supabase = await createServerSupabaseClient();
    const { data: assignments, error } = await supabase
      .from("project_crew_assignments")
      .select(`
        id,
        project_id,
        workforce_id,
        assigned_role,
        start_date,
        end_date,
        status,
        contractor_workforce!inner (
          id,
          project_role,
          worker_profiles (
            id,
            registry_id,
            headline,
            kaamscore,
            profiles (full_name, phone)
          )
        )
      `)
      .eq("project_id", projectId);

    if (error) throw error;
    return createSuccessResponse({ projectId, crew: assignments || [] });
  } catch (err: unknown) {
    return handleApiError(err);
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireContractor();
    const { id: projectId } = await params;
    const body = await request.json();
    const { workforceId, assignedRole, startDate, endDate } = body;

    if (!workforceId || !assignedRole) {
      throw new ValidationError("workforceId and assignedRole are required fields.");
    }

    const project = await verifyOwnedProject(projectId, user);

    if (!isConfigured.supabase) {
      return createSuccessResponse({
        id: `assign-demo-${Date.now()}`,
        projectId,
        workforceId,
        assignedRole,
        startDate: startDate || new Date().toISOString().split("T")[0],
        status: "active",
      });
    }

    const supabase = await createServerSupabaseClient();

    // Verify workforce member belongs to this same owned contractor organization
    const { data: rosterMember } = await supabase
      .from("contractor_workforce")
      .select("id")
      .eq("id", workforceId)
      .eq("organization_id", project.organization_id)
      .maybeSingle();

    if (!rosterMember) {
      throw new AuthError("Forbidden: Workforce member does not belong to this organization's roster.", 403);
    }

    const { data: assignment, error } = await supabase
      .from("project_crew_assignments")
      .insert({
        project_id: projectId,
        workforce_id: workforceId,
        assigned_by: user.id,
        assigned_role: assignedRole,
        start_date: startDate || new Date().toISOString().split("T")[0],
        end_date: endDate || null,
        status: "active",
      })
      .select("*")
      .single();

    if (error) {
      logger.error("Failed to assign worker to project crew", { error: String(error) });
      throw error;
    }

    return createSuccessResponse(assignment);
  } catch (err: unknown) {
    return handleApiError(err);
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireContractor();
    const { id: projectId } = await params;
    const { searchParams } = new URL(request.url);
    const assignmentId = searchParams.get("assignmentId");

    if (!assignmentId) {
      throw new ValidationError("assignmentId query parameter required.");
    }

    await verifyOwnedProject(projectId, user);

    if (!isConfigured.supabase) {
      return createSuccessResponse({ success: true, released: true });
    }

    const supabase = await createServerSupabaseClient();
    const { error } = await supabase
      .from("project_crew_assignments")
      .delete()
      .eq("id", assignmentId)
      .eq("project_id", projectId);

    if (error) throw error;
    return createSuccessResponse({ success: true, released: true });
  } catch (err: unknown) {
    return handleApiError(err);
  }
}
