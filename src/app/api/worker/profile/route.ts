import { NextRequest, NextResponse } from "next/server";
import { WorkerRepository } from "@/server/database/repositories/worker.repository";
import { handleApiError, createSuccessResponse } from "@/lib/errors";
import { requireWorker, requireOwnedWorkerProfile } from "@/lib/auth/server";
import { isDemoPersistenceAllowed, localDemoStore } from "@/lib/demo/local-demo-store";
import { z } from "zod";

const profileUpdateSchema = z.object({
  id: z.string().optional(),
  headline: z.string().min(5).optional(),
  bio: z.string().min(10).optional(),
  years_experience: z.number().int().min(0).max(60).optional(),
  daily_rate_min: z.number().int().positive().optional(),
  daily_rate_max: z.number().int().positive().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  service_radius_km: z.number().min(1).max(200).optional(),
  languages: z.array(z.string()).optional(),
  availability_status: z.enum(["available", "on_site", "unavailable"]).optional(),
  is_published: z.boolean().optional(),
});

export async function PATCH(request: NextRequest) {
  try {
    const user = await requireWorker();
    const json = await request.json();
    const data = profileUpdateSchema.parse(json);

    // Derive workerProfileId strictly from authenticated user session (never fallback to a sample profile ID)
    const targetWorkerId = data.id || user.workerProfileId;
    if (!targetWorkerId) {
      return NextResponse.json(
        { success: false, message: "No worker profile found for this account. Complete onboarding first." },
        { status: 404 }
      );
    }

    // Check isolated local/demo worker profile first when permitted
    if (isDemoPersistenceAllowed()) {
      const localWp = localDemoStore.findWorkerProfileBySlugOrId(targetWorkerId);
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
        return createSuccessResponse(updatedLocal, {
          message: "Your skill profile has been updated.",
          isDemo: true,
        });
      }
    }

    // Always enforce ownership before hitting persistent repository (never skip in demo mode)
    await requireOwnedWorkerProfile(targetWorkerId);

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
