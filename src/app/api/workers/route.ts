import { NextRequest } from "next/server";
import { getPublishedWorkerProfiles } from "@/lib/supabase/db/profiles";
import { handleApiError, createSuccessResponse } from "@/lib/error/handler";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);

    const search = searchParams.get("search") || undefined;
    const categorySlug = searchParams.get("category") || undefined;
    const subcategory = searchParams.get("subcategory") || undefined;
    const phoneVerificationStatus =
      searchParams.get("phoneVerificationStatus") ||
      searchParams.get("phoneStatus") ||
      undefined;
    const profileType = (searchParams.get("profileType") as
      | "all"
      | "service_professional"
      | "goods_vendor"
      | "hybrid_artisan") || undefined;
    const vendorType = searchParams.get("vendorType") || undefined;
    const stallType = searchParams.get("stallType") || undefined;
    const skill = searchParams.get("skill") || undefined;
    const state = searchParams.get("state") || undefined;
    const district = searchParams.get("district") || undefined;
    const city = searchParams.get("city") || undefined;
    const pincode = searchParams.get("pincode") || undefined;
    const language = searchParams.get("language") || undefined;
    const minExperience = searchParams.get("minExp")
      ? parseInt(searchParams.get("minExp")!, 10)
      : undefined;
    const maxExperience = searchParams.get("maxExp")
      ? parseInt(searchParams.get("maxExp")!, 10)
      : undefined;
    const availability = (searchParams.get("availability") as
      | "all"
      | "available"
      | "on_site") || undefined;
    const minKaamScore = searchParams.get("minScore")
      ? parseInt(searchParams.get("minScore")!, 10)
      : undefined;
    const limit = searchParams.get("limit")
      ? parseInt(searchParams.get("limit")!, 10)
      : 24;
    const offset = searchParams.get("offset")
      ? parseInt(searchParams.get("offset")!, 10)
      : 0;

    const workers = await getPublishedWorkerProfiles({
      search,
      categorySlug,
      subcategory,
      phoneVerificationStatus,
      profileType,
      vendorType,
      stallType,
      skill,
      state,
      district,
      city,
      pincode,
      language,
      minExperience,
      maxExperience,
      availability,
      minKaamScore,
      limit,
      offset,
    });

    const response = createSuccessResponse(workers, {
      total: workers.length,
      filters: {
        search,
        categorySlug,
        profileType,
        vendorType,
        stallType,
        skill,
        state,
        district,
        city,
        pincode,
        minExperience,
        maxExperience,
        availability,
      },
    });
    response.headers.set("Cache-Control", "public, s-maxage=60, stale-while-revalidate=300");
    return response;
  } catch (error) {
    return handleApiError(error);
  }
}
