import { NextRequest } from "next/server";
import { requireAdminMfaVerified } from "@/lib/auth/server";
import {
  createSuccessResponse,
  handleApiError,
  ValidationError,
} from "@/lib/error/handler";
import { adminSupportActionSchema } from "@/schemas/admin.schema";
import {
  executeAdminSupportAction,
  listAdminSupportQueues,
} from "@/server/services/admin-governance.service";

export async function GET() {
  try {
    await requireAdminMfaVerified();
    const queues = await listAdminSupportQueues();
    const res = createSuccessResponse(queues);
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
    const parsed = adminSupportActionSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid support or incident governance payload.",
        parsed.error.issues
      );
    }

    const result = await executeAdminSupportAction(admin, parsed.data);
    return createSuccessResponse(result, {
      message: "Support & incident governance action persisted and audited.",
    });
  } catch (error) {
    return handleApiError(error);
  }
}
