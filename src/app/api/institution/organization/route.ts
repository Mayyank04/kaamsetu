import { NextRequest } from "next/server";
import { requireInstitution } from "@/lib/auth/server";
import {
  createInstitutionOrganization,
  getInstitutionDashboardData,
  resolveInstitutionAccess,
  updateInstitutionProfile,
} from "@/lib/supabase/db/institutions";
import { hasInstitutionPermission } from "@/server/domain/institution-rules";
import {
  createInstitutionSchema,
  updateInstitutionSchema,
} from "@/schemas/institution.schema";
import {
  handleApiError,
  createSuccessResponse,
  ValidationError,
  AuthorizationError,
  NotFoundError,
} from "@/lib/error/handler";
import { AppError } from "@/lib/errors/app-error";

const FORBIDDEN_PRIVILEGED_KEYS = [
  "verificationStatus",
  "verification_status",
  "partnerStatus",
  "partner_status",
];

export async function GET() {
  try {
    const user = await requireInstitution();
    const dashboard = await getInstitutionDashboardData(user.id);
    return createSuccessResponse(dashboard, { userId: user.id, role: user.role });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireInstitution();
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      throw new ValidationError("Request payload must be a JSON object.");
    }

    for (const key of FORBIDDEN_PRIVILEGED_KEYS) {
      if (key in body) {
        throw new AppError(
          "Verification status and operational partner status cannot be self-assigned during registration.",
          403,
          "INSTITUTION_VERIFICATION_SPOOFING_BLOCKED"
        );
      }
    }

    const parsed = createInstitutionSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid institution onboarding details.",
        parsed.error.issues
      );
    }

    const created = await createInstitutionOrganization({
      ownerUserId: user.id,
      name: parsed.data.name,
      institutionType: parsed.data.institutionType,
      state: parsed.data.state,
      district: parsed.data.district,
      city: parsed.data.city ?? null,
      pincode: parsed.data.pincode ?? null,
      accreditationCode: parsed.data.accreditationCode ?? null,
      primaryTrades: parsed.data.primaryTrades,
      contactEmail: parsed.data.contactEmail,
      contactPhone: parsed.data.contactPhone ?? user.phone ?? null,
    });

    return createSuccessResponse(
      created,
      {
        message:
          "Institution registered with 'in_review' verification status. Live badge issuance activates upon governance verification.",
      },
      201
    );
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const user = await requireInstitution();
    const access = await resolveInstitutionAccess(user.id);
    if (!access) {
      throw new NotFoundError("Institution");
    }

    if (!hasInstitutionPermission(access.memberRole, "inst:update")) {
      throw new AuthorizationError("Only the Institution Owner can update institutional profile details.");
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      throw new ValidationError("Request payload must be a JSON object.");
    }

    for (const key of FORBIDDEN_PRIVILEGED_KEYS) {
      if (key in body) {
        throw new AppError(
          "Verification status and operational partner status require governance authority and cannot be modified by institution profiles.",
          403,
          "INSTITUTION_VERIFICATION_SPOOFING_BLOCKED"
        );
      }
    }

    const parsed = updateInstitutionSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid institution profile update.",
        parsed.error.issues
      );
    }

    const updated = await updateInstitutionProfile(access.institution.id, {
      name: parsed.data.name,
      institution_type: parsed.data.institutionType,
      state: parsed.data.state,
      district: parsed.data.district,
      city: parsed.data.city,
      pincode: parsed.data.pincode,
      accreditation_code: parsed.data.accreditationCode,
      primary_trades: parsed.data.primaryTrades,
      contact_email: parsed.data.contactEmail,
      contact_phone: parsed.data.contactPhone,
    });

    return createSuccessResponse(updated, {
      message: "Institution profile updated.",
    });
  } catch (error) {
    return handleApiError(error);
  }
}
