import { NextRequest } from "next/server";
import { requireAdminMfaVerified } from "@/lib/auth/server";
import { createSuccessResponse, handleApiError } from "@/lib/error/handler";
import { queryAdminAuditLogs } from "@/server/services/admin-governance.service";

export async function GET(request: NextRequest) {
  try {
    await requireAdminMfaVerified();
    const { searchParams } = request.nextUrl;
    const result = await queryAdminAuditLogs({
      action: searchParams.get("action"),
      targetType: searchParams.get("targetType"),
      actorId: searchParams.get("actorId"),
      query: searchParams.get("q"),
      limit: Number(searchParams.get("limit") || "100"),
    });
    const res = createSuccessResponse(result);
    res.headers.set("Cache-Control", "no-store, private");
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
