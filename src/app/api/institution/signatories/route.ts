import { NextRequest, NextResponse } from "next/server";
import { requireInstitution, requireOwnedInstitution } from "@/lib/auth/server";
import {
  deactivateInstitutionSignatory,
  listInstitutionSignatories,
  registerInstitutionSignatory,
  resolveInstitutionAccess,
} from "@/lib/supabase/db/institutions";
import { hasInstitutionPermission } from "@/server/domain/institution-rules";
import { registerSignatorySchema } from "@/schemas/institution.schema";
import {
  handleApiError,
  AuthorizationError,
  ValidationError,
} from "@/lib/error/handler";

export async function GET(req: NextRequest) {
  try {
    const user = await requireInstitution();
    const { searchParams } = new URL(req.url);
    const requestedInstitutionId = searchParams.get("institutionId");

    if (user.role === "admin") {
      if (!requestedInstitutionId) {
        return NextResponse.json({ error: "Missing institutionId parameter" }, { status: 400 });
      }
      const signatories = await listInstitutionSignatories(requestedInstitutionId);
      return NextResponse.json({ success: true, signatories });
    }

    const access = await resolveInstitutionAccess(user.id);
    const effectiveId = access?.institution.id || user.institutionId || "";
    const targetId = requestedInstitutionId || effectiveId;

    if (!effectiveId || !targetId || targetId !== effectiveId) {
      await requireOwnedInstitution(targetId || "");
    }

    const signatories = await listInstitutionSignatories(targetId);
    return NextResponse.json({ success: true, signatories });
  } catch (err: unknown) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireInstitution();
    const body = await req.json().catch(() => null);
    const parsed = registerSignatorySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Missing required fields: fullName, designation" },
        { status: 400 }
      );
    }

    let targetInstitutionId = parsed.data.institutionId || "";

    if (user.role !== "admin") {
      const access = await resolveInstitutionAccess(user.id);
      const effectiveId = access?.institution.id || user.institutionId || "";
      targetInstitutionId = targetInstitutionId || effectiveId;

      if (!effectiveId || !targetInstitutionId || targetInstitutionId !== effectiveId) {
        await requireOwnedInstitution(targetInstitutionId);
      }
      if (access && !hasInstitutionPermission(access.memberRole, "signatories:manage")) {
        throw new AuthorizationError("Only the Institution Owner can register authorized signatories.");
      }
    }

    if (!targetInstitutionId) {
      throw new ValidationError("institutionId is required.");
    }

    const signatory = await registerInstitutionSignatory({
      institutionId: targetInstitutionId,
      fullName: parsed.data.fullName,
      designation: parsed.data.designation,
      authorizedUntil: parsed.data.authorizedUntil ?? null,
    });

    return NextResponse.json({ success: true, signatory }, { status: 201 });
  } catch (err: unknown) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await requireInstitution();
    const body = await req.json().catch(() => null);
    const signatoryId = typeof body?.signatoryId === "string" ? body.signatoryId.trim() : "";
    if (!signatoryId) {
      throw new ValidationError("signatoryId is required.");
    }

    const access = await resolveInstitutionAccess(user.id);
    if (!access && user.role !== "admin") {
      throw new AuthorizationError("Forbidden: Institutional account is not linked to an institution.");
    }
    if (access && !hasInstitutionPermission(access.memberRole, "signatories:manage")) {
      throw new AuthorizationError("Only the Institution Owner can deactivate signatories.");
    }

    const instId = access?.institution.id || String(body?.institutionId || "");
    if (!instId) throw new ValidationError("institutionId is required.");

    const updated = await deactivateInstitutionSignatory(instId, signatoryId);
    return NextResponse.json({ success: true, signatory: updated });
  } catch (err: unknown) {
    return handleApiError(err);
  }
}
