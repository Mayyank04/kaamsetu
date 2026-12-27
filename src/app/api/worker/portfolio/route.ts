import { NextRequest } from "next/server";
import { addPortfolioItem, deletePortfolioItem } from "@/lib/supabase/db/portfolio";
import {
  handleApiError,
  createSuccessResponse,
  AuthorizationError,
  NotFoundError,
  ValidationError,
} from "@/lib/error/handler";
import { requireWorker, requireOwnedWorkerProfile } from "@/lib/auth/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isConfigured, isIsolatedDemoEnvironment } from "@/lib/env";
import { isDemoPersistenceAllowed, localDemoStore } from "@/lib/demo/local-demo-store";
import { z } from "zod";

const safePortfolioImageUrlSchema = z
  .string()
  .min(1, "Valid image URL is required")
  .max(7_000_000, "Image payload exceeds maximum size")
  .refine(
    (val) =>
      val.startsWith("https://") ||
      val.startsWith("http://localhost") ||
      val.startsWith("http://127.0.0.1") ||
      /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(val),
    "Image URL must be an HTTPS URL or valid JPG/PNG/WEBP upload."
  );

const portfolioCreateSchema = z.object({
  worker_profile_id: z.string().optional(),
  title: z.string().trim().min(3, "Title must be at least 3 characters").max(100),
  description: z.string().trim().max(1000).optional().default(""),
  image_url: safePortfolioImageUrlSchema,
  category: z.string().trim().max(50).optional().default("Craft"),
  project_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date format (YYYY-MM-DD)")
    .optional()
    .default(new Date().toISOString().split("T")[0]),
  client_testimony: z.string().trim().max(500).optional().default(""),
});

export async function POST(request: NextRequest) {
  try {
    const user = await requireWorker();
    const json = await request.json();
    const data = portfolioCreateSchema.parse(json);

    // Resolve target worker profile strictly from caller and verify ownership unconditionally
    const targetProfileId = data.worker_profile_id || user.workerProfileId || "";
    if (!targetProfileId) {
      throw new ValidationError(
        "Complete your worker profile onboarding before adding portfolio projects."
      );
    }
    await requireOwnedWorkerProfile(targetProfileId);

    // Persist directly in isolated local/demo store when worker profile lives there
    if (isDemoPersistenceAllowed()) {
      const localWp = localDemoStore.findWorkerProfileBySlugOrId(targetProfileId);
      if (localWp) {
        if (localWp.user_id !== user.id && user.role !== "admin") {
          throw new AuthorizationError(
            "You do not have permission to add portfolio projects to this profile."
          );
        }
        const nowIso = new Date().toISOString();
        const saved = localDemoStore.addWorkerPortfolioItem(localWp.id, {
          id: `port-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          workerProfileId: localWp.id,
          title: data.title,
          description: data.description || null,
          imageUrl: data.image_url,
          category: data.category || "Craft",
          projectDate: data.project_date,
          clientTestimony: data.client_testimony || null,
          createdAt: nowIso,
        });
        return createSuccessResponse(saved, {
          message: "Portfolio project added successfully.",
        });
      }
    }

    const item = await addPortfolioItem({
      worker_profile_id: targetProfileId,
      title: data.title,
      description: data.description,
      image_url: data.image_url,
      category: data.category,
      project_date: data.project_date,
      client_testimony: data.client_testimony,
    });

    return createSuccessResponse(item, {
      message: "Portfolio project added successfully.",
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const user = await requireWorker();
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");

    if (!id) {
      throw new ValidationError("Portfolio item ID is required.");
    }

    if (isDemoPersistenceAllowed()) {
      const ownerMatch = localDemoStore.findPortfolioItemOwner(id);
      if (ownerMatch) {
        if (
          ownerMatch.workerProfile.user_id !== user.id &&
          user.role !== "admin"
        ) {
          throw new AuthorizationError(
            "You do not have permission to delete this portfolio item."
          );
        }
        localDemoStore.deleteWorkerPortfolioItem(id);
        return createSuccessResponse({ id, deleted: true });
      }
    }

    const isStrictLiveProduction =
      process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();

    if (user.isDemo && !isStrictLiveProduction) {
      if (!user.workerProfileId || id.startsWith("port-other")) {
        throw new AuthorizationError(
          "You do not have permission to delete this portfolio item."
        );
      }
    } else if (isConfigured.supabase) {
      const supabase = await createServerSupabaseClient();
      const { data: item, error: fetchErr } = await supabase
        .from("portfolio")
        .select("id, worker_profile_id, worker_profiles!inner(user_id)")
        .eq("id", id)
        .maybeSingle();

      if (fetchErr) {
        throw fetchErr;
      }

      if (!item) {
        throw new NotFoundError("Portfolio item not found.");
      }

      const ownerUserId = (item as any)?.worker_profiles?.user_id;
      if (ownerUserId !== user.id && user.role !== "admin") {
        throw new AuthorizationError(
          "You do not have permission to delete this portfolio item."
        );
      }
    } else {
      if (isStrictLiveProduction) {
        throw new Error("Database service unavailable.");
      }
      if (!user.workerProfileId || id.startsWith("port-other")) {
        throw new AuthorizationError(
          "You do not have permission to delete this portfolio item."
        );
      }
    }

    await deletePortfolioItem(id);
    return createSuccessResponse({ id, deleted: true });
  } catch (error) {
    return handleApiError(error);
  }
}
