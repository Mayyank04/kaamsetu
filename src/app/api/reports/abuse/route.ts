import crypto from "crypto";
import { NextRequest } from "next/server";
import {
  requireAdminMfaVerified,
  requireAuthenticatedUser,
} from "@/lib/auth/server";
import { submitAbuseReport } from "@/lib/supabase/db/institutions";
import { isConfigured, isIsolatedDemoEnvironment } from "@/lib/env";
import {
  isDemoPersistenceAllowed,
  isNetworkOrConnectivityError,
  localDemoStore,
} from "@/lib/demo/local-demo-store";
import {
  createSuccessResponse,
  handleApiError,
  ValidationError,
} from "@/lib/error/handler";
import { abuseReportSubmitSchema } from "@/schemas/admin.schema";
import {
  executeAdminSupportAction,
  listAdminSupportQueues,
} from "@/server/services/admin-governance.service";
import { z } from "zod";

const patchAbuseReportSchema = z.object({
  reportId: z.string().trim().min(1),
  status: z.enum(["under_review", "resolved", "dismissed"]),
  reason: z.string().trim().min(10, "A resolution reason of at least 10 characters is required.").max(1000),
});

export async function GET() {
  try {
    await requireAdminMfaVerified();
    const queues = await listAdminSupportQueues();
    return createSuccessResponse({ reports: queues.abuseReports });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser();
    const body = await request.json().catch(() => null);
    const parsed = abuseReportSubmitSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Target Type, Target ID, and Reason are required.",
        parsed.error.issues
      );
    }

    const isStrictLive = process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();
    const saveDemo = () =>
      localDemoStore.saveAbuseReport({
        id: crypto.randomUUID(),
        reporter_id: user.id,
        target_type: parsed.data.targetType,
        target_id: parsed.data.targetId,
        reason: parsed.data.reason,
        details: parsed.data.details || null,
        status: "pending",
        resolution_reason: null,
        moderator_id: null,
        resolved_at: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });

    let report;
    if (!isConfigured.supabase || (isDemoPersistenceAllowed() && localDemoStore.findAccountById(user.id))) {
      report = saveDemo();
    } else {
      try {
        report = await submitAbuseReport(user.id, {
          targetType: parsed.data.targetType,
          targetId: parsed.data.targetId,
          reason: parsed.data.reason,
          details: parsed.data.details || undefined,
        });
      } catch (err) {
        if (!isStrictLive && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
          report = saveDemo();
        } else {
          throw err;
        }
      }
    }

    return createSuccessResponse(
      report,
      {
        message: "Abuse report submitted. Our trust & safety team will review it promptly.",
      },
      201
    );
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const admin = await requireAdminMfaVerified();
    const body = await request.json().catch(() => null);
    const parsed = patchAbuseReportSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid abuse report moderation payload.",
        parsed.error.issues
      );
    }

    const res = await executeAdminSupportAction(admin, {
      queueType: "abuse_report",
      reportId: parsed.data.reportId,
      status: parsed.data.status,
      reason: parsed.data.reason,
    });

    return createSuccessResponse(res, {
      message: `Abuse report updated to '${parsed.data.status}'.`,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
