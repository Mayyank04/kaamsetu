import { NextResponse } from "next/server";
import { requireVendor } from "@/lib/auth/server";
import { VendorService } from "@/server/services/vendor.service";
import {
  vendorProfileUpsertSchema,
  vendorSettingsPatchSchema,
} from "@/schemas/vendor.schema";
import { FORBIDDEN_VENDOR_PRIVILEGED_KEYS } from "@/server/domain/vendor-rules";
import { handleApiError, ValidationError } from "@/lib/error/handler";
import { AppError, ConfigurationError } from "@/lib/errors";

function assertNoPrivilegedVendorSpoofing(body: Record<string, unknown>) {
  for (const key of FORBIDDEN_VENDOR_PRIVILEGED_KEYS) {
    if (key in body) {
      throw new AppError(
        `Privileged field '${key}' cannot be modified by vendor accounts. Verification status requires governance authority and platform commission is permanently ₹0.00.`,
        403,
        "VENDOR_VERIFICATION_SPOOFING_BLOCKED"
      );
    }
  }
}

export async function GET() {
  try {
    const user = await requireVendor();
    const dashboard = await VendorService.getDashboardSnapshot(user);
    return NextResponse.json(
      {
        success: true,
        vendor: dashboard.vendor,
        data: dashboard,
      },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (err) {
    if (err instanceof ConfigurationError) {
      return NextResponse.json({ success: false, error: err.message }, { status: 503 });
    }
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireVendor();
    const rawBody = await request.json().catch(() => null);
    if (!rawBody || typeof rawBody !== "object") {
      throw new ValidationError("Request payload must be a JSON object.");
    }

    assertNoPrivilegedVendorSpoofing(rawBody as Record<string, unknown>);

    const parsed = vendorProfileUpsertSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid vendor profile payload.",
        parsed.error.issues
      );
    }

    const saved = await VendorService.saveProfileForUser(user.id, parsed.data);
    return NextResponse.json({
      success: true,
      vendorId: saved.vendorId,
      vendor: saved.vendor,
      ...(saved.notice ? { notice: saved.notice, message: saved.notice } : {}),
    });
  } catch (err) {
    if (err instanceof ConfigurationError) {
      return NextResponse.json({ success: false, error: err.message }, { status: 503 });
    }
    return handleApiError(err);
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await requireVendor();
    const rawBody = await request.json().catch(() => null);
    if (!rawBody || typeof rawBody !== "object") {
      throw new ValidationError("Request payload must be a JSON object.");
    }

    assertNoPrivilegedVendorSpoofing(rawBody as Record<string, unknown>);

    const parsed = vendorSettingsPatchSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid vendor profile update.",
        parsed.error.issues
      );
    }

    const updated = await VendorService.patchSettingsForUser(user.id, parsed.data);
    return NextResponse.json({
      success: true,
      vendorId: updated.id,
      vendor: updated,
      message: "Business profile updated.",
    });
  } catch (err) {
    if (err instanceof ConfigurationError) {
      return NextResponse.json({ success: false, error: err.message }, { status: 503 });
    }
    return handleApiError(err);
  }
}
