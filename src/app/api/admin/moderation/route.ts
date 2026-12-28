import { NextRequest } from "next/server";
import { requireAdminMfaVerified } from "@/lib/auth/server";
import {
  createSuccessResponse,
  handleApiError,
  ValidationError,
} from "@/lib/error/handler";
import { adminModerationActionSchema } from "@/schemas/admin.schema";
import {
  executeAdminModerationAction,
  listModerationTargets,
} from "@/server/services/admin-governance.service";

export async function GET() {
  try {
    await requireAdminMfaVerified();
    const targets = await listModerationTargets();
    const res = createSuccessResponse(targets);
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
    const parsed = adminModerationActionSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid moderation action payload.",
        parsed.error.issues
      );
    }

    const result = await executeAdminModerationAction(admin, parsed.data);
    return createSuccessResponse(result, {
      message: `Moderation action '${parsed.data.action}' applied and recorded in immutable audit log.`,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
