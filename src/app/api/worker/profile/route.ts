import { NextRequest, NextResponse } from "next/server";
import { WorkerRepository } from "@/server/database/repositories/worker.repository";
import { handleApiError, createSuccessResponse } from "@/lib/errors";
import { requireWorker, requireOwnedWorkerProfile } from "@/lib/auth/server";
import { isDemoPersistenceAllowed, localDemoStore } from "@/lib/demo/local-demo-store";
import { CredentialService } from "@/server/services/credential.service";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isConfigured } from "@/lib/env";
import { z } from "zod";

const safeImageUrlSchema = z
  .string()
  .max(7_000_000)
  .refine(
    (val) =>
      val.startsWith("https://") ||
      val.startsWith("http://localhost") ||
      val.startsWith("http://127.0.0.1") ||
      /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(val),
    "Avatar URL must be a valid HTTPS URL or JPG/PNG/WEBP image data URL."
  );

const profileUpdateSchema = z.object({
  id: z.string().optional(),
  occupation: z.string().trim().min(2).max(120).optional(),
  headline: z.string().trim().min(5).max(160).optional(),
  bio: z.string().trim().min(10).max(2000).optional(),
  years_experience: z.number().int().min(0).max(60).optional(),
  daily_rate_min: z.number().int().nonnegative().max(100000).optional(),
  daily_rate_max: z.number().int().nonnegative().max(100000).optional(),
  city: z.string().trim().min(2).max(80).optional(),
  state: z.string().trim().min(2).max(80).optional(),
  service_radius_km: z.number().int().min(1).max(200).optional(),
  languages: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  availability_status: z.enum(["available", "on_site", "unavailable"]).optional(),
  is_published: z.boolean().optional(),
  avatar_url: safeImageUrlSchema.nullable().optional(),
});

export async function PATCH(request: NextRequest) {
  try {
    const user = await requireWorker();
    const json = await request.json();
    const data = profileUpdateSchema.parse(json);

    if (
      data.daily_rate_min !== undefined &&
      data.daily_rate_max !== undefined &&
      data.daily_rate_max > 0 &&
      data.daily_rate_min > data.daily_rate_max
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "Minimum daily rate cannot exceed maximum daily rate.",
        },
        { status: 400 }
      );
    }

    // Derive workerProfileId strictly from authenticated user session (never fallback to a sample profile ID)
    const targetWorkerId = data.id || user.workerProfileId;
    if (!targetWorkerId) {
      return NextResponse.json(
        {
          success: false,
          message: "No worker profile found for this account. Complete onboarding first.",
        },
        { status: 404 }
      );
    }

    // Check isolated local/demo worker profile first when permitted
    if (isDemoPersistenceAllowed()) {
      const localWp = localDemoStore.findWorkerProfileBySlugOrId(targetWorkerId);
      if (localWp) {
        if (localWp.user_id !== user.id && user.role !== "admin") {
          return NextResponse.json(
            {
              success: false,
              message: "Forbidden: You can only edit your own skill profile.",
            },
            { status: 403 }
          );
        }

        const identityFieldChanged =
          (data.headline !== undefined && data.headline !== localWp.headline) ||
          (data.occupation !== undefined && data.occupation !== localWp.occupation);

        const updatedLocal = localDemoStore.saveWorkerProfile({
          ...localWp,
          occupation: data.occupation ?? localWp.occupation,
          headline: data.headline ?? localWp.headline,
          bio: data.bio ?? localWp.bio,
          years_experience: data.years_experience ?? localWp.years_experience,
          daily_rate_min: data.daily_rate_min ?? localWp.daily_rate_min,
          daily_rate_max: data.daily_rate_max ?? localWp.daily_rate_max,
          city: data.city ?? localWp.city,
          state: data.state ?? localWp.state,
          service_radius_km:
            data.service_radius_km ?? localWp.service_radius_km ?? 25,
          languages: data.languages ?? localWp.languages,
          availability_status:
            data.availability_status ?? localWp.availability_status,
          is_published: data.is_published ?? localWp.is_published,
          avatar_url:
            data.avatar_url !== undefined
              ? data.avatar_url
              : localWp.avatar_url ?? null,
          updated_at: new Date().toISOString(),
        });

        // Re-sign credential only if currently active (never resurrect revoked/suspended credentials)
        if (identityFieldChanged) {
          const existingCred = localDemoStore.findCredentialByRegistryId(
            updatedLocal.registry_id
          );
          if (!existingCred || existingCred.status === "active") {
            try {
              await CredentialService.issueOrRefreshWorkerCredential({
                registryId: updatedLocal.registry_id,
                workerProfileId: updatedLocal.id,
                fullName: updatedLocal.full_name,
                primaryTrade: updatedLocal.headline || updatedLocal.occupation,
                category: updatedLocal.category,
                phoneVerificationStatus: updatedLocal.phone_verification_status,
                keyVersion: existingCred?.key_version,
                isDemo: existingCred?.is_demo,
              });
            } catch {
              // Non-fatal if key is rotated/revoked; worker can rotate explicitly
            }
          }
        }

        return createSuccessResponse(updatedLocal, {
          message: "Your skill profile has been updated.",
          isDemo: true,
        });
      }
    }

    // Always enforce ownership before hitting persistent repository (never skip in demo mode)
    await requireOwnedWorkerProfile(targetWorkerId);

    const { avatar_url, occupation: _occupation, id: _ignoredId, ...workerColumns } = data;
    const updated =
      Object.keys(workerColumns).length > 0
        ? await WorkerRepository.update(targetWorkerId, workerColumns)
        : null;

    if (avatar_url !== undefined && isConfigured.supabase) {
      const supabase = await createServerSupabaseClient();
      await supabase
        .from("profiles")
        .update({ avatar_url, updated_at: new Date().toISOString() })
        .eq("id", user.id);
    }

    return createSuccessResponse(
      updated ?? { id: targetWorkerId, avatar_url },
      {
        message: "Your skill profile has been updated.",
        isDemo: user.isDemo,
      }
    );
  } catch (error) {
    return handleApiError(error);
  }
}

export const POST = PATCH;
