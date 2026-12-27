import { NextRequest, NextResponse } from "next/server";
import { VendorService } from "@/server/services/vendor.service";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  const vendor = await VendorService.getPublicVendorBySlug(slug);

  if (!vendor) {
    return NextResponse.json(
      {
        success: false,
        error: "Business profile not found or currently private.",
      },
      {
        status: 404,
        headers: { "Cache-Control": "no-store, max-age=0" },
      }
    );
  }

  return NextResponse.json(
    {
      success: true,
      data: { vendor },
    },
    {
      status: 200,
      headers: { "Cache-Control": "no-store, max-age=0" },
    }
  );
}
