import { NextResponse } from "next/server";
import { requireVendor } from "@/lib/auth/server";
import { createApiHandler, createZeroArgApiHandler, parseJsonBody } from "@/server/http/api-handler";
import { VendorService } from "@/server/services/vendor.service";
import { vendorProfileUpsertSchema } from "@/schemas/vendor.schema";
import { ConfigurationError } from "@/lib/errors";

export const GET = createZeroArgApiHandler(
  async () => {
    const user = await requireVendor();
    try {
      const result = await VendorService.getProfileForUser(user.id);
      return NextResponse.json({
        success: true,
        vendor: result.vendor,
        ...(result.notice ? { notice: result.notice } : {}),
      });
    } catch (err) {
      if (err instanceof ConfigurationError) {
        return NextResponse.json({ success: false, error: err.message }, { status: 503 });
      }
      throw err;
    }
  },
  { route: "/api/vendor/profile" }
);

export const POST = createApiHandler(
  async (request) => {
    const user = await requireVendor();
    const input = await parseJsonBody(request, vendorProfileUpsertSchema, { maxBytes: 256 * 1024 });

    try {
      const saved = await VendorService.saveProfileForUser(user.id, input);
      return NextResponse.json({
        success: true,
        vendorId: saved.vendorId,
        ...(saved.notice ? { notice: saved.notice, message: saved.notice } : {}),
      });
    } catch (err) {
      if (err instanceof ConfigurationError) {
        return NextResponse.json({ success: false, error: err.message }, { status: 503 });
      }
      throw err;
    }
  },
  { route: "/api/vendor/profile" }
);
