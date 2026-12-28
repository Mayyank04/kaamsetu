import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/auth/server";
import { createApiHandler, parseJsonBody } from "@/server/http/api-handler";
import { roleOnboardingCompleteSchema } from "@/schemas/role-onboarding.schema";
import { RoleOnboardingService } from "@/server/services/role-onboarding.service";

export const POST = createApiHandler(
  async (request) => {
    const user = await requireAuthenticatedUser();
    const input = await parseJsonBody(request, roleOnboardingCompleteSchema, {
      maxBytes: 64 * 1024,
    });

    const result = await RoleOnboardingService.completeRoleOnboarding(user, input);

    return NextResponse.json({
      success: true,
      data: result,
      message: "Onboarding completed successfully.",
    });
  },
  { route: "/api/onboarding/complete" }
);
