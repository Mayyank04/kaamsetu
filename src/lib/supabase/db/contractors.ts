import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isConfigured, isIsolatedDemoEnvironment } from "@/lib/env";
import {
  DemoContractorTeamMemberRecord,
  DemoProjectCrewAssignmentRecord,
  DemoWorkforceOpportunityRecord,
  isDemoPersistenceAllowed,
  isNetworkOrConnectivityError,
  localDemoStore,
} from "@/lib/demo/local-demo-store";
import {
  ContractorOrganization,
  ContractorWorkforce,
  ContractorProject,
  Database,
} from "@/types/database.types";
import {
  CONTRACTOR_PLANS,
  ContractorDashboardData,
  ContractorMemberRole,
  ContractorOpportunityView,
  ContractorProjectWithCrew,
  ContractorTeamMemberView,
  ProjectCrewMemberView,
  ProjectStaffingRequirement,
  SubscriptionTier,
  WorkforceMemberWithDetails,
} from "@/types/contractor";
import {
  computeRealWorkforceAnalytics,
  EffectiveEntitlements,
  normalizeContractorRole,
  ProjectLifecycleStatus,
  resolveEffectiveEntitlements,
  validateProjectStatusTransition,
} from "@/server/domain/contractor-rules";
import { getOrganizationBillingHistory } from "@/lib/billing/payment-service";
import { AppError } from "@/lib/errors/app-error";
import { FEATURED_PROFESSIONALS } from "@/lib/data/professionals";
import * as crypto from "crypto";

export type InsertContractorOrg = Database["public"]["Tables"]["contractor_organizations"]["Insert"];
export type InsertContractorWorkforce = Database["public"]["Tables"]["contractor_workforce"]["Insert"];
export type InsertContractorProject = Database["public"]["Tables"]["contractor_projects"]["Insert"];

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

function resolveDemoWorkerProfileDetails(workerProfileId: string) {
  const localWp = localDemoStore.findWorkerProfileBySlugOrId(workerProfileId);
  if (localWp) {
    const acc = localDemoStore.findAccountById(localWp.user_id);
    return {
      id: localWp.id,
      userId: localWp.user_id,
      fullName: localWp.full_name,
      phoneMasked: maskPhone(acc?.phone),
      trade: localWp.occupation || localWp.headline,
      city: localWp.city,
      availabilityStatus: localWp.availability_status || "available",
      kaamscore: localWp.kaamscore,
      kaamscoreLevel: localWp.kaamscore_level,
      aadhaarVerified: false,
      digilockerLinked: false,
      avatarUrl: localWp.avatar_url ?? null,
      slug: localWp.slug,
    };
  }
  const featured = FEATURED_PROFESSIONALS.find(
    (p) => p.id === workerProfileId || p.registryId === workerProfileId
  );
  if (featured) {
    return {
      id: featured.id,
      userId: null,
      fullName: featured.fullName,
      phoneMasked: "Protected",
      trade: featured.primaryTrade,
      city: featured.location.city,
      availabilityStatus: (featured.availabilityStatus as "available" | "on_site" | "unavailable") || "available",
      kaamscore: featured.kaamScore.totalScore,
      kaamscoreLevel: featured.kaamScore.level,
      aadhaarVerified: false,
      digilockerLinked: false,
      avatarUrl: featured.photoUrl ?? null,
      slug:
        featured.fullName.toLowerCase().replace(/\s+/g, "-") +
        "-" +
        featured.location.city.toLowerCase(),
    };
  }
  return {
    id: workerProfileId,
    userId: null,
    fullName: "Skilled Craftsperson",
    phoneMasked: "Protected",
    trade: "Skilled Trade",
    city: "Guwahati",
    availabilityStatus: "available" as const,
    kaamscore: 300,
    kaamscoreLevel: 1,
    aadhaarVerified: false,
    digilockerLinked: false,
    avatarUrl: null,
    slug: workerProfileId,
  };
}

/**
 * Resolves organization membership, effective role, and active subscription entitlements
 * for either an organization owner or an active team member.
 * Revoked team members return null.
 */
export async function resolveContractorAccess(userId: string): Promise<{
  organization: ContractorOrganization;
  memberRole: ContractorMemberRole;
  entitlements: EffectiveEntitlements;
} | null> {
  if (!userId) return null;

  const resolveLocal = () => {
    const membership = localDemoStore.resolveContractorMembership(userId);
    if (!membership) return null;
    return {
      organization: membership.org,
      memberRole: membership.memberRole,
      entitlements: resolveEffectiveEntitlements(membership.org),
    };
  };

  if (isDemoPersistenceAllowed()) {
    const localHit = resolveLocal();
    if (localHit) return localHit;
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Contractor organization database is unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return null;
  }

  try {
    const supabase = await createServerSupabaseClient();

    // 1. Check direct owner first
    const { data: ownedOrg, error: ownerErr } = await supabase
      .from("contractor_organizations")
      .select("*")
      .eq("owner_id", userId)
      .maybeSingle();

    if (ownerErr && ownerErr.code !== "PGRST116") throw ownerErr;
    if (ownedOrg) {
      return {
        organization: ownedOrg,
        memberRole: "owner",
        entitlements: resolveEffectiveEntitlements(ownedOrg),
      };
    }

    // 2. Check active team membership
    const { data: membership, error: memErr } = await supabase
      .from("contractor_team_members")
      .select("organization_id, member_role, role, status")
      .eq("user_id", userId)
      .eq("status", "active")
      .maybeSingle();

    if (memErr && memErr.code !== "PGRST116") throw memErr;
    if (!membership) return null;

    const { data: teamOrg, error: teamOrgErr } = await supabase
      .from("contractor_organizations")
      .select("*")
      .eq("id", membership.organization_id)
      .maybeSingle();

    if (teamOrgErr) throw teamOrgErr;
    if (!teamOrg) return null;

    return {
      organization: teamOrg,
      memberRole: normalizeContractorRole(membership.member_role || membership.role),
      entitlements: resolveEffectiveEntitlements(teamOrg),
    };
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return resolveLocal();
    }
    throw new AppError("Could not load contractor organization access.", 503, "DATABASE_UNAVAILABLE");
  }
}

/**
 * Retrieves the contractor organization accessible by the given user (owner or active member).
 */
export async function getContractorOrganization(ownerId: string): Promise<ContractorOrganization | null> {
  const access = await resolveContractorAccess(ownerId);
  return access?.organization || null;
}

/**
 * Creates a new contractor organization (always starts on free `starter` tier).
 */
export async function createContractorOrganization(
  data: Omit<InsertContractorOrg, "id" | "created_at" | "updated_at">
): Promise<ContractorOrganization> {
  const nowIso = new Date().toISOString();
  // Always initialize new organizations on free Starter tier until paid billing is verified
  const initialTier: SubscriptionTier = "starter";
  const maxWorkers = CONTRACTOR_PLANS[initialTier].maxRosterWorkers;

  const persistLocal = (): ContractorOrganization => {
    const existing = localDemoStore.findContractorOrgByOwnerId(data.owner_id);
    if (existing) {
      throw new AppError(
        "A contractor organization already exists for this account.",
        409,
        "ORG_ALREADY_EXISTS"
      );
    }
    const record: ContractorOrganization = {
      id: `org-${crypto.randomUUID().slice(0, 12)}`,
      owner_id: data.owner_id,
      company_name: data.company_name.trim(),
      gstin: data.gstin ? data.gstin.trim().toUpperCase() : null,
      business_type: data.business_type || "proprietorship",
      operating_city: data.operating_city.trim(),
      operating_state: (data.operating_state || "Assam").trim(),
      subscription_tier: initialTier,
      subscription_status: "active",
      subscription_expires_at: null,
      max_roster_workers: maxWorkers,
      created_at: nowIso,
      updated_at: nowIso,
    };
    return localDemoStore.saveContractorOrg(record);
  };

  if (
    isDemoPersistenceAllowed() &&
    (localDemoStore.findAccountById(data.owner_id) ||
      localDemoStore.findContractorOrgByOwnerId(data.owner_id))
  ) {
    return persistLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Database service unavailable for organization registration.", 503, "DATABASE_UNAVAILABLE");
    }
    return persistLocal();
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { data: created, error } = await supabase
      .from("contractor_organizations")
      .insert({
        owner_id: data.owner_id,
        company_name: data.company_name.trim(),
        gstin: data.gstin ? data.gstin.trim().toUpperCase() : null,
        business_type: data.business_type || "proprietorship",
        operating_city: data.operating_city.trim(),
        operating_state: (data.operating_state || "Assam").trim(),
        subscription_tier: initialTier,
        subscription_status: "active",
        max_roster_workers: maxWorkers,
      })
      .select("*")
      .single();

    if (error) throw error;
    return created;
  } catch (err: unknown) {
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return persistLocal();
    }
    throw new AppError("Could not create contractor organization.", 503, "DATABASE_UNAVAILABLE");
  }
}

/**
 * Updates editable contractor organization profile fields ONLY.
 * Subscription tier, status, quota, and expiry can NEVER be mutated through this method.
 */
export async function updateContractorOrganizationProfile(
  orgId: string,
  updates: {
    company_name?: string;
    gstin?: string | null;
    business_type?: ContractorOrganization["business_type"];
    operating_city?: string;
    operating_state?: string;
  }
): Promise<ContractorOrganization> {
  const persistLocal = (): ContractorOrganization => {
    const existing = localDemoStore.findContractorOrgById(orgId);
    if (!existing) throw new AppError("Contractor organization not found.", 404, "NOT_FOUND");
    const updated: ContractorOrganization = {
      ...existing,
      ...(updates.company_name !== undefined ? { company_name: updates.company_name.trim() } : {}),
      ...(updates.gstin !== undefined ? { gstin: updates.gstin ? updates.gstin.trim().toUpperCase() : null } : {}),
      ...(updates.business_type !== undefined ? { business_type: updates.business_type } : {}),
      ...(updates.operating_city !== undefined ? { operating_city: updates.operating_city.trim() } : {}),
      ...(updates.operating_state !== undefined ? { operating_state: updates.operating_state.trim() } : {}),
      updated_at: new Date().toISOString(),
    };
    return localDemoStore.saveContractorOrg(updated);
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findContractorOrgById(orgId)) {
    return persistLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Database service unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return persistLocal();
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { data: updated, error } = await supabase
      .from("contractor_organizations")
      .update({
        ...(updates.company_name !== undefined ? { company_name: updates.company_name.trim() } : {}),
        ...(updates.gstin !== undefined ? { gstin: updates.gstin ? updates.gstin.trim().toUpperCase() : null } : {}),
        ...(updates.business_type !== undefined ? { business_type: updates.business_type } : {}),
        ...(updates.operating_city !== undefined ? { operating_city: updates.operating_city.trim() } : {}),
        ...(updates.operating_state !== undefined ? { operating_state: updates.operating_state.trim() } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("id", orgId)
      .select("*")
      .single();
    if (error || !updated) throw error || new AppError("Organization not found.", 404, "NOT_FOUND");
    return updated;
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return persistLocal();
    }
    throw new AppError("Could not update organization profile.", 503, "DATABASE_UNAVAILABLE");
  }
}

/**
 * Downgrades an organization to the free Starter tier (or applies a server-verified upgrade via service_role).
 * Paid upgrades MUST ONLY be invoked after verified billing capture — enforced by API routes & PostgreSQL trigger.
 */
export async function updateContractorSubscription(
  orgId: string,
  tier: SubscriptionTier,
  options?: {
    verifiedPaymentCapture?: boolean;
    status?: ContractorOrganization["subscription_status"];
    expiresAt?: string | null;
  }
): Promise<ContractorOrganization> {
  if (tier !== "starter" && !options?.verifiedPaymentCapture) {
    throw new AppError(
      "Paid subscription upgrades require verified payment capture through /api/contractor/billing/order and /api/contractor/billing/verify.",
      402,
      "PAID_UPGRADE_REQUIRES_VERIFIED_BILLING"
    );
  }

  const maxWorkers = CONTRACTOR_PLANS[tier].maxRosterWorkers;
  const nextStatus = options?.status || "active";
  const nextExpires =
    tier === "starter"
      ? null
      : options?.expiresAt ?? new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();

  const persistLocal = (): ContractorOrganization => {
    const existing = localDemoStore.findContractorOrgById(orgId);
    if (!existing) throw new AppError("Contractor organization not found.", 404, "NOT_FOUND");
    const updated: ContractorOrganization = {
      ...existing,
      subscription_tier: tier,
      subscription_status: nextStatus,
      subscription_expires_at: nextExpires,
      max_roster_workers: maxWorkers,
      updated_at: new Date().toISOString(),
    };
    return localDemoStore.saveContractorOrg(updated);
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findContractorOrgById(orgId)) {
    return persistLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Billing persistence database is unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return persistLocal();
  }

  try {
    const admin = createAdminClient();
    const { data: updated, error } = await admin
      .from("contractor_organizations")
      .update({
        subscription_tier: tier,
        max_roster_workers: maxWorkers,
        subscription_status: nextStatus,
        subscription_expires_at: nextExpires,
        updated_at: new Date().toISOString(),
      })
      .eq("id", orgId)
      .select("*")
      .single();

    if (error || !updated) throw error || new AppError("Organization not found.", 404, "NOT_FOUND");
    return updated;
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return persistLocal();
    }
    throw new AppError("Could not update organization subscription.", 503, "DATABASE_UNAVAILABLE");
  }
}

/**
 * Team member management (Owner-only write; enforces plan maxTeamMembers entitlement).
 */
export async function listContractorTeamMembers(orgId: string): Promise<ContractorTeamMemberView[]> {
  const listLocal = (): ContractorTeamMemberView[] => {
    return localDemoStore.listContractorTeamMembers(orgId).map((m) => ({
      id: m.id,
      organization_id: m.organization_id,
      user_id: m.user_id,
      fullName: m.full_name,
      phoneMasked: maskPhone(m.phone),
      member_role: m.member_role,
      status: m.status,
      created_at: m.created_at,
    }));
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findContractorOrgById(orgId)) {
    return listLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Team database unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return listLocal();
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("contractor_team_members")
      .select("id, organization_id, user_id, member_role, role, status, created_at, profile:profiles(full_name, phone)")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: true });
    if (error) throw error;
    return (data || []).map((row: any) => ({
      id: row.id,
      organization_id: row.organization_id,
      user_id: row.user_id,
      fullName: row.profile?.full_name || "Team Member",
      phoneMasked: maskPhone(row.profile?.phone),
      member_role: normalizeContractorRole(row.member_role || row.role),
      status: row.status === "revoked" ? "revoked" : "active",
      created_at: row.created_at,
    }));
  } catch (err: unknown) {
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return listLocal();
    }
    throw new AppError("Could not load organization team members.", 503, "DATABASE_UNAVAILABLE");
  }
}

export async function addContractorTeamMember(params: {
  org: ContractorOrganization;
  actorUserId: string;
  targetUserId?: string;
  targetPhone?: string;
  targetName?: string;
  memberRole: "manager" | "supervisor" | "viewer";
}): Promise<ContractorTeamMemberView> {
  const entitlements = resolveEffectiveEntitlements(params.org);
  const existingTeam = await listContractorTeamMembers(params.org.id);
  const activeCount = existingTeam.filter((m) => m.status === "active").length;

  if (activeCount >= entitlements.maxTeamMembers) {
    throw new AppError(
      `Team seat limit reached (${entitlements.maxTeamMembers} active member${entitlements.maxTeamMembers === 1 ? "" : "s"} on ${entitlements.effectiveTier.toUpperCase()} entitlement). Upgrade via verified billing to add multi-supervisor team members.`,
      402,
      "TEAM_ENTITLEMENT_EXCEEDED"
    );
  }

  const runLocal = (): ContractorTeamMemberView => {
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
        "No registered KAAMSETU account found with that mobile number or user ID. Ask your team member to register first.",
        404,
        "MEMBER_ACCOUNT_NOT_FOUND"
      );
    }
    if (targetAccount.id === params.org.owner_id) {
      throw new AppError("Organization owner already holds full owner permissions.", 409, "ALREADY_OWNER");
    }

    const nowIso = new Date().toISOString();
    const saved: DemoContractorTeamMemberRecord = localDemoStore.saveContractorTeamMember({
      id: `tm-${crypto.randomUUID().slice(0, 12)}`,
      organization_id: params.org.id,
      user_id: targetAccount.id,
      full_name: params.targetName?.trim() || targetAccount.full_name,
      phone: targetAccount.phone,
      member_role: params.memberRole,
      invited_by: params.actorUserId,
      status: "active",
      created_at: nowIso,
      updated_at: nowIso,
    });

    return {
      id: saved.id,
      organization_id: saved.organization_id,
      user_id: saved.user_id,
      fullName: saved.full_name,
      phoneMasked: maskPhone(saved.phone),
      member_role: saved.member_role,
      status: saved.status,
      created_at: saved.created_at,
    };
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findContractorOrgById(params.org.id)) {
    return runLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Team management database unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return runLocal();
  }

  try {
    const admin = createAdminClient();
    let targetProfile: { id: string; full_name: string; phone: string | null } | null = null;
    if (params.targetUserId) {
      const { data } = await admin
        .from("profiles")
        .select("id, full_name, phone")
        .eq("id", params.targetUserId)
        .maybeSingle();
      targetProfile = data;
    } else if (params.targetPhone) {
      const digits = params.targetPhone.replace(/\D/g, "").slice(-10);
      const { data } = await admin
        .from("profiles")
        .select("id, full_name, phone")
        .or(`phone_e164.eq.+91${digits},phone.eq.+91${digits},phone.eq.${digits}`)
        .maybeSingle();
      targetProfile = data;
    }

    if (!targetProfile) {
      throw new AppError(
        "No registered KAAMSETU account found with that mobile number.",
        404,
        "MEMBER_ACCOUNT_NOT_FOUND"
      );
    }

    const { data: created, error } = await admin
      .from("contractor_team_members")
      .upsert(
        {
          organization_id: params.org.id,
          user_id: targetProfile.id,
          role: params.memberRole,
          member_role: params.memberRole,
          invited_by: params.actorUserId,
          status: "active",
          updated_at: new Date().toISOString(),
        },
        { onConflict: "organization_id,user_id" }
      )
      .select("*")
      .single();
    if (error || !created) throw error;

    return {
      id: created.id,
      organization_id: created.organization_id,
      user_id: created.user_id,
      fullName: targetProfile.full_name,
      phoneMasked: maskPhone(targetProfile.phone),
      member_role: normalizeContractorRole(created.member_role || created.role),
      status: created.status === "revoked" ? "revoked" : "active",
      created_at: created.created_at,
    };
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return runLocal();
    }
    throw new AppError("Could not add team member.", 503, "DATABASE_UNAVAILABLE");
  }
}

export async function updateContractorTeamMember(params: {
  organizationId: string;
  ownerId: string;
  memberId: string;
  memberRole?: "manager" | "supervisor" | "viewer";
  status?: "active" | "revoked";
}): Promise<ContractorTeamMemberView> {
  const runLocal = (): ContractorTeamMemberView => {
    const existing = localDemoStore.getContractorTeamMemberById(params.memberId);
    if (!existing || existing.organization_id !== params.organizationId) {
      throw new AppError("Team member not found in your organization.", 404, "NOT_FOUND");
    }
    if (existing.user_id === params.ownerId) {
      throw new AppError("Cannot demote or revoke the organization owner.", 400, "OWNER_IMMUTABLE");
    }
    const updated = localDemoStore.saveContractorTeamMember({
      ...existing,
      member_role: params.memberRole ?? existing.member_role,
      status: params.status ?? existing.status,
      updated_at: new Date().toISOString(),
    });
    return {
      id: updated.id,
      organization_id: updated.organization_id,
      user_id: updated.user_id,
      fullName: updated.full_name,
      phoneMasked: maskPhone(updated.phone),
      member_role: updated.member_role,
      status: updated.status,
      created_at: updated.created_at,
    };
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findContractorOrgById(params.organizationId)) {
    return runLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Team management database unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return runLocal();
  }

  try {
    const admin = createAdminClient();
    const { data: existing, error: fErr } = await admin
      .from("contractor_team_members")
      .select("*, profile:profiles(full_name, phone)")
      .eq("id", params.memberId)
      .eq("organization_id", params.organizationId)
      .maybeSingle();

    if (fErr) throw fErr;
    if (!existing) throw new AppError("Team member not found in your organization.", 404, "NOT_FOUND");
    if (existing.user_id === params.ownerId) {
      throw new AppError("Cannot demote or revoke the organization owner.", 400, "OWNER_IMMUTABLE");
    }

    const { data: updated, error } = await admin
      .from("contractor_team_members")
      .update({
        ...(params.memberRole ? { role: params.memberRole, member_role: params.memberRole } : {}),
        ...(params.status ? { status: params.status } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("id", params.memberId)
      .eq("organization_id", params.organizationId)
      .select("*")
      .single();
    if (error || !updated) throw error;

    const prof = (existing as unknown as { profile?: { full_name?: string; phone?: string | null } }).profile;
    return {
      id: updated.id,
      organization_id: updated.organization_id,
      user_id: updated.user_id,
      fullName: prof?.full_name || "Team Member",
      phoneMasked: maskPhone(prof?.phone),
      member_role: normalizeContractorRole(updated.member_role || updated.role),
      status: updated.status === "revoked" ? "revoked" : "active",
      created_at: updated.created_at,
    };
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return runLocal();
    }
    throw new AppError("Could not update team member.", 503, "DATABASE_UNAVAILABLE");
  }
}

/**
 * Retrieves the real consented workforce roster for an organization.
 */
export async function getContractorWorkforce(orgId: string): Promise<WorkforceMemberWithDetails[]> {
  const listLocal = (): WorkforceMemberWithDetails[] => {
    return localDemoStore.listOrganizationWorkforce(orgId).map((row) => ({
      ...row,
      worker: resolveDemoWorkerProfileDetails(row.worker_profile_id),
    }));
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findContractorOrgById(orgId)) {
    return listLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Workforce roster database unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return listLocal();
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("contractor_workforce")
      .select(`
        id,
        organization_id,
        worker_profile_id,
        status,
        project_role,
        daily_wage_rate,
        is_public_on_roster,
        invitation_id,
        joined_at,
        added_at,
        worker_profiles:worker_profile_id (
          id,
          slug,
          city,
          availability_status,
          kaamscore,
          kaamscore_level,
          aadhaar_verified,
          digilocker_linked,
          occupations:occupation_id ( name ),
          profiles:user_id ( full_name, phone, avatar_url )
        )
      `)
      .eq("organization_id", orgId);

    if (error) throw error;

    return (data || []).map((row: any) => {
      const wp = row.worker_profiles;
      const p = wp?.profiles;
      return {
        id: row.id,
        organization_id: row.organization_id,
        worker_profile_id: row.worker_profile_id,
        status: row.status,
        project_role: row.project_role,
        daily_wage_rate: row.daily_wage_rate,
        is_public_on_roster: row.is_public_on_roster ?? true,
        invitation_id: row.invitation_id || null,
        joined_at: row.joined_at || row.added_at,
        added_at: row.added_at,
        worker: {
          id: wp?.id || row.worker_profile_id,
          fullName: p?.full_name || "Skilled Craftsperson",
          phoneMasked: maskPhone(p?.phone),
          trade: wp?.occupations?.name || "Skilled Tradesperson",
          city: wp?.city || "Guwahati",
          availabilityStatus: wp?.availability_status || "available",
          kaamscore: wp?.kaamscore || 300,
          kaamscoreLevel: wp?.kaamscore_level || 1,
          aadhaarVerified: Boolean(wp?.aadhaar_verified),
          digilockerLinked: Boolean(wp?.digilocker_linked),
          avatarUrl: p?.avatar_url,
          slug: wp?.slug || row.worker_profile_id,
        },
      };
    });
  } catch (err: unknown) {
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return listLocal();
    }
    throw new AppError("Could not load contractor workforce roster.", 503, "DATABASE_UNAVAILABLE");
  }
}

/**
 * Worker self-sovereignty guard: contractors CANNOT unilaterally add workers without an accepted invitation.
 */
export async function addWorkerToWorkforce(
  orgId: string,
  workerProfileId: string,
  projectRole: string = "Crew Member",
  dailyWageRate?: number,
  acceptedInvitationId?: string
): Promise<ContractorWorkforce> {
  if (!acceptedInvitationId) {
    throw new AppError(
      "Worker consent required: Contractors cannot unilaterally enroll workers onto a roster. Send an invitation via POST /api/contractor/invitations and wait for explicit worker acceptance.",
      403,
      "WORKER_CONSENT_REQUIRED"
    );
  }

  const persistLocal = (): ContractorWorkforce => {
    const org = localDemoStore.findContractorOrgById(orgId);
    if (!org) throw new AppError("Contractor organization not found.", 404, "NOT_FOUND");
    const entitlements = resolveEffectiveEntitlements(org);
    const activeCount = localDemoStore
      .listOrganizationWorkforce(orgId)
      .filter((m) => m.status === "active").length;
    if (activeCount >= entitlements.maxRosterWorkers) {
      throw new AppError(
        `Roster quota reached (${entitlements.maxRosterWorkers} workers on ${entitlements.effectiveTier.toUpperCase()} entitlement).`,
        402,
        "ROSTER_QUOTA_EXCEEDED"
      );
    }
    const nowIso = new Date().toISOString();
    return localDemoStore.saveContractorWorkforceMember({
      id: `wf-${crypto.randomUUID().slice(0, 12)}`,
      organization_id: orgId,
      worker_profile_id: workerProfileId,
      status: "active",
      project_role: projectRole,
      daily_wage_rate: dailyWageRate ?? null,
      is_public_on_roster: true,
      invitation_id: acceptedInvitationId,
      joined_at: nowIso,
      added_at: nowIso,
    });
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findContractorOrgById(orgId)) {
    return persistLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Workforce database unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return persistLocal();
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { data: org, error: orgError } = await supabase
      .from("contractor_organizations")
      .select("subscription_tier, subscription_status, subscription_expires_at, max_roster_workers")
      .eq("id", orgId)
      .single();
    if (orgError || !org) throw new AppError("Contractor organization not found.", 404, "NOT_FOUND");

    const entitlements = resolveEffectiveEntitlements(org);
    const { count } = await supabase
      .from("contractor_workforce")
      .select("*", { count: "exact", head: true })
      .eq("organization_id", orgId)
      .eq("status", "active");

    if ((count || 0) >= entitlements.maxRosterWorkers) {
      throw new AppError(
        `Roster quota reached (${entitlements.maxRosterWorkers} workers on ${entitlements.effectiveTier.toUpperCase()} plan).`,
        402,
        "ROSTER_QUOTA_EXCEEDED"
      );
    }

    const { data: created, error } = await supabase
      .from("contractor_workforce")
      .insert({
        organization_id: orgId,
        worker_profile_id: workerProfileId,
        project_role: projectRole,
        daily_wage_rate: dailyWageRate ?? null,
        invitation_id: acceptedInvitationId,
        status: "active",
      })
      .select("*")
      .single();

    if (error) {
      if (error.code === "23505") {
        throw new AppError("Worker is already active on this organization's roster.", 409, "ALREADY_ON_ROSTER");
      }
      throw error;
    }
    return created;
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return persistLocal();
    }
    throw new AppError("Could not enroll worker on roster.", 503, "DATABASE_UNAVAILABLE");
  }
}

/**
 * Removes a worker from the contractor workforce roster, revokes active project crew assignments
 * in that organization, records a tamper-evident association event, and preserves worker identity.
 */
export async function removeWorkerFromWorkforce(
  orgId: string,
  workerProfileId: string,
  actorUserId?: string,
  reason?: string
): Promise<{ removed: boolean; releasedAssignments: number }> {
  const runLocal = () => {
    const res = localDemoStore.removeOrganizationWorkforceMember(orgId, workerProfileId);
    if (!res.removed) {
      throw new AppError("Worker was not found on your organization's roster.", 404, "NOT_FOUND");
    }
    localDemoStore.saveWorkerAssociationEvent({
      id: `assoc-${crypto.randomUUID().slice(0, 12)}`,
      worker_id: workerProfileId,
      organization_id: orgId,
      action: "revoked",
      actor_user_id: actorUserId || "contractor-owner",
      reason: reason?.trim() || "Removed from organization roster; project access revoked.",
      created_at: new Date().toISOString(),
    });
    const wp = localDemoStore.findWorkerProfileBySlugOrId(workerProfileId);
    const org = localDemoStore.findContractorOrgById(orgId);
    if (wp?.user_id) {
      localDemoStore.createNotification({
        user_id: wp.user_id,
        type: "system_notice",
        title: `Removed from ${org?.company_name || "contractor"} roster`,
        body: "Your organization association and active project crew access have been closed. Your KAAMSETU skill profile and credentials remain permanently yours.",
        action_url: "/dashboard",
      });
    }
    return res;
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findContractorOrgById(orgId)) {
    return runLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Workforce database unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return runLocal();
  }

  try {
    const admin = createAdminClient();
    const { data: member } = await admin
      .from("contractor_workforce")
      .select("id")
      .eq("organization_id", orgId)
      .eq("worker_profile_id", workerProfileId)
      .maybeSingle();

    if (!member) {
      throw new AppError("Worker was not found on your organization's roster.", 404, "NOT_FOUND");
    }

    // Revoke active project crew assignments first
    const { data: released } = await admin
      .from("project_crew_assignments")
      .delete()
      .eq("workforce_id", member.id)
      .select("id");

    const { error } = await admin
      .from("contractor_workforce")
      .delete()
      .eq("id", member.id)
      .eq("organization_id", orgId);

    if (error) throw error;

    await admin.from("worker_association_events").insert({
      worker_id: workerProfileId,
      organization_id: orgId,
      action: "revoked",
      actor_user_id: actorUserId || orgId,
      reason: reason?.trim() || "Removed from organization roster; project access revoked.",
    });

    return { removed: true, releasedAssignments: released?.length || 0 };
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return runLocal();
    }
    throw new AppError("Could not remove worker from roster.", 503, "DATABASE_UNAVAILABLE");
  }
}

/**
 * Retrieves organization projects enriched with real assigned crew members.
 */
export async function getContractorProjects(orgId: string): Promise<ContractorProjectWithCrew[]> {
  const listLocal = (): ContractorProjectWithCrew[] => {
    const projects = localDemoStore.listOrganizationProjects(orgId);
    return projects.map((p) => {
      const assignments = localDemoStore.listProjectCrewAssignments(p.id);
      const crew: ProjectCrewMemberView[] = assignments.map((a) => {
        const w = resolveDemoWorkerProfileDetails(a.worker_profile_id);
        return {
          id: a.id,
          project_id: a.project_id,
          workforce_id: a.workforce_id,
          worker_profile_id: a.worker_profile_id,
          workerName: w.fullName,
          workerTrade: w.trade,
          assigned_role: a.assigned_role,
          start_date: a.start_date,
          end_date: a.end_date,
          status: a.status,
        };
      });
      return {
        ...p,
        crew,
        assignedCrewCount: crew.length,
      };
    });
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findContractorOrgById(orgId)) {
    return listLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Projects database unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return listLocal();
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("contractor_projects")
      .select(`
        *,
        project_crew_assignments (
          id, project_id, workforce_id, assigned_role, start_date, end_date, status,
          contractor_workforce (
            worker_profile_id,
            worker_profiles (
              id, headline,
              profiles ( full_name )
            )
          )
        )
      `)
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false });

    if (error) throw error;

    return (data || []).map((row: any) => {
      const activeAssigns = (row.project_crew_assignments || []).filter(
        (a: any) => a.status === "active"
      );
      const crew: ProjectCrewMemberView[] = activeAssigns.map((a: any) => ({
        id: a.id,
        project_id: a.project_id,
        workforce_id: a.workforce_id,
        worker_profile_id: a.contractor_workforce?.worker_profile_id || "",
        workerName: a.contractor_workforce?.worker_profiles?.profiles?.full_name || "Crew Member",
        workerTrade: a.contractor_workforce?.worker_profiles?.headline || "Trade Specialist",
        assigned_role: a.assigned_role,
        start_date: a.start_date,
        end_date: a.end_date,
        status: a.status,
      }));
      return {
        ...row,
        crew,
        assignedCrewCount: crew.length,
      };
    });
  } catch (err: unknown) {
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return listLocal();
    }
    throw new AppError("Could not load contractor projects.", 503, "DATABASE_UNAVAILABLE");
  }
}

/**
 * Creates a new project under the contractor organization, enforcing effective active project entitlement.
 */
export async function createContractorProject(
  orgId: string,
  project: Omit<InsertContractorProject, "id" | "organization_id" | "created_at" | "updated_at"> & {
    staffing_requirements?:
      | ProjectStaffingRequirement[]
      | Database["public"]["Tables"]["contractor_projects"]["Row"]["staffing_requirements"];
  }
): Promise<ContractorProject> {
  const persistLocal = (): ContractorProject => {
    const org = localDemoStore.findContractorOrgById(orgId);
    if (!org) throw new AppError("Contractor organization not found.", 404, "NOT_FOUND");
    const entitlements = resolveEffectiveEntitlements(org);
    const activeCount = localDemoStore
      .listOrganizationProjects(orgId)
      .filter((p) => p.status === "planning" || p.status === "in_progress" || p.status === "on_hold").length;

    if (activeCount >= entitlements.maxActiveProjects) {
      throw new AppError(
        `Active project limit reached (${entitlements.maxActiveProjects} active projects on ${entitlements.effectiveTier.toUpperCase()} entitlement). Complete existing projects or upgrade via verified billing.`,
        402,
        "PROJECT_ENTITLEMENT_EXCEEDED"
      );
    }

    const nowIso = new Date().toISOString();
    const record: ContractorProject = {
      id: `proj-${crypto.randomUUID().slice(0, 12)}`,
      organization_id: orgId,
      title: project.title.trim(),
      client_name: project.client_name.trim(),
      location: project.location.trim(),
      description: project.description?.trim() || null,
      staffing_requirements: (project.staffing_requirements || []) as unknown as Database["public"]["Tables"]["contractor_projects"]["Row"]["staffing_requirements"],
      status: project.status || "planning",
      budget: project.budget ?? null,
      start_date: project.start_date,
      end_date: project.end_date || null,
      created_at: nowIso,
      updated_at: nowIso,
    };
    return localDemoStore.saveContractorProject(record);
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findContractorOrgById(orgId)) {
    return persistLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Projects database unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return persistLocal();
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { data: org } = await supabase
      .from("contractor_organizations")
      .select("subscription_tier, subscription_status, subscription_expires_at, max_roster_workers")
      .eq("id", orgId)
      .single();
    if (!org) throw new AppError("Contractor organization not found.", 404, "NOT_FOUND");

    const entitlements = resolveEffectiveEntitlements(org);
    const { count } = await supabase
      .from("contractor_projects")
      .select("*", { count: "exact", head: true })
      .eq("organization_id", orgId)
      .in("status", ["planning", "in_progress", "on_hold"]);

    if ((count || 0) >= entitlements.maxActiveProjects) {
      throw new AppError(
        `Active project limit reached (${entitlements.maxActiveProjects} projects on ${entitlements.effectiveTier.toUpperCase()} plan).`,
        402,
        "PROJECT_ENTITLEMENT_EXCEEDED"
      );
    }

    const { data: created, error } = await supabase
      .from("contractor_projects")
      .insert({
        ...project,
        organization_id: orgId,
      })
      .select("*")
      .single();
    if (error || !created) throw error;
    return created;
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return persistLocal();
    }
    throw new AppError("Could not create contractor project.", 503, "DATABASE_UNAVAILABLE");
  }
}

/**
 * Updates project details or transitions project lifecycle status (strictly org-isolated).
 */
export async function updateContractorProject(params: {
  organizationId: string;
  projectId: string;
  updates: {
    title?: string;
    location?: string;
    description?: string;
    budget?: number | null;
    end_date?: string | null;
    status?: ProjectLifecycleStatus;
    staffing_requirements?: ProjectStaffingRequirement[];
  };
}): Promise<ContractorProject> {
  const runLocal = (): ContractorProject => {
    const existing = localDemoStore.getContractorProjectById(params.projectId);
    if (!existing || existing.organization_id !== params.organizationId) {
      throw new AppError("Project not found or inaccessible.", 404, "NOT_FOUND");
    }
    if (params.updates.status) {
      const check = validateProjectStatusTransition(
        existing.status as ProjectLifecycleStatus,
        params.updates.status
      );
      if (!check.allowed) {
        throw new AppError(check.reason || "Invalid project transition.", 400, "INVALID_PROJECT_STATUS");
      }
    }
    const updated: ContractorProject = {
      ...existing,
      ...(params.updates.title !== undefined ? { title: params.updates.title.trim() } : {}),
      ...(params.updates.location !== undefined ? { location: params.updates.location.trim() } : {}),
      ...(params.updates.description !== undefined ? { description: params.updates.description.trim() } : {}),
      ...(params.updates.budget !== undefined ? { budget: params.updates.budget } : {}),
      ...(params.updates.end_date !== undefined ? { end_date: params.updates.end_date } : {}),
      ...(params.updates.status !== undefined ? { status: params.updates.status } : {}),
      ...(params.updates.staffing_requirements !== undefined
        ? {
            staffing_requirements:
              params.updates.staffing_requirements as unknown as Database["public"]["Tables"]["contractor_projects"]["Row"]["staffing_requirements"],
          }
        : {}),
      updated_at: new Date().toISOString(),
    };
    return localDemoStore.saveContractorProject(updated);
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findContractorOrgById(params.organizationId)) {
    return runLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Projects database unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return runLocal();
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { data: existing, error: fetchErr } = await supabase
      .from("contractor_projects")
      .select("*")
      .eq("id", params.projectId)
      .eq("organization_id", params.organizationId)
      .maybeSingle();

    if (fetchErr) throw fetchErr;
    if (!existing) throw new AppError("Project not found or inaccessible.", 404, "NOT_FOUND");

    if (params.updates.status) {
      const check = validateProjectStatusTransition(
        existing.status as ProjectLifecycleStatus,
        params.updates.status
      );
      if (!check.allowed) {
        throw new AppError(check.reason || "Invalid project transition.", 400, "INVALID_PROJECT_STATUS");
      }
    }

    const { data: updated, error } = await supabase
      .from("contractor_projects")
      .update({
        ...params.updates,
        updated_at: new Date().toISOString(),
      })
      .eq("id", params.projectId)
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
    throw new AppError("Could not update project.", 503, "DATABASE_UNAVAILABLE");
  }
}

/**
 * Assigns an active, consented roster member to a project owned by the same organization.
 */
export async function assignCrewToProject(params: {
  organizationId: string;
  projectId: string;
  workforceId: string;
  assignedBy: string;
  assignedRole: string;
  startDate?: string;
  endDate?: string | null;
}): Promise<ProjectCrewMemberView> {
  const runLocal = (): ProjectCrewMemberView => {
    const project = localDemoStore.getContractorProjectById(params.projectId);
    if (!project || project.organization_id !== params.organizationId) {
      throw new AppError("Project not found or inaccessible.", 404, "NOT_FOUND");
    }
    if (project.status === "completed" || project.status === "cancelled") {
      throw new AppError("Cannot assign crew to a completed or cancelled project.", 400, "PROJECT_CLOSED");
    }
    const rosterMember = localDemoStore.getWorkforceMemberById(params.workforceId);
    if (!rosterMember || rosterMember.organization_id !== params.organizationId || rosterMember.status !== "active") {
      throw new AppError(
        "Forbidden: Only active, consented workers on your organization's roster can be assigned to projects.",
        403,
        "WORKER_NOT_ON_ORG_ROSTER"
      );
    }
    const existingAssigns = localDemoStore.listProjectCrewAssignments(project.id);
    if (existingAssigns.some((a) => a.workforce_id === rosterMember.id)) {
      throw new AppError("This worker is already assigned to this project.", 409, "DUPLICATE_CREW_ASSIGNMENT");
    }

    const saved: DemoProjectCrewAssignmentRecord = localDemoStore.saveProjectCrewAssignment({
      id: `assign-${crypto.randomUUID().slice(0, 12)}`,
      project_id: project.id,
      organization_id: params.organizationId,
      workforce_id: rosterMember.id,
      worker_profile_id: rosterMember.worker_profile_id,
      assigned_by: params.assignedBy,
      assigned_role: params.assignedRole.trim(),
      start_date: params.startDate || new Date().toISOString().split("T")[0],
      end_date: params.endDate || null,
      status: "active",
      created_at: new Date().toISOString(),
    });

    const w = resolveDemoWorkerProfileDetails(rosterMember.worker_profile_id);
    if (w.userId) {
      localDemoStore.createNotification({
        user_id: w.userId,
        type: "system_notice",
        title: `Assigned to project: ${project.title}`,
        body: `Role: ${saved.assigned_role} at ${project.location} (starting ${saved.start_date}).`,
        action_url: "/dashboard",
      });
    }

    return {
      id: saved.id,
      project_id: saved.project_id,
      workforce_id: saved.workforce_id,
      worker_profile_id: saved.worker_profile_id,
      workerName: w.fullName,
      workerTrade: w.trade,
      assigned_role: saved.assigned_role,
      start_date: saved.start_date,
      end_date: saved.end_date,
      status: saved.status,
    };
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findContractorOrgById(params.organizationId)) {
    return runLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Project crew database unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return runLocal();
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { data: project } = await supabase
      .from("contractor_projects")
      .select("id, organization_id, status")
      .eq("id", params.projectId)
      .eq("organization_id", params.organizationId)
      .maybeSingle();

    if (!project) throw new AppError("Project not found or inaccessible.", 404, "NOT_FOUND");

    const { data: rosterMember } = await supabase
      .from("contractor_workforce")
      .select("id, worker_profile_id, status")
      .eq("id", params.workforceId)
      .eq("organization_id", params.organizationId)
      .eq("status", "active")
      .maybeSingle();

    if (!rosterMember) {
      throw new AppError(
        "Forbidden: Workforce member does not belong to this organization's active consented roster.",
        403,
        "WORKER_NOT_ON_ORG_ROSTER"
      );
    }

    const { data: assignment, error } = await supabase
      .from("project_crew_assignments")
      .insert({
        project_id: params.projectId,
        workforce_id: params.workforceId,
        assigned_by: params.assignedBy,
        assigned_role: params.assignedRole.trim(),
        start_date: params.startDate || new Date().toISOString().split("T")[0],
        end_date: params.endDate || null,
        status: "active",
      })
      .select("*")
      .single();

    if (error || !assignment) throw error;
    return {
      id: assignment.id,
      project_id: assignment.project_id,
      workforce_id: assignment.workforce_id,
      worker_profile_id: rosterMember.worker_profile_id,
      workerName: "Assigned Worker",
      workerTrade: params.assignedRole,
      assigned_role: assignment.assigned_role,
      start_date: assignment.start_date,
      end_date: assignment.end_date,
      status: assignment.status,
    };
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return runLocal();
    }
    throw new AppError("Could not assign crew member to project.", 503, "DATABASE_UNAVAILABLE");
  }
}

export async function listProjectCrew(organizationId: string, projectId: string): Promise<ProjectCrewMemberView[]> {
  const runLocal = (): ProjectCrewMemberView[] => {
    const project = localDemoStore.getContractorProjectById(projectId);
    if (!project || project.organization_id !== organizationId) {
      throw new AppError("Project not found or inaccessible.", 404, "NOT_FOUND");
    }
    return localDemoStore.listProjectCrewAssignments(projectId).map((a) => {
      const w = resolveDemoWorkerProfileDetails(a.worker_profile_id);
      return {
        id: a.id,
        project_id: a.project_id,
        workforce_id: a.workforce_id,
        worker_profile_id: a.worker_profile_id,
        workerName: w.fullName,
        workerTrade: w.trade,
        assigned_role: a.assigned_role,
        start_date: a.start_date,
        end_date: a.end_date,
        status: a.status,
      };
    });
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findContractorOrgById(organizationId)) {
    return runLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Project crew database unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return runLocal();
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { data: project } = await supabase
      .from("contractor_projects")
      .select("id")
      .eq("id", projectId)
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (!project) throw new AppError("Project not found or inaccessible.", 404, "NOT_FOUND");

    const { data: assignments, error } = await supabase
      .from("project_crew_assignments")
      .select(`
        id, project_id, workforce_id, assigned_role, start_date, end_date, status,
        contractor_workforce!inner (
          id, worker_profile_id,
          worker_profiles ( id, headline, profiles ( full_name ) )
        )
      `)
      .eq("project_id", projectId);
    if (error) throw error;

    return (assignments || []).map((a: any) => ({
      id: a.id,
      project_id: a.project_id,
      workforce_id: a.workforce_id,
      worker_profile_id: a.contractor_workforce?.worker_profile_id || "",
      workerName: a.contractor_workforce?.worker_profiles?.profiles?.full_name || "Crew Member",
      workerTrade: a.contractor_workforce?.worker_profiles?.headline || "Trade Specialist",
      assigned_role: a.assigned_role,
      start_date: a.start_date,
      end_date: a.end_date,
      status: a.status,
    }));
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return runLocal();
    }
    throw new AppError("Could not load project crew.", 503, "DATABASE_UNAVAILABLE");
  }
}

export async function releaseProjectCrew(
  organizationId: string,
  projectId: string,
  assignmentId: string
): Promise<void> {
  const runLocal = () => {
    const project = localDemoStore.getContractorProjectById(projectId);
    if (!project || project.organization_id !== organizationId) {
      throw new AppError("Project not found or inaccessible.", 404, "NOT_FOUND");
    }
    const released = localDemoStore.releaseProjectCrewAssignment(projectId, assignmentId);
    if (!released) throw new AppError("Crew assignment not found.", 404, "NOT_FOUND");
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findContractorOrgById(organizationId)) {
    runLocal();
    return;
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Project crew database unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    runLocal();
    return;
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { data: project } = await supabase
      .from("contractor_projects")
      .select("id")
      .eq("id", projectId)
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (!project) throw new AppError("Project not found or inaccessible.", 404, "NOT_FOUND");

    const { error } = await supabase
      .from("project_crew_assignments")
      .delete()
      .eq("id", assignmentId)
      .eq("project_id", projectId);
    if (error) throw error;
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      runLocal();
      return;
    }
    throw new AppError("Could not release crew member.", 503, "DATABASE_UNAVAILABLE");
  }
}

/**
 * Organization job opportunities & applicant management.
 */
export async function listOrganizationOpportunities(
  organizationId: string
): Promise<ContractorOpportunityView[]> {
  const listLocal = (): ContractorOpportunityView[] => {
    const org = localDemoStore.findContractorOrgById(organizationId);
    return localDemoStore.listOrganizationOpportunities(organizationId).map((opp) => ({
      ...opp,
      organizationName: org?.company_name || "Contracting Firm",
      applications: localDemoStore.listApplicationsByOpportunity(opp.id).map((app) => {
        const w = resolveDemoWorkerProfileDetails(app.worker_profile_id);
        return {
          id: app.id,
          opportunity_id: app.opportunity_id,
          worker_profile_id: app.worker_profile_id,
          workerName: w.fullName,
          workerTrade: w.trade,
          workerCity: w.city,
          match_score: app.match_score,
          status: app.status,
          worker_consent_given: app.worker_consent_given,
          applied_at: app.applied_at,
        };
      }),
    }));
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findContractorOrgById(organizationId)) {
    return listLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Opportunities database unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return listLocal();
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("workforce_opportunities")
      .select("*, worker_opportunity_applications(*, worker_profiles(id, city, headline, profiles(full_name)))")
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: false });
    if (error) throw error;

    return (data || []).map((opp: any) => ({
      id: opp.id,
      organization_id: opp.organization_id,
      region_id: opp.region_id,
      title: opp.title,
      trade_category: opp.trade_category,
      required_skills: opp.required_skills || [],
      location_district: opp.location_district,
      location_pincode: opp.location_pincode || null,
      expected_duration_days: opp.expected_duration_days || 7,
      daily_wage_range_min: opp.daily_wage_range_min ?? null,
      daily_wage_range_max: opp.daily_wage_range_max ?? null,
      payment_terms: opp.payment_terms || "Direct wage settlement (₹0.00 platform commission)",
      status: opp.status || "open",
      created_at: opp.created_at,
      applications: (opp.worker_opportunity_applications || []).map((app: any) => ({
        id: app.id,
        opportunity_id: app.opportunity_id,
        worker_profile_id: app.worker_profile_id,
        workerName: app.worker_profiles?.profiles?.full_name || "Applicant",
        workerTrade: app.worker_profiles?.headline || opp.trade_category,
        workerCity: app.worker_profiles?.city || opp.location_district,
        match_score: Number(app.match_score || 0),
        status: app.status || "applied",
        worker_consent_given: Boolean(app.worker_consent_given),
        applied_at: app.applied_at,
      })),
    }));
  } catch (err: unknown) {
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return listLocal();
    }
    throw new AppError("Could not load contractor opportunities.", 503, "DATABASE_UNAVAILABLE");
  }
}

export async function createOrganizationOpportunity(params: {
  organizationId: string;
  regionId: string;
  title: string;
  tradeCategory: string;
  requiredSkills: string[];
  locationDistrict: string;
  locationPincode?: string | null;
  expectedDurationDays: number;
  dailyWageMin?: number | null;
  dailyWageMax?: number | null;
  paymentTerms: string;
}): Promise<ContractorOpportunityView> {
  const persistLocal = (): ContractorOpportunityView => {
    const nowIso = new Date().toISOString();
    const org = localDemoStore.findContractorOrgById(params.organizationId);
    const saved: DemoWorkforceOpportunityRecord = localDemoStore.saveWorkforceOpportunity({
      id: `opp-${crypto.randomUUID().slice(0, 12)}`,
      organization_id: params.organizationId,
      region_id: params.regionId,
      title: params.title.trim(),
      trade_category: params.tradeCategory.trim(),
      required_skills: params.requiredSkills,
      location_district: params.locationDistrict.trim(),
      location_pincode: params.locationPincode || null,
      expected_duration_days: params.expectedDurationDays,
      daily_wage_range_min: params.dailyWageMin ?? null,
      daily_wage_range_max: params.dailyWageMax ?? null,
      payment_terms: params.paymentTerms,
      status: "open",
      created_at: nowIso,
      updated_at: nowIso,
    });
    return {
      ...saved,
      organizationName: org?.company_name || "Contracting Firm",
      applications: [],
    };
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findContractorOrgById(params.organizationId)) {
    return persistLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Opportunities database unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return persistLocal();
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("workforce_opportunities")
      .insert({
        organization_id: params.organizationId,
        region_id: params.regionId,
        title: params.title.trim(),
        trade_category: params.tradeCategory.trim(),
        required_skills: params.requiredSkills,
        location_district: params.locationDistrict.trim(),
        location_pincode: params.locationPincode || null,
        expected_duration_days: params.expectedDurationDays,
        daily_wage_range_min: params.dailyWageMin ?? null,
        daily_wage_range_max: params.dailyWageMax ?? null,
        payment_terms: params.paymentTerms,
        status: "open",
      })
      .select("*")
      .single();
    if (error || !data) throw error;
    return {
      ...data,
      required_skills: data.required_skills || [],
      expected_duration_days: data.expected_duration_days || 7,
      payment_terms: data.payment_terms || params.paymentTerms,
      status: (data.status as ContractorOpportunityView["status"]) || "open",
      applications: [],
    };
  } catch (err: unknown) {
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return persistLocal();
    }
    throw new AppError("Could not publish workforce opportunity.", 503, "DATABASE_UNAVAILABLE");
  }
}

export async function updateOrganizationOpportunityOrApplication(params: {
  organizationId: string;
  opportunityId: string;
  status?: "open" | "matching" | "filled" | "closed";
  applicationId?: string;
  applicationStatus?: "shortlisted" | "accepted" | "rejected";
}): Promise<{ opportunity: ContractorOpportunityView }> {
  const runLocal = (): { opportunity: ContractorOpportunityView } => {
    const opp = localDemoStore.getWorkforceOpportunityById(params.opportunityId);
    if (!opp || opp.organization_id !== params.organizationId) {
      throw new AppError("Opportunity not found or inaccessible.", 404, "NOT_FOUND");
    }
    if (params.status) {
      localDemoStore.saveWorkforceOpportunity({
        ...opp,
        status: params.status,
        updated_at: new Date().toISOString(),
      });
    }
    if (params.applicationId && params.applicationStatus) {
      const app = localDemoStore.getOpportunityApplicationById(params.applicationId);
      if (!app || app.opportunity_id !== opp.id) {
        throw new AppError("Application not found on this opportunity.", 404, "NOT_FOUND");
      }
      localDemoStore.saveOpportunityApplication({
        ...app,
        status: params.applicationStatus,
        updated_at: new Date().toISOString(),
      });
      const wp = localDemoStore.findWorkerProfileBySlugOrId(app.worker_profile_id);
      if (wp?.user_id) {
        localDemoStore.createNotification({
          user_id: wp.user_id,
          type: "system_notice",
          title: `Application ${params.applicationStatus}: ${opp.title}`,
          body: `Your application for ${opp.title} (${opp.location_district}) was marked ${params.applicationStatus}.`,
          action_url: "/dashboard",
        });
      }
    }
    const all = localDemoStore.listOrganizationOpportunities(params.organizationId);
    const updated = all.find((o) => o.id === opp.id)!;
    const org = localDemoStore.findContractorOrgById(params.organizationId);
    return {
      opportunity: {
        ...updated,
        organizationName: org?.company_name || "Contracting Firm",
        applications: localDemoStore.listApplicationsByOpportunity(updated.id).map((app) => {
          const w = resolveDemoWorkerProfileDetails(app.worker_profile_id);
          return {
            id: app.id,
            opportunity_id: app.opportunity_id,
            worker_profile_id: app.worker_profile_id,
            workerName: w.fullName,
            workerTrade: w.trade,
            workerCity: w.city,
            match_score: app.match_score,
            status: app.status,
            worker_consent_given: app.worker_consent_given,
            applied_at: app.applied_at,
          };
        }),
      },
    };
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findContractorOrgById(params.organizationId)) {
    return runLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Opportunities database unavailable.", 503, "DATABASE_UNAVAILABLE");
    }
    return runLocal();
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { data: opp } = await supabase
      .from("workforce_opportunities")
      .select("id")
      .eq("id", params.opportunityId)
      .eq("organization_id", params.organizationId)
      .maybeSingle();
    if (!opp) throw new AppError("Opportunity not found or inaccessible.", 404, "NOT_FOUND");

    if (params.status) {
      await supabase
        .from("workforce_opportunities")
        .update({ status: params.status })
        .eq("id", params.opportunityId)
        .eq("organization_id", params.organizationId);
    }

    if (params.applicationId && params.applicationStatus) {
      await supabase
        .from("worker_opportunity_applications")
        .update({ status: params.applicationStatus })
        .eq("id", params.applicationId)
        .eq("opportunity_id", params.opportunityId);
    }

    const refreshed = await listOrganizationOpportunities(params.organizationId);
    const match = refreshed.find((o) => o.id === params.opportunityId);
    if (!match) throw new AppError("Opportunity not found.", 404, "NOT_FOUND");
    return { opportunity: match };
  } catch (err: unknown) {
    if (err instanceof AppError) throw err;
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return runLocal();
    }
    throw new AppError("Could not update opportunity.", 503, "DATABASE_UNAVAILABLE");
  }
}

/**
 * Aggregates complete, real-data contractor dashboard payload for an owner or active team member.
 */
export async function getContractorDashboardData(userId: string): Promise<ContractorDashboardData | null> {
  const access = await resolveContractorAccess(userId);
  if (!access) {
    return null;
  }

  const { organization: org, memberRole, entitlements } = access;
  const plan = CONTRACTOR_PLANS[entitlements.effectiveTier];

  const [workforce, projects, teamMembers, opportunities, billingHistory] = await Promise.all([
    getContractorWorkforce(org.id),
    getContractorProjects(org.id),
    listContractorTeamMembers(org.id),
    listOrganizationOpportunities(org.id),
    getOrganizationBillingHistory(org.id),
  ]);

  // Fetch invitation counts cleanly without creating circular imports
  const rawInvitations = isDemoPersistenceAllowed()
    ? localDemoStore.listOrganizationInvitations(org.id)
    : [];

  const analytics = computeRealWorkforceAnalytics({
    entitlements,
    roster: workforce.map((w) => ({
      status: w.status,
      daily_wage_rate: w.daily_wage_rate,
      availabilityStatus: w.worker.availabilityStatus,
    })),
    invitations: rawInvitations,
    projects,
    opportunities,
    billingHistory,
  });

  const activeWorkforce = workforce.filter((w) => w.status === "active");
  const activeProjects = projects.filter(
    (p) => p.status === "in_progress" || p.status === "planning"
  );

  return {
    organization: org,
    memberRole,
    entitlements,
    plan,
    workforceCount: activeWorkforce.length,
    activeProjectsCount: activeProjects.length,
    rosterUsagePercent: analytics.rosterUsagePercent,
    workforce,
    projects,
    teamMembers,
    opportunities,
    billingHistory,
    analytics,
  };
}
