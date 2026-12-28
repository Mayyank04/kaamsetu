import { NextRequest } from "next/server";
import { requireAdminMfaVerified } from "@/lib/auth/server";
import {
  createSuccessResponse,
  handleApiError,
  ValidationError,
} from "@/lib/error/handler";
import { adminUserActionSchema } from "@/schemas/admin.schema";
import {
  executeAdminUserOrOrgAction,
  listAdminUsersAndOrgs,
} from "@/server/services/admin-governance.service";

export async function GET(request: NextRequest) {
  try {
    await requireAdminMfaVerified();
    const q = request.nextUrl.searchParams.get("q");
    const directory = await listAdminUsersAndOrgs(q);
    const res = createSuccessResponse(directory);
    res.headers.set("Cache-Control", "no-store, private");
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const admin = await requireAdminMfaVerified();
    const body = await request.json().catch(() => null);
    const parsed = adminUserActionSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid account or organization governance action.",
        parsed.error.issues
      );
    }

    const result = await executeAdminUserOrOrgAction(admin, parsed.data);
    return createSuccessResponse(result, {
      message: "message" in result && result.message ? result.message : "Administrative action completed and audited.",
    });
  } catch (error) {
    return handleApiError(error);
  }
}
