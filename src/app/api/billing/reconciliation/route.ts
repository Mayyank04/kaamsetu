import { NextRequest } from "next/server";
import { requireAuthenticatedUser } from "@/lib/auth/server";
import { resolveContractorAccess } from "@/lib/supabase/db/contractors";
import { hasContractorPermission } from "@/server/domain/contractor-rules";
import { getFinancialReconciliationReport } from "@/lib/billing/payment-service";
import {
  AuthorizationError,
  createSuccessResponse,
  handleApiError,
} from "@/lib/error/handler";

async function resolveReconciliationScope(request: NextRequest, requireManage = false) {
  const user = await requireAuthenticatedUser();
  const isAdmin = user.role === "admin";
  if (!isAdmin && user.role !== "contractor") {
    throw new AuthorizationError("Contractor billing permission or Admin role is required.");
  }

  if (isAdmin) {
    const orgId = request.nextUrl.searchParams.get("organizationId")?.trim() || null;
    return { user, organizationId: orgId };
  }

  const access = await resolveContractorAccess(user.id);
  const requiredPerm = requireManage ? "billing:manage" : "billing:read";
  if (!access || !hasContractorPermission(access.memberRole, requiredPerm)) {
    throw new AuthorizationError("Insufficient billing permission for reconciliation ledger.");
  }

  return { user, organizationId: access.organization.id };
}

export async function GET(request: NextRequest) {
  try {
    const { user, organizationId } = await resolveReconciliationScope(request, false);
    const report = await getFinancialReconciliationReport({
      organizationId,
      persistFindings: false,
      actorUserId: user.id,
      actorRole: user.role,
    });
    const res = createSuccessResponse(report);
    res.headers.set("Cache-Control", "no-store, private");
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user, organizationId } = await resolveReconciliationScope(request, true);
    const report = await getFinancialReconciliationReport({
      organizationId,
      persistFindings: true,
      actorUserId: user.id,
      actorRole: user.role,
    });
    const res = createSuccessResponse(report, {
      message: report.summary.isFullyReconciled
        ? "Financial reconciliation verified: zero discrepancies and ₹0.00 worker commission confirmed."
        : `Reconciliation completed with ${report.summary.findings.length} discrepancy finding(s) recorded for review.`,
    });
    res.headers.set("Cache-Control", "no-store, private");
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
