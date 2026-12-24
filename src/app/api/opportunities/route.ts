import { NextRequest, NextResponse } from "next/server";
import * as crypto from "crypto";
import { z } from "zod";
import { getAuthenticatedSession, requireAuthenticatedUser } from "@/lib/auth/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isConfigured, isIsolatedDemoEnvironment } from "@/lib/env";
import {
  DEMO_APPLICATIONS_COOKIE,
  DemoOpportunityApplicationRecord,
  isDemoPersistenceAllowed,
  localDemoStore,
  signDemoCookiePayload,
  verifyDemoCookiePayload,
} from "@/lib/demo/local-demo-store";
import { enforceSameOrigin } from "@/lib/security/origin-guard";
import {
  DEMO_WORK_OPPORTUNITIES,
  WorkOpportunityListing,
} from "@/lib/data/demo-opportunities";

const applyOpportunitySchema = z.object({
  opportunityId: z.string().min(2, "Opportunity ID is required").max(120),
  note: z.string().trim().max(500, "Note must be under 500 characters").optional(),
  ageEligibleConfirmed: z.literal(true, {
    errorMap: () => ({
      message: "You must confirm that you are 18 years or older to apply for work opportunities.",
    }),
  }),
  consentGiven: z.literal(true, {
    errorMap: () => ({
      message: "Please confirm consent to share your skill profile with the requester.",
    }),
  }),
});

function filterOpportunities(
  list: WorkOpportunityListing[],
  params: { search?: string; category?: string; city?: string; pincode?: string }
): WorkOpportunityListing[] {
  let out = [...list];
  if (params.category && params.category !== "all") {
    const cat = params.category.toLowerCase();
    out = out.filter(
      (o) =>
        o.categorySlug.toLowerCase() === cat ||
        o.tradeCategory.toLowerCase().includes(cat)
    );
  }
  if (params.city && params.city !== "all") {
    const city = params.city.toLowerCase();
    out = out.filter(
      (o) =>
        o.locationCity.toLowerCase().includes(city) ||
        o.locationDistrict.toLowerCase().includes(city)
    );
  }
  if (params.pincode && params.pincode.trim()) {
    out = out.filter((o) => o.locationPincode === params.pincode!.trim());
  }
  if (params.search && params.search.trim()) {
    const q = params.search.toLowerCase().trim();
    out = out.filter(
      (o) =>
        o.title.toLowerCase().includes(q) ||
        o.tradeCategory.toLowerCase().includes(q) ||
        o.description.toLowerCase().includes(q) ||
        o.locationCity.toLowerCase().includes(q) ||
        o.locationDistrict.toLowerCase().includes(q) ||
        o.requiredSkills.some((s) => s.toLowerCase().includes(q))
    );
  }
  return out;
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search") || searchParams.get("q") || undefined;
    const category = searchParams.get("category") || undefined;
    const city = searchParams.get("city") || undefined;
    const pincode = searchParams.get("pincode") || undefined;

    const isStrictLiveProduction =
      process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();
    const { user } = await getAuthenticatedSession();

    let opportunities: WorkOpportunityListing[] = [];
    let isDemoDataset = false;
    const appliedMap = new Map<string, string>();

    if (isConfigured.supabase) {
      try {
        const supabase = await createServerSupabaseClient();
        const { data, error } = await supabase
          .from("workforce_opportunities")
          .select("*")
          .in("status", ["open", "matching"])
          .order("created_at", { ascending: false })
          .limit(50);

        if (!error && Array.isArray(data) && data.length > 0) {
          opportunities = data.map((row: any) => ({
            id: row.id,
            title: row.title,
            organizationName: row.organization_name || "Verified Requester",
            tradeCategory: row.trade_category || "Skilled Trade",
            categorySlug: (row.trade_category || "other").toLowerCase().replace(/[^a-z0-9]+/g, "-"),
            requiredSkills: Array.isArray(row.required_skills) ? row.required_skills : [],
            description: row.description || row.payment_terms || "Direct trade opportunity.",
            locationCity: row.location_city || row.location_district || "Guwahati",
            locationDistrict: row.location_district || "Kamrup Metropolitan",
            locationState: row.location_state || "Assam",
            locationPincode: row.location_pincode || "781001",
            expectedDurationDays: Number(row.expected_duration_days || 1),
            dailyWageMin: Number(row.daily_wage_range_min || 0),
            dailyWageMax: Number(row.daily_wage_range_max || 0),
            paymentTerms: row.payment_terms || "Direct transfer by requester (0% platform fee)",
            status: row.status || "open",
            postedAt: row.created_at || new Date().toISOString(),
            isDemoRecord: false,
            minimumAgeYears: 18,
            platformCommissionPercent: 0,
          }));

          if (user) {
            const { data: wp } = await supabase
              .from("worker_profiles")
              .select("id")
              .eq("user_id", user.id)
              .maybeSingle();
            if (wp?.id) {
              const { data: apps } = await supabase
                .from("worker_opportunity_applications")
                .select("opportunity_id, status")
                .eq("worker_profile_id", wp.id);
              for (const app of apps || []) {
                appliedMap.set(app.opportunity_id, app.status);
              }
            }
          }
        } else if (error && isStrictLiveProduction) {
          return NextResponse.json(
            {
              success: false,
              code: "DATABASE_UNAVAILABLE",
              message: "Unable to load work opportunities right now. Please try again shortly.",
            },
            { status: 503 }
          );
        }
      } catch {
        if (isStrictLiveProduction) {
          return NextResponse.json(
            {
              success: false,
              code: "DATABASE_UNAVAILABLE",
              message: "Unable to load work opportunities right now. Please try again shortly.",
            },
            { status: 503 }
          );
        }
      }
    }

    // Serve clearly labeled synthetic opportunities ONLY in local/demo mode (NEVER fabricate live jobs)
    if (opportunities.length === 0 && isDemoPersistenceAllowed()) {
      opportunities = DEMO_WORK_OPPORTUNITIES;
      isDemoDataset = true;

      if (user) {
        const localApps = localDemoStore.listUserOpportunityApplications(user.id);
        for (const a of localApps) {
          appliedMap.set(a.opportunity_id, a.status);
        }
        const cookieApps = verifyDemoCookiePayload<DemoOpportunityApplicationRecord[]>(
          "apps",
          request.cookies.get(DEMO_APPLICATIONS_COOKIE)?.value
        );
        if (Array.isArray(cookieApps)) {
          for (const a of cookieApps) {
            if (a.user_id === user.id) {
              appliedMap.set(a.opportunity_id, a.status);
            }
          }
        }
      }
    }

    const filtered = filterOpportunities(opportunities, { search, category, city, pincode }).map(
      (opp) => ({
        ...opp,
        applicationStatus: appliedMap.get(opp.id) || null,
      })
    );

    return NextResponse.json(
      {
        success: true,
        data: filtered,
        meta: {
          total: filtered.length,
          isDemoDataset,
          platformCommissionPercent: 0,
        },
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "private, no-store",
        },
      }
    );
  } catch (err: unknown) {
    console.error("[OPPORTUNITIES_GET_ERROR]", err instanceof Error ? err.message : "Unknown");
    return NextResponse.json(
      {
        success: false,
        message: "Failed to load work opportunities.",
      },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const csrfBlocked = enforceSameOrigin(request);
    if (csrfBlocked) return csrfBlocked;

    const user = await requireAuthenticatedUser();
    const json = await request.json();
    const parsed = applyOpportunitySchema.safeParse(json);

    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          code: "VALIDATION_ERROR",
          message: parsed.error.issues[0]?.message || "Invalid application payload.",
        },
        { status: 400 }
      );
    }

    const { opportunityId, note } = parsed.data;
    const isStrictLiveProduction =
      process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();

    // Prevent non-worker/non-vendor roles? Allow workers, vendors, and artisans; block unauthorized/banned states
    if (!["worker", "vendor", "contractor", "admin"].includes(user.role)) {
      return NextResponse.json(
        {
          success: false,
          code: "FORBIDDEN_ROLE",
          message: "Please sign in with a Worker or Artisan account to apply for work opportunities.",
        },
        { status: 403 }
      );
    }

    // 1. Live Supabase Persistence
    if (isConfigured.supabase && !opportunityId.startsWith("demo-opp-")) {
      try {
        const supabase = await createServerSupabaseClient();
        const { data: wp } = await supabase
          .from("worker_profiles")
          .select("id")
          .eq("user_id", user.id)
          .maybeSingle();

        if (!wp) {
          return NextResponse.json(
            {
              success: false,
              code: "PROFILE_REQUIRED",
              message: "Please complete your skill profile before applying for opportunities.",
            },
            { status: 400 }
          );
        }

        const { data: existing } = await supabase
          .from("worker_opportunity_applications")
          .select("id")
          .eq("opportunity_id", opportunityId)
          .eq("worker_profile_id", wp.id)
          .maybeSingle();

        if (existing) {
          return NextResponse.json(
            {
              success: false,
              code: "ALREADY_APPLIED",
              message: "You have already applied to this opportunity.",
            },
            { status: 409 }
          );
        }

        const { data: inserted, error: insertErr } = await supabase
          .from("worker_opportunity_applications")
          .insert({
            opportunity_id: opportunityId,
            worker_profile_id: wp.id,
            status: "applied",
            worker_consent_given: true,
            applied_at: new Date().toISOString(),
          })
          .select()
          .single();

        if (insertErr) {
          if (isStrictLiveProduction) {
            return NextResponse.json(
              {
                success: false,
                code: "DATABASE_UNAVAILABLE",
                message: "Unable to record your application right now. Please try again shortly.",
              },
              { status: 503 }
            );
          }
        } else if (inserted) {
          return NextResponse.json(
            {
              success: true,
              message: "Application submitted. The requester will review your skill profile.",
              data: inserted,
            },
            { status: 201 }
          );
        }
      } catch {
        if (isStrictLiveProduction) {
          return NextResponse.json(
            {
              success: false,
              code: "DATABASE_UNAVAILABLE",
              message: "Unable to record your application right now. Please try again shortly.",
            },
            { status: 503 }
          );
        }
      }
    }

    // 2. Isolated Demo Persistence (STRICTLY disabled in live production)
    if (!isDemoPersistenceAllowed()) {
      return NextResponse.json(
        {
          success: false,
          code: "NOT_FOUND",
          message: "Opportunity not found in live registry.",
        },
        { status: 404 }
      );
    }

    const demoOpp = DEMO_WORK_OPPORTUNITIES.find((o) => o.id === opportunityId);
    if (!demoOpp) {
      return NextResponse.json(
        {
          success: false,
          code: "NOT_FOUND",
          message: "Work opportunity not found.",
        },
        { status: 404 }
      );
    }

    // Check duplicate in local store AND signed cookie mirror
    const existingCookieApps =
      verifyDemoCookiePayload<DemoOpportunityApplicationRecord[]>(
        "apps",
        request.cookies.get(DEMO_APPLICATIONS_COOKIE)?.value
      ) || [];
    const dupLocal = localDemoStore.findOpportunityApplication(user.id, opportunityId);
    const dupCookie = existingCookieApps.find(
      (a) => a.user_id === user.id && a.opportunity_id === opportunityId && a.status !== "withdrawn"
    );

    if (dupLocal || dupCookie) {
      return NextResponse.json(
        {
          success: false,
          code: "ALREADY_APPLIED",
          message: "You have already applied to this opportunity.",
        },
        { status: 409 }
      );
    }

    const wp = localDemoStore.findWorkerProfileByUserId(user.id);
    const applicationRecord: DemoOpportunityApplicationRecord = {
      id: `demo-app-${crypto.randomUUID().slice(0, 8)}`,
      opportunity_id: opportunityId,
      user_id: user.id,
      worker_profile_id: wp?.id || null,
      applicant_name: user.fullName || "Worker",
      note: note || null,
      status: "applied",
      age_eligible_confirmed: true,
      worker_consent_given: true,
      applied_at: new Date().toISOString(),
    };
    localDemoStore.saveOpportunityApplication(applicationRecord);

    const nextCookieApps = [
      ...existingCookieApps.filter((a) => a.user_id === user.id).slice(0, 14),
      applicationRecord,
    ];
    const response = NextResponse.json(
      {
        success: true,
        isDemo: true,
        message: "Application submitted in demo mode. Zero platform commission applies to your wages.",
        data: applicationRecord,
      },
      { status: 201 }
    );

    const signedApps = signDemoCookiePayload("apps", nextCookieApps);
    if (signedApps) {
      const isSecureOrigin =
        process.env.NODE_ENV === "production" &&
        (request.headers.get("x-forwarded-proto") === "https" || request.nextUrl.protocol === "https:");
      response.cookies.set(DEMO_APPLICATIONS_COOKIE, signedApps, {
        httpOnly: true,
        secure: isSecureOrigin,
        sameSite: "lax",
        maxAge: 60 * 60 * 24 * 14,
        path: "/",
      });
    }

    return response;
  } catch (err: unknown) {
    const status = (err as { statusCode?: number })?.statusCode || 500;
    const message =
      err instanceof Error ? err.message : "Failed to submit application.";
    return NextResponse.json({ success: false, message }, { status });
  }
}
