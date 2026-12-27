import { NextResponse } from "next/server";
import { requireVendor } from "@/lib/auth/server";
import { VendorRepository } from "@/server/database/repositories/vendor.repository";
import { handleApiError } from "@/lib/error/handler";

export async function GET() {
  try {
    const user = await requireVendor();
    const draft = await VendorRepository.getDraftByUserId(user.id);
    return NextResponse.json(
      { success: true, draft: draft || null },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (err: unknown) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireVendor();
    const body = await req.json().catch(() => ({}));
    const draftStep = Number(body?.draftStep) || 1;
    const rawPayload =
      body && typeof body.draftPayload === "object" && body.draftPayload !== null
        ? (body.draftPayload as Record<string, unknown>)
        : (body as Record<string, unknown>);

    const saved = await VendorRepository.saveDraftByUserId(user.id, draftStep, rawPayload);

    return NextResponse.json({
      success: true,
      message: "Draft saved successfully.",
      draftId: saved?.id,
      draftStep,
    });
  } catch (err: unknown) {
    return handleApiError(err);
  }
}

export async function DELETE() {
  try {
    const user = await requireVendor();
    await VendorRepository.deleteDraftByUserId(user.id);
    return NextResponse.json({ success: true, message: "Draft cleared successfully." });
  } catch (err: unknown) {
    return handleApiError(err);
  }
}
