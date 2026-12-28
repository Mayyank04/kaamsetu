/**
 * KAAMSETU Two-Sided Workforce Invitation & Worker Consent Service
 *
 * Enforces Worker Self-Sovereignty & Subscription Entitlements:
 * 1. Contractors CANNOT unilaterally add workers to their roster.
 * 2. Invitations expire cleanly (`expires_at`) and can be revoked by the organization.
 * 3. Quota checks enforce effective entitlements (expired/past_due subscriptions revert to Starter).
 * 4. Workers retain full right to decline, control roster visibility, or leave at any time.
 */

import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isConfigured, isIsolatedDemoEnvironment } from "@/lib/env";
import {
  isDemoPersistenceAllowed,
  isNetworkOrConnectivityError,
  localDemoStore,
} from "@/lib/demo/local-demo-store";
import {
  WorkforceInvitation,
  ContractorWorkforce,
} from "@/types/database.types";
import { resolveEffectiveEntitlements } from "@/server/domain/contractor-rules";
import { AppError } from "@/lib/errors/app-error";
import { FEATURED_PROFESSIONALS } from "@/lib/data/professionals";
import { logger } from "@/lib/security/privacy-logger";
import * as crypto from "crypto";

export interface InvitationWithDetails extends WorkforceInvitation {
  organizationName: string;
  organizationCity: string;
  workerName: string;
  workerTrade: string;
}

function isStrictLiveProduction(): boolean {
  return process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();
}

function resolveDemoWorkerMeta(workerProfileId: string): {
  userId: string | null;
  name: string;
  trade: string;
} {
  const localWp = localDemoStore.findWorkerProfileBySlugOrId(workerProfileId);
  if (localWp) {
    return {
      userId: localWp.user_id,
      name: localWp.full_name,
      trade: localWp.occupation || localWp.headline,
    };
  }
  const featured = FEATURED_PROFESSIONALS.find(
    (p) => p.id === workerProfileId || p.registryId === workerProfileId
  );
  if (featured) {
    return {
      userId: null,
      name: featured.fullName,
      trade: featured.primaryTrade,
    };
  }
  return {
    userId: null,
    name: "Skilled Professional",
    trade: "Trade Specialist",
  };
}

/**
 * Creates a new workforce invitation sent to a worker with expiration & entitlement quota checks.
 */
export async function createWorkforceInvitation(params: {
  organizationId: string;
  workerProfileId: string;
  invitedBy: string;
  proposedRole?: string;
  proposedDailyWage?: number | null;
  message?: string | null;
  expiresInDays?: number;
}): Promise<WorkforceInvitation> {
  const role = params.proposedRole?.trim() || "Crew Specialist";
  const expiresDays = Math.min(30, Math.max(1, params.expiresInDays || 7));
  const expiresAt = new Date(Date.now() + expiresDays * 24 * 3600 * 1000).toISOString();

  const runLocal = (): WorkforceInvitation => {
    const org = localDemoStore.findContractorOrgById(params.organizationId);
    if (!org) throw new AppError("Contractor organization not found.", 404, "NOT_FOUND");

    const entitlements = resolveEffectiveEntitlements(org);
    const activeRoster = localDemoStore
      .listOrganizationWorkforce(org.id)
      .filter((m) => m.status === "active");
    const pendingInvs = localDemoStore
      .listOrganizationInvitations(org.id)
      .filter((i) => i.status === "pending");

    if (activeRoster.some((m) => m.worker_profile_id === params.workerProfileId)) {
      throw new AppError(
        "Worker is already an active member of this organization's workforce roster.",
        409,
        "ALREADY_ON_ROSTER"
      );
    }

    if (pendingInvs.some((i) => i.worker_profile_id === params.workerProfileId)) {
      throw new AppError(
        "A pending invitation has already been sent to this worker.",
        409,
        "PENDING_INVITATION_EXISTS"
      );
    }

    if (activeRoster.length + pendingInvs.length >= entitlements.maxRosterWorkers) {
      throw new AppError(
        `Roster quota reached (${entitlements.maxRosterWorkers} active + pending slots on ${entitlements.effectiveTier.toUpperCase()} entitlement). Revoke unused invitations or upgrade via verified billing.`,
        402,
        "ROSTER_QUOTA_EXCEEDED"
      );
    }

    const nowIso = new Date().toISOString();
    const invitation: WorkforceInvitation = {
      id: `inv-${crypto.randomUUID().slice(0, 12)}`,
      organization_id: org.id,
      worker_profile_id: params.workerProfileId,
      invited_by: params.invitedBy,
      proposed_role: role,
      proposed_daily_wage: params.proposedDailyWage ?? null,
      message: params.message?.trim() || null,
      status: "pending",
      token: `tok_${crypto.randomBytes(16).toString("hex")}`,
      expires_at: expiresAt,
      responded_at: null,
      revoked_at: null,
      revoked_by: null,
      created_at: nowIso,
    };

    const saved = localDemoStore.saveWorkforceInvitation(invitation);
    const workerMeta = resolveDemoWorkerMeta(params.workerProfileId);
    if (workerMeta.userId) {
      localDemoStore.createNotification({
        user_id: workerMeta.userId,
        type: "system_notice",
        title: `Crew invitation from ${org.company_name}`,
        body: `Role: ${role}${params.proposedDailyWage ? ` · ₹${params.proposedDailyWage}/day` : ""}. Your explicit acceptance is required before joining.`,
        action_url: "/dashboard",
      });
    }
    return saved;
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findContractorOrgById(params.organizationId)) {
    return runLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Invitations database unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return runLocal();
  }

  try {
    const supabase = await createServerSupabaseClient();

    const { data: org, error: orgErr } = await supabase
      .from("contractor_organizations")
      .select("id, company_name, subscription_tier, subscription_status, subscription_expires_at, max_roster_workers")
      .eq("id", params.organizationId)
      .single();

    if (orgErr || !org) throw new AppError("Contractor organization not found.", 404, "NOT_FOUND");

    const entitlements = resolveEffectiveEntitlements(org);
    const { count: activeCount } = await supabase
      .from("contractor_workforce")
      .select("*", { count: "exact", head: true })
      .eq("organization_id", params.organizationId)
      .eq("status", "active");

    const { count: pendingCount } = await supabase
      .from("workforce_invitations")
      .select("*", { count: "exact", head: true })
      .eq("organization_id", params.organizationId)
      .eq("status", "pending")
      .gt("expires_at", new Date().toISOString());

    if ((activeCount || 0) + (pendingCount || 0) >= entitlements.maxRosterWorkers) {
      throw new AppError(
        `Roster quota reached (${entitlements.maxRosterWorkers} workers on ${entitlements.effectiveTier.toUpperCase()} entitlement). Upgrade via verified billing to invite more crew members.`,
        402,
        "ROSTER_QUOTA_EXCEEDED"
      );
    }

    const { data: existingMember } = await supabase
      .from("contractor_workforce")
      .select("id")
      .eq("organization_id", params.organizationId)
      .eq("worker_profile_id", params.workerProfileId)
      .maybeSingle();

    if (existingMember) {
      throw new AppError("Worker is already active on this organization's roster.", 409, "ALREADY_ON_ROSTER");
    }

    const { data: invitation, error } = await supabase
      .from("workforce_invitations")
      .insert({
        organization_id: params.organizationId,
        worker_profile_id: params.workerProfileId,
        invited_by: params.invitedBy,
        proposed_role: role,
        proposed_daily_wage: params.proposedDailyWage ?? null,
        message: params.message?.trim() || null,
        expires_at: expiresAt,
        status: "pending",
      })
      .select("*")
      .single();

    if (error || !invitation) {
      logger.error("Error creating workforce invitation", { error: String(error) });
      throw error;
    }

    return invitation;
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return runLocal();
    }
    throw new AppError("Could not dispatch workforce invitation.", 503, "DATABASE_UNAVAILABLE");
  }
}

/**
 * Contractor revokes a pending invitation before worker acceptance (org-isolated).
 */
export async function revokeWorkforceInvitation(params: {
  invitationId: string;
  organizationId: string;
  revokedBy: string;
}): Promise<WorkforceInvitation> {
  const runLocal = (): WorkforceInvitation => {
    const inv = localDemoStore.getWorkforceInvitationById(params.invitationId);
    if (!inv || inv.organization_id !== params.organizationId) {
      throw new AppError("Invitation not found in your organization.", 404, "NOT_FOUND");
    }
    if (inv.status !== "pending") {
      throw new AppError(`Invitation cannot be revoked because it is already ${inv.status}.`, 409, "INVITATION_NOT_PENDING");
    }
    const nowIso = new Date().toISOString();
    const updated = localDemoStore.saveWorkforceInvitation({
      ...inv,
      status: "revoked",
      revoked_at: nowIso,
      revoked_by: params.revokedBy,
    });
    return updated;
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findContractorOrgById(params.organizationId)) {
    return runLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Invitations database unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return runLocal();
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { data: inv, error: fErr } = await supabase
      .from("workforce_invitations")
      .select("*")
      .eq("id", params.invitationId)
      .eq("organization_id", params.organizationId)
      .maybeSingle();

    if (fErr) throw fErr;
    if (!inv) throw new AppError("Invitation not found in your organization.", 404, "NOT_FOUND");
    if (inv.status !== "pending") {
      throw new AppError(`Invitation is already ${inv.status}.`, 409, "INVITATION_NOT_PENDING");
    }

    const { data: updated, error } = await supabase
      .from("workforce_invitations")
      .update({
        status: "revoked",
        revoked_at: new Date().toISOString(),
        revoked_by: params.revokedBy,
      })
      .eq("id", params.invitationId)
      .eq("organization_id", params.organizationId)
      .select("*")
      .single();

    if (error || !updated) throw error;
    return updated;
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return runLocal();
    }
    throw new AppError("Could not revoke workforce invitation.", 503, "DATABASE_UNAVAILABLE");
  }
}

/**
 * Retrieves all invitations issued by an organization (auto-marking expired items).
 */
export async function getOrganizationInvitations(
  organizationId: string
): Promise<InvitationWithDetails[]> {
  const listLocal = (): InvitationWithDetails[] => {
    const org = localDemoStore.findContractorOrgById(organizationId);
    return localDemoStore.listOrganizationInvitations(organizationId).map((inv) => {
      const worker = resolveDemoWorkerMeta(inv.worker_profile_id);
      return {
        ...inv,
        organizationName: org?.company_name || "Contracting Firm",
        organizationCity: org?.operating_city || "Guwahati",
        workerName: worker.name,
        workerTrade: worker.trade,
      };
    });
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findContractorOrgById(organizationId)) {
    return listLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Invitations database unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return listLocal();
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("workforce_invitations")
      .select(`
        *,
        worker_profiles:worker_profile_id (
          id,
          occupations:occupation_id ( name ),
          profiles:user_id ( full_name )
        ),
        contractor_organizations:organization_id ( company_name, operating_city )
      `)
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: false });

    if (error) throw error;

    const nowMs = Date.now();
    return (data || []).map((row: any) => {
      const isExpired = row.status === "pending" && Date.parse(row.expires_at) < nowMs;
      return {
        id: row.id,
        organization_id: row.organization_id,
        worker_profile_id: row.worker_profile_id,
        invited_by: row.invited_by,
        proposed_role: row.proposed_role,
        proposed_daily_wage: row.proposed_daily_wage,
        message: row.message,
        status: isExpired ? "expired" : row.status,
        token: row.token,
        expires_at: row.expires_at,
        responded_at: row.responded_at,
        revoked_at: row.revoked_at ?? null,
        revoked_by: row.revoked_by ?? null,
        created_at: row.created_at,
        organizationName: row.contractor_organizations?.company_name || "Contracting Firm",
        organizationCity: row.contractor_organizations?.operating_city || "Assam",
        workerName: row.worker_profiles?.profiles?.full_name || "Skilled Professional",
        workerTrade: row.worker_profiles?.occupations?.name || "Tradesperson",
      };
    });
  } catch (err: unknown) {
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return listLocal();
    }
    throw new AppError("Could not load organization invitations.", 503, "DATABASE_UNAVAILABLE");
  }
}

/**
 * Retrieves real pending, unexpired invitations for an authenticated worker (zero hardcoded mocks).
 */
export async function getWorkerPendingInvitations(
  workerProfileId: string
): Promise<InvitationWithDetails[]> {
  if (!workerProfileId) return [];

  const listLocal = (): InvitationWithDetails[] => {
    const worker = resolveDemoWorkerMeta(workerProfileId);
    return localDemoStore.listWorkerPendingInvitations(workerProfileId).map((inv) => {
      const org = localDemoStore.findContractorOrgById(inv.organization_id);
      return {
        ...inv,
        organizationName: org?.company_name || "Contracting Firm",
        organizationCity: org?.operating_city || "Guwahati",
        workerName: worker.name,
        workerTrade: worker.trade,
      };
    });
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findWorkerProfileBySlugOrId(workerProfileId)) {
    return listLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Invitations database unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return listLocal();
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("workforce_invitations")
      .select(`
        *,
        contractor_organizations:organization_id ( company_name, operating_city ),
        worker_profiles:worker_profile_id (
          id,
          occupations:occupation_id ( name ),
          profiles:user_id ( full_name )
        )
      `)
      .eq("worker_profile_id", workerProfileId)
      .eq("status", "pending")
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false });

    if (error) throw error;

    return (data || []).map((row: any) => ({
      id: row.id,
      organization_id: row.organization_id,
      worker_profile_id: row.worker_profile_id,
      invited_by: row.invited_by,
      proposed_role: row.proposed_role,
      proposed_daily_wage: row.proposed_daily_wage,
      message: row.message,
      status: row.status,
      token: row.token,
      expires_at: row.expires_at,
      responded_at: row.responded_at,
      revoked_at: row.revoked_at ?? null,
      revoked_by: row.revoked_by ?? null,
      created_at: row.created_at,
      organizationName: row.contractor_organizations?.company_name || "Contracting Firm",
      organizationCity: row.contractor_organizations?.operating_city || "Assam",
      workerName: row.worker_profiles?.profiles?.full_name || "Skilled Professional",
      workerTrade: row.worker_profiles?.occupations?.name || "Tradesperson",
    }));
  } catch (err: unknown) {
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return listLocal();
    }
    throw new AppError("Could not load worker invitations.", 503, "DATABASE_UNAVAILABLE");
  }
}

/**
 * Worker explicitly accepts or rejects an invitation.
 * Enforces worker ownership, expiration (`410`), revocation (`409`), and active org quota (`402`).
 */
export async function respondToWorkforceInvitation(params: {
  invitationId: string;
  workerUserId: string;
  action: "accept" | "reject";
}): Promise<{
  invitation: WorkforceInvitation;
  workforceMember?: ContractorWorkforce;
}> {
  const runLocal = () => {
    const inv = localDemoStore.getWorkforceInvitationById(params.invitationId);
    if (!inv) throw new AppError("Invitation not found.", 404, "NOT_FOUND");

    const wp = localDemoStore.findWorkerProfileBySlugOrId(inv.worker_profile_id);
    if (!wp || wp.user_id !== params.workerUserId) {
      throw new AppError(
        "Forbidden: You do not have permission to respond to this invitation.",
        403,
        "FORBIDDEN"
      );
    }

    if (inv.status === "revoked" || inv.status === "cancelled") {
      throw new AppError("This invitation was revoked by the contractor organization.", 409, "INVITATION_REVOKED");
    }

    if (inv.status === "pending" && Date.parse(inv.expires_at) < Date.now()) {
      localDemoStore.saveWorkforceInvitation({ ...inv, status: "expired" });
      throw new AppError("This invitation has expired. Ask the contractor to send a new invitation.", 410, "INVITATION_EXPIRED");
    }

    if (inv.status !== "pending") {
      throw new AppError(`Invitation has already been ${inv.status}.`, 409, "INVITATION_ALREADY_HANDLED");
    }

    const org = localDemoStore.findContractorOrgById(inv.organization_id);
    if (!org) throw new AppError("Contractor organization no longer exists.", 404, "ORG_NOT_FOUND");

    const nowIso = new Date().toISOString();
    let workforceMember: ContractorWorkforce | undefined;

    if (params.action === "accept") {
      const entitlements = resolveEffectiveEntitlements(org);
      const activeCount = localDemoStore
        .listOrganizationWorkforce(org.id)
        .filter((m) => m.status === "active").length;
      if (activeCount >= entitlements.maxRosterWorkers) {
        throw new AppError(
          `Organization roster quota (${entitlements.maxRosterWorkers}) is full under its active subscription.`,
          402,
          "ROSTER_QUOTA_EXCEEDED"
        );
      }

      workforceMember = localDemoStore.saveContractorWorkforceMember({
        id: `wf-${crypto.randomUUID().slice(0, 12)}`,
        organization_id: org.id,
        worker_profile_id: inv.worker_profile_id,
        status: "active",
        project_role: inv.proposed_role,
        daily_wage_rate: inv.proposed_daily_wage ?? null,
        is_public_on_roster: true,
        invitation_id: inv.id,
        joined_at: nowIso,
        added_at: nowIso,
      });

      localDemoStore.saveWorkerAssociationEvent({
        id: `assoc-${crypto.randomUUID().slice(0, 12)}`,
        worker_id: inv.worker_profile_id,
        organization_id: org.id,
        action: "joined",
        actor_user_id: params.workerUserId,
        reason: "Worker explicitly accepted crew invitation.",
        created_at: nowIso,
      });
    }

    const updatedInv = localDemoStore.saveWorkforceInvitation({
      ...inv,
      status: params.action === "accept" ? "accepted" : "rejected",
      responded_at: nowIso,
    });

    // Notify contractor owner
    localDemoStore.createNotification({
      user_id: org.owner_id,
      type: "system_notice",
      title:
        params.action === "accept"
          ? `${wp.full_name} accepted your crew invitation`
          : `${wp.full_name} declined your crew invitation`,
      body:
        params.action === "accept"
          ? `${wp.full_name} joined ${org.company_name} as ${inv.proposed_role}.`
          : `${wp.full_name} declined the invitation for ${inv.proposed_role}.`,
      action_url: "/contractor/dashboard",
    });

    return { invitation: updatedInv, workforceMember };
  };

  if (isDemoPersistenceAllowed() && localDemoStore.getWorkforceInvitationById(params.invitationId)) {
    return runLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Invitations database unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return runLocal();
  }

  try {
    const admin = createAdminClient();
    const { data: inv, error: invError } = await admin
      .from("workforce_invitations")
      .select(`
        *,
        worker_profiles:worker_profile_id ( id, user_id )
      `)
      .eq("id", params.invitationId)
      .maybeSingle();

    if (invError) throw invError;
    if (!inv) throw new AppError("Invitation not found.", 404, "NOT_FOUND");

    if ((inv as any).worker_profiles?.user_id !== params.workerUserId) {
      throw new AppError("Forbidden: You do not have permission to respond to this invitation.", 403, "FORBIDDEN");
    }

    if (inv.status === "revoked" || inv.status === "cancelled") {
      throw new AppError("This invitation was revoked by the contractor organization.", 409, "INVITATION_REVOKED");
    }

    if (inv.status === "pending" && Date.parse(inv.expires_at) < Date.now()) {
      await admin.from("workforce_invitations").update({ status: "expired" }).eq("id", inv.id);
      throw new AppError("This invitation has expired.", 410, "INVITATION_EXPIRED");
    }

    if (inv.status !== "pending") {
      throw new AppError(`Invitation has already been ${inv.status}.`, 409, "INVITATION_ALREADY_HANDLED");
    }

    const newStatus = params.action === "accept" ? "accepted" : "rejected";
    const now = new Date().toISOString();
    let workforceMember: ContractorWorkforce | undefined;

    if (params.action === "accept") {
      const { data: org } = await admin
        .from("contractor_organizations")
        .select("subscription_tier, subscription_status, subscription_expires_at, max_roster_workers")
        .eq("id", inv.organization_id)
        .single();
      if (!org) throw new AppError("Contractor organization not found.", 404, "NOT_FOUND");
      const entitlements = resolveEffectiveEntitlements(org);
      const { count } = await admin
        .from("contractor_workforce")
        .select("*", { count: "exact", head: true })
        .eq("organization_id", inv.organization_id)
        .eq("status", "active");

      if ((count || 0) >= entitlements.maxRosterWorkers) {
        throw new AppError(
          `Organization roster quota (${entitlements.maxRosterWorkers}) is full.`,
          402,
          "ROSTER_QUOTA_EXCEEDED"
        );
      }

      const { data: member, error: memberError } = await admin
        .from("contractor_workforce")
        .insert({
          organization_id: inv.organization_id,
          worker_profile_id: inv.worker_profile_id,
          project_role: inv.proposed_role,
          daily_wage_rate: inv.proposed_daily_wage,
          status: "active",
          invitation_id: inv.id,
          is_public_on_roster: true,
        })
        .select("*")
        .single();

      if (memberError) throw memberError;
      workforceMember = member;
    }

    const { data: updatedInv, error: updateInvError } = await admin
      .from("workforce_invitations")
      .update({
        status: newStatus,
        responded_at: now,
      })
      .eq("id", params.invitationId)
      .select("*")
      .single();

    if (updateInvError || !updatedInv) throw updateInvError;
    return { invitation: updatedInv, workforceMember };
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return runLocal();
    }
    throw new AppError("Could not process invitation response.", 503, "DATABASE_UNAVAILABLE");
  }
}

/**
 * Worker updates their association visibility on the contractor roster.
 */
export async function updateWorkerRosterVisibility(
  workforceId: string,
  workerUserId: string,
  isPublic: boolean
): Promise<void> {
  if (!isConfigured.supabase) {
    if (isDemoPersistenceAllowed()) {
      const m = localDemoStore.getWorkforceMemberById(workforceId);
      const wp = m ? localDemoStore.findWorkerProfileBySlugOrId(m.worker_profile_id) : null;
      if (m && wp && wp.user_id === workerUserId) {
        localDemoStore.saveContractorWorkforceMember({ ...m, is_public_on_roster: isPublic });
      }
    }
    return;
  }

  const supabase = await createServerSupabaseClient();
  const { error } = await supabase
    .from("contractor_workforce")
    .update({ is_public_on_roster: isPublic })
    .eq("id", workforceId);

  if (error) throw error;
}

/**
 * Worker leaves an organization at will (Worker Self-Sovereignty Invariant).
 */
export async function workerLeaveOrganization(
  organizationId: string,
  workerProfileId: string,
  workerUserId: string
): Promise<void> {
  if (!isConfigured.supabase) {
    if (isDemoPersistenceAllowed()) {
      const wp = localDemoStore.findWorkerProfileBySlugOrId(workerProfileId);
      if (!wp || wp.user_id !== workerUserId) {
        throw new AppError("Forbidden: You can only remove yourself from an organization.", 403, "FORBIDDEN");
      }
      localDemoStore.removeOrganizationWorkforceMember(organizationId, workerProfileId);
    }
    return;
  }

  const supabase = await createServerSupabaseClient();
  const { data: wp } = await supabase
    .from("worker_profiles")
    .select("id, user_id")
    .eq("id", workerProfileId)
    .single();

  if (!wp || wp.user_id !== workerUserId) {
    throw new AppError("Forbidden: You can only remove yourself from an organization.", 403, "FORBIDDEN");
  }

  const { error } = await supabase
    .from("contractor_workforce")
    .delete()
    .eq("organization_id", organizationId)
    .eq("worker_profile_id", workerProfileId);

  if (error) throw error;
}
