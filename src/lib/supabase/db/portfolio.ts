import { createServerSupabaseClient } from "@/lib/supabase/server";
import { PortfolioItem, Database } from "@/types/database.types";
import { isConfigured, isIsolatedDemoEnvironment } from "@/lib/env";
import { isDemoPersistenceAllowed, localDemoStore } from "@/lib/demo/local-demo-store";

export type InsertPortfolio = Database["public"]["Tables"]["portfolio"]["Insert"];

/**
 * Fetch portfolio items for a worker.
 */
export async function getWorkerPortfolio(workerProfileId: string): Promise<PortfolioItem[]> {
  if (isDemoPersistenceAllowed()) {
    const localWp = localDemoStore.findWorkerProfileBySlugOrId(workerProfileId);
    if (localWp) {
      return (localWp.portfolio_items || []).map((p) => ({
        id: p.id,
        worker_profile_id: p.workerProfileId,
        title: p.title,
        description: p.description,
        image_url: p.imageUrl,
        project_date: p.projectDate,
        category: p.category,
        client_testimony: p.clientTestimony,
        created_at: p.createdAt,
      }));
    }
  }

  if (!isConfigured.supabase) {
    return [];
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("portfolio")
    .select("*")
    .eq("worker_profile_id", workerProfileId)
    .order("project_date", { ascending: false });

  if (error) {
    console.error("Error fetching portfolio:", error);
    throw error;
  }

  return data || [];
}

/**
 * Add a new item to the worker's portfolio.
 * Protected by RLS: caller must own the worker profile.
 */
export async function addPortfolioItem(
  item: InsertPortfolio
): Promise<PortfolioItem> {
  const isStrictLiveProduction =
    process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction) {
      throw new Error("Database service unavailable.");
    }
    const created: PortfolioItem = {
      id: `port-demo-${Date.now()}`,
      worker_profile_id: item.worker_profile_id,
      title: item.title,
      description: item.description || null,
      image_url: item.image_url,
      project_date: item.project_date || new Date().toISOString().split("T")[0],
      category: item.category || "General Craft",
      client_testimony: item.client_testimony || null,
      created_at: new Date().toISOString(),
    };
    if (isDemoPersistenceAllowed()) {
      localDemoStore.addWorkerPortfolioItem(item.worker_profile_id, {
        id: created.id,
        workerProfileId: created.worker_profile_id,
        title: created.title,
        description: created.description,
        imageUrl: created.image_url,
        category: created.category,
        projectDate: created.project_date,
        clientTestimony: created.client_testimony,
        createdAt: created.created_at,
      });
    }
    return created;
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("portfolio")
    .insert(item)
    .select("*")
    .single();

  if (error) {
    console.error("Error adding portfolio item:", error);
    throw error;
  }

  return data;
}

/**
 * Delete a portfolio item.
 * Protected by RLS: caller must own the worker profile.
 */
export async function deletePortfolioItem(portfolioId: string): Promise<boolean> {
  if (isDemoPersistenceAllowed()) {
    if (localDemoStore.deleteWorkerPortfolioItem(portfolioId)) {
      return true;
    }
  }

  if (!isConfigured.supabase) {
    return true;
  }

  const supabase = await createServerSupabaseClient();
  const { error } = await supabase
    .from("portfolio")
    .delete()
    .eq("id", portfolioId);

  if (error) {
    console.error("Error deleting portfolio item:", error);
    throw error;
  }

  return true;
}
