import { NextRequest } from "next/server";
import * as crypto from "crypto";
import { requireWorker } from "@/lib/auth/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { handleApiError, createSuccessResponse } from "@/lib/error/handler";
import { evaluateOpportunityMatch } from "@/lib/opportunity/matching";
import { isConfigured, isIsolatedDemoEnvironment } from "@/lib/env";
import {
  isDemoPersistenceAllowed,
  localDemoStore,
} from "@/lib/demo/local-demo-store";
import { DEMO_WORK_OPPORTUNITIES } from "@/lib/data/demo-opportunities";
import { AuthorizationError, ConflictError, ValidationError } from "@/lib/errors/app-error";

export async function GET() {
  try {
    const user = await requireWorker();
    const isStrictLiveProduction =
      process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();

    if (isConfigured.supabase) {
      try {
        const supabase = await createServerSupabaseClient();

        // Fetch worker profile using actual schema column names (city, years_experience, occupations.name)
        const { data: wp, error: wpError } = await supabase
          .from("worker_profiles")
          .select("*, occupations(id, name, slug)")
          .eq("user_id", user.id)
          .maybeSingle();

        if (!wpError && wp) {
          const { data: skills } = await supabase
            .from("worker_skills")
            .select("*, skills(name)")
            .eq("worker_profile_id", wp.id);

          const workerSkills = (skills || []).map((s: any) => s.skills?.name || "").filter(Boolean);

          const { data: opps, error: oppsError } = await supabase
            .from("workforce_opportunities")
            .select("*, operational_regions(*)")
            .in("status", ["open", "matching"])
            .order("created_at", { ascending: false })
            .limit(20);

          if (!oppsError && Array.isArray(opps)) {
            const candidate = {
              id: wp.id,
              primaryTrade: (wp.occupations as any)?.name || wp.headline || "General Craftsperson",
              skills: workerSkills,
              operatingDistrict: wp.district || wp.city || "Kamrup Metropolitan",
              availability: (wp.availability_status as any) || "available",
              kaamscore: wp.kaamscore || 650,
              experienceYears: wp.years_experience ?? 0,
            };

            const opportunitiesWithMatches = opps.map((opp) => {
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

              return {
                ...opp,
                matchScore: evaluation.matchScore,
                isRecommended: evaluation.isRecommended,
                matchReasons: evaluation.matchReasons,
                missingSkills: evaluation.missingSkills,
              };
            });

            opportunitiesWithMatches.sort((a, b) => b.matchScore - a.matchScore);
            return createSuccessResponse({ opportunities: opportunitiesWithMatches });
          }
        } else if (isStrictLiveProduction && wpError) {
          throw wpError;
        }
      } catch (err) {
        if (isStrictLiveProduction) {
          return handleApiError(err);
        }
      }
    }

    if (isDemoPersistenceAllowed()) {
      const localWp = localDemoStore.findWorkerProfileByUserId(user.id);
      const candidate = {
        id: localWp?.id || user.id,
        primaryTrade: localWp?.occupation || "General Craftsperson",
        skills: localWp?.skills || [],
        operatingDistrict: localWp?.district || localWp?.city || "Kamrup Metropolitan",
        availability: (localWp?.availability_status as any) || "available",
        kaamscore: localWp?.kaamscore || 650,
        experienceYears: localWp?.years_experience ?? 2,
      };
      const matched = DEMO_WORK_OPPORTUNITIES.map((opp) => {
        const evaluation = evaluateOpportunityMatch(
          {
            id: opp.id,
            title: opp.title,
            tradeCategory: opp.tradeCategory,
            requiredSkills: opp.requiredSkills,
            locationDistrict: opp.locationDistrict,
            locationPincode: opp.locationPincode,
            dailyWageMin: opp.dailyWageMin,
            dailyWageMax: opp.dailyWageMax,
          },
          candidate
        );
        return {
          ...opp,
          matchScore: evaluation.matchScore,
          isRecommended: evaluation.isRecommended,
          matchReasons: evaluation.matchReasons,
          missingSkills: evaluation.missingSkills,
        };
      }).sort((a, b) => b.matchScore - a.matchScore);

      return createSuccessResponse({ opportunities: matched, isDemo: true });
    }

    return createSuccessResponse({ opportunities: [] });
  } catch (err: unknown) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireWorker();
    const body = await req.json();
    const opportunityId = typeof body?.opportunityId === "string" ? body.opportunityId.trim() : "";

    if (!opportunityId) {
      throw new ValidationError("Opportunity ID is required");
    }

    const isStrictLiveProduction =
      process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();

    if (isConfigured.supabase && !opportunityId.startsWith("demo-opp-")) {
      try {
        const supabase = await createServerSupabaseClient();
        const { data: wp } = await supabase
          .from("worker_profiles")
          .select("id")
          .eq("user_id", user.id)
          .maybeSingle();

        if (!wp) {
          throw new AuthorizationError("Complete your worker profile before applying.");
        }

        const { data: existing } = await supabase
          .from("worker_opportunity_applications")
          .select("id")
          .eq("opportunity_id", opportunityId)
          .eq("worker_profile_id", wp.id)
          .maybeSingle();

        if (existing) {
          throw new ConflictError("You have already applied to this opportunity.");
        }

        const { data, error } = await supabase
          .from("worker_opportunity_applications")
          .insert({
            opportunity_id: opportunityId,
            worker_profile_id: wp.id,
            match_score: body.matchScore || 75.0,
            match_explanation: body.matchExplanation || {},
            status: "applied",
            worker_consent_given: true,
            applied_at: new Date().toISOString(),
          })
          .select()
          .single();

        if (error) throw error;
        return createSuccessResponse({ application: data });
      } catch (err) {
        if (err instanceof ConflictError || err instanceof AuthorizationError || isStrictLiveProduction) {
          return handleApiError(err);
        }
      }
    }

    if (isDemoPersistenceAllowed()) {
      const existing = localDemoStore.findOpportunityApplication(user.id, opportunityId);
      if (existing) {
        throw new ConflictError("You have already applied to this opportunity.");
      }
      const wp = localDemoStore.findWorkerProfileByUserId(user.id);
      const record = localDemoStore.saveOpportunityApplication({
        id: `demo-app-${crypto.randomUUID().slice(0, 8)}`,
        opportunity_id: opportunityId,
        user_id: user.id,
        worker_profile_id: wp?.id || null,
        applicant_name: user.fullName || "Worker",
        note: typeof body?.note === "string" ? body.note.slice(0, 500) : null,
        status: "applied",
        age_eligible_confirmed: true,
        worker_consent_given: true,
        applied_at: new Date().toISOString(),
      });
      return createSuccessResponse({ application: record, isDemo: true });
    }

    throw new ValidationError("Opportunity application could not be saved.");
  } catch (err: unknown) {
    return handleApiError(err);
  }
}
