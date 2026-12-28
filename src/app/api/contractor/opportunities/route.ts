import { NextRequest } from "next/server";
import { requireContractor } from "@/lib/auth/server";
import {
  resolveContractorAccess,
  listOrganizationOpportunities,
  createOrganizationOpportunity,
} from "@/lib/supabase/db/contractors";
import { hasContractorPermission } from "@/server/domain/contractor-rules";
import { createOpportunitySchema } from "@/schemas/contractor.schema";
import {
  handleApiError,
  createSuccessResponse,
  ValidationError,
  AuthorizationError,
  NotFoundError,
} from "@/lib/error/handler";

export async function GET() {
  try {
    const user = await requireContractor();
    const access = await resolveContractorAccess(user.id);
    if (!access) {
      return createSuccessResponse({ opportunities: [] });
    }

    if (!hasContractorPermission(access.memberRole, "opportunities:read")) {
      throw new AuthorizationError("You do not have permission to view opportunities.");
    }

    const opportunities = await listOrganizationOpportunities(access.organization.id);
    return createSuccessResponse({ opportunities });
  } catch (err: unknown) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireContractor();
    const access = await resolveContractorAccess(user.id);
    if (!access) {
      throw new NotFoundError("Contractor organization");
    }

    if (!hasContractorPermission(access.memberRole, "opportunities:write")) {
      throw new AuthorizationError("Your organization role does not permit posting opportunities.");
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      throw new ValidationError("Request payload must be a JSON object.");
    }

    const normalized = {
      ...body,
      requiredSkills: Array.isArray(body.requiredSkills)
        ? body.requiredSkills
        : typeof body.requiredSkills === "string"
          ? body.requiredSkills
              .split(",")
              .map((s: string) => s.trim())
              .filter(Boolean)
          : [],
      expectedDurationDays:
        body.expectedDurationDays !== undefined && body.expectedDurationDays !== null && body.expectedDurationDays !== ""
          ? Number(body.expectedDurationDays)
          : undefined,
      dailyWageMin:
        body.dailyWageMin !== undefined && body.dailyWageMin !== null && body.dailyWageMin !== ""
          ? Number(body.dailyWageMin)
          : null,
      dailyWageMax:
        body.dailyWageMax !== undefined && body.dailyWageMax !== null && body.dailyWageMax !== ""
          ? Number(body.dailyWageMax)
          : null,
      locationPincode:
        typeof body.locationPincode === "string" && body.locationPincode.trim().length > 0
          ? body.locationPincode.trim()
          : null,
    };

    const parsed = createOpportunitySchema.safeParse(normalized);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid opportunity details.",
        parsed.error.issues
      );
    }

    if (
      parsed.data.dailyWageMin !== null &&
      parsed.data.dailyWageMin !== undefined &&
      parsed.data.dailyWageMax !== null &&
      parsed.data.dailyWageMax !== undefined &&
      parsed.data.dailyWageMin > parsed.data.dailyWageMax
    ) {
      throw new ValidationError("Minimum daily wage cannot exceed maximum daily wage.");
    }

    const opportunity = await createOrganizationOpportunity({
      organizationId: access.organization.id,
      regionId: parsed.data.regionId,
      title: parsed.data.title,
      tradeCategory: parsed.data.tradeCategory,
      requiredSkills: parsed.data.requiredSkills,
      locationDistrict: parsed.data.locationDistrict,
      locationPincode: parsed.data.locationPincode,
      expectedDurationDays: parsed.data.expectedDurationDays,
      dailyWageMin: parsed.data.dailyWageMin,
      dailyWageMax: parsed.data.dailyWageMax,
      paymentTerms: parsed.data.paymentTerms,
    });

    return createSuccessResponse(
      { opportunity },
      { message: "Trade opportunity published. Skilled workers can apply with explicit consent." },
      201
    );
  } catch (err: unknown) {
    return handleApiError(err);
  }
}
