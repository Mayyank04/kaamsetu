import { NextRequest, NextResponse } from "next/server";
import * as crypto from "crypto";
import { z } from "zod";
import { requireAuthenticatedUser } from "@/lib/auth/server";
import { submitAbuseReport } from "@/lib/supabase/db/institutions";
import { handleApiError, createSuccessResponse } from "@/lib/error/handler";
import { isConfigured, isIsolatedDemoEnvironment } from "@/lib/env";
import { isDemoPersistenceAllowed, localDemoStore } from "@/lib/demo/local-demo-store";

const abuseReportSchema = z.object({
  targetType: z.enum(["worker_profile", "review", "booking", "contractor", "opportunity"]),
  targetId: z.string().trim().min(2).max(120),
  reason: z.string().trim().min(3).max(200),
  details: z.string().trim().max(1000).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser();
    const json = await request.json();
    const parsed = abuseReportSchema.safeParse(json);

    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          code: "VALIDATION_ERROR",
          message: parsed.error.issues[0]?.message || "Invalid abuse report payload.",
        },
        { status: 400 }
      );
    }

    const { targetType, targetId, reason, details } = parsed.data;
    const isStrictLiveProduction =
      process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();

    if (isConfigured.supabase && targetType !== "opportunity") {
      try {
        const report = await submitAbuseReport(user.id, {
          targetType,
          targetId,
          reason,
          details,
        });
        return createSuccessResponse(report, {
          message:
            "Report submitted. Our trust and safety team will review it within 24 hours.",
        });
      } catch (err) {
        if (isStrictLiveProduction) {
          return handleApiError(err);
        }
      }
    }

    if (isDemoPersistenceAllowed()) {
      const demoReport = localDemoStore.saveAbuseReport({
        id: `rep-${crypto.randomUUID().slice(0, 8)}`,
        reporter_user_id: user.id,
        target_type: targetType,
        target_id: targetId,
        reason,
        details: details || null,
        status: "submitted",
        created_at: new Date().toISOString(),
      });
      return createSuccessResponse(demoReport, {
        message: "Report recorded in demonstration mode for safety review.",
        isDemo: true,
      });
    }

    return NextResponse.json(
      {
        success: false,
        code: "DATABASE_UNAVAILABLE",
        message: "Trust and safety reporting service is temporarily unavailable.",
      },
      { status: 503 }
    );
  } catch (error) {
    return handleApiError(error);
  }
}
