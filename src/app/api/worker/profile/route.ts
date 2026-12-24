import { NextRequest, NextResponse } from "next/server";
import { WorkerRepository } from "@/server/database/repositories/worker.repository";
import { handleApiError, createSuccessResponse } from "@/lib/errors";
import { requireWorker, requireOwnedWorkerProfile } from "@/lib/auth/server";
import {
  DEMO_PROFILE_COOKIE,
  DemoWorkerProfileRecord,
  isDemoPersistenceAllowed,
  localDemoStore,
  signDemoCookiePayload,
  verifyDemoCookiePayload,
} from "@/lib/demo/local-demo-store";
import { z } from "zod";

const profileUpdateSchema = z
  .object({
    id: z.string().optional(),
    headline: z.string().trim().min(5).max(160).optional(),
    bio: z.string().trim().min(10).max(2000).optional(),
    years_experience: z.number().int().min(0).max(60).optional(),
    daily_rate_min: z.number().int().positive().optional(),
    daily_rate_max: z.number().int().positive().optional(),
    city: z.string().trim().min(2).max(100).optional(),
    state: z.string().trim().min(2).max(100).optional(),
    service_radius_km: z.number().min(1).max(200).optional(),
    languages: z.array(z.string().trim().min(1)).max(20).optional(),
    availability_status: z.enum(["available", "on_site", "unavailable"]).optional(),
    is_published: z.boolean().optional(),
  })
  .refine(
    (d) =>
      d.daily_rate_min === undefined ||
      d.daily_rate_max === undefined ||
      d.daily_rate_min <= d.daily_rate_max,
    { message: "Minimum daily rate cannot exceed maximum daily rate." }
  );

export async function PATCH(request: NextRequest) {
  try {
    const user = await requireWorker();
    const json = await request.json();
    const data = profileUpdateSchema.parse(json);

    // Check isolated local/demo worker profile first when permitted (including cold-container signed cookie)
    if (isDemoPersistenceAllowed()) {
      let localWp =
        (data.id ? localDemoStore.findWorkerProfileBySlugOrId(data.id) : null) ||
        (user.workerProfileId ? localDemoStore.findWorkerProfileBySlugOrId(user.workerProfileId) : null) ||
        localDemoStore.findWorkerProfileByUserId(user.id);

      if (!localWp) {
        const cookieWp = verifyDemoCookiePayload<DemoWorkerProfileRecord>(
          "profile",
          request.cookies.get(DEMO_PROFILE_COOKIE)?.value
        );
        if (cookieWp && (cookieWp.user_id === user.id || user.role === "admin")) {
          localWp = localDemoStore.saveWorkerProfile(cookieWp);
        }
      }

      if (localWp) {
        if (localWp.user_id !== user.id && user.role !== "admin") {
          return NextResponse.json(
            { success: false, message: "Forbidden: You can only edit your own skill profile." },
            { status: 403 }
          );
        }
        const updatedLocal = localDemoStore.saveWorkerProfile({
          ...localWp,
          headline: data.headline ?? localWp.headline,
          bio: data.bio ?? localWp.bio,
          years_experience: data.years_experience ?? localWp.years_experience,
          daily_rate_min: data.daily_rate_min ?? localWp.daily_rate_min,
          daily_rate_max: data.daily_rate_max ?? localWp.daily_rate_max,
          city: data.city ?? localWp.city,
          state: data.state ?? localWp.state,
          languages: data.languages ?? localWp.languages,
          availability_status: data.availability_status ?? localWp.availability_status,
          is_published: data.is_published ?? localWp.is_published,
          updated_at: new Date().toISOString(),
        });

        const res = createSuccessResponse(updatedLocal, {
          message: "Your skill profile has been updated.",
          isDemo: true,
        });
        const signed = signDemoCookiePayload("profile", updatedLocal);
        if (signed) {
          const isSecureOrigin =
            process.env.NODE_ENV === "production" &&
            (request.headers.get("x-forwarded-proto") === "https" || request.nextUrl.protocol === "https:");
          res.cookies.set(DEMO_PROFILE_COOKIE, signed, {
            httpOnly: true,
            secure: isSecureOrigin,
            sameSite: "lax",
            maxAge: 60 * 60 * 24 * 14,
            path: "/",
          });
        }
        return res;
      }
    }

    // Derive workerProfileId strictly from authenticated user session (never fallback to a sample profile ID)
    const targetWorkerId = data.id || user.workerProfileId;
    if (!targetWorkerId) {
      return NextResponse.json(
        { success: false, message: "No worker profile found for this account. Complete onboarding first." },
        { status: 404 }
      );
    }

    if (!user.isDemo && targetWorkerId) {
      await requireOwnedWorkerProfile(targetWorkerId);
    }

    const updated = await WorkerRepository.update(targetWorkerId, data);

    return createSuccessResponse(updated, {
      message: "Your skill profile has been updated.",
      isDemo: user.isDemo,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export const POST = PATCH;
