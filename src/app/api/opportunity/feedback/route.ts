import { NextRequest } from "next/server";
import { requireAuthenticatedUser } from "@/lib/auth/server";
import { handleApiError, createSuccessResponse, ValidationError } from "@/lib/error/handler";
import {
  submitOpportunityFeedback,
  getOpportunityFeedback,
  OpportunityReportType,
} from "@/lib/opportunity/feedback-service";

export async function POST(req: NextRequest) {
  try {
    const user = await requireAuthenticatedUser();
    const body = await req.json();

    if (!body.opportunityId || !body.reportType) {
      throw new ValidationError("opportunityId and reportType are required.");
    }

    const report = await submitOpportunityFeedback({
      opportunityId: body.opportunityId,
      reporterProfileId: user.id,
      reportType: body.reportType as OpportunityReportType,
      details: body.details,
    });

    return createSuccessResponse({
      report,
      message: "Feedback report submitted successfully for integrity review",
    });
  } catch (err: unknown) {
    return handleApiError(err);
  }
}

export async function GET(req: NextRequest) {
  try {
    const user = await requireAuthenticatedUser();
    const opportunityId = req.nextUrl.searchParams.get("opportunityId");
    if (!opportunityId) {
      throw new ValidationError("opportunityId parameter is required.");
    }

    const reports = await getOpportunityFeedback(opportunityId);
    const isPrivileged =
      user.role === "admin" ||
      (user.role as string) === "moderator" ||
      (user.role as string) === "ombudsperson";

    // Non-moderators may ONLY inspect their own submitted feedback reports
    const scopedReports = isPrivileged
      ? reports
      : (reports || []).filter(
          (r: { reporter_profile_id?: string }) => r.reporter_profile_id === user.id
        );

    return createSuccessResponse({ reports: scopedReports });
  } catch (err: unknown) {
    return handleApiError(err);
  }
}
