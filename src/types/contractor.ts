import {
  ContractorOrganization,
  ContractorWorkforce,
  ContractorProject,
  SubscriptionOrder,
} from "./database.types";

export type SubscriptionTier = "starter" | "pro" | "business";
export type ContractorMemberRole = "owner" | "manager" | "supervisor" | "viewer";

export interface PlanFeature {
  name: string;
  included: boolean;
  notes?: string;
}

export interface SubscriptionPlanDetails {
  tier: SubscriptionTier;
  name: string;
  priceMonthlyInr: number;
  priceAnnualInr: number;
  maxRosterWorkers: number;
  maxActiveProjects: number;
  maxTeamMembers: number;
  features: string[];
  recommended?: boolean;
}

export const CONTRACTOR_PLANS: Record<SubscriptionTier, SubscriptionPlanDetails> = {
  starter: {
    tier: "starter",
    name: "Contractor Starter",
    priceMonthlyInr: 0,
    priceAnnualInr: 0,
    maxRosterWorkers: 5,
    maxActiveProjects: 3,
    maxTeamMembers: 1,
    features: [
      "Up to 5 active consented roster members",
      "Up to 3 active project deployments",
      "Two-sided worker invitations with expiry & revocation",
      "Public worker credential verification (₹0.00 worker commission)",
    ],
  },
  pro: {
    tier: "pro",
    name: "Contractor Pro",
    priceMonthlyInr: 999,
    priceAnnualInr: 9990,
    maxRosterWorkers: 25,
    maxActiveProjects: 15,
    maxTeamMembers: 5,
    recommended: true,
    features: [
      "Up to 25 active consented roster members",
      "Up to 15 active projects with crew allocation & staffing fill tracking",
      "Up to 5 role-based team seats (Manager, Supervisor, Viewer)",
      "Opportunity posting & applicant consent tracking",
      "GST billing ledger & priority Guwahati/Shillong support",
    ],
  },
  business: {
    tier: "business",
    name: "Contractor Business",
    priceMonthlyInr: 2999,
    priceAnnualInr: 29990,
    maxRosterWorkers: 100,
    maxActiveProjects: 250,
    maxTeamMembers: 25,
    features: [
      "Up to 100 active consented roster members",
      "Multi-site projects & 25 role-based supervisor/manager seats",
      "Full workforce analytics & availability breakdown",
      "Zero-commission direct wage settlement tracking",
      "Dedicated contractor onboarding & enterprise support",
    ],
  },
};

export interface WorkforceMemberWithDetails extends ContractorWorkforce {
  worker: {
    id: string;
    fullName: string;
    phoneMasked: string;
    trade: string;
    city: string;
    availabilityStatus?: "available" | "on_site" | "unavailable";
    kaamscore: number;
    kaamscoreLevel: number;
    aadhaarVerified: boolean;
    digilockerLinked: boolean;
    avatarUrl?: string | null;
    slug: string;
  };
}

export interface ProjectStaffingRequirement {
  trade: string;
  count: number;
  dailyWageEstimate?: number | null;
}

export interface ProjectCrewMemberView {
  id: string;
  project_id: string;
  workforce_id: string;
  worker_profile_id: string;
  workerName: string;
  workerTrade: string;
  assigned_role: string;
  start_date: string;
  end_date: string | null;
  status: string;
}

export interface ContractorProjectWithCrew extends ContractorProject {
  crew?: ProjectCrewMemberView[];
  assignedCrewCount?: number;
}

export interface ContractorTeamMemberView {
  id: string;
  organization_id: string;
  user_id: string;
  fullName: string;
  phoneMasked: string;
  member_role: ContractorMemberRole;
  status: "active" | "revoked";
  created_at: string;
}

export interface OpportunityApplicationView {
  id: string;
  opportunity_id: string;
  worker_profile_id: string;
  workerName: string;
  workerTrade: string;
  workerCity: string;
  match_score: number;
  status: "applied" | "shortlisted" | "accepted" | "rejected";
  worker_consent_given: boolean;
  applied_at: string;
}

export interface ContractorOpportunityView {
  id: string;
  organization_id: string;
  organizationName?: string;
  region_id: string;
  title: string;
  trade_category: string;
  required_skills: string[];
  location_district: string;
  location_pincode: string | null;
  expected_duration_days: number;
  daily_wage_range_min: number | null;
  daily_wage_range_max: number | null;
  payment_terms: string;
  status: "open" | "matching" | "filled" | "closed";
  created_at: string;
  applications: OpportunityApplicationView[];
}

export interface ContractorAnalyticsSummary {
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

export interface ContractorDashboardData {
  organization: ContractorOrganization;
  memberRole: ContractorMemberRole;
  entitlements: {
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
  };
  plan: SubscriptionPlanDetails;
  workforceCount: number;
  activeProjectsCount: number;
  rosterUsagePercent: number;
  workforce: WorkforceMemberWithDetails[];
  projects: ContractorProjectWithCrew[];
  teamMembers?: ContractorTeamMemberView[];
  opportunities?: ContractorOpportunityView[];
  billingHistory?: SubscriptionOrder[];
  analytics?: ContractorAnalyticsSummary;
}
