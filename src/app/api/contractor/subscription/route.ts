import { NextRequest } from "next/server";
import { requireContractor } from "@/lib/auth/server";
import {
  resolveContractorAccess,
  updateContractorSubscription,
} from "@/lib/supabase/db/contractors";
import { hasContractorPermission } from "@/server/domain/contractor-rules";
import { CONTRACTOR_PLANS, SubscriptionTier } from "@/types/contractor";
import {
  handleApiError,
  createSuccessResponse,
  ValidationError,
  AuthorizationError,
  NotFoundError,
} from "@/lib/error/handler";
import { AppError } from "@/lib/errors/app-error";

export async function GET() {
  try {
    const user = await requireContractor();
    const access = await resolveContractorAccess(user.id);

    if (!access) {
      return createSuccessResponse({
        currentTier: "starter",
        effectiveTier: "starter",
        status: "active",
        isPaidActive: false,
        isExpired: false,
        maxRosterWorkers: CONTRACTOR_PLANS.starter.maxRosterWorkers,
        maxActiveProjects: CONTRACTOR_PLANS.starter.maxActiveProjects,
        maxTeamMembers: CONTRACTOR_PLANS.starter.maxTeamMembers,
        statusNote: "Create a contractor organization to activate your free Starter plan.",
        availablePlans: CONTRACTOR_PLANS,
      });
    }

    if (!hasContractorPermission(access.memberRole, "billing:read")) {
      throw new AuthorizationError("Only organization owners and managers can view subscription billing details.");
    }

    return createSuccessResponse({
      currentTier: access.organization.subscription_tier,
      effectiveTier: access.entitlements.effectiveTier,
      status: access.organization.subscription_status,
      isPaidActive: access.entitlements.isPaidActive,
      isExpired: access.entitlements.isExpired,
      maxRosterWorkers: access.entitlements.maxRosterWorkers,
      maxActiveProjects: access.entitlements.maxActiveProjects,
      maxTeamMembers: access.entitlements.maxTeamMembers,
      statusNote: access.entitlements.statusNote,
      expiresAt: access.organization.subscription_expires_at,
      entitlements: access.entitlements,
      availablePlans: CONTRACTOR_PLANS,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireContractor();
    const access = await resolveContractorAccess(user.id);
    if (!access) {
      throw new NotFoundError("Contractor organization");
    }

    if (!hasContractorPermission(access.memberRole, "billing:manage")) {
      throw new AuthorizationError("Only the organization owner can change subscription plans.");
    }

    const body = await request.json().catch(() => null);
    const tier = body?.tier as SubscriptionTier | undefined;

    if (!tier || !["starter", "pro", "business"].includes(tier)) {
      throw new ValidationError("Invalid subscription tier. Choose from starter, pro, or business.");
    }

    // CRITICAL ENTITLEMENT SECURITY: Paid tiers CANNOT be elevated without verified billing capture
    if (tier === "pro" || tier === "business") {
      throw new AppError(
        "Paid subscription upgrades require verified payment capture through /api/contractor/billing/order and /api/contractor/billing/verify.",
        402,
        "PAID_UPGRADE_REQUIRES_VERIFIED_BILLING"
      );
    }

    const updated = await updateContractorSubscription(access.organization.id, "starter");

    return createSuccessResponse(
      {
        organization: updated,
        plan: CONTRACTOR_PLANS.starter,
      },
      {
        message: "Organization moved to the free Contractor Starter plan (5 roster slots). Worker identities remain permanently free.",
      }
    );
  } catch (error) {
    return handleApiError(error);
  }
}
