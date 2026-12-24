import { NextRequest, NextResponse } from "next/server";
import { approvedProfileSubmissionSchema } from "@/schemas/onboarding.schema";
import { handleApiError, createSuccessResponse } from "@/lib/errors";
import { requireAuthenticatedUser } from "@/lib/auth/server";
import { GeographicAuthorizationService } from "@/lib/geo/geographic-authorization-service";
import { OnboardingService } from "@/server/services/onboarding.service";
import { isIsolatedDemoEnvironment } from "@/lib/env";
import {
  DEMO_PROFILE_COOKIE,
  isDemoPersistenceAllowed,
  localDemoStore,
  signDemoCookiePayload,
} from "@/lib/demo/local-demo-store";

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser();
    const json = await request.json();
    const data = approvedProfileSubmissionSchema.parse(json);

    // 1. Strict Geographic Authorization Check (Class B Controlled Rollout)
    const geoValidation = GeographicAuthorizationService.validateLocation({
      city: data.city,
      state: data.state,
      district: data.district,
      pincode: data.pincode,
      latitude: data.latitude,
      longitude: data.longitude,
    });

    if (!geoValidation.allowed && !data.allowNonDispatchProfile) {
      return NextResponse.json(
        {
          error: geoValidation.reason || "Location outside authorized operating zone.",
          status: geoValidation.status,
          district: geoValidation.district,
        },
        { status: 403 }
      );
    }

    // 2. Delegate to Domain Onboarding Service
    const savedRecord = await OnboardingService.saveProfile(user, data);

    const message = !geoValidation.isDispatchEligible
      ? "Non-dispatch digital craft credential created successfully. Customer bookings are disabled for this location."
      : "Professional profile successfully created and saved.";

    const response = createSuccessResponse(savedRecord, {
      message,
      registryId: savedRecord.registryId,
      slug: savedRecord.slug,
      isDemo: isIsolatedDemoEnvironment(),
    });

    // Mirror demo profile into signed HttpOnly cookie so serverless cold starts retain profile across refreshes
    if (isDemoPersistenceAllowed()) {
      const localWp = localDemoStore.findWorkerProfileByUserId(user.id);
      if (localWp) {
        const signedProfile = signDemoCookiePayload("profile", localWp);
        if (signedProfile) {
          const isSecureOrigin =
            process.env.NODE_ENV === "production" &&
            (request.headers.get("x-forwarded-proto") === "https" || request.nextUrl.protocol === "https:");
          response.cookies.set(DEMO_PROFILE_COOKIE, signedProfile, {
            httpOnly: true,
            secure: isSecureOrigin,
            sameSite: "lax",
            maxAge: 60 * 60 * 24 * 14,
            path: "/",
          });
        }
      }
    }

    return response;
  } catch (error) {
    return handleApiError(error);
  }
}
