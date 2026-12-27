import { NextRequest } from "next/server";
import { requireAdminMfaVerified } from "@/lib/auth/server";
import {
  createSuccessResponse,
  handleApiError,
  ValidationError,
} from "@/lib/error/handler";
import { adminGovernanceMutationSchema } from "@/schemas/admin.schema";
import {
  decideAdminDualApproval,
  getAdminGovernanceState,
  initiateAdminDualApproval,
  mutateGovernanceEvidence,
  updateFeatureFlagGoverned,
} from "@/server/services/admin-governance.service";

export async function GET() {
  try {
    await requireAdminMfaVerified();
    const state = await getAdminGovernanceState();
    const res = createSuccessResponse(state);
    res.headers.set("Cache-Control", "no-store, private");
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const admin = await requireAdminMfaVerified();
    const body = await request.json().catch(() => null);
    const parsed = adminGovernanceMutationSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid governance operation payload.",
        parsed.error.issues
      );
    }

    const data = parsed.data;
    if (data.kind === "feature_flag") {
      const res = await updateFeatureFlagGoverned(admin, {
        flagKey: data.flagKey,
        isEnabled: data.isEnabled,
        reason: data.reason,
      });
      return createSuccessResponse(res, { message: res.message });
    }

    if (data.kind === "region_control") {
      const opType =
        data.targetStatus === "suspended"
          ? "regional_suspension"
          : data.targetStatus === "active" || data.targetStatus === "approved_for_launch"
          ? "regional_activation"
          : "regional_expansion";
      const reqRecord = await initiateAdminDualApproval(admin, {
        operationType: opType,
        targetType: "operational_region",
        targetId: data.regionId,
        proposedPayload: {
          targetStatus: data.targetStatus,
          readinessScore: data.readinessScore,
          hasSignedMou: data.hasSignedMou,
        },
        reason: data.reason,
      });
      return createSuccessResponse(
        { status: "pending_dual_approval", dualApprovalRequest: reqRecord },
        {
          message:
            "Regional rollout transition queued for independent secondary administrator approval.",
        },
        201
      );
    }

    if (data.kind === "dual_approval_initiate") {
      const reqRecord = await initiateAdminDualApproval(admin, {
        operationType: data.operationType,
        targetType: data.targetType,
        targetId: data.targetId,
        proposedPayload: data.proposedPayload,
        reason: data.reason,
      });
      return createSuccessResponse(
        { dualApprovalRequest: reqRecord },
        { message: "Dual-approval request initiated. Independent secondary review required." },
        201
      );
    }

    if (data.kind === "dual_approval_decide") {
      const res = await decideAdminDualApproval(admin, {
        approvalId: data.approvalId,
        decision: data.decision,
        reason: data.reason,
      });
      return createSuccessResponse(res, {
        message: res.executed
          ? "Dual approval confirmed by independent secondary administrator and executed."
          : "Dual approval rejected and audited.",
      });
    }

    const evRes = await mutateGovernanceEvidence(admin, {
      claimId: data.claimId,
      claimDescription: data.claimDescription,
      category: data.category,
      action: data.action,
      reason: data.reason,
    });
    return createSuccessResponse(evRes, {
      message: `Evidence claim '${data.claimId}' (${data.action}) recorded and audited.`,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
