import { NextRequest, NextResponse } from "next/server";
import { requireVendor } from "@/lib/auth/server";
import { VendorService } from "@/server/services/vendor.service";
import { VendorRepository } from "@/server/database/repositories/vendor.repository";
import { handleApiError, ValidationError } from "@/lib/error/handler";
import { VendorMediaAsset } from "@/types/vendor";

const VALID_KINDS = new Set<VendorMediaAsset["kind"]>([
  "storefront",
  "workshop",
  "catalog",
  "logo",
]);

export async function GET() {
  try {
    const user = await requireVendor();
    const { vendor } = await VendorRepository.findByUserId(user.id);
    if (!vendor) {
      return NextResponse.json({ success: true, data: { mediaAssets: [] } });
    }
    const mediaAssets = await VendorRepository.listMediaAssets(vendor.id);
    return NextResponse.json(
      { success: true, data: { mediaAssets } },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireVendor();
    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      throw new ValidationError("Please select a JPG, PNG, or WEBP image file to upload.");
    }

    const rawKind = String(formData.get("kind") || "storefront") as VendorMediaAsset["kind"];
    const kind: VendorMediaAsset["kind"] = VALID_KINDS.has(rawKind) ? rawKind : "storefront";
    const caption = formData.get("caption") ? String(formData.get("caption")).slice(0, 200) : null;

    const asset = await VendorService.uploadMediaForVendor({
      user,
      file,
      kind,
      caption,
    });

    return NextResponse.json(
      {
        success: true,
        data: { asset },
        message: "Photo verified and uploaded to your storefront gallery.",
      },
      { status: 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const user = await requireVendor();
    const assetId = request.nextUrl.searchParams.get("assetId");
    if (!assetId || !assetId.trim()) {
      throw new ValidationError("assetId query parameter is required.");
    }

    await VendorService.deleteMediaForVendor(user, assetId.trim());
    return NextResponse.json({
      success: true,
      message: "Storefront photo deleted.",
    });
  } catch (err) {
    return handleApiError(err);
  }
}
