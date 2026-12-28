import { NextRequest } from "next/server";
import { requireWorker } from "@/lib/auth/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isConfigured, isIsolatedDemoEnvironment } from "@/lib/env";
import {
  isDemoPersistenceAllowed,
  isNetworkOrConnectivityError,
  localDemoStore,
} from "@/lib/demo/local-demo-store";
import {
  handleApiError,
  createSuccessResponse,
  ValidationError,
  NotFoundError,
} from "@/lib/error/handler";
import { AppError } from "@/lib/errors/app-error";
import { evaluateOpportunityMatch } from "@/lib/opportunity/matching";
import * as crypto from "crypto";

function isStrictLiveProduction(): boolean {
  return process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();
}

export async function GET() {
  try {
    const user = await requireWorker();

    const runLocal = () => {
      const wp =
        (user.workerProfileId && localDemoStore.findWorkerProfileBySlugOrId(user.workerProfileId)) ||
        localDemoStore.findWorkerProfileByUserId(user.id);

      const candidate = {
        id: wp?.id || user.id,
        primaryTrade: wp?.occupation || wp?.headline || "General Craftsperson",
        skills: (wp?.skills || []).map((s) => (typeof s === "string" ? s : String(s))),
        operatingDistrict: wp?.city || "Guwahati",
        availability: (wp?.availability_status as "available" | "on_site" | "unavailable") || "available",
        kaamscore: wp?.kaamscore || 300,
        experienceYears: wp?.years_experience ?? 0,
      };

      const openOpps = localDemoStore.listOpenOpportunities();
      const workerApps = wp ? localDemoStore.listApplicationsByWorker(wp.id) : [];
      const appByOppId = new Map(workerApps.map((a) => [a.opportunity_id, a]));

      const opportunitiesWithMatches = openOpps.map((opp) => {
        const org = localDemoStore.findContractorOrgById(opp.organization_id);
        const evaluation = evaluateOpportunityMatch(
          {
            id: opp.id,
            title: opp.title,
            tradeCategory: opp.trade_category,
            requiredSkills: opp.required_skills || [],
            locationDistrict: opp.location_district,
            locationPincode: opp.location_pincode,
            dailyWageMin: opp.daily_wage_range_min,
            dailyWageMax: opp.daily_wage_range_max,
          },
          candidate
        );
        const existingApp = appByOppId.get(opp.id);
        return {
          ...opp,
          organizationName: org?.company_name || "Contracting Firm",
          matchScore: evaluation.matchScore,
          isRecommended: evaluation.isRecommended,
          matchReasons: evaluation.matchReasons,
          missingSkills: evaluation.missingSkills,
          hasApplied: Boolean(existingApp),
          applicationStatus: existingApp?.status ?? null,
        };
      });

      opportunitiesWithMatches.sort((a, b) => b.matchScore - a.matchScore);
      return createSuccessResponse({ opportunities: opportunitiesWithMatches });
    };

    if (
      isDemoPersistenceAllowed() &&
      ((user.workerProfileId && localDemoStore.findWorkerProfileBySlugOrId(user.workerProfileId)) ||
        localDemoStore.findWorkerProfileByUserId(user.id))
    ) {
      return runLocal();
    }

    if (!isConfigured.supabase) {
      if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
        throw new AppError("Opportunities database unavailable.", 503, "DATABASE_UNAVAILABLE");
      }
      return runLocal();
    }

    try {
      const supabase = await createServerSupabaseClient();
      const { data: wp, error: wpError } = await supabase
        .from("worker_profiles")
        .select("*, occupations(*)")
        .eq("user_id", user.id)
        .single();

      if (wpError || !wp) {
        throw new NotFoundError("Worker profile");
      }

      const { data: skills } = await supabase
        .from("worker_skills")
        .select("*, skills(*)")
        .eq("worker_profile_id", wp.id);

      const workerSkills = (skills || []).map(
        (s: { skills?: { name?: string } }) => s.skills?.name || ""
      );

      const { data: opps, error: oppsError } = await supabase
        .from("workforce_opportunities")
        .select("*, operational_regions(*), contractor_organizations(company_name)")
        .in("status", ["open", "matching"])
        .order("created_at", { ascending: false })
        .limit(30);

      if (oppsError) throw oppsError;

      const { data: myApps } = await supabase
        .from("worker_opportunity_applications")
        .select("opportunity_id, status")
        .eq("worker_profile_id", wp.id);
      const appMap = new Map((myApps || []).map((a) => [a.opportunity_id, a.status]));

      const candidate = {
        id: wp.id,
        primaryTrade: (wp.occupations as { name?: string } | null)?.name || "General Craftsperson",
        skills: workerSkills,
        operatingDistrict: wp.city || wp.district || "Kamrup Metropolitan",
        availability: (wp.availability_status as "available" | "on_site" | "unavailable") || "available",
        kaamscore: wp.kaamscore || 300,
        experienceYears: wp.years_experience ?? 0,
      };

      const opportunitiesWithMatches = (opps || []).map((opp) => {
        const evaluation = evaluateOpportunityMatch(
          {
            id: opp.id,
            title: opp.title,
            tradeCategory: opp.trade_category,
            requiredSkills: opp.required_skills || [],
            locationDistrict: opp.location_district,
            locationPincode: opp.location_pincode,
            dailyWageMin: opp.daily_wage_range_min,
            dailyWageMax: opp.daily_wage_range_max,
          },
          candidate
        );
        const existingStatus = appMap.get(opp.id) ?? null;
        return {
          ...opp,
          organizationName:
            (opp as unknown as { contractor_organizations?: { company_name?: string } })
              ?.contractor_organizations?.company_name || "Contracting Firm",
          matchScore: evaluation.matchScore,
          isRecommended: evaluation.isRecommended,
          matchReasons: evaluation.matchReasons,
          missingSkills: evaluation.missingSkills,
          hasApplied: Boolean(existingStatus),
          applicationStatus: existingStatus,
        };
      });

      opportunitiesWithMatches.sort((a, b) => b.matchScore - a.matchScore);
      return createSuccessResponse({ opportunities: opportunitiesWithMatches });
    } catch (err: unknown) {
      if (err instanceof AppError) throw err;
      if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
        return runLocal();
      }
      throw new AppError("Could not load opportunities.", 503, "DATABASE_UNAVAILABLE");
    }
  } catch (err: unknown) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireWorker();
    const body = await req.json().catch(() => null);
    const opportunityId = typeof body?.opportunityId === "string" ? body.opportunityId.trim() : "";

    if (!opportunityId) {
      throw new ValidationError("Opportunity ID is required.");
    }

    if (body?.workerConsentGiven === false) {
      throw new ValidationError("Explicit worker consent is required before applying to a trade opportunity.");
    }

    const runLocal = () => {
      const wp =
        (user.workerProfileId && localDemoStore.findWorkerProfileBySlugOrId(user.workerProfileId)) ||
        localDemoStore.findWorkerProfileByUserId(user.id);
      if (!wp) {
        throw new NotFoundError("Worker profile");
      }

      const opp = localDemoStore.getWorkforceOpportunityById(opportunityId);
      if (!opp || (opp.status !== "open" && opp.status !== "matching")) {
        throw new NotFoundError("Open workforce opportunity");
      }

      const existing = localDemoStore
        .listApplicationsByOpportunity(opp.id)
        .find((a) => a.worker_profile_id === wp.id);
      if (existing) {
        throw new AppError("You have already applied to this opportunity.", 409, "ALREADY_APPLIED");
      }

      const nowIso = new Date().toISOString();
      const application = localDemoStore.saveOpportunityApplication({
        id: `app-${crypto.randomUUID().slice(0, 12)}`,
        opportunity_id: opp.id,
        worker_profile_id: wp.id,
        match_score: typeof body?.matchScore === "number" ? body.matchScore : 80,
        status: "applied",
        worker_consent_given: true,
        applied_at: nowIso,
        updated_at: nowIso,
      });

      const org = localDemoStore.findContractorOrgById(opp.organization_id);
      if (org) {
        localDemoStore.createNotification({
          user_id: org.owner_id,
          type: "system_notice",
          title: `New application for ${opp.title}`,
          body: `${wp.full_name} applied with explicit consent.`,
          action_url: "/contractor/dashboard",
        });
      }

      return createSuccessResponse(
        { application },
        { message: "Application submitted with your explicit consent." },
        201
      );
    };

    if (
      isDemoPersistenceAllowed() &&
      ((user.workerProfileId && localDemoStore.findWorkerProfileBySlugOrId(user.workerProfileId)) ||
        localDemoStore.findWorkerProfileByUserId(user.id))
    ) {
      return runLocal();
    }

    if (!isConfigured.supabase) {
      if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
        throw new AppError("Opportunities database unavailable.", 503, "DATABASE_UNAVAILABLE");
      }
      return runLocal();
    }

    try {
      const supabase = await createServerSupabaseClient();
      const { data: wp } = await supabase
        .from("worker_profiles")
        .select("id")
        .eq("user_id", user.id)
        .single();

      if (!wp) {
        throw new NotFoundError("Worker profile");
      }

      const { data: existing } = await supabase
        .from("worker_opportunity_applications")
        .select("id")
        .eq("opportunity_id", opportunityId)
        .eq("worker_profile_id", wp.id)
        .maybeSingle();

      if (existing) {
        throw new AppError("You have already applied to this opportunity.", 409, "ALREADY_APPLIED");
      }

      const { data, error } = await supabase
        .from("worker_opportunity_applications")
        .insert({
          opportunity_id: opportunityId,
          worker_profile_id: wp.id,
          match_score: typeof body?.matchScore === "number" ? body.matchScore : 75.0,
          match_explanation: body?.matchExplanation || {},
          status: "applied",
          worker_consent_given: true,
          applied_at: new Date().toISOString(),
        })
        .select()
        .single();

      if (error) throw error;

      return createSuccessResponse(
        { application: data },
        { message: "Application submitted with your explicit consent." },
        201
      );
    } catch (err: unknown) {
      if (err instanceof AppError) throw err;
      if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
        return runLocal();
      }
      throw new AppError("Could not submit application.", 503, "DATABASE_UNAVAILABLE");
    }
  } catch (err: unknown) {
    return handleApiError(err);
  }
}
