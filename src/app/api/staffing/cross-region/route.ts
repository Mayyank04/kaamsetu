import { NextRequest } from "next/server";
import {
  requireAuthenticatedUser,
  requireContractor,
  requireOwnedContractorOrg,
  requireWorker,
} from "@/lib/auth/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isConfigured } from "@/lib/env";
import {
  handleApiError,
  createSuccessResponse,
  ValidationError,
  NotFoundError,
} from "@/lib/error/handler";
import {
  createStaffingOffer,
  respondToStaffingOffer,
  getStaffingOffersForWorker,
} from "@/lib/opportunity/cross-region-staffing";

export async function GET(req: NextRequest) {
  try {
    const user = await requireAuthenticatedUser();

    if (user.role === "worker") {
      if (!isConfigured.supabase && user.isDemo) {
        return createSuccessResponse({ offers: [] });
      }
      const supabase = await createServerSupabaseClient();
      const { data: wp } = await supabase
        .from("worker_profiles")
        .select("id")
        .eq("user_id", user.id)
        .maybeSingle();

      if (!wp) return createSuccessResponse({ offers: [] });
      const offers = await getStaffingOffersForWorker(wp.id);
      return createSuccessResponse({ offers });
    }

    // Strict contractor/admin role & organization ownership enforcement
    await requireContractor();
    const organizationId = req.nextUrl.searchParams.get("organizationId") || user.contractorOrgId || "";
    if (!organizationId) {
      throw new ValidationError("organizationId is required for contractor staffing inquiries.");
    }
    await requireOwnedContractorOrg(organizationId);

    if (!isConfigured.supabase) {
      if (process.env.NODE_ENV === "production") {
        throw new Error("Database unavailable");
      }
      return createSuccessResponse({ offers: [] });
    }

    const supabase = await createServerSupabaseClient();
    const { data: offers, error } = await supabase
      .from("cross_region_project_staffing")
      .select(`
        *,
        worker_profiles:worker_profile_id (
          id,
          user_id,
          city,
          state,
          profiles:user_id (full_name)
        )
      `)
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: false });

    if (error) throw error;
    return createSuccessResponse({ offers: offers || [] });
  } catch (err: unknown) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    await requireContractor();
    const body = await req.json();

    if (!body.organizationId || !body.workerProfileId) {
      throw new ValidationError("organizationId and workerProfileId are required.");
    }

    // Enforce caller actually owns the target contractor organization
    await requireOwnedContractorOrg(body.organizationId);

    const offer = await createStaffingOffer({
      organizationId: body.organizationId,
      opportunityId: body.opportunityId || null,
      sourceRegionId: body.sourceRegionId,
      targetRegionId: body.targetRegionId,
      workerProfileId: body.workerProfileId,
      tradeRequired: body.tradeRequired,
      crewRole: body.crewRole,
      durationDays: body.durationDays ? Number(body.durationDays) : 14,
      dailyWage: Number(body.dailyWage),
      travelStipend: body.travelStipend ? Number(body.travelStipend) : 0,
      accommodationProvided: body.accommodationProvided ?? true,
    });

    return createSuccessResponse({
      offer,
      message: "Cross-region staffing offer dispatched for worker consent",
    });
  } catch (err: unknown) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await requireWorker();
    const body = await req.json();

    if (!body.staffingId) {
      throw new ValidationError("staffingId is required.");
    }

    const supabase = await createServerSupabaseClient();
    const { data: wp } = await supabase
      .from("worker_profiles")
      .select("id")
      .eq("user_id", user.id)
      .maybeSingle();

    if (!wp) throw new NotFoundError("Worker profile not found.");

    const updated = await respondToStaffingOffer(
      body.staffingId,
      wp.id,
      Boolean(body.accept)
    );

    return createSuccessResponse({
      offer: updated,
      message: `Staffing offer successfully ${body.accept ? "accepted" : "declined"}`,
    });
  } catch (err: unknown) {
    return handleApiError(err);
  }
}
