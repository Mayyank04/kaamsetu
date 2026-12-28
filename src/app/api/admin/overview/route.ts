import { requireAdminMfaVerified } from "@/lib/auth/server";
import { createSuccessResponse, handleApiError } from "@/lib/error/handler";
import { getAdminSystemOverview } from "@/server/services/admin-governance.service";

export async function GET() {
  try {
    await requireAdminMfaVerified();
    const overview = await getAdminSystemOverview();
    const res = createSuccessResponse(overview);
    res.headers.set("Cache-Control", "no-store, private");
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
