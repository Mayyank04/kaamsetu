/**
 * KAAMSETU Operational Institutional Programme Management
 *
 * Supports State Skill Development Missions, ITIs, and polytechnics:
 * - Trainee progress, attendance, and practical skill demonstration logging.
 * - Institutional audit trail logging.
 * - Privacy-preserving, exportable cohort outcome dossiers (CSV & JSON) with zero fabricated values.
 */

import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isConfigured, isIsolatedDemoEnvironment } from "@/lib/env";
import {
  isDemoPersistenceAllowed,
  isNetworkOrConnectivityError,
} from "@/lib/demo/local-demo-store";
import {
  CohortTraineeProgress,
  InstitutionAuditLog,
} from "@/types/database.types";
import { getCohortParticipants } from "./institutions";
import { AppError } from "@/lib/errors/app-error";

export interface TraineeOutcomeRecord {
  participantId: string;
  workerName: string;
  maskedPhone: string;
  trade: string;
  trainingCompleted: boolean;
  credentialIssued: boolean;
  lifecycleStage: string;
  consentGranted: boolean;
  registryId: string;
}

function isStrictLiveProduction(): boolean {
  return process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();
}

/**
 * Logs or updates a trainee's module progression and practical demonstration.
 */
export async function logTraineeProgress(params: {
  participantId: string;
  moduleName: string;
  hoursAttended: number;
  assessmentScore?: number;
  practicalVerified?: boolean;
  evaluatorName?: string;
  placementStatus?: "training" | "completed" | "placed" | "self_employed" | "seeking_opportunity";
  employerOrContractorName?: string;
  monthlyWage?: number;
}): Promise<CohortTraineeProgress> {
  const buildLocalRecord = (): CohortTraineeProgress => ({
    id: `prog-${Date.now()}`,
    participant_id: params.participantId,
    module_name: params.moduleName,
    hours_attended: params.hoursAttended,
    assessment_score: params.assessmentScore ?? null,
    practical_demonstration_verified: Boolean(params.practicalVerified),
    evaluator_name: params.evaluatorName || null,
    placement_status: params.placementStatus || "training",
    employer_or_contractor_name: params.employerOrContractorName || null,
    monthly_stipend_or_wage: params.monthlyWage ?? null,
    updated_at: new Date().toISOString(),
  });

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Trainee progress database unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return buildLocalRecord();
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("cohort_trainee_progress")
      .upsert({
        participant_id: params.participantId,
        module_name: params.moduleName,
        hours_attended: params.hoursAttended,
        assessment_score: params.assessmentScore ?? null,
        practical_demonstration_verified: Boolean(params.practicalVerified),
        evaluator_name: params.evaluatorName || null,
        placement_status: params.placementStatus || "training",
        employer_or_contractor_name: params.employerOrContractorName || null,
        monthly_stipend_or_wage: params.monthlyWage ?? null,
        updated_at: new Date().toISOString(),
      })
      .select("*")
      .single();

    if (error || !data) throw error || new AppError("Failed to persist trainee progress.", 500);
    return data;
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return buildLocalRecord();
    }
    throw new AppError("Could not persist trainee progress.", 503, "DATABASE_UNAVAILABLE");
  }
}

/**
 * Logs an institutional staff audit action.
 */
export async function logInstitutionAction(params: {
  institutionId: string;
  actorId: string;
  action: string;
  targetType: string;
  targetId: string;
  details?: Record<string, unknown>;
}): Promise<InstitutionAuditLog> {
  const buildLocal = (): InstitutionAuditLog => ({
    id: `log-${Date.now()}`,
    institution_id: params.institutionId,
    actor_id: params.actorId,
    action: params.action,
    target_type: params.targetType,
    target_id: params.targetId,
    details: (params.details || null) as InstitutionAuditLog["details"],
    created_at: new Date().toISOString(),
  });

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Institution audit log database unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return buildLocal();
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("institution_audit_logs")
      .insert({
        institution_id: params.institutionId,
        actor_id: params.actorId,
        action: params.action,
        target_type: params.targetType,
        target_id: params.targetId,
        details: (params.details || null) as InstitutionAuditLog["details"],
      })
      .select("*")
      .single();

    if (error || !data) throw error || new AppError("Failed to record institution audit log.", 500);
    return data;
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return buildLocal();
    }
    throw new AppError("Could not record institution audit log.", 503, "DATABASE_UNAVAILABLE");
  }
}

/**
 * Sanitizes CSV cell values to prevent Formula Injection (CSV Injection).
 */
function sanitizeCsvValue(val: unknown): string {
  if (val === null || val === undefined) return '"N/A"';
  let str = String(val);
  if (/^\s*[=+\-@\t\r|]/.test(str)) {
    str = `'${str}`;
  }
  str = str.replace(/"/g, '""');
  return `"${str}"`;
}

/**
 * Exports privacy-compliant cohort outcome dossier in CSV or JSON strictly from real records.
 * PRIVACY INVARIANT: Trainees without consent are anonymized with zero phone or ID leakage.
 */
export async function exportCohortOutcomeReport(
  cohortId: string,
  format: "json" | "csv" = "json"
): Promise<{ data: string | TraineeOutcomeRecord[]; mimeType: string }> {
  const participants = await getCohortParticipants(cohortId);

  const records: TraineeOutcomeRecord[] = participants.map((p, idx) => {
    const isConsented = Boolean(p.consent_for_institution);
    return {
      participantId: p.id,
      workerName: isConsented ? p.worker.fullName : `Private Trainee #${idx + 1}`,
      maskedPhone: isConsented ? p.worker.phoneMasked : "[CONSENT_WITHHELD]",
      trade: p.worker.trade,
      trainingCompleted: Boolean(p.training_completed),
      credentialIssued: Boolean(p.credential_issued),
      lifecycleStage: p.lifecycle_stage || "enrolled",
      consentGranted: isConsented,
      registryId: isConsented ? p.worker.id : "MASKED",
    };
  });

  if (format === "csv") {
    const headers = [
      "Participant ID",
      "Worker Name",
      "Phone (Masked)",
      "Trade",
      "Training Completed",
      "Credential Issued",
      "Lifecycle Stage",
      "Consent Granted",
    ];

    const rows = records.map((r) => [
      sanitizeCsvValue(r.participantId),
      sanitizeCsvValue(r.workerName),
      sanitizeCsvValue(r.maskedPhone),
      sanitizeCsvValue(r.trade),
      r.trainingCompleted ? "YES" : "NO",
      r.credentialIssued ? "YES" : "NO",
      sanitizeCsvValue(r.lifecycleStage),
      r.consentGranted ? "YES" : "NO",
    ]);

    const csvContent = [headers.join(","), ...rows.map((row) => row.join(","))].join("\n");
    return { data: csvContent, mimeType: "text/csv" };
  }

  return { data: records, mimeType: "application/json" };
}
