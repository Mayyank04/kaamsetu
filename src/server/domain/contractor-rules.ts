/**
 * KAAMSETU — Pure Contractor Ecosystem Domain Rules
 *
 * Framework-agnostic, repository-agnostic business invariants:
 * 1. Role-based organization permissions (`owner`, `manager`, `supervisor`, `viewer`)
 * 2. Subscription entitlement resolution (failed/expired/cancelled subscriptions fall back to Starter limits)
 * 3. Project lifecycle state machine
 * 4. Real-data workforce & financial analytics aggregation (permanent ₹0.00 wage commission)
 */

import { ContractorOrganization, ContractorProject, SubscriptionOrder } from "@/types/database.types";
import type { SubscriptionTier } from "@/types/contractor";

export type ContractorMemberRole = "owner" | "manager" | "supervisor" | "viewer";

export type ContractorPermission =
  | "org:read"
  | "org:update"
  | "team:read"
  | "team:manage"
  | "billing:read"
  | "billing:manage"
  | "workforce:read"
  | "workforce:invite"
  | "workforce:remove"
  | "projects:read"
  | "projects:write"
  | "crew:assign"
  | "opportunities:read"
  | "opportunities:write";

const ROLE_PERMISSIONS: Record<ContractorMemberRole, ReadonlySet<ContractorPermission>> = {
  owner: new Set<ContractorPermission>([
    "org:read",
    "org:update",
    "team:read",
    "team:manage",
    "billing:read",
    "billing:manage",
    "workforce:read",
    "workforce:invite",
    "workforce:remove",
    "projects:read",
    "projects:write",
    "crew:assign",
    "opportunities:read",
    "opportunities:write",
  ]),
  manager: new Set<ContractorPermission>([
    "org:read",
    "team:read",
    "billing:read",
    "workforce:read",
    "workforce:invite",
    "workforce:remove",
    "projects:read",
    "projects:write",
    "crew:assign",
    "opportunities:read",
    "opportunities:write",
  ]),
  supervisor: new Set<ContractorPermission>([
    "org:read",
    "team:read",
    "workforce:read",
    "projects:read",
    "projects:write",
    "crew:assign",
    "opportunities:read",
  ]),
  viewer: new Set<ContractorPermission>([
    "org:read",
    "team:read",
    "workforce:read",
    "projects:read",
    "opportunities:read",
  ]),
};

export function hasContractorPermission(
  role: ContractorMemberRole | string,
  permission: ContractorPermission
): boolean {
  const normalized = normalizeContractorRole(role);
  return ROLE_PERMISSIONS[normalized]?.has(permission) ?? false;
}

export function normalizeContractorRole(role?: string | null): ContractorMemberRole {
  if (role === "owner" || role === "manager" || role === "supervisor" || role === "viewer") {
    return role;
  }
  if (role === "finance_admin") return "manager";
  if (role === "project_supervisor" || role === "site_thekedaar") return "supervisor";
  return "viewer";
}

export interface EffectiveEntitlements {
  declaredTier: SubscriptionTier;
  effectiveTier: SubscriptionTier;
  subscriptionStatus: ContractorOrganization["subscription_status"];
  isPaidActive: boolean;
  isExpired: boolean;
  maxRosterWorkers: number;
  maxActiveProjects: number;
  maxTeamMembers: number;
  canManageTeam: boolean;
  statusNote: string;
}

export const TIER_ENTITLEMENTS: Record<
  SubscriptionTier,
  { maxRosterWorkers: number; maxActiveProjects: number; maxTeamMembers: number }
> = {
  starter: {
    maxRosterWorkers: 5,
    maxActiveProjects: 3,
    maxTeamMembers: 1,
  },
  pro: {
    maxRosterWorkers: 25,
    maxActiveProjects: 15,
    maxTeamMembers: 5,
  },
  business: {
    maxRosterWorkers: 100,
    maxActiveProjects: 250,
    maxTeamMembers: 25,
  },
};

/**
 * Computes authoritative server-side entitlements for an organization.
 * CRITICAL INVARIANT: Any past_due, cancelled, or expired paid subscription
 * immediately drops back to Starter limits so failed payments can NEVER bypass entitlements.
 */
export function resolveEffectiveEntitlements(
  org: Pick<
    ContractorOrganization,
    "subscription_tier" | "subscription_status" | "subscription_expires_at" | "max_roster_workers"
  >,
  nowMs: number = Date.now()
): EffectiveEntitlements {
  const declaredTier: SubscriptionTier =
    org.subscription_tier === "pro" || org.subscription_tier === "business"
      ? org.subscription_tier
      : "starter";

  const expiresMs = org.subscription_expires_at ? Date.parse(org.subscription_expires_at) : null;
  const isExpired =
    declaredTier !== "starter" && expiresMs !== null && !Number.isNaN(expiresMs) && expiresMs < nowMs;

  const isStatusValid =
    org.subscription_status === "active" || org.subscription_status === "trialing";

  const isPaidActive = declaredTier !== "starter" && isStatusValid && !isExpired;
  const effectiveTier: SubscriptionTier = isPaidActive ? declaredTier : "starter";
  const limits = TIER_ENTITLEMENTS[effectiveTier];

  let statusNote = "Free Starter tier active (up to 5 crew members, 3 active projects).";
  if (declaredTier !== "starter") {
    if (isExpired) {
      statusNote = `Your ${declaredTier.toUpperCase()} plan expired. Paid entitlements paused and reverted to Starter limits until renewal.`;
    } else if (org.subscription_status === "past_due") {
      statusNote = `Payment past due on ${declaredTier.toUpperCase()} plan. Paid entitlements suspended until payment is verified.`;
    } else if (org.subscription_status === "cancelled") {
      statusNote = `Subscription cancelled. Reverted to free Starter limits (worker identities remain unaffected).`;
    } else {
      statusNote = `${declaredTier.toUpperCase()} plan active (${limits.maxRosterWorkers} roster capacity, ${limits.maxTeamMembers} team seats).`;
    }
  }

  return {
    declaredTier,
    effectiveTier,
    subscriptionStatus: org.subscription_status,
    isPaidActive,
    isExpired,
    maxRosterWorkers: limits.maxRosterWorkers,
    maxActiveProjects: limits.maxActiveProjects,
    maxTeamMembers: limits.maxTeamMembers,
    canManageTeam: limits.maxTeamMembers > 1,
    statusNote,
  };
}

export type ProjectLifecycleStatus =
  | "planning"
  | "in_progress"
  | "on_hold"
  | "completed"
  | "cancelled";

export function validateProjectStatusTransition(
  current: ProjectLifecycleStatus,
  target: ProjectLifecycleStatus
): { allowed: boolean; reason?: string } {
  if (current === target) return { allowed: true };
  if (current === "completed") {
    return { allowed: false, reason: "Completed projects cannot be reopened." };
  }
  if (current === "cancelled") {
    return { allowed: false, reason: "Cancelled projects cannot be reopened." };
  }

  const allowedMap: Record<ProjectLifecycleStatus, ProjectLifecycleStatus[]> = {
    planning: ["in_progress", "on_hold", "cancelled"],
    in_progress: ["on_hold", "completed", "cancelled"],
    on_hold: ["in_progress", "cancelled"],
    completed: [],
    cancelled: [],
  };

  if (!allowedMap[current]?.includes(target)) {
    return {
      allowed: false,
      reason: `Cannot move project directly from '${current}' to '${target}'.`,
    };
  }
  return { allowed: true };
}

export interface RealWorkforceAnalytics {
  activeRosterCount: number;
  maxRosterWorkers: number;
  rosterUsagePercent: number;
  availabilityBreakdown: {
    available: number;
    on_site: number;
    unavailable: number;
  };
  invitationStats: {
    pending: number;
    accepted: number;
    rejected: number;
    revoked: number;
    expired: number;
  };
  projectStats: {
    total: number;
    planning: number;
    in_progress: number;
    on_hold: number;
    completed: number;
    cancelled: number;
    totalRequiredHeadcount: number;
    assignedHeadcount: number;
    staffingFillRatePercent: number;
  };
  opportunityStats: {
    openCount: number;
    totalApplications: number;
    shortlistedCount: number;
    acceptedCount: number;
  };
  financialSummary: {
    totalDailyWageCommitmentInr: number;
    platformWageCommissionInr: 0;
    totalSubscriptionSpendInr: number;
    capturedOrdersCount: number;
    failedOrdersCount: number;
  };
}

export function computeRealWorkforceAnalytics(input: {
  entitlements: EffectiveEntitlements;
  roster: Array<{
    status: string;
    daily_wage_rate: number | null;
    availabilityStatus?: string;
  }>;
  invitations: Array<{ status: string }>;
  projects: Array<
    Pick<ContractorProject, "status" | "staffing_requirements"> & {
      assignedCrewCount?: number;
    }
  >;
  opportunities: Array<{
    status: string;
    applications?: Array<{ status: string }>;
  }>;
  billingHistory: Array<Pick<SubscriptionOrder, "status" | "total_amount">>;
}): RealWorkforceAnalytics {
  const activeRoster = input.roster.filter((r) => r.status === "active");
  const maxRoster = Math.max(1, input.entitlements.maxRosterWorkers);

  const availabilityBreakdown = { available: 0, on_site: 0, unavailable: 0 };
  let totalDailyWageCommitmentInr = 0;

  for (const member of activeRoster) {
    if (member.availabilityStatus === "on_site") availabilityBreakdown.on_site += 1;
    else if (member.availabilityStatus === "unavailable") availabilityBreakdown.unavailable += 1;
    else availabilityBreakdown.available += 1;
    totalDailyWageCommitmentInr += Number(member.daily_wage_rate || 0);
  }

  const invitationStats = { pending: 0, accepted: 0, rejected: 0, revoked: 0, expired: 0 };
  for (const inv of input.invitations) {
    if (inv.status === "pending") invitationStats.pending += 1;
    else if (inv.status === "accepted") invitationStats.accepted += 1;
    else if (inv.status === "rejected") invitationStats.rejected += 1;
    else if (inv.status === "revoked" || inv.status === "cancelled") invitationStats.revoked += 1;
    else if (inv.status === "expired") invitationStats.expired += 1;
  }

  const projectStats = {
    total: input.projects.length,
    planning: 0,
    in_progress: 0,
    on_hold: 0,
    completed: 0,
    cancelled: 0,
    totalRequiredHeadcount: 0,
    assignedHeadcount: 0,
    staffingFillRatePercent: 0,
  };

  for (const proj of input.projects) {
    if (proj.status === "planning") projectStats.planning += 1;
    else if (proj.status === "in_progress") projectStats.in_progress += 1;
    else if (proj.status === "on_hold") projectStats.on_hold += 1;
    else if (proj.status === "completed") projectStats.completed += 1;
    else if (proj.status === "cancelled") projectStats.cancelled += 1;

    if (proj.status !== "cancelled") {
      const reqs = Array.isArray(proj.staffing_requirements)
        ? (proj.staffing_requirements as Array<{ count?: number }>)
        : [];
      for (const r of reqs) {
        projectStats.totalRequiredHeadcount += Math.max(0, Number(r.count || 0));
      }
      projectStats.assignedHeadcount += Math.max(0, Number(proj.assignedCrewCount || 0));
    }
  }
  projectStats.staffingFillRatePercent =
    projectStats.totalRequiredHeadcount > 0
      ? Math.min(
          100,
          Math.round((projectStats.assignedHeadcount / projectStats.totalRequiredHeadcount) * 100)
        )
      : 0;

  let openCount = 0;
  let totalApplications = 0;
  let shortlistedCount = 0;
  let acceptedCount = 0;
  for (const opp of input.opportunities) {
    if (opp.status === "open" || opp.status === "matching") openCount += 1;
    for (const app of opp.applications || []) {
      totalApplications += 1;
      if (app.status === "shortlisted") shortlistedCount += 1;
      else if (app.status === "accepted") acceptedCount += 1;
    }
  }

  let totalSubscriptionSpendInr = 0;
  let capturedOrdersCount = 0;
  let failedOrdersCount = 0;
  for (const ord of input.billingHistory) {
    if (ord.status === "captured") {
      capturedOrdersCount += 1;
      totalSubscriptionSpendInr += Number(ord.total_amount || 0);
    } else if (ord.status === "failed") {
      failedOrdersCount += 1;
    }
  }

  return {
    activeRosterCount: activeRoster.length,
    maxRosterWorkers: maxRoster,
    rosterUsagePercent: Math.min(100, Math.round((activeRoster.length / maxRoster) * 100)),
    availabilityBreakdown,
    invitationStats,
    projectStats,
    opportunityStats: {
      openCount,
      totalApplications,
      shortlistedCount,
      acceptedCount,
    },
    financialSummary: {
      totalDailyWageCommitmentInr,
      platformWageCommissionInr: 0,
      totalSubscriptionSpendInr: Math.round(totalSubscriptionSpendInr * 100) / 100,
      capturedOrdersCount,
      failedOrdersCount,
    },
  };
}
