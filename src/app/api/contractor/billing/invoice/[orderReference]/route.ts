import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/auth/server";
import { resolveContractorAccess } from "@/lib/supabase/db/contractors";
import { hasContractorPermission } from "@/server/domain/contractor-rules";
import {
  buildOrderInvoiceDocument,
  renderInvoiceHtml,
} from "@/lib/billing/payment-service";
import {
  AuthorizationError,
  createSuccessResponse,
  handleApiError,
  ValidationError,
} from "@/lib/error/handler";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ orderReference: string }> }
) {
  try {
    const user = await requireAuthenticatedUser();
    const isAdmin = user.role === "admin";

    if (!isAdmin && user.role !== "contractor") {
      throw new AuthorizationError("Only organization billing members or administrators can view tax invoices.");
    }

    let requesterOrganizationId: string | null = null;
    if (!isAdmin) {
      const access = await resolveContractorAccess(user.id);
      if (!access || !hasContractorPermission(access.memberRole, "billing:read")) {
        throw new AuthorizationError("Only organization owners and managers can view billing invoices.");
      }
      requesterOrganizationId = access.organization.id;
    }

    const { orderReference } = await context.params;
    const cleanRef = (orderReference || "").trim();
    if (!cleanRef || cleanRef.length < 3 || cleanRef.length > 80) {
      throw new ValidationError("Valid orderReference is required.");
    }

    const doc = await buildOrderInvoiceDocument({
      orderReference: cleanRef,
      requesterOrganizationId,
      isAdmin,
    });

    const format = request.nextUrl.searchParams.get("format")?.toLowerCase();
    if (format === "html") {
      return new NextResponse(renderInvoiceHtml(doc), {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store, private",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    const res = createSuccessResponse(doc);
    res.headers.set("Cache-Control", "no-store, private");
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
