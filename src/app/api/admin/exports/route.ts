import { NextRequest, NextResponse } from "next/server";
import { requireAdminMfaVerified } from "@/lib/auth/server";
import {
  createSuccessResponse,
  handleApiError,
  ValidationError,
} from "@/lib/error/handler";
import {
  AdminExportDataset,
  ALLOWED_ADMIN_EXPORT_DATASETS,
} from "@/server/domain/admin-governance-rules";
import { generateRedactedAdminExport } from "@/server/services/admin-governance.service";

export async function GET(request: NextRequest) {
  try {
    const admin = await requireAdminMfaVerified();
    const { searchParams } = request.nextUrl;
    const dataset = (searchParams.get("dataset") || "").trim() as AdminExportDataset;
    const format = (searchParams.get("format") || "json").trim().toLowerCase() === "csv" ? "csv" : "json";
    const reason = (searchParams.get("reason") || "").trim();

    if (!ALLOWED_ADMIN_EXPORT_DATASETS.has(dataset)) {
      throw new ValidationError(
        `Invalid dataset. Choose one of: ${Array.from(ALLOWED_ADMIN_EXPORT_DATASETS).join(", ")}.`
      );
    }
    if (reason.length < 10) {
      throw new ValidationError(
        "A written export justification (reason query parameter, at least 10 characters) is mandatory."
      );
    }

    const result = await generateRedactedAdminExport(admin, {
      dataset,
      format,
      reason,
    });

    if (format === "csv") {
      return new NextResponse(result.csv || "", {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="kaamsetu-${dataset}-redacted.csv"`,
          "Cache-Control": "no-store, private",
          "X-Content-Type-Options": "nosniff",
          "X-Audit-Event-Id": result.auditEventId,
        },
      });
    }

    const res = createSuccessResponse(result);
    res.headers.set("Cache-Control", "no-store, private");
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
