import * as crypto from "crypto";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isConfigured, isIsolatedDemoEnvironment } from "@/lib/env";
import {
  DemoAssessmentEvidenceRecord,
  DemoCohortParticipantRecord,
  DemoCredentialAuditEventRecord,
  DemoInstitutionalAssessmentRecord,
  DemoInstitutionalCohortRecord,
  DemoInstitutionMemberRecord,
  DemoInstitutionSignatoryRecord,
  isDemoPersistenceAllowed,
  isNetworkOrConnectivityError,
  localDemoStore,
} from "@/lib/demo/local-demo-store";
import {
  Institution,
  InstitutionalCohort,
  AbuseReport,
  ProfileCorrection,
  Database,
} from "@/types/database.types";
import {
  AssessmentEvidenceItemView,
  CohortWithMetrics,
  CredentialVerificationAuditEvent,
  EvidenceOrigin,
  EvidenceType,
  InstitutionalAggregateMetrics,
  InstitutionalAssessmentView,
  InstitutionalCredentialView,
  InstitutionDashboardData,
  InstitutionMemberRole,
  InstitutionMemberView,
  InstitutionScopedAnalytics,
  InstitutionSignatoryView,
  ParticipantWithWorkerDetail,
} from "@/types/institution";
import {
  computeInstitutionScopedAnalytics,
  evaluateAssessmentDecision,
  normalizeInstitutionRole,
  requiresMultiPartyApproval,
} from "@/server/domain/institution-rules";
import { AppError } from "@/lib/errors/app-error";

export type InsertInstitution = Database["public"]["Tables"]["institutions"]["Insert"];
export type InsertInstitutionalCohort = Database["public"]["Tables"]["institutional_cohorts"]["Insert"];
export type InsertCohortParticipant = Database["public"]["Tables"]["cohort_participants"]["Insert"];
export type InsertAbuseReport = Database["public"]["Tables"]["abuse_reports"]["Insert"];
export type InsertProfileCorrection = Database["public"]["Tables"]["profile_corrections"]["Insert"];

function isStrictLiveProduction(): boolean {
  return process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();
}

function maskPhone(phone?: string | null): string {
  const clean = (phone || "").trim();
  if (clean.length >= 10) {
    return `${clean.slice(0, 7)} XXXXX`;
  }
  return "Protected";
}

function resolveLocalWorkerMeta(workerProfileId: string) {
  const wp = localDemoStore.findWorkerProfileBySlugOrId(workerProfileId);
  if (wp) {
    const acc = localDemoStore.findAccountById(wp.user_id);
    return {
      id: wp.id,
      userId: wp.user_id,
      fullName: wp.full_name,
      phoneMasked: maskPhone(acc?.phone),
      trade: wp.occupation || wp.headline,
      city: wp.city || "Guwahati",
      kaamscore: wp.kaamscore || 300,
      aadhaarVerified: false,
      slug: wp.slug,
    };
  }
  return {
    id: workerProfileId,
    userId: null,
    fullName: "Enrolled Craftsperson",
    phoneMasked: "Protected",
    trade: "Skilled Trade",
    city: "Guwahati",
    kaamscore: 300,
    aadhaarVerified: false,
    slug: workerProfileId,
  };
}

/**
 * Resolves authenticated user's active institution membership & verifier role.
 * Revoked members return null immediately.
 */
export async function resolveInstitutionAccess(userId: string): Promise<{
  institution: Institution;
  memberRole: InstitutionMemberRole;
  designation: string | null;
} | null> {
  if (!userId) return null;

  const resolveLocal = () => {
    const hit = localDemoStore.resolveInstitutionMembership(userId);
    if (!hit) return null;
    return {
      institution: hit.institution,
      memberRole: hit.memberRole,
      designation: hit.designation,
    };
  };

  if (isDemoPersistenceAllowed()) {
    const localHit = resolveLocal();
    if (localHit) return localHit;
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Institutional database unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return null;
  }

  try {
    const admin = createAdminClient();
    const { data: owned, error: ownedErr } = await admin
      .from("institutions")
      .select("*")
      .eq("user_id", userId)
      .maybeSingle();

    if (ownedErr && ownedErr.code !== "PGRST116") throw ownedErr;
    if (owned) {
      return {
        institution: owned,
        memberRole: "owner",
        designation: "Institution Administrator",
      };
    }

    const { data: mem, error: memErr } = await admin
      .from("institution_members")
      .select("institution_id, member_role, designation, status")
      .eq("user_id", userId)
      .eq("status", "active")
      .maybeSingle();

    if (memErr && memErr.code !== "PGRST116") throw memErr;
    if (!mem) return null;

    const { data: inst, error: instErr } = await admin
      .from("institutions")
      .select("*")
      .eq("id", mem.institution_id)
      .maybeSingle();

    if (instErr) throw instErr;
    if (!inst) return null;

    return {
      institution: inst,
      memberRole: normalizeInstitutionRole(mem.member_role),
      designation: mem.designation || null,
    };
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return resolveLocal();
    }
    throw new AppError("Could not resolve institutional membership.", 503, "DATABASE_UNAVAILABLE");
  }
}

/**
 * Registers a new institution owned by the authenticated user.
 * Always initializes with verification_status='in_review' and partner_status='pilot_proposal'.
 */
export async function createInstitutionOrganization(params: {
  ownerUserId: string;
  name: string;
  institutionType: Institution["institution_type"];
  state: string;
  district: string;
  city?: string | null;
  pincode?: string | null;
  accreditationCode?: string | null;
  primaryTrades?: string[];
  contactEmail: string;
  contactPhone?: string | null;
}): Promise<Institution> {
  const nowIso = new Date().toISOString();

  const persistLocal = (): Institution => {
    const existing = localDemoStore.findInstitutionByUserId(params.ownerUserId);
    if (existing) {
      throw new AppError("An institution record already exists for this account.", 409, "INSTITUTION_ALREADY_EXISTS");
    }
    const inst: Institution & {
      user_id?: string | null;
      accreditation_code?: string | null;
      city?: string | null;
      pincode?: string | null;
      primary_trades?: string[];
    } = {
      id: `inst-${crypto.randomUUID().slice(0, 12)}`,
      user_id: params.ownerUserId,
      name: params.name.trim(),
      institution_type: params.institutionType,
      state: params.state.trim(),
      district: params.district.trim(),
      city: params.city?.trim() || params.district.trim(),
      pincode: params.pincode?.trim() || null,
      accreditation_code: params.accreditationCode?.trim() || null,
      primary_trades: params.primaryTrades || [],
      contact_email: params.contactEmail.trim().toLowerCase(),
      contact_phone: params.contactPhone?.trim() || null,
      partner_status: "pilot_proposal",
      verification_status: "in_review",
      created_at: nowIso,
      updated_at: nowIso,
    };
    const saved = localDemoStore.saveInstitution(inst);
    const ownerAcc = localDemoStore.findAccountById(params.ownerUserId);
    if (ownerAcc && !ownerAcc.onboarding_completed) {
      localDemoStore.saveAccount({
        ...ownerAcc,
        onboarding_completed: true,
        onboarding_completed_at: nowIso,
        updated_at: nowIso,
      });
    }
    return saved;
  };

  if (
    isDemoPersistenceAllowed() &&
    (localDemoStore.findAccountById(params.ownerUserId) || localDemoStore.findInstitutionByUserId(params.ownerUserId))
  ) {
    return persistLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Institutional database unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return persistLocal();
  }

  try {
    const admin = createAdminClient();
    const { data: existing, error: dupErr } = await admin
      .from("institutions")
      .select("id")
      .eq("user_id", params.ownerUserId)
      .maybeSingle();
    if (dupErr && dupErr.code !== "PGRST116") throw dupErr;
    if (existing) {
      throw new AppError("An institution record already exists for this account.", 409, "INSTITUTION_ALREADY_EXISTS");
    }

    const { data: created, error } = await admin
      .from("institutions")
      .insert({
        user_id: params.ownerUserId,
        name: params.name.trim(),
        institution_type: params.institutionType,
        state: params.state.trim(),
        district: params.district.trim(),
        city: params.city?.trim() || params.district.trim(),
        pincode: params.pincode?.trim() || null,
        accreditation_code: params.accreditationCode?.trim() || null,
        primary_trades: params.primaryTrades || [],
        contact_email: params.contactEmail.trim().toLowerCase(),
        contact_phone: params.contactPhone?.trim() || null,
        partner_status: "pilot_proposal",
        verification_status: "in_review",
      })
      .select("*")
      .single();

    if (error || !created) throw error || new AppError("Failed to create institution.", 500);
    await admin
      .from("profiles")
      .update({ onboarding_completed: true, onboarding_completed_at: new Date().toISOString() })
      .eq("id", params.ownerUserId);
    return created;
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return persistLocal();
    }
    throw new AppError("Could not register institution.", 503, "DATABASE_UNAVAILABLE");
  }
}

/**
 * Updates editable institution profile fields ONLY (verification_status & partner_status immutable here).
 */
export async function updateInstitutionProfile(
  institutionId: string,
  updates: {
    name?: string;
    institution_type?: Institution["institution_type"];
    state?: string;
    district?: string;
    city?: string | null;
    pincode?: string | null;
    accreditation_code?: string | null;
    primary_trades?: string[];
    contact_email?: string;
    contact_phone?: string | null;
  }
): Promise<Institution> {
  const persistLocal = (): Institution => {
    const existing = localDemoStore.findInstitutionById(institutionId);
    if (!existing) throw new AppError("Institution not found.", 404, "NOT_FOUND");
    const updated = {
      ...existing,
      ...(updates.name !== undefined ? { name: updates.name.trim() } : {}),
      ...(updates.institution_type !== undefined ? { institution_type: updates.institution_type } : {}),
      ...(updates.state !== undefined ? { state: updates.state.trim() } : {}),
      ...(updates.district !== undefined ? { district: updates.district.trim() } : {}),
      ...(updates.city !== undefined ? { city: updates.city ? updates.city.trim() : null } : {}),
      ...(updates.pincode !== undefined ? { pincode: updates.pincode ? updates.pincode.trim() : null } : {}),
      ...(updates.accreditation_code !== undefined
        ? { accreditation_code: updates.accreditation_code ? updates.accreditation_code.trim() : null }
        : {}),
      ...(updates.primary_trades !== undefined ? { primary_trades: updates.primary_trades } : {}),
      ...(updates.contact_email !== undefined
        ? { contact_email: updates.contact_email.trim().toLowerCase() }
        : {}),
      ...(updates.contact_phone !== undefined
        ? { contact_phone: updates.contact_phone ? updates.contact_phone.trim() : null }
        : {}),
      updated_at: new Date().toISOString(),
    };
    return localDemoStore.saveInstitution(updated);
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findInstitutionById(institutionId)) {
    return persistLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Institutional database unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return persistLocal();
  }

  try {
    const admin = createAdminClient();
    const { data: updated, error } = await admin
      .from("institutions")
      .update({
        ...updates,
        updated_at: new Date().toISOString(),
      })
      .eq("id", institutionId)
      .select("*")
      .single();

    if (error || !updated) throw error || new AppError("Institution not found.", 404, "NOT_FOUND");
    return updated;
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return persistLocal();
    }
    throw new AppError("Could not update institution profile.", 503, "DATABASE_UNAVAILABLE");
  }
}

/**
 * Appends an immutable institutional verification audit event.
 */
export async function appendCredentialAuditEvent(params: {
  institutionId: string;
  credentialId?: string | null;
  assessmentId?: string | null;
  eventType: string;
  actorUserId: string;
  actorRole: string;
  actorName: string;
  isSimulated: boolean;
  details?: Record<string, unknown>;
}): Promise<CredentialVerificationAuditEvent> {
  const nowIso = new Date().toISOString();
  const persistLocal = (): CredentialVerificationAuditEvent => {
    const evt: DemoCredentialAuditEventRecord = {
      id: `audit-${crypto.randomUUID().slice(0, 12)}`,
      institution_id: params.institutionId,
      credential_id: params.credentialId ?? null,
      assessment_id: params.assessmentId ?? null,
      event_type: params.eventType,
      actor_user_id: params.actorUserId,
      actor_role: params.actorRole,
      actor_name: params.actorName,
      is_simulated: params.isSimulated,
      details: params.details ?? {},
      created_at: nowIso,
    };
    return localDemoStore.saveCredentialAuditEvent(evt);
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findInstitutionById(params.institutionId)) {
    return persistLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Audit database unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return persistLocal();
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("credential_verification_history")
      .insert({
        institution_id: params.institutionId,
        credential_id: params.credentialId ?? null,
        assessment_id: params.assessmentId ?? null,
        event_type: params.eventType,
        actor_user_id: params.actorUserId,
        actor_role: params.actorRole,
        actor_name: params.actorName,
        is_simulated: params.isSimulated,
        details: (params.details ?? {}) as Database["public"]["Tables"]["credential_verification_history"]["Insert"]["details"],
      })
      .select("*")
      .single();

    if (error || !data) throw error || new AppError("Failed to record verification audit event.", 500);
    return {
      ...data,
      details: (data.details as Record<string, unknown> | null) ?? null,
    };
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return persistLocal();
    }
    throw new AppError("Could not persist verification audit log.", 503, "DATABASE_UNAVAILABLE");
  }
}

export async function listInstitutionAuditHistory(
  institutionId: string
): Promise<CredentialVerificationAuditEvent[]> {
  const listLocal = () => localDemoStore.listInstitutionAuditEvents(institutionId);

  if (isDemoPersistenceAllowed() && localDemoStore.findInstitutionById(institutionId)) {
    return listLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Audit database unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return listLocal();
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("credential_verification_history")
      .select("*")
      .eq("institution_id", institutionId)
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) throw error;
    return (data || []).map((row) => ({
      ...row,
      details: (row.details as Record<string, unknown> | null) ?? null,
    }));
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return listLocal();
    }
    throw new AppError("Could not load verification audit history.", 503, "DATABASE_UNAVAILABLE");
  }
}

// ============================================================================
// AUTHORIZED VERIFIER MEMBERSHIPS
// ============================================================================

export async function listInstitutionMembers(institutionId: string): Promise<InstitutionMemberView[]> {
  const listLocal = (): InstitutionMemberView[] =>
    localDemoStore.listInstitutionMembers(institutionId).map((m) => ({
      id: m.id,
      institution_id: m.institution_id,
      user_id: m.user_id,
      fullName: m.full_name,
      phoneMasked: maskPhone(m.phone),
      member_role: m.member_role,
      designation: m.designation,
      status: m.status,
      created_at: m.created_at,
    }));

  if (isDemoPersistenceAllowed() && localDemoStore.findInstitutionById(institutionId)) {
    return listLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Institution members database unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return listLocal();
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("institution_members")
      .select("id, institution_id, user_id, member_role, designation, status, created_at, profile:profiles(full_name, phone)")
      .eq("institution_id", institutionId)
      .order("created_at", { ascending: true });

    if (error) throw error;
    return (data || []).map((row: any) => ({
      id: row.id,
      institution_id: row.institution_id,
      user_id: row.user_id,
      fullName: row.profile?.full_name || "Authorized Verifier",
      phoneMasked: maskPhone(row.profile?.phone),
      member_role: normalizeInstitutionRole(row.member_role),
      designation: row.designation || null,
      status: row.status === "revoked" ? "revoked" : "active",
      created_at: row.created_at,
    }));
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return listLocal();
    }
    throw new AppError("Could not load institution verifiers.", 503, "DATABASE_UNAVAILABLE");
  }
}

export async function addInstitutionMember(params: {
  institution: Institution;
  actorUserId: string;
  actorName: string;
  targetUserId?: string;
  targetPhone?: string;
  targetName?: string;
  designation: string;
  memberRole: "lead_verifier" | "assessor" | "auditor";
}): Promise<InstitutionMemberView> {
  const runLocal = (): InstitutionMemberView => {
    let targetAccount = params.targetUserId
      ? localDemoStore.findAccountById(params.targetUserId)
      : null;
    if (!targetAccount && params.targetPhone) {
      const digits = params.targetPhone.replace(/\D/g, "").slice(-10);
      targetAccount =
        localDemoStore.findAccountByPhone(`+91${digits}`) ||
        localDemoStore.findAccountByPhone(params.targetPhone.trim());
    }
    if (!targetAccount) {
      throw new AppError(
        "No registered KAAMSETU account found for that mobile number or user ID.",
        404,
        "MEMBER_ACCOUNT_NOT_FOUND"
      );
    }
    if (targetAccount.id === params.institution.user_id) {
      throw new AppError("Institution owner already holds full owner authorization.", 409, "ALREADY_OWNER");
    }

    const nowIso = new Date().toISOString();
    const saved: DemoInstitutionMemberRecord = localDemoStore.saveInstitutionMember({
      id: `imem-${crypto.randomUUID().slice(0, 12)}`,
      institution_id: params.institution.id,
      user_id: targetAccount.id,
      full_name: params.targetName?.trim() || targetAccount.full_name,
      phone: targetAccount.phone,
      member_role: params.memberRole,
      designation: params.designation.trim(),
      status: "active",
      invited_by: params.actorUserId,
      created_at: nowIso,
      updated_at: nowIso,
    });
    if (!targetAccount.onboarding_completed) {
      localDemoStore.saveAccount({
        ...targetAccount,
        onboarding_completed: true,
        onboarding_completed_at: nowIso,
        updated_at: nowIso,
      });
    }

    localDemoStore.saveCredentialAuditEvent({
      id: `audit-${crypto.randomUUID().slice(0, 12)}`,
      institution_id: params.institution.id,
      credential_id: null,
      assessment_id: null,
      event_type: "verifier_added",
      actor_user_id: params.actorUserId,
      actor_role: "owner",
      actor_name: params.actorName,
      is_simulated: isIsolatedDemoEnvironment(),
      details: { targetUserId: saved.user_id, memberRole: saved.member_role, designation: saved.designation },
      created_at: nowIso,
    });

    return {
      id: saved.id,
      institution_id: saved.institution_id,
      user_id: saved.user_id,
      fullName: saved.full_name,
      phoneMasked: maskPhone(saved.phone),
      member_role: saved.member_role,
      designation: saved.designation,
      status: saved.status,
      created_at: saved.created_at,
    };
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findInstitutionById(params.institution.id)) {
    return runLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Institution members database unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return runLocal();
  }

  try {
    const admin = createAdminClient();
    let targetProfile: { id: string; full_name: string; phone: string | null } | null = null;
    if (params.targetUserId) {
      const { data, error } = await admin
        .from("profiles")
        .select("id, full_name, phone")
        .eq("id", params.targetUserId)
        .maybeSingle();
      if (error) throw error;
      targetProfile = data;
    } else if (params.targetPhone) {
      const digits = params.targetPhone.replace(/\D/g, "").slice(-10);
      const { data, error } = await admin
        .from("profiles")
        .select("id, full_name, phone")
        .or(`phone_e164.eq.+91${digits},phone.eq.+91${digits},phone.eq.${digits}`)
        .maybeSingle();
      if (error) throw error;
      targetProfile = data;
    }

    if (!targetProfile) {
      throw new AppError("No registered KAAMSETU account found for that verifier.", 404, "MEMBER_ACCOUNT_NOT_FOUND");
    }
    if (targetProfile.id === params.institution.user_id) {
      throw new AppError("Institution owner already holds full owner authorization.", 409, "ALREADY_OWNER");
    }

    const { data: created, error } = await admin
      .from("institution_members")
      .upsert(
        {
          institution_id: params.institution.id,
          user_id: targetProfile.id,
          member_role: params.memberRole,
          designation: params.designation.trim(),
          status: "active",
          invited_by: params.actorUserId,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "institution_id,user_id" }
      )
      .select("*")
      .single();

    if (error || !created) throw error || new AppError("Failed to persist verifier member.", 500);

    await admin
      .from("profiles")
      .update({ onboarding_completed: true, onboarding_completed_at: new Date().toISOString() })
      .eq("id", targetProfile.id);

    await appendCredentialAuditEvent({
      institutionId: params.institution.id,
      eventType: "verifier_added",
      actorUserId: params.actorUserId,
      actorRole: "owner",
      actorName: params.actorName,
      isSimulated: isIsolatedDemoEnvironment(),
      details: { targetUserId: created.user_id, memberRole: created.member_role },
    });

    return {
      id: created.id,
      institution_id: created.institution_id,
      user_id: created.user_id,
      fullName: targetProfile.full_name,
      phoneMasked: maskPhone(targetProfile.phone),
      member_role: normalizeInstitutionRole(created.member_role),
      designation: created.designation,
      status: created.status === "revoked" ? "revoked" : "active",
      created_at: created.created_at,
    };
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return runLocal();
    }
    throw new AppError("Could not add institution verifier.", 503, "DATABASE_UNAVAILABLE");
  }
}

export async function updateInstitutionMember(params: {
  institutionId: string;
  ownerUserId: string | null | undefined;
  actorUserId: string;
  actorName: string;
  memberId: string;
  memberRole?: "lead_verifier" | "assessor" | "auditor";
  designation?: string;
  status?: "active" | "revoked";
}): Promise<InstitutionMemberView> {
  const runLocal = (): InstitutionMemberView => {
    const existing = localDemoStore.getInstitutionMemberById(params.memberId);
    if (!existing || existing.institution_id !== params.institutionId) {
      throw new AppError("Verifier member not found in your institution.", 404, "NOT_FOUND");
    }
    if (params.ownerUserId && existing.user_id === params.ownerUserId) {
      throw new AppError("Cannot demote or revoke the primary institution owner.", 400, "OWNER_IMMUTABLE");
    }
    const nowIso = new Date().toISOString();
    const updated = localDemoStore.saveInstitutionMember({
      ...existing,
      member_role: params.memberRole ?? existing.member_role,
      designation: params.designation !== undefined ? params.designation.trim() : existing.designation,
      status: params.status ?? existing.status,
      updated_at: nowIso,
    });
    if (params.status === "revoked") {
      localDemoStore.saveCredentialAuditEvent({
        id: `audit-${crypto.randomUUID().slice(0, 12)}`,
        institution_id: params.institutionId,
        credential_id: null,
        assessment_id: null,
        event_type: "verifier_revoked",
        actor_user_id: params.actorUserId,
        actor_role: "owner",
        actor_name: params.actorName,
        is_simulated: isIsolatedDemoEnvironment(),
        details: { memberId: updated.id, targetUserId: updated.user_id },
        created_at: nowIso,
      });
    }
    return {
      id: updated.id,
      institution_id: updated.institution_id,
      user_id: updated.user_id,
      fullName: updated.full_name,
      phoneMasked: maskPhone(updated.phone),
      member_role: updated.member_role,
      designation: updated.designation,
      status: updated.status,
      created_at: updated.created_at,
    };
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findInstitutionById(params.institutionId)) {
    return runLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Institution members database unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return runLocal();
  }

  try {
    const admin = createAdminClient();
    const { data: existing, error: fErr } = await admin
      .from("institution_members")
      .select("*, profile:profiles(full_name, phone)")
      .eq("id", params.memberId)
      .eq("institution_id", params.institutionId)
      .maybeSingle();

    if (fErr) throw fErr;
    if (!existing) throw new AppError("Verifier member not found in your institution.", 404, "NOT_FOUND");
    if (params.ownerUserId && existing.user_id === params.ownerUserId) {
      throw new AppError("Cannot demote or revoke the primary institution owner.", 400, "OWNER_IMMUTABLE");
    }

    const { data: updated, error } = await admin
      .from("institution_members")
      .update({
        ...(params.memberRole ? { member_role: params.memberRole } : {}),
        ...(params.designation !== undefined ? { designation: params.designation.trim() } : {}),
        ...(params.status ? { status: params.status } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("id", params.memberId)
      .eq("institution_id", params.institutionId)
      .select("*")
      .single();

    if (error || !updated) throw error || new AppError("Failed to update verifier member.", 500);

    if (params.status === "revoked") {
      await appendCredentialAuditEvent({
        institutionId: params.institutionId,
        eventType: "verifier_revoked",
        actorUserId: params.actorUserId,
        actorRole: "owner",
        actorName: params.actorName,
        isSimulated: isIsolatedDemoEnvironment(),
        details: { memberId: updated.id, targetUserId: updated.user_id },
      });
    }

    return {
      id: updated.id,
      institution_id: updated.institution_id,
      user_id: updated.user_id,
      fullName: (existing as any).profile?.full_name || "Authorized Verifier",
      phoneMasked: maskPhone((existing as any).profile?.phone),
      member_role: normalizeInstitutionRole(updated.member_role),
      designation: updated.designation,
      status: updated.status === "revoked" ? "revoked" : "active",
      created_at: updated.created_at,
    };
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return runLocal();
    }
    throw new AppError("Could not update institution verifier.", 503, "DATABASE_UNAVAILABLE");
  }
}

// ============================================================================
// AUTHORIZED SIGNATORIES
// ============================================================================

export async function listInstitutionSignatories(
  institutionId: string
): Promise<InstitutionSignatoryView[]> {
  const listLocal = () => localDemoStore.listInstitutionSignatories(institutionId);

  if (isDemoPersistenceAllowed() && localDemoStore.findInstitutionById(institutionId)) {
    return listLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Signatory registry unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return listLocal();
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("institution_authorized_signatories")
      .select("*")
      .eq("institution_id", institutionId)
      .order("created_at", { ascending: false });

    if (error) throw error;
    return (data || []) as InstitutionSignatoryView[];
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return listLocal();
    }
    throw new AppError("Could not load authorized signatories.", 503, "DATABASE_UNAVAILABLE");
  }
}

export async function registerInstitutionSignatory(params: {
  institutionId: string;
  fullName: string;
  designation: string;
  authorizedUntil?: string | null;
}): Promise<InstitutionSignatoryView> {
  const fingerprint = `FPR-${crypto
    .createHash("sha256")
    .update(`${params.institutionId}:${params.fullName}:${params.designation}:${Date.now()}`)
    .digest("hex")
    .substring(0, 32)
    .toUpperCase()}`;

  const persistLocal = (): InstitutionSignatoryView => {
    const nowIso = new Date().toISOString();
    const rec: DemoInstitutionSignatoryRecord = {
      id: `sig-${crypto.randomUUID().slice(0, 12)}`,
      institution_id: params.institutionId,
      full_name: params.fullName.trim(),
      designation: params.designation.trim(),
      signatory_key_fingerprint: fingerprint,
      is_active: true,
      authorized_from: nowIso,
      authorized_until: params.authorizedUntil || null,
      created_at: nowIso,
    };
    return localDemoStore.saveInstitutionSignatory(rec);
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findInstitutionById(params.institutionId)) {
    return persistLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Signatory registry unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return persistLocal();
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("institution_authorized_signatories")
      .insert({
        institution_id: params.institutionId,
        full_name: params.fullName.trim(),
        designation: params.designation.trim(),
        signatory_key_fingerprint: fingerprint,
        is_active: true,
        authorized_until: params.authorizedUntil || null,
      })
      .select("*")
      .single();
    if (error || !data) throw error || new AppError("Failed to register signatory.", 500);
    return data as InstitutionSignatoryView;
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return persistLocal();
    }
    throw new AppError("Could not register authorized signatory.", 503, "DATABASE_UNAVAILABLE");
  }
}

export async function deactivateInstitutionSignatory(
  institutionId: string,
  signatoryId: string
): Promise<InstitutionSignatoryView> {
  const runLocal = (): InstitutionSignatoryView => {
    const existing = localDemoStore.getInstitutionSignatoryById(signatoryId);
    if (!existing || existing.institution_id !== institutionId) {
      throw new AppError("Signatory not found in your institution.", 404, "NOT_FOUND");
    }
    return localDemoStore.saveInstitutionSignatory({ ...existing, is_active: false });
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findInstitutionById(institutionId)) {
    return runLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Signatory registry unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return runLocal();
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("institution_authorized_signatories")
      .update({ is_active: false })
      .eq("id", signatoryId)
      .eq("institution_id", institutionId)
      .select("*")
      .maybeSingle();

    if (error) throw error;
    if (!data) throw new AppError("Signatory not found in your institution.", 404, "NOT_FOUND");
    return data as InstitutionSignatoryView;
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return runLocal();
    }
    throw new AppError("Could not deactivate signatory.", 503, "DATABASE_UNAVAILABLE");
  }
}

// ============================================================================
// COHORTS & CONSENT-GUARDED PARTICIPANTS (ZERO HARDCODED MOCKS)
// ============================================================================

export async function createInstitutionalCohort(params: {
  institutionId: string;
  name: string;
  trade: string;
  targetCapacity: number;
  startDate: string;
  endDate?: string | null;
}): Promise<InstitutionalCohort> {
  const persistLocal = (): InstitutionalCohort => {
    const rec: DemoInstitutionalCohortRecord = {
      id: `cohort-${crypto.randomUUID().slice(0, 12)}`,
      institution_id: params.institutionId,
      name: params.name.trim(),
      trade: params.trade.trim(),
      target_capacity: params.targetCapacity,
      start_date: params.startDate,
      end_date: params.endDate || null,
      status: "active",
      created_at: new Date().toISOString(),
    };
    return localDemoStore.saveInstitutionalCohort(rec);
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findInstitutionById(params.institutionId)) {
    return persistLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Cohorts database unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return persistLocal();
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("institutional_cohorts")
      .insert({
        institution_id: params.institutionId,
        name: params.name.trim(),
        trade: params.trade.trim(),
        target_capacity: params.targetCapacity,
        start_date: params.startDate,
        end_date: params.endDate || null,
        status: "active",
      })
      .select("*")
      .single();
    if (error || !data) throw error || new AppError("Failed to create cohort.", 500);
    return data;
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return persistLocal();
    }
    throw new AppError("Could not create institutional cohort.", 503, "DATABASE_UNAVAILABLE");
  }
}

export async function getInstitutions(district?: string, status?: string): Promise<Institution[]> {
  const listLocal = () => {
    let rows = localDemoStore.listInstitutions();
    if (district) rows = rows.filter((i) => i.district.toLowerCase().includes(district.toLowerCase()));
    if (status) rows = rows.filter((i) => i.partner_status === status);
    return rows;
  };

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) return [];
    return listLocal();
  }

  try {
    const supabase = await createServerSupabaseClient();
    let query = supabase.from("institutions").select("*").order("name");
    if (district) query = query.ilike("district", `%${district}%`);
    if (status) query = query.eq("partner_status", status as Institution["partner_status"]);
    const { data, error } = await query;
    if (error) throw error;
    return data || [];
  } catch (err) {
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return listLocal();
    }
    return [];
  }
}

export async function getInstitutionById(id: string): Promise<Institution | null> {
  if (!id) return null;
  if (isDemoPersistenceAllowed()) {
    const localInst = localDemoStore.findInstitutionById(id);
    if (localInst) return localInst;
  }

  if (!isConfigured.supabase) {
    return null;
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await admin.from("institutions").select("*").eq("id", id).maybeSingle();
    if (error && error.code !== "PGRST116") throw error;
    return data || null;
  } catch (err) {
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return localDemoStore.findInstitutionById(id);
    }
    throw err;
  }
}

export async function getInstitutionCohorts(institutionId: string): Promise<CohortWithMetrics[]> {
  const listLocal = (): CohortWithMetrics[] => {
    const inst = localDemoStore.findInstitutionById(institutionId);
    return localDemoStore.listInstitutionCohorts(institutionId).map((c) => {
      const parts = localDemoStore.listCohortParticipants(c.id);
      return {
        ...c,
        enrolledCount: parts.length,
        consentedCount: parts.filter((p) => p.consent_for_institution).length,
        completedCount: parts.filter((p) => p.training_completed).length,
        credentialsIssuedCount: parts.filter((p) => p.credential_issued).length,
        institutionName: inst?.name,
      };
    });
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findInstitutionById(institutionId)) {
    return listLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) return [];
    return listLocal();
  }

  try {
    const admin = createAdminClient();
    const { data: cohorts, error } = await admin
      .from("institutional_cohorts")
      .select("id, institution_id, name, trade, target_capacity, start_date, end_date, status, created_at, institutions:institution_id(name)")
      .eq("institution_id", institutionId)
      .order("created_at", { ascending: false });

    if (error) throw error;

    const cohortList = cohorts || [];
    if (cohortList.length === 0) return [];

    // Batched participant metrics fetch (eliminates N+1 per-cohort round trips)
    const cohortIds = cohortList.map((c) => c.id);
    const { data: allParticipants, error: pErr } = await admin
      .from("cohort_participants")
      .select("cohort_id, consent_for_institution, training_completed, credential_issued")
      .in("cohort_id", cohortIds);
    if (pErr) throw pErr;

    const byCohort = new Map<
      string,
      Array<{
        consent_for_institution: boolean | null;
        training_completed: boolean | null;
        credential_issued: boolean | null;
      }>
    >();
    for (const p of allParticipants || []) {
      const bucket = byCohort.get(p.cohort_id);
      if (bucket) bucket.push(p);
      else byCohort.set(p.cohort_id, [p]);
    }

    const results: CohortWithMetrics[] = cohortList.map((c) => {
      const participants = byCohort.get(c.id) || [];
      return {
        ...c,
        enrolledCount: participants.length,
        consentedCount: participants.filter((p) => p.consent_for_institution).length,
        completedCount: participants.filter((p) => p.training_completed).length,
        credentialsIssuedCount: participants.filter((p) => p.credential_issued).length,
        institutionName: (c as any).institutions?.name,
      };
    });
    return results;
  } catch (err) {
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return listLocal();
    }
    throw new AppError("Could not load institution cohorts.", 503, "DATABASE_UNAVAILABLE");
  }
}

export async function getCohortParticipants(cohortId: string): Promise<ParticipantWithWorkerDetail[]> {
  const listLocal = (): ParticipantWithWorkerDetail[] => {
    return localDemoStore.listCohortParticipants(cohortId).map((p) => {
      const w = resolveLocalWorkerMeta(p.worker_profile_id);
      const isConsented = Boolean(p.consent_for_institution);
      return {
        ...p,
        worker: {
          id: w.id,
          fullName: isConsented ? w.fullName : "Private Participant",
          phoneMasked: isConsented ? w.phoneMasked : "Consent Required",
          trade: w.trade,
          city: isConsented ? w.city : "Protected",
          kaamscore: w.kaamscore,
          aadhaarVerified: w.aadhaarVerified,
          slug: isConsented ? w.slug : "private",
        },
      };
    });
  };

  if (isDemoPersistenceAllowed() && localDemoStore.getInstitutionalCohortById(cohortId)) {
    return listLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) return [];
    return listLocal();
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("cohort_participants")
      .select(`
        id,
        cohort_id,
        worker_profile_id,
        consent_for_institution,
        training_completed,
        credential_issued,
        lifecycle_stage,
        enrolled_at,
        worker_profiles:worker_profile_id (
          id,
          slug,
          city,
          kaamscore,
          aadhaar_verified,
          occupations:occupation_id ( name ),
          profiles:user_id ( full_name, phone )
        )
      `)
      .eq("cohort_id", cohortId);

    if (error) throw error;

    return (data || []).map((row: any) => {
      const wp = row.worker_profiles;
      const p = wp?.profiles;
      const isConsented = Boolean(row.consent_for_institution);
      return {
        id: row.id,
        cohort_id: row.cohort_id,
        worker_profile_id: row.worker_profile_id,
        consent_for_institution: isConsented,
        training_completed: Boolean(row.training_completed),
        credential_issued: Boolean(row.credential_issued),
        lifecycle_stage: row.lifecycle_stage || "enrolled",
        enrolled_at: row.enrolled_at,
        worker: {
          id: wp?.id || row.worker_profile_id,
          fullName: isConsented ? p?.full_name || "Enrolled Trainee" : "Private Participant",
          phoneMasked: isConsented && p?.phone ? maskPhone(p.phone) : "Consent Required",
          trade: wp?.occupations?.name || "Tradesperson",
          city: isConsented ? wp?.city || "Guwahati" : "Protected",
          kaamscore: wp?.kaamscore || 300,
          aadhaarVerified: Boolean(wp?.aadhaar_verified),
          slug: isConsented ? wp?.slug || "worker" : "private",
        },
      };
    });
  } catch (err) {
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return listLocal();
    }
    throw new AppError("Could not load cohort participants.", 503, "DATABASE_UNAVAILABLE");
  }
}

export async function updateCohortParticipantConsent(
  cohortId: string,
  workerProfileId: string,
  consent: boolean
): Promise<DemoCohortParticipantRecord | void> {
  const persistLocal = () => {
    const existing = localDemoStore
      .listCohortParticipants(cohortId)
      .find((p) => p.worker_profile_id === workerProfileId);
    const rec: DemoCohortParticipantRecord = existing
      ? { ...existing, consent_for_institution: consent }
      : {
          id: `cp-${crypto.randomUUID().slice(0, 12)}`,
          cohort_id: cohortId,
          worker_profile_id: workerProfileId,
          consent_for_institution: consent,
          training_completed: false,
          credential_issued: false,
          lifecycle_stage: "enrolled",
          enrolled_at: new Date().toISOString(),
        };
    return localDemoStore.saveCohortParticipant(rec);
  };

  if (isDemoPersistenceAllowed() && localDemoStore.getInstitutionalCohortById(cohortId)) {
    return persistLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Cohort participant database unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return persistLocal();
  }

  try {
    const admin = createAdminClient();
    const { data: existing, error: fErr } = await admin
      .from("cohort_participants")
      .select("id")
      .eq("cohort_id", cohortId)
      .eq("worker_profile_id", workerProfileId)
      .maybeSingle();
    if (fErr) throw fErr;

    if (existing) {
      const { error } = await admin
        .from("cohort_participants")
        .update({ consent_for_institution: consent })
        .eq("id", existing.id);
      if (error) throw error;
    } else {
      const { error } = await admin.from("cohort_participants").insert({
        cohort_id: cohortId,
        worker_profile_id: workerProfileId,
        consent_for_institution: consent,
      });
      if (error) throw error;
    }
  } catch (err) {
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return persistLocal();
    }
    throw new AppError("Could not update cohort participant consent.", 503, "DATABASE_UNAVAILABLE");
  }
}

// ============================================================================
// SKILL ASSESSMENTS, RESTRICTED EVIDENCE VAULT & DUAL-APPROVAL WORKFLOW
// ============================================================================

export async function createInstitutionalAssessment(params: {
  institutionId: string;
  cohortId?: string | null;
  workerProfileId: string;
  tradeTitle: string;
  nsqfLevel: number;
  assessmentReference: string;
  isSensitiveAttestation?: boolean;
  evidenceOrigin?: EvidenceOrigin;
  workerConsentGranted: boolean;
  score?: number | null;
  practicalPassed?: boolean;
  actorUserId: string;
  actorRole: InstitutionMemberRole;
  actorName: string;
}): Promise<InstitutionalAssessmentView> {
  const needsDual = requiresMultiPartyApproval({
    nsqfLevel: params.nsqfLevel,
    isSensitiveAttestation: params.isSensitiveAttestation,
    tradeTitle: params.tradeTitle,
  });

  // In isolated demo mode without live Supabase, default evidence origin to simulated_sandbox unless explicitly real
  const origin: EvidenceOrigin =
    params.evidenceOrigin || (isIsolatedDemoEnvironment() ? "simulated_sandbox" : "real");

  if (isStrictLiveProduction() && origin === "simulated_sandbox") {
    throw new AppError(
      "Simulated sandbox assessments are prohibited in strict live production.",
      403,
      "SIMULATED_EVIDENCE_BLOCKED_IN_LIVE"
    );
  }

  const nowIso = new Date().toISOString();

  const persistLocal = (): InstitutionalAssessmentView => {
    if (params.cohortId) {
      const c = localDemoStore.getInstitutionalCohortById(params.cohortId);
      if (!c || c.institution_id !== params.institutionId) {
        throw new AppError("Cohort does not belong to your institution.", 403, "FORBIDDEN");
      }
    }
    const rec: DemoInstitutionalAssessmentRecord = localDemoStore.saveInstitutionalAssessment({
      id: `assess-${crypto.randomUUID().slice(0, 12)}`,
      institution_id: params.institutionId,
      cohort_id: params.cohortId || null,
      worker_profile_id: params.workerProfileId,
      trade_title: params.tradeTitle.trim(),
      nsqf_level: params.nsqfLevel,
      assessment_reference: params.assessmentReference.trim().toUpperCase(),
      is_sensitive_attestation: Boolean(params.isSensitiveAttestation || needsDual),
      requires_dual_approval: needsDual,
      evidence_origin: origin,
      worker_consent_granted: params.workerConsentGranted,
      status: "submitted",
      score: params.score ?? null,
      practical_passed: Boolean(params.practicalPassed),
      primary_reviewer_id: null,
      primary_reviewer_name: null,
      primary_reviewed_at: null,
      primary_notes: null,
      secondary_approver_id: null,
      secondary_approver_name: null,
      secondary_approved_at: null,
      secondary_notes: null,
      rejection_reason: null,
      created_by: params.actorUserId,
      created_at: nowIso,
      updated_at: nowIso,
    });

    localDemoStore.saveCredentialAuditEvent({
      id: `audit-${crypto.randomUUID().slice(0, 12)}`,
      institution_id: params.institutionId,
      credential_id: null,
      assessment_id: rec.id,
      event_type: "assessment_created",
      actor_user_id: params.actorUserId,
      actor_role: params.actorRole,
      actor_name: params.actorName,
      is_simulated: origin === "simulated_sandbox",
      details: {
        assessmentReference: rec.assessment_reference,
        nsqfLevel: rec.nsqf_level,
        requiresDualApproval: rec.requires_dual_approval,
        evidenceOrigin: rec.evidence_origin,
      },
      created_at: nowIso,
    });

    const w = resolveLocalWorkerMeta(rec.worker_profile_id);
    const cohort = rec.cohort_id ? localDemoStore.getInstitutionalCohortById(rec.cohort_id) : null;
    return {
      ...rec,
      cohortName: cohort?.name ?? null,
      workerName: rec.worker_consent_granted ? w.fullName : "Private Participant",
      workerTrade: w.trade,
      workerSlug: rec.worker_consent_granted ? w.slug : undefined,
      primaryReviewerName: null,
      secondaryApproverName: null,
      evidenceItems: [],
    };
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findInstitutionById(params.institutionId)) {
    return persistLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Assessment database unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return persistLocal();
  }

  try {
    const admin = createAdminClient();
    if (params.cohortId) {
      const { data: cohort, error: cErr } = await admin
        .from("institutional_cohorts")
        .select("id")
        .eq("id", params.cohortId)
        .eq("institution_id", params.institutionId)
        .maybeSingle();
      if (cErr) throw cErr;
      if (!cohort) throw new AppError("Cohort does not belong to your institution.", 403, "FORBIDDEN");
    }

    const { data: created, error } = await admin
      .from("institutional_assessments")
      .insert({
        institution_id: params.institutionId,
        cohort_id: params.cohortId || null,
        worker_profile_id: params.workerProfileId,
        trade_title: params.tradeTitle.trim(),
        nsqf_level: params.nsqfLevel,
        assessment_reference: params.assessmentReference.trim().toUpperCase(),
        is_sensitive_attestation: Boolean(params.isSensitiveAttestation || needsDual),
        requires_dual_approval: needsDual,
        evidence_origin: origin,
        worker_consent_granted: params.workerConsentGranted,
        status: "submitted",
        score: params.score ?? null,
        practical_passed: Boolean(params.practicalPassed),
        created_by: params.actorUserId,
      })
      .select("*")
      .single();

    if (error || !created) throw error || new AppError("Failed to create skill assessment.", 500);

    await appendCredentialAuditEvent({
      institutionId: params.institutionId,
      assessmentId: created.id,
      eventType: "assessment_created",
      actorUserId: params.actorUserId,
      actorRole: params.actorRole,
      actorName: params.actorName,
      isSimulated: origin === "simulated_sandbox",
      details: {
        assessmentReference: created.assessment_reference,
        nsqfLevel: created.nsqf_level,
        requiresDualApproval: created.requires_dual_approval,
        evidenceOrigin: created.evidence_origin,
      },
    });

    return {
      ...created,
      workerName: "Enrolled Craftsperson",
      workerTrade: created.trade_title,
      primaryReviewerName: null,
      secondaryApproverName: null,
      evidenceItems: [],
    };
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return persistLocal();
    }
    throw new AppError("Could not create institutional assessment.", 503, "DATABASE_UNAVAILABLE");
  }
}

export async function listInstitutionAssessments(
  institutionId: string
): Promise<InstitutionalAssessmentView[]> {
  const listLocal = (): InstitutionalAssessmentView[] => {
    return localDemoStore.listInstitutionAssessments(institutionId).map((a) => {
      const w = resolveLocalWorkerMeta(a.worker_profile_id);
      const cohort = a.cohort_id ? localDemoStore.getInstitutionalCohortById(a.cohort_id) : null;
      const evidenceItems: AssessmentEvidenceItemView[] = localDemoStore
        .listAssessmentEvidence(a.id)
        .map((e) => ({
          ...e,
          submittedByName: e.submitted_by_name,
        }));
      return {
        ...a,
        cohortName: cohort?.name ?? null,
        workerName: a.worker_consent_granted ? w.fullName : "Private Participant",
        workerTrade: w.trade,
        workerSlug: a.worker_consent_granted ? w.slug : undefined,
        primaryReviewerName: a.primary_reviewer_name,
        secondaryApproverName: a.secondary_approver_name,
        evidenceItems,
      };
    });
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findInstitutionById(institutionId)) {
    return listLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) return [];
    return listLocal();
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("institutional_assessments")
      .select(`
        *,
        cohort:cohort_id(name),
        worker:worker_profile_id(slug, headline, profiles:user_id(full_name)),
        evidence:assessment_evidence_items(*)
      `)
      .eq("institution_id", institutionId)
      .order("created_at", { ascending: false });

    if (error) throw error;
    return (data || []).map((row: any) => ({
      ...row,
      cohortName: row.cohort?.name ?? null,
      workerName: row.worker_consent_granted
        ? row.worker?.profiles?.full_name || "Enrolled Craftsperson"
        : "Private Participant",
      workerTrade: row.worker?.headline || row.trade_title,
      workerSlug: row.worker_consent_granted ? row.worker?.slug : undefined,
      primaryReviewerName: null,
      secondaryApproverName: null,
      evidenceItems: (row.evidence || []) as AssessmentEvidenceItemView[],
    }));
  } catch (err) {
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return listLocal();
    }
    throw new AppError("Could not load institutional assessments.", 503, "DATABASE_UNAVAILABLE");
  }
}

export async function submitAssessmentEvidence(params: {
  institutionId: string;
  assessmentId: string;
  evidenceType: EvidenceType;
  title: string;
  artifactSummary: string;
  artifactUrl?: string | null;
  evidenceOrigin?: EvidenceOrigin;
  workerDisclosureAllowed?: boolean;
  actorUserId: string;
  actorRole: InstitutionMemberRole;
  actorName: string;
}): Promise<AssessmentEvidenceItemView> {
  const artifactSha256 = crypto
    .createHash("sha256")
    .update(`${params.assessmentId}:${params.evidenceType}:${params.title}:${params.artifactSummary}`)
    .digest("hex");

  const runLocal = (): AssessmentEvidenceItemView => {
    const assessment = localDemoStore.getInstitutionalAssessmentById(params.assessmentId);
    if (!assessment || assessment.institution_id !== params.institutionId) {
      throw new AppError("Assessment not found in your institution.", 404, "NOT_FOUND");
    }
    if (assessment.status === "credential_issued" || assessment.status === "rejected") {
      throw new AppError(
        `Cannot attach new evidence to a ${assessment.status} assessment.`,
        409,
        "ASSESSMENT_LOCKED"
      );
    }

    const origin: EvidenceOrigin = params.evidenceOrigin || assessment.evidence_origin;
    if (isStrictLiveProduction() && origin === "simulated_sandbox") {
      throw new AppError("Simulated sandbox evidence is blocked in live production.", 403, "SIMULATED_EVIDENCE_BLOCKED_IN_LIVE");
    }

    // If simulated evidence is attached to an assessment, downgrade the assessment's evidence_origin to simulated_sandbox
    if (origin === "simulated_sandbox" && assessment.evidence_origin !== "simulated_sandbox") {
      localDemoStore.saveInstitutionalAssessment({
        ...assessment,
        evidence_origin: "simulated_sandbox",
        updated_at: new Date().toISOString(),
      });
    }

    const nowIso = new Date().toISOString();
    const rec: DemoAssessmentEvidenceRecord = localDemoStore.saveAssessmentEvidence({
      id: `ev-${crypto.randomUUID().slice(0, 12)}`,
      assessment_id: assessment.id,
      institution_id: assessment.institution_id,
      worker_profile_id: assessment.worker_profile_id,
      evidence_type: params.evidenceType,
      title: params.title.trim(),
      artifact_summary: params.artifactSummary.trim(),
      artifact_url: params.artifactUrl || null,
      artifact_sha256: artifactSha256,
      evidence_origin: origin,
      submitted_by: params.actorUserId,
      submitted_by_name: params.actorName,
      worker_disclosure_allowed: Boolean(params.workerDisclosureAllowed),
      created_at: nowIso,
    });

    localDemoStore.saveCredentialAuditEvent({
      id: `audit-${crypto.randomUUID().slice(0, 12)}`,
      institution_id: assessment.institution_id,
      credential_id: null,
      assessment_id: assessment.id,
      event_type: "evidence_submitted",
      actor_user_id: params.actorUserId,
      actor_role: params.actorRole,
      actor_name: params.actorName,
      is_simulated: origin === "simulated_sandbox",
      details: { evidenceId: rec.id, evidenceType: rec.evidence_type, sha256: artifactSha256, origin },
      created_at: nowIso,
    });

    return { ...rec, submittedByName: rec.submitted_by_name };
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findInstitutionById(params.institutionId)) {
    return runLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Evidence vault unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return runLocal();
  }

  try {
    const admin = createAdminClient();
    const { data: assessment, error: fErr } = await admin
      .from("institutional_assessments")
      .select("id, institution_id, worker_profile_id, evidence_origin, status")
      .eq("id", params.assessmentId)
      .eq("institution_id", params.institutionId)
      .maybeSingle();

    if (fErr) throw fErr;
    if (!assessment) throw new AppError("Assessment not found in your institution.", 404, "NOT_FOUND");
    if (assessment.status === "credential_issued" || assessment.status === "rejected") {
      throw new AppError(`Cannot attach evidence to a ${assessment.status} assessment.`, 409, "ASSESSMENT_LOCKED");
    }

    const origin: EvidenceOrigin = params.evidenceOrigin || (assessment.evidence_origin as EvidenceOrigin);
    if (isStrictLiveProduction() && origin === "simulated_sandbox") {
      throw new AppError("Simulated sandbox evidence is blocked in live production.", 403, "SIMULATED_EVIDENCE_BLOCKED_IN_LIVE");
    }

    const { data: created, error } = await admin
      .from("assessment_evidence_items")
      .insert({
        assessment_id: assessment.id,
        institution_id: assessment.institution_id,
        worker_profile_id: assessment.worker_profile_id,
        evidence_type: params.evidenceType,
        title: params.title.trim(),
        artifact_summary: params.artifactSummary.trim(),
        artifact_url: params.artifactUrl || null,
        artifact_sha256: artifactSha256,
        evidence_origin: origin,
        submitted_by: params.actorUserId,
        worker_disclosure_allowed: Boolean(params.workerDisclosureAllowed),
      })
      .select("*")
      .single();

    if (error || !created) throw error || new AppError("Failed to save evidence artifact.", 500);

    if (origin === "simulated_sandbox" && assessment.evidence_origin !== "simulated_sandbox") {
      const { error: uErr } = await admin
        .from("institutional_assessments")
        .update({ evidence_origin: "simulated_sandbox", updated_at: new Date().toISOString() })
        .eq("id", assessment.id);
      if (uErr) throw uErr;
    }

    await appendCredentialAuditEvent({
      institutionId: assessment.institution_id,
      assessmentId: assessment.id,
      eventType: "evidence_submitted",
      actorUserId: params.actorUserId,
      actorRole: params.actorRole,
      actorName: params.actorName,
      isSimulated: origin === "simulated_sandbox",
      details: { evidenceId: created.id, evidenceType: created.evidence_type, sha256: artifactSha256, origin },
    });

    return { ...(created as AssessmentEvidenceItemView), submittedByName: params.actorName };
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return runLocal();
    }
    throw new AppError("Could not submit assessment evidence.", 503, "DATABASE_UNAVAILABLE");
  }
}

export async function listAssessmentEvidenceScoped(params: {
  assessmentId: string;
  institutionId?: string | null;
  workerProfileId?: string | null;
  isAdmin?: boolean;
}): Promise<AssessmentEvidenceItemView[]> {
  const runLocal = (): AssessmentEvidenceItemView[] => {
    const assessment = localDemoStore.getInstitutionalAssessmentById(params.assessmentId);
    if (!assessment) throw new AppError("Assessment not found or inaccessible.", 404, "NOT_FOUND");
    const allowed =
      params.isAdmin ||
      (params.institutionId && assessment.institution_id === params.institutionId) ||
      (params.workerProfileId && assessment.worker_profile_id === params.workerProfileId);
    if (!allowed) {
      throw new AppError("Forbidden: Restricted evidence can only be viewed by the owning institution or worker subject.", 403, "EVIDENCE_ACCESS_RESTRICTED");
    }
    return localDemoStore.listAssessmentEvidence(assessment.id).map((e) => ({
      ...e,
      submittedByName: e.submitted_by_name,
    }));
  };

  if (isDemoPersistenceAllowed() && localDemoStore.getInstitutionalAssessmentById(params.assessmentId)) {
    return runLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Evidence vault unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return runLocal();
  }

  try {
    const admin = createAdminClient();
    const { data: assessment, error: fErr } = await admin
      .from("institutional_assessments")
      .select("id, institution_id, worker_profile_id")
      .eq("id", params.assessmentId)
      .maybeSingle();
    if (fErr) throw fErr;
    if (!assessment) throw new AppError("Assessment not found or inaccessible.", 404, "NOT_FOUND");

    const allowed =
      params.isAdmin ||
      (params.institutionId && assessment.institution_id === params.institutionId) ||
      (params.workerProfileId && assessment.worker_profile_id === params.workerProfileId);
    if (!allowed) {
      throw new AppError("Forbidden: Restricted evidence can only be viewed by the owning institution or worker subject.", 403, "EVIDENCE_ACCESS_RESTRICTED");
    }

    const { data: items, error } = await admin
      .from("assessment_evidence_items")
      .select("*")
      .eq("assessment_id", assessment.id)
      .order("created_at", { ascending: false });
    if (error) throw error;
    return (items || []) as AssessmentEvidenceItemView[];
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return runLocal();
    }
    throw new AppError("Could not load restricted evidence items.", 503, "DATABASE_UNAVAILABLE");
  }
}

export async function reviewInstitutionalAssessment(params: {
  institutionId: string;
  assessmentId: string;
  action: "submit" | "primary_approve" | "secondary_approve" | "reject";
  actorUserId: string;
  actorRole: InstitutionMemberRole;
  actorName: string;
  notes?: string | null;
  reason?: string | null;
  score?: number | null;
  practicalPassed?: boolean;
}): Promise<InstitutionalAssessmentView> {
  const runLocal = (): InstitutionalAssessmentView => {
    const existing = localDemoStore.getInstitutionalAssessmentById(params.assessmentId);
    if (!existing || existing.institution_id !== params.institutionId) {
      throw new AppError("Assessment not found in your institution.", 404, "NOT_FOUND");
    }

    const evidenceItems = localDemoStore.listAssessmentEvidence(existing.id);
    const decision = evaluateAssessmentDecision({
      assessment: {
        status: existing.status,
        requires_dual_approval: existing.requires_dual_approval,
        worker_consent_granted: existing.worker_consent_granted,
        primary_reviewer_id: existing.primary_reviewer_id,
        secondary_approver_id: existing.secondary_approver_id,
        evidenceCount: evidenceItems.length,
      },
      actorUserId: params.actorUserId,
      actorRole: params.actorRole,
      action: params.action,
      reason: params.reason ?? undefined,
    });

    const nowIso = new Date().toISOString();

    if (!decision.allowed) {
      if (decision.eventType === "approval_conflict_blocked") {
        localDemoStore.saveCredentialAuditEvent({
          id: `audit-${crypto.randomUUID().slice(0, 12)}`,
          institution_id: existing.institution_id,
          credential_id: null,
          assessment_id: existing.id,
          event_type: "approval_conflict_blocked",
          actor_user_id: params.actorUserId,
          actor_role: params.actorRole,
          actor_name: params.actorName,
          is_simulated: existing.evidence_origin === "simulated_sandbox",
          details: { action: params.action, code: decision.code, reason: decision.reason },
          created_at: nowIso,
        });
      }
      throw new AppError(decision.reason || "Assessment review blocked.", decision.statusCode, decision.code || "CONFLICT");
    }

    const updated: DemoInstitutionalAssessmentRecord = {
      ...existing,
      status: decision.nextStatus!,
      score: params.score !== undefined ? params.score : existing.score,
      practical_passed:
        params.practicalPassed !== undefined ? params.practicalPassed : existing.practical_passed,
      updated_at: nowIso,
    };

    if (params.action === "primary_approve") {
      updated.primary_reviewer_id = params.actorUserId;
      updated.primary_reviewer_name = params.actorName;
      updated.primary_reviewed_at = nowIso;
      updated.primary_notes = params.notes?.trim() || null;
    } else if (params.action === "secondary_approve") {
      updated.secondary_approver_id = params.actorUserId;
      updated.secondary_approver_name = params.actorName;
      updated.secondary_approved_at = nowIso;
      updated.secondary_notes = params.notes?.trim() || null;
    } else if (params.action === "reject") {
      updated.rejection_reason = params.reason?.trim() || "Rejected during verifier review";
    }

    localDemoStore.saveInstitutionalAssessment(updated);

    if (decision.eventType) {
      localDemoStore.saveCredentialAuditEvent({
        id: `audit-${crypto.randomUUID().slice(0, 12)}`,
        institution_id: existing.institution_id,
        credential_id: null,
        assessment_id: existing.id,
        event_type: decision.eventType,
        actor_user_id: params.actorUserId,
        actor_role: params.actorRole,
        actor_name: params.actorName,
        is_simulated: existing.evidence_origin === "simulated_sandbox",
        details: {
          nextStatus: updated.status,
          notes: params.notes || params.reason || null,
          score: updated.score,
        },
        created_at: nowIso,
      });
    }

    const w = resolveLocalWorkerMeta(updated.worker_profile_id);
    const cohort = updated.cohort_id ? localDemoStore.getInstitutionalCohortById(updated.cohort_id) : null;
    return {
      ...updated,
      cohortName: cohort?.name ?? null,
      workerName: updated.worker_consent_granted ? w.fullName : "Private Participant",
      workerTrade: w.trade,
      workerSlug: updated.worker_consent_granted ? w.slug : undefined,
      primaryReviewerName: updated.primary_reviewer_name,
      secondaryApproverName: updated.secondary_approver_name,
      evidenceItems: evidenceItems.map((e) => ({ ...e, submittedByName: e.submitted_by_name })),
    };
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findInstitutionById(params.institutionId)) {
    return runLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Assessment database unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return runLocal();
  }

  try {
    const admin = createAdminClient();
    const { data: existing, error: fErr } = await admin
      .from("institutional_assessments")
      .select("*")
      .eq("id", params.assessmentId)
      .eq("institution_id", params.institutionId)
      .maybeSingle();

    if (fErr) throw fErr;
    if (!existing) throw new AppError("Assessment not found in your institution.", 404, "NOT_FOUND");

    const { count: evCount, error: evErr } = await admin
      .from("assessment_evidence_items")
      .select("*", { count: "exact", head: true })
      .eq("assessment_id", existing.id);
    if (evErr) throw evErr;

    const decision = evaluateAssessmentDecision({
      assessment: {
        status: existing.status,
        requires_dual_approval: existing.requires_dual_approval,
        worker_consent_granted: existing.worker_consent_granted,
        primary_reviewer_id: existing.primary_reviewer_id,
        secondary_approver_id: existing.secondary_approver_id,
        evidenceCount: evCount || 0,
      },
      actorUserId: params.actorUserId,
      actorRole: params.actorRole,
      action: params.action,
      reason: params.reason ?? undefined,
    });

    if (!decision.allowed) {
      if (decision.eventType === "approval_conflict_blocked") {
        await appendCredentialAuditEvent({
          institutionId: existing.institution_id,
          assessmentId: existing.id,
          eventType: "approval_conflict_blocked",
          actorUserId: params.actorUserId,
          actorRole: params.actorRole,
          actorName: params.actorName,
          isSimulated: existing.evidence_origin === "simulated_sandbox",
          details: { action: params.action, code: decision.code, reason: decision.reason },
        });
      }
      throw new AppError(decision.reason || "Assessment review blocked.", decision.statusCode, decision.code || "CONFLICT");
    }

    const nowIso = new Date().toISOString();
    const patch: Record<string, unknown> = {
      status: decision.nextStatus,
      updated_at: nowIso,
    };
    if (params.score !== undefined) patch.score = params.score;
    if (params.practicalPassed !== undefined) patch.practical_passed = params.practicalPassed;

    if (params.action === "primary_approve") {
      patch.primary_reviewer_id = params.actorUserId;
      patch.primary_reviewed_at = nowIso;
      patch.primary_notes = params.notes?.trim() || null;
    } else if (params.action === "secondary_approve") {
      patch.secondary_approver_id = params.actorUserId;
      patch.secondary_approved_at = nowIso;
      patch.secondary_notes = params.notes?.trim() || null;
    } else if (params.action === "reject") {
      patch.rejection_reason = params.reason?.trim() || "Rejected during review";
    }

    const { data: updated, error: uErr } = await admin
      .from("institutional_assessments")
      .update(patch)
      .eq("id", existing.id)
      .eq("institution_id", params.institutionId)
      .select("*")
      .single();

    if (uErr || !updated) throw uErr || new AppError("Failed to persist assessment decision.", 500);

    if (decision.eventType) {
      await appendCredentialAuditEvent({
        institutionId: existing.institution_id,
        assessmentId: existing.id,
        eventType: decision.eventType,
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
        actorName: params.actorName,
        isSimulated: existing.evidence_origin === "simulated_sandbox",
        details: { nextStatus: updated.status, notes: params.notes || params.reason || null },
      });
    }

    return {
      ...updated,
      workerName: "Enrolled Craftsperson",
      workerTrade: updated.trade_title,
      primaryReviewerName: params.action === "primary_approve" ? params.actorName : null,
      secondaryApproverName: params.action === "secondary_approve" ? params.actorName : null,
      evidenceItems: [],
    };
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return runLocal();
    }
    throw new AppError("Could not process assessment review.", 503, "DATABASE_UNAVAILABLE");
  }
}

export async function updateAssessmentWorkerConsent(params: {
  assessmentId: string;
  workerUserId: string;
  workerProfileId: string;
  workerName: string;
  consentGranted: boolean;
}): Promise<InstitutionalAssessmentView> {
  const runLocal = (): InstitutionalAssessmentView => {
    const existing = localDemoStore.getInstitutionalAssessmentById(params.assessmentId);
    if (!existing) throw new AppError("Assessment not found.", 404, "NOT_FOUND");
    if (existing.worker_profile_id !== params.workerProfileId) {
      throw new AppError("Forbidden: You can only manage consent on your own assessment.", 403, "FORBIDDEN");
    }
    const nowIso = new Date().toISOString();
    const updated = localDemoStore.saveInstitutionalAssessment({
      ...existing,
      worker_consent_granted: params.consentGranted,
      updated_at: nowIso,
    });
    localDemoStore.saveCredentialAuditEvent({
      id: `audit-${crypto.randomUUID().slice(0, 12)}`,
      institution_id: existing.institution_id,
      credential_id: null,
      assessment_id: existing.id,
      event_type: "disclosure_toggled",
      actor_user_id: params.workerUserId,
      actor_role: "worker",
      actor_name: params.workerName,
      is_simulated: existing.evidence_origin === "simulated_sandbox",
      details: { workerConsentGranted: params.consentGranted },
      created_at: nowIso,
    });
    const w = resolveLocalWorkerMeta(updated.worker_profile_id);
    return {
      ...updated,
      workerName: updated.worker_consent_granted ? w.fullName : "Private Participant",
      workerTrade: w.trade,
      evidenceItems: localDemoStore.listAssessmentEvidence(updated.id),
    };
  };

  if (isDemoPersistenceAllowed() && localDemoStore.getInstitutionalAssessmentById(params.assessmentId)) {
    return runLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Assessment database unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return runLocal();
  }

  try {
    const admin = createAdminClient();
    const { data: existing, error: fErr } = await admin
      .from("institutional_assessments")
      .select("*")
      .eq("id", params.assessmentId)
      .maybeSingle();
    if (fErr) throw fErr;
    if (!existing) throw new AppError("Assessment not found.", 404, "NOT_FOUND");
    if (existing.worker_profile_id !== params.workerProfileId) {
      throw new AppError("Forbidden: You can only manage consent on your own assessment.", 403, "FORBIDDEN");
    }
    const { data: updated, error } = await admin
      .from("institutional_assessments")
      .update({ worker_consent_granted: params.consentGranted, updated_at: new Date().toISOString() })
      .eq("id", existing.id)
      .select("*")
      .single();
    if (error || !updated) throw error || new AppError("Failed to update worker consent.", 500);

    await appendCredentialAuditEvent({
      institutionId: existing.institution_id,
      assessmentId: existing.id,
      eventType: "disclosure_toggled",
      actorUserId: params.workerUserId,
      actorRole: "worker",
      actorName: params.workerName,
      isSimulated: existing.evidence_origin === "simulated_sandbox",
      details: { workerConsentGranted: params.consentGranted },
    });

    return {
      ...updated,
      workerName: params.workerName,
      workerTrade: updated.trade_title,
      evidenceItems: [],
    };
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return runLocal();
    }
    throw new AppError("Could not update assessment consent.", 503, "DATABASE_UNAVAILABLE");
  }
}

// ============================================================================
// REAL INSTITUTION-SCOPED ANALYTICS & DASHBOARD AGGREGATOR
// ============================================================================

export async function listInstitutionCredentials(
  institutionId: string
): Promise<InstitutionalCredentialView[]> {
  const listLocal = (): InstitutionalCredentialView[] => {
    const inst = localDemoStore.findInstitutionById(institutionId);
    return localDemoStore.listInstitutionCredentials(institutionId).map((c) => {
      const w = resolveLocalWorkerMeta(c.worker_profile_id);
      return {
        ...c,
        institutionName: inst?.name,
        workerName: c.learner_consent_obtained ? w.fullName : "Private Participant",
        workerSlug: c.learner_consent_obtained && c.worker_disclosure_enabled ? w.slug : undefined,
      };
    });
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findInstitutionById(institutionId)) {
    return listLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) return [];
    return listLocal();
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("institutional_credentials")
      .select(`
        *,
        institutions:institution_id(name),
        worker_profiles:worker_profile_id(slug, profiles:user_id(full_name))
      `)
      .eq("institution_id", institutionId)
      .order("created_at", { ascending: false });
    if (error) throw error;

    return (data || []).map((row: any) => ({
      ...row,
      institutionName: row.institutions?.name,
      workerName: row.learner_consent_obtained
        ? row.worker_profiles?.profiles?.full_name || "Certified Craftsperson"
        : "Private Participant",
      workerSlug: row.worker_profiles?.slug,
      worker_disclosure_enabled: row.worker_disclosure_enabled ?? true,
      is_simulated: Boolean(row.is_simulated),
      evidence_origin: (row.evidence_origin as EvidenceOrigin) || "real",
      key_version: row.key_version || "v1",
      signing_algorithm: row.signing_algorithm || "HMAC-SHA256",
      issued_by_user_id: row.issued_by_user_id ?? null,
      approved_by_user_id: row.approved_by_user_id ?? null,
      assessment_id: row.assessment_id ?? null,
      expires_at: row.expires_at ?? null,
      canonical_payload_hash: row.canonical_payload_hash ?? null,
    }));
  } catch (err) {
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return listLocal();
    }
    throw new AppError("Could not load institutional credentials.", 503, "DATABASE_UNAVAILABLE");
  }
}

export async function getInstitutionalAggregateMetrics(
  scopedInstitutionId?: string
): Promise<InstitutionalAggregateMetrics> {
  if (scopedInstitutionId) {
    const [inst, cohorts, credentials] = await Promise.all([
      getInstitutionById(scopedInstitutionId),
      getInstitutionCohorts(scopedInstitutionId),
      listInstitutionCredentials(scopedInstitutionId),
    ]);
    const trades = Array.from(new Set(cohorts.map((c) => c.trade).filter(Boolean)));
    return {
      totalInstitutions: inst ? 1 : 0,
      operationalPartners: inst?.partner_status === "operational" ? 1 : 0,
      activeCohorts: cohorts.filter((c) => c.status === "active").length,
      totalEnrolledWorkers: cohorts.reduce((s, c) => s + c.enrolledCount, 0),
      totalConsentedWorkers: cohorts.reduce((s, c) => s + c.consentedCount, 0),
      credentialsIssued: credentials.length,
      districtsCovered: inst?.district ? [inst.district] : [],
      tradesCovered: trades,
    };
  }

  const institutions = await getInstitutions();
  const districts = Array.from(new Set(institutions.map((i) => i.district).filter(Boolean)));
  return {
    totalInstitutions: institutions.length,
    operationalPartners: institutions.filter((i) => i.partner_status === "operational").length,
    activeCohorts: 0,
    totalEnrolledWorkers: 0,
    totalConsentedWorkers: 0,
    credentialsIssued: 0,
    districtsCovered: districts,
    tradesCovered: [],
  };
}

export async function getInstitutionDashboardData(
  userId: string
): Promise<InstitutionDashboardData | null> {
  const access = await resolveInstitutionAccess(userId);
  if (!access) return null;

  const { institution, memberRole } = access;
  const [cohorts, members, signatories, assessments, credentials, auditHistory] = await Promise.all([
    getInstitutionCohorts(institution.id),
    listInstitutionMembers(institution.id),
    listInstitutionSignatories(institution.id),
    listInstitutionAssessments(institution.id),
    listInstitutionCredentials(institution.id),
    listInstitutionAuditHistory(institution.id),
  ]);

  const evidenceItems = assessments.flatMap((a) => a.evidenceItems || []);
  const analytics: InstitutionScopedAnalytics = computeInstitutionScopedAnalytics({
    institutionId: institution.id,
    cohorts,
    assessments,
    evidenceItems,
    credentials,
    members,
    signatories,
  });

  const aggregateMetrics: InstitutionalAggregateMetrics = {
    totalInstitutions: 1,
    operationalPartners: institution.partner_status === "operational" ? 1 : 0,
    activeCohorts: analytics.activeCohortsCount,
    totalEnrolledWorkers: analytics.totalEnrolledTrainees,
    totalConsentedWorkers: analytics.consentedTraineesCount,
    credentialsIssued: analytics.credentials.total,
    districtsCovered: institution.district ? [institution.district] : [],
    tradesCovered: Array.from(new Set(cohorts.map((c) => c.trade).filter(Boolean))),
  };

  return {
    institution,
    memberRole,
    canIssueLiveCredentials: institution.verification_status === "verified",
    cohorts,
    members,
    signatories,
    assessments,
    credentials,
    auditHistory,
    analytics,
    aggregateMetrics,
  };
}

/**
 * Submits an abuse report against a profile, review, or contractor.
 */
export async function submitAbuseReport(
  reporterId: string,
  data: {
    targetType: "worker_profile" | "review" | "booking" | "contractor";
    targetId: string;
    reason: string;
    details?: string;
  }
): Promise<AbuseReport> {
  if (!isConfigured.supabase) {
    return {
      id: `rep-${Date.now()}`,
      reporter_id: reporterId,
      target_type: data.targetType,
      target_id: data.targetId,
      reason: data.reason,
      details: data.details || null,
      status: "pending",
      created_at: new Date().toISOString(),
    };
  }

  const supabase = await createServerSupabaseClient();
  const { data: created, error } = await supabase
    .from("abuse_reports")
    .insert({
      reporter_id: reporterId,
      target_type: data.targetType,
      target_id: data.targetId,
      reason: data.reason,
      details: data.details || null,
      status: "pending",
    })
    .select("*")
    .single();

  if (error) throw error;
  return created;
}

/**
 * Submits a profile correction request from a worker.
 */
export async function submitProfileCorrection(
  workerProfileId: string,
  requestedBy: string,
  data: {
    fieldName: string;
    correctionReason: string;
  }
): Promise<ProfileCorrection> {
  if (!isConfigured.supabase) {
    return {
      id: `cor-${Date.now()}`,
      worker_profile_id: workerProfileId,
      requested_by: requestedBy,
      field_name: data.fieldName,
      correction_reason: data.correctionReason,
      status: "pending",
      created_at: new Date().toISOString(),
    };
  }

  const supabase = await createServerSupabaseClient();
  const { data: created, error } = await supabase
    .from("profile_corrections")
    .insert({
      worker_profile_id: workerProfileId,
      requested_by: requestedBy,
      field_name: data.fieldName,
      correction_reason: data.correctionReason,
      status: "pending",
    })
    .select("*")
    .single();

  if (error) throw error;
  return created;
}
