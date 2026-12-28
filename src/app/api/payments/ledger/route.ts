import { NextRequest } from "next/server";
import {
  AuthError,
  requireAuthenticatedUser,
  requireContractor,
  requireOwnedContractorOrg,
  requireOwnedWorkerProfile,
} from "@/lib/auth/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isConfigured } from "@/lib/env";
import {
  handleApiError,
  createSuccessResponse,
  ValidationError,
} from "@/lib/error/handler";
import { assertZeroCommission, ZERO_COMMISSION_INR } from "@/server/domain/booking-rules";
import {
  recordPaymentSettlement,
  getWorkerPaymentHistory,
} from "@/lib/billing/payment-transparency-service";

export async function GET(req: NextRequest) {
  try {
    const user = await requireAuthenticatedUser();
    const requestedWorkerProfileId = req.nextUrl.searchParams.get("workerProfileId");
    const requestedOrgId = req.nextUrl.searchParams.get("organizationId");

    let targetWorkerProfileId: string | null = null;

    if (user.role === "worker") {
      let ownProfileId = user.workerProfileId || null;
      if (!ownProfileId && isConfigured.supabase) {
        const supabase = await createServerSupabaseClient();
        const { data: wp } = await supabase
          .from("worker_profiles")
          .select("id")
          .eq("user_id", user.id)
          .maybeSingle();
        ownProfileId = wp?.id || null;
      }

      if (requestedWorkerProfileId && ownProfileId && requestedWorkerProfileId !== ownProfileId) {
        throw new AuthError("Forbidden: Workers may only view their own payment ledger.", 403);
      }

      if (!ownProfileId) {
        if (requestedWorkerProfileId) {
          await requireOwnedWorkerProfile(requestedWorkerProfileId);
        }
        return createSuccessResponse({ records: [] });
      }

      await requireOwnedWorkerProfile(ownProfileId);
      targetWorkerProfileId = ownProfileId;
    } else if (user.role === "contractor") {
      if (!requestedWorkerProfileId) {
        throw new ValidationError("workerProfileId is required.");
      }
      const targetOrgId = requestedOrgId || user.contractorOrgId || "";
      await requireOwnedContractorOrg(targetOrgId);

      // Verify target worker is actually on this contractor's roster
      if (isConfigured.supabase) {
        const admin = createAdminClient();
        const { data: member } = await admin
          .from("contractor_workforce")
          .select("id")
          .eq("organization_id", targetOrgId)
          .eq("worker_profile_id", requestedWorkerProfileId)
          .maybeSingle();

        if (!member) {
          throw new AuthError(
            "Forbidden: You may only view payment ledgers for workers on your authorized roster.",
            403
          );
        }
      } else if (!user.isDemo || requestedWorkerProfileId.startsWith("w-pro-other")) {
        throw new AuthError(
          "Forbidden: You may only view payment ledgers for workers on your authorized roster.",
          403
        );
      }

      targetWorkerProfileId = requestedWorkerProfileId;
    } else if (user.role === "admin") {
      if (!requestedWorkerProfileId) {
        throw new ValidationError("workerProfileId is required.");
      }
      targetWorkerProfileId = requestedWorkerProfileId;
    } else {
      throw new AuthError("Forbidden: You do not have permission to view payment ledger records.", 403);
    }

    const records = await getWorkerPaymentHistory(targetWorkerProfileId);
    return createSuccessResponse({ records });
  } catch (err: unknown) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    // Only authenticated contractors (for their own org/roster) or admins may anchor settlements
    const user = await requireContractor();
    const body = await req.json();

    if (!body.workerProfileId) {
      throw new ValidationError("workerProfileId is required.");
    }

    // Permanent constitutional invariant: platform_commission_amount === 0.00
    assertZeroCommission(body.platformCommissionAmount);

    if (user.role !== "admin") {
      const targetOrgId = body.contractorOrganizationId || user.contractorOrgId || "";
      await requireOwnedContractorOrg(targetOrgId);

      if (isConfigured.supabase) {
        const admin = createAdminClient();
        const { data: member } = await admin
          .from("contractor_workforce")
          .select("id")
          .eq("organization_id", targetOrgId)
          .eq("worker_profile_id", body.workerProfileId)
          .maybeSingle();

        if (!member) {
          throw new AuthError(
            "Forbidden: Worker does not belong to your contractor organization's roster.",
            403
          );
        }
      }
    }

    const record = await recordPaymentSettlement({
      bookingId: body.bookingId || null,
      opportunityId: body.opportunityId || null,
      workerProfileId: body.workerProfileId,
      employerDeclaredAmount: Number(body.employerDeclaredAmount),
      workerAgreedAmount: Number(body.workerAgreedAmount),
      amountInvoiced: Number(body.amountInvoiced),
      amountPaid: Number(body.amountPaid),
      platformCommissionAmount: ZERO_COMMISSION_INR,
      paymentDate: body.paymentDate,
      paymentEvidenceRef: body.paymentEvidenceRef || null,
    });

    return createSuccessResponse({
      record,
      message: "Payment provenance record anchored to sovereign ledger with 0% commission",
    });
  } catch (err: unknown) {
    return handleApiError(err);
  }
}
