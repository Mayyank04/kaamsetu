import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/auth/server";
import {
  createApiHandler,
  createZeroArgApiHandler,
  parseJsonBody,
} from "@/server/http/api-handler";
import { onboardingDraftUpsertSchema } from "@/schemas/role-onboarding.schema";
import { RoleOnboardingService } from "@/server/services/role-onboarding.service";

export const GET = createZeroArgApiHandler(
  async () => {
    const user = await requireAuthenticatedUser();
    const draft = await RoleOnboardingService.getDraft(user.id);
    return NextResponse.json({
      success: true,
      draft,
      onboardingCompleted: Boolean(user.onboardingCompleted),
    });
  },
  { route: "/api/onboarding/draft" }
);

export const PUT = createApiHandler(
  async (request) => {
    const user = await requireAuthenticatedUser();
    const input = await parseJsonBody(request, onboardingDraftUpsertSchema, {
      maxBytes: 64 * 1024,
    });
    const draft = await RoleOnboardingService.saveDraft(user, input);
    return NextResponse.json({
      success: true,
      draft,
      message: "Onboarding progress saved.",
    });
  },
  { route: "/api/onboarding/draft" }
);

export const DELETE = createZeroArgApiHandler(
  async () => {
    const user = await requireAuthenticatedUser();
    await RoleOnboardingService.deleteDraft(user.id);
    return NextResponse.json({
      success: true,
      message: "Saved onboarding draft cleared.",
    });
  },
  { route: "/api/onboarding/draft" }
);
