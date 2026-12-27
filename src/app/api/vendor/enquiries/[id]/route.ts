import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/auth/server";
import { VendorService } from "@/server/services/vendor.service";
import { transitionVendorEnquirySchema } from "@/schemas/vendor.schema";
import { handleApiError, ValidationError } from "@/lib/error/handler";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthenticatedUser();
    const { id: enquiryId } = await params;

    const rawBody = await request.json().catch(() => null);
    const parsed = transitionVendorEnquirySchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Valid action (accept, schedule, complete, decline, cancel) is required.",
        parsed.error.issues
      );
    }

    const updated = await VendorService.transitionEnquiryForActor({
      user,
      enquiryId,
      input: parsed.data,
    });

    return NextResponse.json({
      success: true,
      data: { enquiry: updated },
      message: `Enquiry marked as ${updated.status}.`,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
