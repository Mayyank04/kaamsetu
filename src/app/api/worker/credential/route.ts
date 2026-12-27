import { NextRequest, NextResponse } from "next/server";
import { requireWorker, requireOwnedWorkerProfile } from "@/lib/auth/server";
import { handleApiError, createSuccessResponse } from "@/lib/errors";
import { CredentialService } from "@/server/services/credential.service";
import { getWorkerDashboardData } from "@/lib/supabase/db/dashboard";
import { listConfiguredSigningKeyVersions } from "@/lib/crypto/credential-signer";

/**
 * GET /api/worker/credential
 * Returns the authenticated worker's own cryptographic credential metadata & key status.
 */
export async function GET() {
  try {
    const user = await requireWorker();
    const dashboardData = await getWorkerDashboardData(user.slug || undefined);
    const profile = dashboardData?.profile;

    if (!profile || !profile.id || profile.registryId === "PENDING-ONBOARDING") {
      return NextResponse.json(
        {
          success: false,
          message: "Complete your worker profile onboarding before inspecting your digital skill card.",
        },
        { status: 404 }
      );
    }

    await requireOwnedWorkerProfile(profile.id);

    const credential = await CredentialService.getWorkerCredentialSummary({
      registryId: profile.registryId,
      workerProfileId: profile.id,
      fullName: profile.fullName,
      primaryTrade: profile.headline || profile.occupation,
      category: profile.category,
      phoneVerificationStatus: profile.phoneVerificationStatus,
    });

    return createSuccessResponse({
      credential,
      keyRegistry: listConfiguredSigningKeyVersions(),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

/**
 * POST /api/worker/credential
 * Re-signs / rotates an active worker's digital skill credential under the current active signing key.
 * Refuses to self-reissue revoked or suspended credentials (409).
 */
export async function POST(_request: NextRequest) {
  try {
    const user = await requireWorker();
    const dashboardData = await getWorkerDashboardData(user.slug || undefined);
    const profile = dashboardData?.profile;

    if (!profile || !profile.id || profile.registryId === "PENDING-ONBOARDING") {
      return NextResponse.json(
        {
          success: false,
          message: "Complete your worker profile onboarding before signing your digital skill card.",
        },
        { status: 404 }
      );
    }

    await requireOwnedWorkerProfile(profile.id);

    const outcome = await CredentialService.rotateWorkerCredential({
      registryId: profile.registryId,
      workerProfileId: profile.id,
      fullName: profile.fullName,
      primaryTrade: profile.headline || profile.occupation,
      category: profile.category,
      phoneVerificationStatus: profile.phoneVerificationStatus,
    });

    if (!outcome.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: outcome.errorCode || "CREDENTIAL_LOCKED",
            message: outcome.errorMessage,
          },
        },
        { status: 409 }
      );
    }

    return createSuccessResponse(
      {
        previousKeyVersion: outcome.previousKeyVersion,
        newKeyVersion: outcome.newKeyVersion,
        rotated: outcome.rotated,
        credential: outcome.credential,
        keyRegistry: outcome.keyRegistry,
      },
      {
        message: outcome.rotated
          ? `Skill credential rotated from key ${outcome.previousKeyVersion} to ${outcome.newKeyVersion}.`
          : `Digital skill credential signed under key ${outcome.newKeyVersion}.`,
      }
    );
  } catch (error) {
    return handleApiError(error);
  }
}
