import { NextRequest } from "next/server";
import { requireContractor } from "@/lib/auth/server";
import {
  getContractorDashboardData,
  createContractorOrganization,
  resolveContractorAccess,
  updateContractorOrganizationProfile,
} from "@/lib/supabase/db/contractors";
import { hasContractorPermission } from "@/server/domain/contractor-rules";
import {
  createOrganizationSchema,
  updateOrganizationSchema,
} from "@/schemas/contractor.schema";
import {
  handleApiError,
  createSuccessResponse,
  ValidationError,
  AuthorizationError,
  NotFoundError,
} from "@/lib/error/handler";
import { AppError } from "@/lib/errors/app-error";

const FORBIDDEN_SUBSCRIPTION_KEYS = [
  "subscriptionTier",
  "subscription_tier",
  "subscriptionStatus",
  "subscription_status",
  "maxRosterWorkers",
  "max_roster_workers",
  "subscriptionExpiresAt",
  "subscription_expires_at",
];

export async function GET() {
  try {
    const user = await requireContractor();
    const dashboardData = await getContractorDashboardData(user.id);

    return createSuccessResponse(dashboardData, {
      userId: user.id,
      role: user.role,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireContractor();
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      throw new ValidationError("Request payload must be a JSON object.");
    }

    const parsed = createOrganizationSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid contractor organization details.",
        parsed.error.issues
      );
    }

    const org = await createContractorOrganization({
      owner_id: user.id,
      company_name: parsed.data.companyName,
      gstin: parsed.data.gstin ?? null,
      business_type: parsed.data.businessType,
      operating_city: parsed.data.operatingCity,
      operating_state: parsed.data.operatingState,
      subscription_tier: "starter",
    });

    return createSuccessResponse(
      org,
      {
        message: "Contractor organization created successfully on Starter plan.",
      },
      201
    );
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const user = await requireContractor();
    const access = await resolveContractorAccess(user.id);
    if (!access) {
      throw new NotFoundError("Contractor organization");
    }

    if (!hasContractorPermission(access.memberRole, "org:update")) {
      throw new AuthorizationError("Only the organization owner can update company profile details.");
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      throw new ValidationError("Request payload must be a JSON object.");
    }

    for (const key of FORBIDDEN_SUBSCRIPTION_KEYS) {
      if (key in body) {
        throw new AppError(
          "Subscription tier and entitlement fields cannot be modified via organization profile updates. Use verified billing.",
          403,
          "SUBSCRIPTION_SPOOFING_BLOCKED"
        );
      }
    }

    const parsed = updateOrganizationSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid organization profile update.",
        parsed.error.issues
      );
    }

    const updated = await updateContractorOrganizationProfile(access.organization.id, {
      company_name: parsed.data.companyName,
      gstin: parsed.data.gstin,
      business_type: parsed.data.businessType,
      operating_city: parsed.data.operatingCity,
      operating_state: parsed.data.operatingState,
    });

    return createSuccessResponse(updated, {
      message: "Contractor organization profile updated.",
    });
  } catch (error) {
    return handleApiError(error);
  }
}
