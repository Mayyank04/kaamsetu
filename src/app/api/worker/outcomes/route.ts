import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  AuthError,
  requireAuthenticatedUser,
  requireInstitution,
  requireInstitutionCohortOwnership,
  requireOwnedWorkerProfile,
} from "@/lib/auth/server";
import { handleApiError, ValidationError } from "@/lib/error/handler";
import { validateFourTierEarnings } from "@/lib/worker/worker-outcome-measurement-service";

export async function GET(req: NextRequest) {
  try {
    const user = await requireInstitution();
    const { searchParams } = new URL(req.url);
    const cohortId = searchParams.get("cohortId");

    if (user.role !== "admin") {
      if (!cohortId) {
        throw new ValidationError("cohortId is required for institutional outcome queries.");
      }
      await requireInstitutionCohortOwnership(cohortId);
    }

    const supabase = createAdminClient();
    let query = supabase.from("worker_outcome_cohorts").select("*");
    if (cohortId) {
      query = query.eq("cohort_id", cohortId);
    }

    const { data, error } = await query;
    if (error) {
      throw new Error("Failed to retrieve cohort outcome records.");
    }

    // Protect individual earnings privacy in institutional outputs
    const sanitized = (data || []).map((row) => {
      const {
        worker_reported_monthly_income,
        customer_confirmed_monthly_income,
        payment_record_backed_monthly_income,
        independently_reconciled_monthly_income,
        ...safeData
      } = row;
      return safeData;
    });

    return NextResponse.json({
      success: true,
      records: sanitized,
    });
  } catch (err: unknown) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireInstitution();
    const body = await req.json();

    if (!body.cohortId || !body.workerProfileId) {
      throw new ValidationError("cohortId and workerProfileId are required.");
    }

    if (user.role !== "admin") {
      await requireInstitutionCohortOwnership(body.cohortId);
    }

    const tierValidation = validateFourTierEarnings({
      workerReported: body.workerReportedMonthlyIncome ?? null,
      customerConfirmed: body.customerConfirmedMonthlyIncome ?? null,
      paymentBacked: body.paymentRecordBackedMonthlyIncome ?? null,
      independentlyReconciled: body.independentlyReconciledMonthlyIncome ?? null,
    });

    const supabase = createAdminClient();
    const { data, error } = await supabase
      .from("worker_outcome_cohorts")
      .insert({
        worker_profile_id: body.workerProfileId,
        cohort_id: body.cohortId,
        baseline_period_start: body.baselinePeriodStart,
        baseline_period_end: body.baselinePeriodEnd,
        follow_up_period_start: body.followUpPeriodStart,
        follow_up_period_end: body.followUpPeriodEnd,
        worker_reported_monthly_income: body.workerReportedMonthlyIncome ?? null,
        customer_confirmed_monthly_income: body.customerConfirmedMonthlyIncome ?? null,
        payment_record_backed_monthly_income: body.paymentRecordBackedMonthlyIncome ?? null,
        independently_reconciled_monthly_income: body.independentlyReconciledMonthlyIncome ?? null,
        outcome_tracking_opted_in: body.outcomeTrackingOptedIn ?? true,
        completion_count: body.completionCount || 0,
        repeat_customer_count: body.repeatCustomerCount || 0,
        avg_enquiry_to_booking_hours: body.avgEnquiryToBookingHours ?? null,
        avg_booking_to_completion_hours: body.avgBookingToCompletionHours ?? null,
      })
      .select()
      .single();

    if (error) {
      throw new Error("Failed to save worker outcome record.");
    }

    return NextResponse.json(
      {
        success: true,
        record: data,
        tierValidation,
      },
      { status: 201 }
    );
  } catch (err: unknown) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await requireAuthenticatedUser();
    const body = await req.json();

    if (user.role === "worker") {
      const targetWorkerId = body.workerProfileId || user.workerProfileId || "";
      if (!targetWorkerId) {
        throw new ValidationError("workerProfileId is required.");
      }
      await requireOwnedWorkerProfile(targetWorkerId);
    } else if (user.role === "institution") {
      if (!body.workerProfileId || !body.cohortId) {
        throw new ValidationError("workerProfileId and cohortId are required.");
      }
      await requireInstitutionCohortOwnership(body.cohortId);
    } else if (user.role !== "admin") {
      throw new AuthError("Forbidden: You do not have permission to update outcome consent.", 403);
    }

    const targetWorkerProfileId = body.workerProfileId || user.workerProfileId;
    if (!targetWorkerProfileId) {
      throw new ValidationError("workerProfileId is required.");
    }

    const supabase = createAdminClient();
    let query = supabase
      .from("worker_outcome_cohorts")
      .update({
        outcome_tracking_opted_in: Boolean(body.outcomeTrackingOptedIn),
        updated_at: new Date().toISOString(),
      })
      .eq("worker_profile_id", targetWorkerProfileId);

    if (user.role === "institution" && body.cohortId) {
      query = query.eq("cohort_id", body.cohortId);
    }

    const { data, error } = await query.select();
    if (error) {
      throw new Error("Failed to update outcome tracking preference.");
    }

    return NextResponse.json({
      success: true,
      updatedCount: data?.length || 0,
      outcomeTrackingOptedIn: Boolean(body.outcomeTrackingOptedIn),
    });
  } catch (err: unknown) {
    return handleApiError(err);
  }
}
