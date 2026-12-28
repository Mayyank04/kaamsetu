import { NextRequest, NextResponse } from "next/server";
import { requireVendor } from "@/lib/auth/server";
import { VendorService } from "@/server/services/vendor.service";
import { vendorSettingsPatchSchema } from "@/schemas/vendor.schema";
import { FORBIDDEN_VENDOR_PRIVILEGED_KEYS } from "@/server/domain/vendor-rules";
import { handleApiError, ValidationError } from "@/lib/error/handler";
import { AppError } from "@/lib/errors";

export async function GET() {
  try {
    const user = await requireVendor();
    const snapshot = await VendorService.getDashboardSnapshot(user);
    return NextResponse.json(
      {
        success: true,
        data: {
          vendor: snapshot.vendor,
          verificationSummary: snapshot.verificationSummary,
          accountInfo: snapshot.accountInfo,
        },
      },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const user = await requireVendor();
    const rawBody = await request.json().catch(() => null);
    if (!rawBody || typeof rawBody !== "object") {
      throw new ValidationError("Request payload must be a JSON object.");
    }

    for (const key of FORBIDDEN_VENDOR_PRIVILEGED_KEYS) {
      if (key in (rawBody as Record<string, unknown>)) {
        throw new AppError(
          `Privileged field '${key}' cannot be modified by vendor accounts.`,
          403,
          "VENDOR_VERIFICATION_SPOOFING_BLOCKED"
        );
      }
    }

    const parsed = vendorSettingsPatchSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid business settings update.",
        parsed.error.issues
      );
    }

    const updated = await VendorService.patchSettingsForUser(user.id, parsed.data);
    return NextResponse.json({
      success: true,
      data: { vendor: updated },
      message: "Business settings saved.",
    });
  } catch (err) {
    return handleApiError(err);
  }
}
