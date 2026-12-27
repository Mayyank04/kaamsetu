"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  Users,
  Briefcase,
  Building2,
  Plus,
  Search,
  ShieldCheck,
  CreditCard,
  BarChart3,
  UserPlus,
  Trash2,
  Check,
  X,
  RefreshCw,
  AlertTriangle,
  ExternalLink,
  Megaphone,
  UserCog,
} from "lucide-react";
import { toast } from "sonner";
import {
  ContractorDashboardData,
  CONTRACTOR_PLANS,
  ContractorMemberRole,
  ContractorOpportunityView,
  ContractorProjectWithCrew,
  ContractorTeamMemberView,
  ProjectStaffingRequirement,
  SubscriptionTier,
} from "@/types/contractor";
import {
  BillingCycle,
  calculateBillingBreakdown,
} from "@/features/contractors/services/billing-calculator";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";

type DashboardTab =
  | "overview"
  | "workforce"
  | "projects"
  | "opportunities"
  | "team"
  | "billing";

interface ContractorDashboardViewProps {
  initialData: ContractorDashboardData | null;
  userFullName?: string;
}

interface InvitationItem {
  id: string;
  organization_id: string;
  worker_profile_id: string;
  workerName: string;
  workerTrade: string;
  proposed_role: string;
  proposed_daily_wage: number | null;
  message: string | null;
  status: string;
  expires_at: string;
  created_at: string;
}

interface DiscoveredWorker {
  id: string;
  slug: string;
  fullName: string;
  occupation: string;
  city: string;
  state: string;
  availabilityStatus: string;
  phoneVerificationStatus?: string;
  kaamscore?: number;
  dailyRate?: number | null;
}

const BUSINESS_TYPES = [
  { value: "proprietorship", label: "Proprietorship" },
  { value: "partnership", label: "Partnership Firm" },
  { value: "private_limited", label: "Private Limited" },
  { value: "llp", label: "LLP" },
  { value: "individual", label: "Independent Contractor" },
] as const;

const ROLE_LABELS: Record<ContractorMemberRole, string> = {
  owner: "Owner",
  manager: "Manager",
  supervisor: "Site Supervisor",
  viewer: "Viewer",
};

const ROLE_SUMMARIES: Record<ContractorMemberRole, string> = {
  owner: "Full organization control, team seats, billing, workforce, projects, and opportunities.",
  manager: "Can invite/remove workers, manage projects, crew, and opportunities, and view billing.",
  supervisor: "Can manage projects and assign or release consented roster members.",
  viewer: "Read-only access to roster, projects, and open trade opportunities.",
};

function canRolePerform(
  role: ContractorMemberRole,
  action:
    | "org:update"
    | "team:manage"
    | "billing:read"
    | "billing:manage"
    | "workforce:invite"
    | "workforce:remove"
    | "projects:write"
    | "crew:assign"
    | "opportunities:write"
): boolean {
  if (role === "owner") return true;
  if (role === "manager") {
    return (
      action === "billing:read" ||
      action === "workforce:invite" ||
      action === "workforce:remove" ||
      action === "projects:write" ||
      action === "crew:assign" ||
      action === "opportunities:write"
    );
  }
  if (role === "supervisor") {
    return action === "projects:write" || action === "crew:assign";
  }
  return false;
}

export function ContractorDashboardView({
  initialData,
  userFullName,
}: ContractorDashboardViewProps) {
  const [data, setData] = useState<ContractorDashboardData | null>(initialData);
  const [activeTab, setActiveTab] = useState<DashboardTab>("overview");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Organization setup form (when logged-in contractor has no organization yet)
  const [setupCompanyName, setSetupCompanyName] = useState("");
  const [setupBusinessType, setSetupBusinessType] = useState<string>("proprietorship");
  const [setupCity, setSetupCity] = useState("Guwahati");
  const [setupState, setSetupState] = useState("Assam");
  const [setupGstin, setSetupGstin] = useState("");
  const [isCreatingOrg, setIsCreatingOrg] = useState(false);

  // Organization edit form
  const [orgEditName, setOrgEditName] = useState(initialData?.organization.company_name || "");
  const [orgEditType, setOrgEditType] = useState<string>(
    initialData?.organization.business_type || "proprietorship"
  );
  const [orgEditCity, setOrgEditCity] = useState(initialData?.organization.operating_city || "Guwahati");
  const [orgEditState, setOrgEditState] = useState(initialData?.organization.operating_state || "Assam");
  const [orgEditGstin, setOrgEditGstin] = useState(initialData?.organization.gstin || "");
  const [isSavingOrg, setIsSavingOrg] = useState(false);

  // Invitations & worker search state
  const [invitations, setInvitations] = useState<InvitationItem[]>([]);
  const [workerSearchQuery, setWorkerSearchQuery] = useState("");
  const [workerSearchCity, setWorkerSearchCity] = useState("");
  const [searchResults, setSearchResults] = useState<DiscoveredWorker[]>([]);
  const [isSearchingWorkers, setIsSearchingWorkers] = useState(false);
  const [selectedWorkerForInvite, setSelectedWorkerForInvite] = useState<DiscoveredWorker | null>(null);
  const [inviteWorkerIdManual, setInviteWorkerIdManual] = useState("");
  const [inviteRole, setInviteRole] = useState("Site Technician");
  const [inviteDailyWage, setInviteDailyWage] = useState("1200");
  const [inviteExpiresDays, setInviteExpiresDays] = useState("7");
  const [inviteMessage, setInviteMessage] = useState("Join our site crew in Guwahati.");
  const [isSendingInvite, setIsSendingInvite] = useState(false);
  const [removingWorkerId, setRemovingWorkerId] = useState<string | null>(null);
  const [revokingInvId, setRevokingInvId] = useState<string | null>(null);

  // Projects & crew assignment state
  const [showNewProjectForm, setShowNewProjectForm] = useState(false);
  const [projTitle, setProjTitle] = useState("");
  const [projClient, setProjClient] = useState("");
  const [projLocation, setProjLocation] = useState(
    initialData?.organization.operating_city
      ? `${initialData.organization.operating_city}, ${initialData.organization.operating_state}`
      : "Guwahati, Assam"
  );
  const [projBudget, setProjBudget] = useState("");
  const [projStartDate, setProjStartDate] = useState(new Date().toISOString().split("T")[0]);
  const [projEndDate, setProjEndDate] = useState("");
  const [projDescription, setProjDescription] = useState("");
  const [staffingTrade, setStaffingTrade] = useState("Electrician");
  const [staffingCount, setStaffingCount] = useState("2");
  const [staffingWage, setStaffingWage] = useState("1200");
  const [staffingList, setStaffingList] = useState<ProjectStaffingRequirement[]>([]);
  const [isCreatingProject, setIsCreatingProject] = useState(false);
  const [updatingProjectId, setUpdatingProjectId] = useState<string | null>(null);
  const [crewPickByProject, setCrewPickByProject] = useState<
    Record<string, { workforceId: string; assignedRole: string }>
  >({});
  const [assigningProjectId, setAssigningProjectId] = useState<string | null>(null);

  // Opportunities state
  const [showNewOppForm, setShowNewOppForm] = useState(false);
  const [oppTitle, setOppTitle] = useState("");
  const [oppTrade, setOppTrade] = useState("Electrical & Solar");
  const [oppDistrict, setOppDistrict] = useState(
    initialData?.organization.operating_city || "Guwahati"
  );
  const [oppSkills, setOppSkills] = useState("Wiring, Distribution Board");
  const [oppDurationDays, setOppDurationDays] = useState("14");
  const [oppWageMin, setOppWageMin] = useState("900");
  const [oppWageMax, setOppWageMax] = useState("1300");
  const [oppPaymentTerms, setOppPaymentTerms] = useState(
    "Direct weekly settlement (₹0.00 platform commission)"
  );
  const [isCreatingOpp, setIsCreatingOpp] = useState(false);
  const [updatingOppKey, setUpdatingOppKey] = useState<string | null>(null);

  // Team management state
  const [teamPhone, setTeamPhone] = useState("");
  const [teamFullName, setTeamFullName] = useState("");
  const [teamRole, setTeamRole] = useState<"manager" | "supervisor" | "viewer">("supervisor");
  const [isAddingTeamMember, setIsAddingTeamMember] = useState(false);
  const [updatingTeamMemberId, setUpdatingTeamMemberId] = useState<string | null>(null);

  // Subscription & billing state (ZERO hardcoded signing secret in client!)
  const [checkoutTier, setCheckoutTier] = useState<"pro" | "business">("pro");
  const [checkoutCycle, setCheckoutCycle] = useState<BillingCycle>("monthly");
  const [billingConsentAgreed, setBillingConsentAgreed] = useState(false);
  const [isProcessingBilling, setIsProcessingBilling] = useState(false);
  const [lastBillingError, setLastBillingError] = useState<string | null>(null);

  const syncOrgForm = useCallback((next: ContractorDashboardData) => {
    setOrgEditName(next.organization.company_name);
    setOrgEditType(next.organization.business_type);
    setOrgEditCity(next.organization.operating_city);
    setOrgEditState(next.organization.operating_state);
    setOrgEditGstin(next.organization.gstin || "");
  }, []);

  const refreshDashboard = useCallback(async () => {
    setIsRefreshing(true);
    setLoadError(null);
    try {
      const [orgRes, invRes] = await Promise.all([
        fetch("/api/contractor/organization", { cache: "no-store" }),
        fetch("/api/contractor/invitations", { cache: "no-store" }),
      ]);
      const orgJson = await orgRes.json();
      if (!orgRes.ok) {
        throw new Error(orgJson.error?.message || "Failed to load contractor dashboard.");
      }
      setData(orgJson.data ?? null);
      if (orgJson.data) {
        syncOrgForm(orgJson.data);
      }

      if (invRes.ok) {
        const invJson = await invRes.json();
        if (Array.isArray(invJson.data)) setInvitations(invJson.data);
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Could not refresh contractor data.";
      setLoadError(message);
    } finally {
      setIsRefreshing(false);
    }
  }, [syncOrgForm]);

  const searchMarketplaceWorkers = useCallback(async (q: string, city: string) => {
    setIsSearchingWorkers(true);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set("q", q.trim());
      if (city.trim()) params.set("city", city.trim());
      params.set("limit", "8");

      const res = await fetch(`/api/workers?${params.toString()}`, { cache: "no-store" });
      if (!res.ok) return;
      const json = await res.json();
      const rows = json.data?.workers || json.data || [];
      if (Array.isArray(rows)) {
        const mapped: DiscoveredWorker[] = rows.map((w: any) => ({
          id: w.id,
          slug: w.slug || w.id,
          fullName: w.full_name || w.fullName || "Skilled Craftsperson",
          occupation: w.occupation || w.headline || w.primaryTrade || "Tradesperson",
          city: w.city || "Guwahati",
          state: w.state || "Assam",
          availabilityStatus: w.availability_status || w.availabilityStatus || "available",
          phoneVerificationStatus: w.phone_verification_status || w.phoneVerificationStatus,
          kaamscore: w.kaamscore ?? 300,
          dailyRate: w.daily_rate ?? w.dailyRate ?? null,
        }));
        setSearchResults(mapped);
      }
    } catch {
      // ignore search failure quietly and keep previous results
    } finally {
      setIsSearchingWorkers(false);
    }
  }, []);

  useEffect(() => {
    if (!data) return;
    fetch("/api/contractor/invitations", { cache: "no-store" })
      .then((r) => r.json())
      .then((json) => {
        if (Array.isArray(json.data)) setInvitations(json.data);
      })
      .catch(() => {});
    searchMarketplaceWorkers("", "");
  }, [data?.organization.id, searchMarketplaceWorkers]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── 1. Create Contractor Organization (Onboarding Setup) ────────────────────
  const handleCreateOrganization = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!setupCompanyName.trim() || !setupCity.trim()) {
      toast.error("Company name and operating city are required.");
      return;
    }
    setIsCreatingOrg(true);
    try {
      const res = await fetch("/api/contractor/organization", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyName: setupCompanyName.trim(),
          businessType: setupBusinessType,
          operatingCity: setupCity.trim(),
          operatingState: setupState.trim() || "Assam",
          gstin: setupGstin.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Failed to register organization.");
      toast.success("Contractor organization created on Starter plan.");
      await refreshDashboard();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not create organization.");
    } finally {
      setIsCreatingOrg(false);
    }
  };

  // ── 2. Update Organization Profile ──────────────────────────────────────────
  const handleSaveOrgProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingOrg(true);
    try {
      const res = await fetch("/api/contractor/organization", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyName: orgEditName.trim(),
          businessType: orgEditType,
          operatingCity: orgEditCity.trim(),
          operatingState: orgEditState.trim(),
          gstin: orgEditGstin.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Failed to update organization.");
      toast.success("Organization profile saved.");
      await refreshDashboard();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not update organization.");
    } finally {
      setIsSavingOrg(false);
    }
  };

  // ── 3. Send Consented Workforce Invitation ──────────────────────────────────
  const handleSendInvitation = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetWorkerId = selectedWorkerForInvite?.id || inviteWorkerIdManual.trim();
    if (!targetWorkerId) {
      toast.error("Select a worker from search results or enter a worker profile ID.");
      return;
    }
    setIsSendingInvite(true);
    try {
      const res = await fetch("/api/contractor/invitations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workerProfileId: targetWorkerId,
          proposedRole: inviteRole.trim() || "Site Technician",
          proposedDailyWage: inviteDailyWage ? Number(inviteDailyWage) : null,
          expiresInDays: inviteExpiresDays ? Number(inviteExpiresDays) : 7,
          message: inviteMessage.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Failed to send invitation.");
      toast.success(
        json.meta?.message || "Invitation sent. The worker must accept before joining your roster."
      );
      setSelectedWorkerForInvite(null);
      setInviteWorkerIdManual("");
      await refreshDashboard();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to dispatch invitation.");
    } finally {
      setIsSendingInvite(false);
    }
  };

  const handleRevokeInvitation = async (invitationId: string) => {
    setRevokingInvId(invitationId);
    try {
      const res = await fetch(`/api/contractor/invitations/${invitationId}`, {
        method: "PATCH",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Failed to revoke invitation.");
      toast.success("Invitation revoked.");
      await refreshDashboard();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to revoke invitation.");
    } finally {
      setRevokingInvId(null);
    }
  };

  const handleRemoveWorker = async (workerProfileId: string, workerName: string) => {
    setRemovingWorkerId(workerProfileId);
    try {
      const res = await fetch(
        `/api/contractor/workforce?workerProfileId=${encodeURIComponent(workerProfileId)}`,
        { method: "DELETE" }
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Failed to remove worker.");
      const released = json.data?.releasedAssignments || 0;
      toast.success(
        `${workerName} removed from roster${released > 0 ? ` (${released} project assignment${released === 1 ? "" : "s"} revoked)` : ""}. Worker skill identity remains intact.`
      );
      await refreshDashboard();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not remove worker.");
    } finally {
      setRemovingWorkerId(null);
    }
  };

  // ── 4. Create & Transition Projects + Crew Assignment ───────────────────────
  const handleAddStaffingRow = () => {
    if (!staffingTrade.trim()) return;
    const countNum = Math.max(1, parseInt(staffingCount || "1", 10) || 1);
    const wageNum = staffingWage ? Number(staffingWage) : null;
    setStaffingList((prev) => [
      ...prev,
      { trade: staffingTrade.trim(), count: countNum, dailyWageEstimate: wageNum },
    ]);
    setStaffingTrade("");
    setStaffingCount("1");
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projTitle.trim() || !projClient.trim() || !projLocation.trim()) {
      toast.error("Project title, client name, and location are required.");
      return;
    }
    setIsCreatingProject(true);
    try {
      const finalStaffing =
        staffingList.length > 0
          ? staffingList
          : staffingTrade.trim()
            ? [
                {
                  trade: staffingTrade.trim(),
                  count: Math.max(1, parseInt(staffingCount || "1", 10) || 1),
                  dailyWageEstimate: staffingWage ? Number(staffingWage) : null,
                },
              ]
            : [];

      const res = await fetch("/api/contractor/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: projTitle.trim(),
          clientName: projClient.trim(),
          location: projLocation.trim(),
          description: projDescription.trim(),
          budget: projBudget ? Number(projBudget) : null,
          startDate: projStartDate,
          endDate: projEndDate || null,
          status: "planning",
          staffingRequirements: finalStaffing,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Failed to create project.");
      toast.success("Project created.");
      setProjTitle("");
      setProjClient("");
      setProjBudget("");
      setProjDescription("");
      setStaffingList([]);
      setShowNewProjectForm(false);
      await refreshDashboard();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not create project.");
    } finally {
      setIsCreatingProject(false);
    }
  };

  const handleProjectStatusChange = async (
    projectId: string,
    nextStatus: "in_progress" | "on_hold" | "completed" | "cancelled"
  ) => {
    setUpdatingProjectId(projectId);
    try {
      const res = await fetch(`/api/contractor/projects/${projectId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Failed to update project status.");
      toast.success(`Project status updated to ${nextStatus.replace("_", " ")}.`);
      await refreshDashboard();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Status update failed.");
    } finally {
      setUpdatingProjectId(null);
    }
  };

  const handleAssignCrew = async (projectId: string) => {
    const pick = crewPickByProject[projectId];
    if (!pick?.workforceId) {
      toast.error("Select a consented worker from your active roster.");
      return;
    }
    setAssigningProjectId(projectId);
    try {
      const res = await fetch(`/api/contractor/projects/${projectId}/crew`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workforceId: pick.workforceId,
          assignedRole: pick.assignedRole?.trim() || "Assigned Crew Member",
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Failed to assign crew member.");
      toast.success("Worker assigned to project crew.");
      setCrewPickByProject((prev) => ({
        ...prev,
        [projectId]: { workforceId: "", assignedRole: "" },
      }));
      await refreshDashboard();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not assign crew.");
    } finally {
      setAssigningProjectId(null);
    }
  };

  const handleReleaseCrew = async (projectId: string, assignmentId: string) => {
    setAssigningProjectId(projectId);
    try {
      const res = await fetch(
        `/api/contractor/projects/${projectId}/crew?assignmentId=${encodeURIComponent(assignmentId)}`,
        { method: "DELETE" }
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Failed to release crew assignment.");
      toast.success("Crew member released from project.");
      await refreshDashboard();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not release crew.");
    } finally {
      setAssigningProjectId(null);
    }
  };

  // ── 5. Opportunities & Applicant Review ─────────────────────────────────────
  const handleCreateOpportunity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!oppTitle.trim() || !oppTrade.trim() || !oppDistrict.trim()) {
      toast.error("Title, trade category, and district are required.");
      return;
    }
    setIsCreatingOpp(true);
    try {
      const res = await fetch("/api/contractor/opportunities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          regionId: oppDistrict.toLowerCase().includes("shillong")
            ? "shillong-urban"
            : "guwahati-urban",
          title: oppTitle.trim(),
          tradeCategory: oppTrade.trim(),
          requiredSkills: oppSkills
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          locationDistrict: oppDistrict.trim(),
          expectedDurationDays: Number(oppDurationDays) || 7,
          dailyWageMin: oppWageMin ? Number(oppWageMin) : null,
          dailyWageMax: oppWageMax ? Number(oppWageMax) : null,
          paymentTerms: oppPaymentTerms.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Failed to publish opportunity.");
      toast.success("Trade opportunity published.");
      setOppTitle("");
      setShowNewOppForm(false);
      await refreshDashboard();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not publish opportunity.");
    } finally {
      setIsCreatingOpp(false);
    }
  };

  const handleReviewApplication = async (
    opportunityId: string,
    applicationId: string,
    applicationStatus: "shortlisted" | "accepted" | "rejected"
  ) => {
    setUpdatingOppKey(`${opportunityId}:${applicationId}`);
    try {
      const res = await fetch(`/api/contractor/opportunities/${opportunityId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ applicationId, applicationStatus }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Failed to update application.");
      toast.success(`Applicant marked as ${applicationStatus}.`);
      await refreshDashboard();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Update failed.");
    } finally {
      setUpdatingOppKey(null);
    }
  };

  const handleOpportunityStatusChange = async (
    opportunityId: string,
    status: "open" | "matching" | "filled" | "closed"
  ) => {
    setUpdatingOppKey(opportunityId);
    try {
      const res = await fetch(`/api/contractor/opportunities/${opportunityId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Failed to update opportunity status.");
      toast.success(`Opportunity marked as ${status}.`);
      await refreshDashboard();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not update opportunity.");
    } finally {
      setUpdatingOppKey(null);
    }
  };

  // ── 6. Team Members Management ──────────────────────────────────────────────
  const handleAddTeamMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!teamPhone.trim()) {
      toast.error("Enter the team member's mobile number.");
      return;
    }
    setIsAddingTeamMember(true);
    try {
      const res = await fetch("/api/contractor/team", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: teamPhone.trim(),
          fullName: teamFullName.trim() || undefined,
          memberRole: teamRole,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Could not add team member.");
      toast.success(`Team member added as ${ROLE_LABELS[teamRole]}.`);
      setTeamPhone("");
      setTeamFullName("");
      await refreshDashboard();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to add team member.");
    } finally {
      setIsAddingTeamMember(false);
    }
  };

  const handleUpdateTeamMember = async (
    memberId: string,
    updates: { memberRole?: "manager" | "supervisor" | "viewer"; status?: "active" | "revoked" }
  ) => {
    setUpdatingTeamMemberId(memberId);
    try {
      const res = await fetch("/api/contractor/team", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberId, ...updates }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Could not update team member.");
      toast.success(
        updates.status === "revoked" ? "Team member access revoked." : "Team member updated."
      );
      await refreshDashboard();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Update failed.");
    } finally {
      setUpdatingTeamMemberId(null);
    }
  };

  // ── 7. Server-Verified Billing Checkout & Failed-Payment Protection ─────────
  const handleBillingCheckout = async (simulateFailure: boolean) => {
    if (!billingConsentAgreed) {
      toast.error("Please confirm agreement to subscription billing terms before proceeding.");
      return;
    }
    setIsProcessingBilling(true);
    setLastBillingError(null);
    try {
      const orderRes = await fetch("/api/contractor/billing/order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tier: checkoutTier,
          cycle: checkoutCycle,
          customerConsentAgreed: true,
        }),
      });
      const orderJson = await orderRes.json();
      if (!orderRes.ok) {
        throw new Error(orderJson.error?.message || "Could not create billing order.");
      }

      const order = orderJson.data.order;
      const gatewayPaymentId = `pay_sbx_${Date.now()}`;

      // Server-side verification: NO secret ever ships to browser code
      const verifyRes = await fetch("/api/contractor/billing/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderReference: order.order_reference,
          gatewayOrderId: order.gateway_order_id,
          gatewayPaymentId,
          sandboxSimulateCapture: !simulateFailure,
          sandboxSimulateFailure: simulateFailure,
        }),
      });

      const verifyJson = await verifyRes.json();
      if (!verifyRes.ok) {
        const msg =
          verifyJson.error?.message ||
          "Payment verification failed. Your subscription entitlements remain unchanged.";
        setLastBillingError(msg);
        toast.error(msg);
        await refreshDashboard();
        return;
      }

      toast.success(
        `Payment verified (${order.order_reference}). Upgraded to ${CONTRACTOR_PLANS[checkoutTier].name}.`
      );
      setBillingConsentAgreed(false);
      await refreshDashboard();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Billing checkout failed.";
      setLastBillingError(msg);
      toast.error(msg);
    } finally {
      setIsProcessingBilling(false);
    }
  };

  const handleCancelSubscription = async () => {
    setIsProcessingBilling(true);
    try {
      const res = await fetch("/api/contractor/billing/cancel", { method: "POST" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Failed to cancel subscription.");
      toast.success(
        "Subscription cancelled and reverted to Starter limits. Worker identities remain free and active."
      );
      await refreshDashboard();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not cancel subscription.");
    } finally {
      setIsProcessingBilling(false);
    }
  };

  // ── RENDER: NO ORGANIZATION YET ─────────────────────────────────────────────
  if (!data) {
    return (
      <main className="max-w-2xl mx-auto px-4 sm:px-6 py-12 space-y-6">
        {loadError && (
          <ErrorState
            title="Could not load contractor organization"
            description={loadError}
            onRetry={refreshDashboard}
          />
        )}

        <section className="rounded-md border border-border bg-card p-6 sm:p-8 shadow-sovereign-sm space-y-6">
          <div className="space-y-2 border-b border-divider pb-5">
            <Badge variant="outline" className="text-xs font-mono">
              CONTRACTOR WORKFORCE PORTAL
            </Badge>
            <h1 className="text-2xl sm:text-3xl font-bold text-brand-ink tracking-tight">
              Register your contracting organization
            </h1>
            <p className="text-sm text-muted-foreground leading-relaxed">
              {userFullName ? `Welcome, ${userFullName}. ` : ""}
              Set up your company profile to search verified skilled workers, dispatch two-sided crew
              invitations, manage projects, and track direct zero-commission wage settlements.
            </p>
          </div>

          <form onSubmit={handleCreateOrganization} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="setup-company-name">Company or contracting firm name</Label>
              <Input
                id="setup-company-name"
                required
                value={setupCompanyName}
                onChange={(e) => setSetupCompanyName(e.target.value)}
                placeholder="e.g. Brahmaputra Electrical & Civil Works"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="setup-business-type">Business structure</Label>
                <select
                  id="setup-business-type"
                  value={setupBusinessType}
                  onChange={(e) => setSetupBusinessType(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-sm border border-border-strong bg-card text-foreground text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {BUSINESS_TYPES.map((bt) => (
                    <option key={bt.value} value={bt.value}>
                      {bt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="setup-gstin">GSTIN (optional)</Label>
                <Input
                  id="setup-gstin"
                  value={setupGstin}
                  onChange={(e) => setSetupGstin(e.target.value.toUpperCase())}
                  placeholder="18AAAAA0000A1Z5"
                  maxLength={20}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="setup-city">Operating city</Label>
                <Input
                  id="setup-city"
                  required
                  value={setupCity}
                  onChange={(e) => setSetupCity(e.target.value)}
                  placeholder="Guwahati or Shillong"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="setup-state">State</Label>
                <Input
                  id="setup-state"
                  required
                  value={setupState}
                  onChange={(e) => setSetupState(e.target.value)}
                  placeholder="Assam"
                />
              </div>
            </div>

            <div className="rounded-sm border border-border bg-surface-elevated p-4 text-xs text-muted-foreground space-y-1">
              <p className="font-semibold text-foreground">
                Included on free Contractor Starter plan:
              </p>
              <p>
                Up to 5 consented roster workers, 3 active projects, two-sided worker invitations,
                and permanent ₹0.00 commission on artisan wages.
              </p>
            </div>

            <Button type="submit" disabled={isCreatingOrg} className="w-full min-h-[44px]">
              {isCreatingOrg ? "Creating organization..." : "Create Organization & Open Dashboard"}
            </Button>
          </form>
        </section>
      </main>
    );
  }

  // ── DERIVED PERMISSIONS & ANALYTICS ─────────────────────────────────────────
  const { organization, memberRole, entitlements, workforce, projects } = data;
  const teamMembers: ContractorTeamMemberView[] = data.teamMembers || [];
  const opportunities: ContractorOpportunityView[] = data.opportunities || [];
  const billingHistory = data.billingHistory || [];
  const analytics = data.analytics;

  const canInvite = canRolePerform(memberRole, "workforce:invite");
  const canRemove = canRolePerform(memberRole, "workforce:remove");
  const canWriteProjects = canRolePerform(memberRole, "projects:write");
  const canAssignCrew = canRolePerform(memberRole, "crew:assign");
  const canWriteOpportunities = canRolePerform(memberRole, "opportunities:write");
  const canUpdateOrg = canRolePerform(memberRole, "org:update");
  const canManageTeam = canRolePerform(memberRole, "team:manage");
  const canReadBilling = canRolePerform(memberRole, "billing:read");
  const canManageBilling = canRolePerform(memberRole, "billing:manage");

  const activeRosterWorkerIds = new Set(workforce.map((m) => m.worker_profile_id));
  const pendingInviteWorkerIds = new Set(
    invitations.filter((i) => i.status === "pending").map((i) => i.worker_profile_id)
  );
  const checkoutBreakdown = calculateBillingBreakdown(checkoutTier, checkoutCycle);

  const tabs: Array<{ id: DashboardTab; label: string; icon: React.ReactNode; visible: boolean }> = [
    { id: "overview", label: "Overview", icon: <BarChart3 className="w-4 h-4" aria-hidden="true" />, visible: true },
    { id: "workforce", label: `Workforce (${workforce.length})`, icon: <Users className="w-4 h-4" aria-hidden="true" />, visible: true },
    { id: "projects", label: `Projects (${projects.length})`, icon: <Briefcase className="w-4 h-4" aria-hidden="true" />, visible: true },
    { id: "opportunities", label: `Opportunities (${opportunities.length})`, icon: <Megaphone className="w-4 h-4" aria-hidden="true" />, visible: true },
    { id: "team", label: "Team & Org", icon: <UserCog className="w-4 h-4" aria-hidden="true" />, visible: true },
    { id: "billing", label: "Subscription & Billing", icon: <CreditCard className="w-4 h-4" aria-hidden="true" />, visible: canReadBilling },
  ];

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 pb-24 sm:pb-10 space-y-6">
      {/* Top Organization Header */}
      <header className="rounded-md border border-border bg-card p-5 sm:p-6 shadow-sovereign-xs">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="text-xs font-mono">
                {ROLE_LABELS[memberRole].toUpperCase()}
              </Badge>
              <Badge
                variant={entitlements.effectiveTier === "starter" ? "sand" : "verified"}
                className="text-xs font-mono uppercase"
              >
                {entitlements.effectiveTier} PLAN · {workforce.length}/{entitlements.maxRosterWorkers} CREW
              </Badge>
              <Badge variant="verified" className="text-xs font-mono">
                ₹0.00 WORKER COMMISSION
              </Badge>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-brand-ink tracking-tight break-words">
              {organization.company_name}
            </h1>
            <p className="text-sm text-muted-foreground">
              {organization.operating_city}, {organization.operating_state}
              {organization.gstin ? ` · GSTIN ${organization.gstin}` : ""}
              {" · "}
              {BUSINESS_TYPES.find((b) => b.value === organization.business_type)?.label ||
                organization.business_type}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              variant="outline"
              size="sm"
              onClick={refreshDashboard}
              disabled={isRefreshing}
              className="min-h-[44px]"
            >
              <RefreshCw
                className={`w-4 h-4 mr-2 ${isRefreshing ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              Refresh
            </Button>
            {canInvite && (
              <Button
                size="sm"
                onClick={() => setActiveTab("workforce")}
                className="min-h-[44px]"
              >
                <UserPlus className="w-4 h-4 mr-2" aria-hidden="true" />
                Find &amp; Invite Workers
              </Button>
            )}
          </div>
        </div>

        {/* Subscription Warning Banner if paid plan is paused / past due / expired */}
        {entitlements.declaredTier !== "starter" && !entitlements.isPaidActive && (
          <div
            role="alert"
            className="mt-4 rounded-sm border border-destructive/40 bg-destructive/10 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-destructive shrink-0 mt-0.5" aria-hidden="true" />
              <p className="text-foreground">{entitlements.statusNote}</p>
            </div>
            {canManageBilling && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setActiveTab("billing")}
                className="min-h-[44px] shrink-0"
              >
                Review Billing
              </Button>
            )}
          </div>
        )}
      </header>

      {loadError && (
        <ErrorState
          title="Could not sync latest contractor updates"
          description={loadError}
          onRetry={refreshDashboard}
        />
      )}

      {/* Accessible Navigation Tab Rail */}
      <nav aria-label="Contractor dashboard sections" className="overflow-x-auto pb-1">
        <div
          role="tablist"
          className="inline-flex min-w-full sm:min-w-0 items-center gap-1 rounded-md border border-border bg-surface-subtle p-1"
        >
          {tabs
            .filter((t) => t.visible)
            .map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  role="tab"
                  type="button"
                  aria-selected={selected}
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-2 whitespace-nowrap rounded-sm px-3.5 min-h-[44px] text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    selected
                      ? "bg-card text-brand-ink shadow-sovereign-sm border border-border"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                </button>
              );
            })}
        </div>
      </nav>

      {/* ===================================================================== */}
      {/* TAB 1: OVERVIEW & REAL WORKFORCE ANALYTICS                            */}
      {/* ===================================================================== */}
      {activeTab === "overview" && (
        <section className="space-y-6" aria-label="Workforce analytics overview">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-md border border-border bg-card p-5 space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Consented Roster
              </p>
              <p className="text-3xl font-bold text-brand-ink tabular-nums">
                {analytics?.activeRosterCount ?? workforce.length}
                <span className="text-base font-normal text-muted-foreground">
                  {" "}
                  / {entitlements.maxRosterWorkers}
                </span>
              </p>
              <div className="h-2 w-full rounded-full bg-surface-subtle overflow-hidden">
                <div
                  className="h-full bg-primary transition-all"
                  style={{ width: `${Math.min(100, analytics?.rosterUsagePercent ?? data.rosterUsagePercent)}%` }}
                />
              </div>
              <p className="text-xs text-muted-foreground">
                {analytics?.invitationStats.pending ?? invitations.filter((i) => i.status === "pending").length}{" "}
                pending invitations awaiting worker consent
              </p>
            </div>

            <div className="rounded-md border border-border bg-card p-5 space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Project Staffing Fill
              </p>
              <p className="text-3xl font-bold text-brand-ink tabular-nums">
                {analytics?.projectStats.staffingFillRatePercent ?? 0}%
              </p>
              <p className="text-xs text-muted-foreground tabular-nums">
                {analytics?.projectStats.assignedHeadcount ?? 0} assigned of{" "}
                {analytics?.projectStats.totalRequiredHeadcount ?? 0} required slots across{" "}
                {data.activeProjectsCount} active{" "}
                {data.activeProjectsCount === 1 ? "project" : "projects"}
              </p>
            </div>

            <div className="rounded-md border border-border bg-card p-5 space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Daily Wage Commitment
              </p>
              <p className="text-3xl font-bold text-brand-ink tabular-nums">
                ₹{(analytics?.financialSummary.totalDailyWageCommitmentInr ?? 0).toLocaleString("en-IN")}
              </p>
              <p className="text-xs text-muted-foreground tabular-nums">
                Platform wage commission: ₹0.00 (100% paid directly to workers)
              </p>
            </div>

            <div className="rounded-md border border-border bg-card p-5 space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Open Trade Opportunities
              </p>
              <p className="text-3xl font-bold text-brand-ink tabular-nums">
                {analytics?.opportunityStats.openCount ?? 0}
              </p>
              <p className="text-xs text-muted-foreground tabular-nums">
                {analytics?.opportunityStats.totalApplications ?? 0} worker applications (
                {analytics?.opportunityStats.shortlistedCount ?? 0} shortlisted)
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Availability & Invitation Breakdown */}
            <div className="rounded-md border border-border bg-card p-5 sm:p-6 space-y-4">
              <h2 className="text-lg font-bold text-brand-ink">Workforce Availability &amp; Consent Funnel</h2>
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-sm border border-border bg-surface-elevated p-3">
                  <p className="text-xs text-muted-foreground">Available</p>
                  <p className="text-2xl font-bold text-brand-ink tabular-nums">
                    {analytics?.availabilityBreakdown.available ?? 0}
                  </p>
                </div>
                <div className="rounded-sm border border-border bg-surface-elevated p-3">
                  <p className="text-xs text-muted-foreground">On Site</p>
                  <p className="text-2xl font-bold text-foreground tabular-nums">
                    {analytics?.availabilityBreakdown.on_site ?? 0}
                  </p>
                </div>
                <div className="rounded-sm border border-border bg-surface-elevated p-3">
                  <p className="text-xs text-muted-foreground">Unavailable</p>
                  <p className="text-2xl font-bold text-muted-foreground tabular-nums">
                    {analytics?.availabilityBreakdown.unavailable ?? 0}
                  </p>
                </div>
              </div>
              <div className="border-t border-divider pt-4 grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                <div>
                  <span className="text-muted-foreground block">Pending</span>
                  <strong className="text-sm tabular-nums">{analytics?.invitationStats.pending ?? 0}</strong>
                </div>
                <div>
                  <span className="text-muted-foreground block">Accepted</span>
                  <strong className="text-sm tabular-nums">{analytics?.invitationStats.accepted ?? 0}</strong>
                </div>
                <div>
                  <span className="text-muted-foreground block">Declined</span>
                  <strong className="text-sm tabular-nums">{analytics?.invitationStats.rejected ?? 0}</strong>
                </div>
                <div>
                  <span className="text-muted-foreground block">Revoked</span>
                  <strong className="text-sm tabular-nums">{analytics?.invitationStats.revoked ?? 0}</strong>
                </div>
                <div>
                  <span className="text-muted-foreground block">Expired</span>
                  <strong className="text-sm tabular-nums">{analytics?.invitationStats.expired ?? 0}</strong>
                </div>
              </div>
            </div>

            {/* Financial & Entitlement Summary */}
            <div className="rounded-md border border-border bg-card p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-bold text-brand-ink">Entitlement &amp; Billing Summary</h2>
                <Badge variant="outline" className="text-xs font-mono uppercase">
                  {entitlements.effectiveTier}
                </Badge>
              </div>
              <p className="text-sm text-muted-foreground">{entitlements.statusNote}</p>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-sm border border-border bg-surface-elevated p-3">
                  <span className="text-xs text-muted-foreground block">Verified SaaS Spend</span>
                  <strong className="text-lg font-bold text-brand-ink tabular-nums">
                    ₹{(analytics?.financialSummary.totalSubscriptionSpendInr ?? 0).toLocaleString("en-IN")}
                  </strong>
                  <span className="text-xs text-muted-foreground block">
                    {analytics?.financialSummary.capturedOrdersCount ?? 0} captured orders
                  </span>
                </div>
                <div className="rounded-sm border border-border bg-surface-elevated p-3">
                  <span className="text-xs text-muted-foreground block">Team Seats</span>
                  <strong className="text-lg font-bold text-brand-ink tabular-nums">
                    {teamMembers.filter((m) => m.status === "active").length} / {entitlements.maxTeamMembers}
                  </strong>
                  <span className="text-xs text-muted-foreground block">
                    Your role: {ROLE_LABELS[memberRole]}
                  </span>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                {canWriteProjects && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setActiveTab("projects");
                      setShowNewProjectForm(true);
                    }}
                    className="min-h-[44px]"
                  >
                    New Project
                  </Button>
                )}
                {canWriteOpportunities && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setActiveTab("opportunities");
                      setShowNewOppForm(true);
                    }}
                    className="min-h-[44px]"
                  >
                    Post Opportunity
                  </Button>
                )}
                {canManageBilling && (
                  <Button
                    size="sm"
                    onClick={() => setActiveTab("billing")}
                    className="min-h-[44px]"
                  >
                    Manage Subscription
                  </Button>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: WORKFORCE DISCOVERY, INVITATIONS & CONSENTED ROSTER            */}
      {/* ===================================================================== */}
      {activeTab === "workforce" && (
        <section className="space-y-6" aria-label="Workforce discovery and consented roster">
          {/* In-dashboard Worker Discovery */}
          {canInvite && (
            <div className="rounded-md border border-border bg-card p-5 sm:p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold text-brand-ink">Discover &amp; Invite Skilled Workers</h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Search published workers in the directory and send a two-sided invitation. Workers must explicitly accept before joining your roster.
                  </p>
                </div>
                <Badge variant="sand" className="text-xs font-mono self-start">
                  CONSENT REQUIRED
                </Badge>
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <div className="flex-1">
                  <Label htmlFor="contractor-worker-search" className="sr-only">
                    Search workers by name, trade, or skill
                  </Label>
                  <Input
                    id="contractor-worker-search"
                    value={workerSearchQuery}
                    onChange={(e) => setWorkerSearchQuery(e.target.value)}
                    placeholder="Search by worker name, trade (electrician, plumber, mason), or skill..."
                  />
                </div>
                <select
                  aria-label="Filter workers by city"
                  value={workerSearchCity}
                  onChange={(e) => setWorkerSearchCity(e.target.value)}
                  className="min-h-[44px] px-3 rounded-sm border border-border-strong bg-card text-foreground text-sm"
                >
                  <option value="">All Rollout Cities</option>
                  <option value="Guwahati">Guwahati</option>
                  <option value="Shillong">Shillong</option>
                </select>
                <Button
                  type="button"
                  onClick={() => searchMarketplaceWorkers(workerSearchQuery, workerSearchCity)}
                  disabled={isSearchingWorkers}
                  className="min-h-[44px]"
                >
                  <Search className="w-4 h-4 mr-2" aria-hidden="true" />
                  {isSearchingWorkers ? "Searching..." : "Search Workers"}
                </Button>
              </div>

              {searchResults.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {searchResults.map((w) => {
                    const isOnRoster = activeRosterWorkerIds.has(w.id);
                    const hasPendingInvite = pendingInviteWorkerIds.has(w.id);
                    const isSelected = selectedWorkerForInvite?.id === w.id;
                    return (
                      <div
                        key={w.id}
                        className={`rounded-sm border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                          isSelected
                            ? "border-primary bg-surface-subtle"
                            : "border-border bg-surface-elevated"
                        }`}
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-foreground text-sm truncate">
                              {w.fullName}
                            </span>
                            <Badge variant="outline" className="text-[11px] capitalize">
                              {w.availabilityStatus.replace("_", " ")}
                            </Badge>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {w.occupation} · {w.city}, {w.state}
                          </p>
                          <Link
                            href={`/profile/${w.slug}`}
                            className="inline-flex items-center gap-1 text-xs font-medium text-brand-ink hover:underline"
                          >
                            View Public Skill Profile
                            <ExternalLink className="w-3 h-3" aria-hidden="true" />
                          </Link>
                        </div>

                        <div className="shrink-0">
                          {isOnRoster ? (
                            <Badge variant="verified" className="text-xs">
                              On Active Roster
                            </Badge>
                          ) : hasPendingInvite ? (
                            <Badge variant="sand" className="text-xs">
                              Invite Pending
                            </Badge>
                          ) : (
                            <Button
                              type="button"
                              variant={isSelected ? "default" : "outline"}
                              size="sm"
                              onClick={() => {
                                setSelectedWorkerForInvite(w);
                                setInviteRole(w.occupation || "Site Technician");
                                if (w.dailyRate) setInviteDailyWage(String(w.dailyRate));
                              }}
                              className="min-h-[44px]"
                            >
                              {isSelected ? "Selected" : "Invite"}
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  No published workers matched that search filter. Try another trade or city.
                </p>
              )}

              {/* Inline Invitation Dispatch Form */}
              <form
                onSubmit={handleSendInvitation}
                className="rounded-sm border border-border bg-surface-elevated p-4 sm:p-5 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-brand-ink">
                    {selectedWorkerForInvite
                      ? `Send Crew Invitation to ${selectedWorkerForInvite.fullName}`
                      : "Dispatch Two-Sided Crew Invitation"}
                  </h3>
                  {selectedWorkerForInvite && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setSelectedWorkerForInvite(null)}
                      className="min-h-[36px] text-xs"
                    >
                      Clear selection
                    </Button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {!selectedWorkerForInvite && (
                    <div className="space-y-1">
                      <Label htmlFor="invite-worker-id">Worker Profile ID</Label>
                      <Input
                        id="invite-worker-id"
                        value={inviteWorkerIdManual}
                        onChange={(e) => setInviteWorkerIdManual(e.target.value)}
                        placeholder="Select above or paste ID"
                      />
                    </div>
                  )}
                  <div className="space-y-1">
                    <Label htmlFor="invite-role">Proposed crew role</Label>
                    <Input
                      id="invite-role"
                      required
                      value={inviteRole}
                      onChange={(e) => setInviteRole(e.target.value)}
                      placeholder="e.g. Lead Electrician"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="invite-wage">Daily wage (₹ / day)</Label>
                    <Input
                      id="invite-wage"
                      type="number"
                      min="100"
                      max="100000"
                      value={inviteDailyWage}
                      onChange={(e) => setInviteDailyWage(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="invite-expiry">Expires in (days)</Label>
                    <Input
                      id="invite-expiry"
                      type="number"
                      min="1"
                      max="30"
                      value={inviteExpiresDays}
                      onChange={(e) => setInviteExpiresDays(e.target.value)}
                    />
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-3 items-end">
                  <div className="flex-1 w-full space-y-1">
                    <Label htmlFor="invite-message">Message to worker</Label>
                    <Input
                      id="invite-message"
                      value={inviteMessage}
                      onChange={(e) => setInviteMessage(e.target.value)}
                      placeholder="Site location, work duration, and weekly wage settlement details"
                    />
                  </div>
                  <Button
                    type="submit"
                    disabled={isSendingInvite || (!selectedWorkerForInvite && !inviteWorkerIdManual.trim())}
                    className="min-h-[44px] w-full sm:w-auto shrink-0"
                  >
                    {isSendingInvite ? "Sending..." : "Send Invitation"}
                  </Button>
                </div>
              </form>
            </div>
          )}

          {/* Active Consented Workforce Roster */}
          <div className="rounded-md border border-border bg-card p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-brand-ink">
                  Active Consented Roster ({workforce.length} / {entitlements.maxRosterWorkers})
                </h2>
                <p className="text-xs text-muted-foreground">
                  Only workers who explicitly accepted your invitation appear here. Removing a worker revokes project crew access without affecting their personal skill profile.
                </p>
              </div>
            </div>

            {workforce.length === 0 ? (
              <EmptyState
                icon={<Users className="w-6 h-6" aria-hidden="true" />}
                title="No workers on your roster yet"
                description="Search published workers above and send an invitation. Once a worker accepts, they appear here and can be assigned to project crews."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-border bg-surface-subtle text-left text-xs font-semibold text-muted-foreground">
                      <th className="py-3 px-3">Worker</th>
                      <th className="py-3 px-3">Crew Role</th>
                      <th className="py-3 px-3">Availability</th>
                      <th className="py-3 px-3">Daily Wage</th>
                      <th className="py-3 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-divider">
                    {workforce.map((member) => (
                      <tr key={member.id} className="hover:bg-surface-elevated">
                        <td className="py-3 px-3">
                          <div className="font-semibold text-foreground">{member.worker.fullName}</div>
                          <div className="text-xs text-muted-foreground">
                            {member.worker.trade} · {member.worker.city}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-foreground">{member.project_role}</td>
                        <td className="py-3 px-3">
                          <Badge
                            variant={
                              member.worker.availabilityStatus === "available" ? "verified" : "outline"
                            }
                            className="text-xs capitalize"
                          >
                            {(member.worker.availabilityStatus || "available").replace("_", " ")}
                          </Badge>
                        </td>
                        <td className="py-3 px-3 tabular-nums font-medium">
                          {member.daily_wage_rate
                            ? `₹${member.daily_wage_rate.toLocaleString("en-IN")}/day`
                            : "Standard"}
                        </td>
                        <td className="py-3 px-3 text-right">
                          <div className="inline-flex items-center gap-2">
                            <Button variant="outline" size="sm" asChild className="min-h-[44px]">
                              <Link href={`/profile/${member.worker.slug}`}>Profile</Link>
                            </Button>
                            {canRemove && (
                              <Button
                                variant="destructive"
                                size="sm"
                                disabled={removingWorkerId === member.worker_profile_id}
                                onClick={() =>
                                  handleRemoveWorker(member.worker_profile_id, member.worker.fullName)
                                }
                                className="min-h-[44px]"
                              >
                                <Trash2 className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                                {removingWorkerId === member.worker_profile_id
                                  ? "Removing..."
                                  : "Remove"}
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Sent Invitations History */}
          <div className="rounded-md border border-border bg-card p-5 sm:p-6 space-y-4">
            <h2 className="text-lg font-bold text-brand-ink">
              Sent Invitations ({invitations.length})
            </h2>
            {invitations.length === 0 ? (
              <p className="text-sm text-muted-foreground">No invitations dispatched yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-border bg-surface-subtle text-left text-xs font-semibold text-muted-foreground">
                      <th className="py-3 px-3">Worker</th>
                      <th className="py-3 px-3">Proposed Role</th>
                      <th className="py-3 px-3">Daily Wage</th>
                      <th className="py-3 px-3">Expires</th>
                      <th className="py-3 px-3">Status</th>
                      <th className="py-3 px-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-divider">
                    {invitations.map((inv) => (
                      <tr key={inv.id}>
                        <td className="py-3 px-3">
                          <div className="font-medium text-foreground">{inv.workerName}</div>
                          <div className="text-xs text-muted-foreground">{inv.workerTrade}</div>
                        </td>
                        <td className="py-3 px-3">{inv.proposed_role}</td>
                        <td className="py-3 px-3 tabular-nums">
                          {inv.proposed_daily_wage ? `₹${inv.proposed_daily_wage}` : "Standard"}
                        </td>
                        <td className="py-3 px-3 text-xs text-muted-foreground tabular-nums">
                          {new Date(inv.expires_at).toLocaleDateString("en-IN")}
                        </td>
                        <td className="py-3 px-3">
                          <Badge
                            variant={
                              inv.status === "accepted"
                                ? "verified"
                                : inv.status === "pending"
                                  ? "sand"
                                  : "outline"
                            }
                            className="text-xs capitalize"
                          >
                            {inv.status}
                          </Badge>
                        </td>
                        <td className="py-3 px-3 text-right">
                          {inv.status === "pending" && canInvite ? (
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={revokingInvId === inv.id}
                              onClick={() => handleRevokeInvitation(inv.id)}
                              className="min-h-[44px]"
                            >
                              {revokingInvId === inv.id ? "Revoking..." : "Revoke"}
                            </Button>
                          ) : (
                            <span className="text-xs text-muted-foreground">Closed</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: PROJECTS, STAFFING REQUIREMENTS & CREW DEPLOYMENT              */}
      {/* ===================================================================== */}
      {activeTab === "projects" && (
        <section className="space-y-6" aria-label="Projects and crew assignments">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-brand-ink">
                Projects &amp; Site Crew ({projects.length})
              </h2>
              <p className="text-xs text-muted-foreground">
                Active project quota: {data.activeProjectsCount} / {entitlements.maxActiveProjects}
              </p>
            </div>
            {canWriteProjects && (
              <Button
                type="button"
                onClick={() => setShowNewProjectForm((prev) => !prev)}
                className="min-h-[44px]"
              >
                <Plus className="w-4 h-4 mr-2" aria-hidden="true" />
                {showNewProjectForm ? "Hide Project Form" : "Create Project"}
              </Button>
            )}
          </div>

          {showNewProjectForm && canWriteProjects && (
            <form
              onSubmit={handleCreateProject}
              className="rounded-md border border-border bg-card p-5 sm:p-6 space-y-4"
            >
              <h3 className="text-base font-bold text-brand-ink">New Project Deployment</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div className="space-y-1">
                  <Label htmlFor="proj-title">Project title</Label>
                  <Input
                    id="proj-title"
                    required
                    value={projTitle}
                    onChange={(e) => setProjTitle(e.target.value)}
                    placeholder="e.g. Dispur Solar Rooftop Array"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="proj-client">Client name</Label>
                  <Input
                    id="proj-client"
                    required
                    value={projClient}
                    onChange={(e) => setProjClient(e.target.value)}
                    placeholder="e.g. Assam Commercial Complex"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="proj-location">Site location</Label>
                  <Input
                    id="proj-location"
                    required
                    value={projLocation}
                    onChange={(e) => setProjLocation(e.target.value)}
                    placeholder="Guwahati, Assam"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="proj-start">Start date</Label>
                  <Input
                    id="proj-start"
                    type="date"
                    required
                    value={projStartDate}
                    onChange={(e) => setProjStartDate(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="proj-end">Target end date (optional)</Label>
                  <Input
                    id="proj-end"
                    type="date"
                    value={projEndDate}
                    onChange={(e) => setProjEndDate(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="proj-budget">Estimated budget in ₹ (optional)</Label>
                  <Input
                    id="proj-budget"
                    type="number"
                    min="0"
                    value={projBudget}
                    onChange={(e) => setProjBudget(e.target.value)}
                    placeholder="250000"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label htmlFor="proj-description">Scope notes (optional)</Label>
                <Input
                  id="proj-description"
                  value={projDescription}
                  onChange={(e) => setProjDescription(e.target.value)}
                  placeholder="Key site milestones, safety gear requirements, or shift hours"
                />
              </div>

              {/* Staffing Requirements Builder */}
              <div className="rounded-sm border border-border bg-surface-elevated p-4 space-y-3">
                <p className="text-xs font-semibold text-foreground uppercase tracking-wide">
                  Staffing Requirements
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                  <div className="space-y-1">
                    <Label htmlFor="staff-trade">Trade needed</Label>
                    <Input
                      id="staff-trade"
                      value={staffingTrade}
                      onChange={(e) => setStaffingTrade(e.target.value)}
                      placeholder="Electrician"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="staff-count">Workers needed</Label>
                    <Input
                      id="staff-count"
                      type="number"
                      min="1"
                      max="100"
                      value={staffingCount}
                      onChange={(e) => setStaffingCount(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="staff-wage">Daily wage estimate (₹)</Label>
                    <Input
                      id="staff-wage"
                      type="number"
                      min="0"
                      value={staffingWage}
                      onChange={(e) => setStaffingWage(e.target.value)}
                    />
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleAddStaffingRow}
                    className="min-h-[44px]"
                  >
                    Add Requirement
                  </Button>
                </div>

                {staffingList.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {staffingList.map((req, idx) => (
                      <span
                        key={`${req.trade}-${idx}`}
                        className="inline-flex items-center gap-2 rounded-sm border border-border bg-card px-2.5 py-1 text-xs"
                      >
                        {req.count} × {req.trade}
                        {req.dailyWageEstimate ? ` (₹${req.dailyWageEstimate}/day)` : ""}
                        <button
                          type="button"
                          aria-label={`Remove ${req.trade}`}
                          onClick={() =>
                            setStaffingList((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="text-muted-foreground hover:text-destructive"
                        >
                          <X className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2 justify-end">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowNewProjectForm(false)}
                  className="min-h-[44px]"
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={isCreatingProject} className="min-h-[44px]">
                  {isCreatingProject ? "Saving..." : "Save Project"}
                </Button>
              </div>
            </form>
          )}

          {projects.length === 0 ? (
            <EmptyState
              icon={<Briefcase className="w-6 h-6" aria-hidden="true" />}
              title="No contractor projects created yet"
              description="Create a project with staffing requirements and assign consented workers from your roster."
            />
          ) : (
            <div className="space-y-4">
              {projects.map((project: ContractorProjectWithCrew) => {
                const reqs = Array.isArray(project.staffing_requirements)
                  ? (project.staffing_requirements as unknown as ProjectStaffingRequirement[])
                  : [];
                const requiredTotal = reqs.reduce((sum, r) => sum + Number(r.count || 0), 0);
                const crew = project.crew || [];
                const pick = crewPickByProject[project.id] || {
                  workforceId: "",
                  assignedRole: "Site Specialist",
                };
                const isClosed = project.status === "completed" || project.status === "cancelled";

                return (
                  <article
                    key={project.id}
                    className="rounded-md border border-border bg-card p-5 sm:p-6 space-y-4"
                  >
                    <div className="flex flex-col md:flex-row md:items-start justify-between gap-4 border-b border-divider pb-4">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-lg font-bold text-brand-ink">{project.title}</h3>
                          <Badge
                            variant={
                              project.status === "in_progress"
                                ? "verified"
                                : project.status === "completed"
                                  ? "sovereign"
                                  : "outline"
                            }
                            className="text-xs capitalize"
                          >
                            {project.status.replace("_", " ")}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Client: <strong className="text-foreground">{project.client_name}</strong> ·{" "}
                          {project.location} · Starts {project.start_date}
                          {project.budget
                            ? ` · Budget ₹${Number(project.budget).toLocaleString("en-IN")}`
                            : ""}
                        </p>
                        {project.description && (
                          <p className="text-sm text-muted-foreground pt-1">{project.description}</p>
                        )}
                      </div>

                      {canWriteProjects && !isClosed && (
                        <div className="flex flex-wrap gap-2 shrink-0">
                          {project.status === "planning" && (
                            <Button
                              size="sm"
                              disabled={updatingProjectId === project.id}
                              onClick={() => handleProjectStatusChange(project.id, "in_progress")}
                              className="min-h-[44px]"
                            >
                              Start Work
                            </Button>
                          )}
                          {project.status === "in_progress" && (
                            <>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={updatingProjectId === project.id}
                                onClick={() => handleProjectStatusChange(project.id, "on_hold")}
                                className="min-h-[44px]"
                              >
                                Put On Hold
                              </Button>
                              <Button
                                size="sm"
                                disabled={updatingProjectId === project.id}
                                onClick={() => handleProjectStatusChange(project.id, "completed")}
                                className="min-h-[44px]"
                              >
                                Mark Completed
                              </Button>
                            </>
                          )}
                          {project.status === "on_hold" && (
                            <Button
                              size="sm"
                              disabled={updatingProjectId === project.id}
                              onClick={() => handleProjectStatusChange(project.id, "in_progress")}
                              className="min-h-[44px]"
                            >
                              Resume
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="destructive"
                            disabled={updatingProjectId === project.id}
                            onClick={() => handleProjectStatusChange(project.id, "cancelled")}
                            className="min-h-[44px]"
                          >
                            Cancel
                          </Button>
                        </div>
                      )}
                    </div>

                    {/* Staffing Targets */}
                    {reqs.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-semibold text-muted-foreground">
                          Staffing ({crew.length}/{requiredTotal} filled):
                        </span>
                        {reqs.map((r, i) => (
                          <Badge key={`${project.id}-req-${i}`} variant="outline" className="text-xs">
                            {r.count} × {r.trade}
                            {r.dailyWageEstimate ? ` · ₹${r.dailyWageEstimate}/d` : ""}
                          </Badge>
                        ))}
                      </div>
                    )}

                    {/* Assigned Project Crew */}
                    <div className="space-y-3">
                      <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        Assigned Site Crew ({crew.length})
                      </h4>

                      {crew.length > 0 ? (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                          {crew.map((c) => (
                            <div
                              key={c.id}
                              className="rounded-sm border border-border bg-surface-elevated px-3.5 py-2.5 flex items-center justify-between gap-3"
                            >
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-foreground truncate">
                                  {c.workerName}
                                </p>
                                <p className="text-xs text-muted-foreground">
                                  {c.assigned_role} · {c.workerTrade}
                                </p>
                              </div>
                              {canAssignCrew && !isClosed && (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  disabled={assigningProjectId === project.id}
                                  onClick={() => handleReleaseCrew(project.id, c.id)}
                                  className="min-h-[44px] shrink-0 text-xs"
                                >
                                  Release
                                </Button>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-muted-foreground">
                          No consented roster members assigned to this project yet.
                        </p>
                      )}

                      {canAssignCrew && !isClosed && (
                        <div className="rounded-sm border border-border bg-surface-subtle p-3 flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-end">
                          <div className="flex-1 space-y-1">
                            <Label htmlFor={`crew-select-${project.id}`} className="text-xs">
                              Assign consented roster worker
                            </Label>
                            <select
                              id={`crew-select-${project.id}`}
                              value={pick.workforceId}
                              onChange={(e) =>
                                setCrewPickByProject((prev) => ({
                                  ...prev,
                                  [project.id]: {
                                    workforceId: e.target.value,
                                    assignedRole: prev[project.id]?.assignedRole || "Site Specialist",
                                  },
                                }))
                              }
                              className="w-full min-h-[44px] px-3 rounded-sm border border-border-strong bg-card text-foreground text-sm"
                            >
                              <option value="">Select worker from active roster...</option>
                              {workforce.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.worker.fullName} ({m.worker.trade})
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="sm:w-56 space-y-1">
                            <Label htmlFor={`crew-role-${project.id}`} className="text-xs">
                              Site role
                            </Label>
                            <Input
                              id={`crew-role-${project.id}`}
                              value={pick.assignedRole}
                              onChange={(e) =>
                                setCrewPickByProject((prev) => ({
                                  ...prev,
                                  [project.id]: {
                                    workforceId: prev[project.id]?.workforceId || "",
                                    assignedRole: e.target.value,
                                  },
                                }))
                              }
                              placeholder="Site Specialist"
                            />
                          </div>
                          <Button
                            type="button"
                            disabled={assigningProjectId === project.id || !pick.workforceId}
                            onClick={() => handleAssignCrew(project.id)}
                            className="min-h-[44px] shrink-0"
                          >
                            Assign Crew
                          </Button>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ===================================================================== */}
      {/* TAB 4: TRADE OPPORTUNITIES & CONSENTED WORKER APPLICATIONS            */}
      {/* ===================================================================== */}
      {activeTab === "opportunities" && (
        <section className="space-y-6" aria-label="Trade opportunities and applicants">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-brand-ink">
                Trade Opportunities &amp; Applicants ({opportunities.length})
              </h2>
              <p className="text-xs text-muted-foreground">
                Publish clear trade openings with daily wage bands. Workers apply with explicit consent.
              </p>
            </div>
            {canWriteOpportunities && (
              <Button
                type="button"
                onClick={() => setShowNewOppForm((prev) => !prev)}
                className="min-h-[44px]"
              >
                <Plus className="w-4 h-4 mr-2" aria-hidden="true" />
                {showNewOppForm ? "Hide Form" : "Post Trade Opportunity"}
              </Button>
            )}
          </div>

          {showNewOppForm && canWriteOpportunities && (
            <form
              onSubmit={handleCreateOpportunity}
              className="rounded-md border border-border bg-card p-5 sm:p-6 space-y-4"
            >
              <h3 className="text-base font-bold text-brand-ink">Publish Open Trade Role</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div className="space-y-1">
                  <Label htmlFor="opp-title">Opportunity title</Label>
                  <Input
                    id="opp-title"
                    required
                    value={oppTitle}
                    onChange={(e) => setOppTitle(e.target.value)}
                    placeholder="e.g. Solar Panel Wiring Technicians (Guwahati)"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="opp-trade">Trade category</Label>
                  <Input
                    id="opp-trade"
                    required
                    value={oppTrade}
                    onChange={(e) => setOppTrade(e.target.value)}
                    placeholder="Electrical & Solar"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="opp-district">District / City</Label>
                  <Input
                    id="opp-district"
                    required
                    value={oppDistrict}
                    onChange={(e) => setOppDistrict(e.target.value)}
                    placeholder="Guwahati"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="opp-skills">Required skills (comma-separated)</Label>
                  <Input
                    id="opp-skills"
                    value={oppSkills}
                    onChange={(e) => setOppSkills(e.target.value)}
                    placeholder="Wiring, Inverter Setup"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="opp-days">Expected duration (days)</Label>
                  <Input
                    id="opp-days"
                    type="number"
                    min="1"
                    max="365"
                    value={oppDurationDays}
                    onChange={(e) => setOppDurationDays(e.target.value)}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label htmlFor="opp-min">Min ₹/day</Label>
                    <Input
                      id="opp-min"
                      type="number"
                      min="100"
                      value={oppWageMin}
                      onChange={(e) => setOppWageMin(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="opp-max">Max ₹/day</Label>
                    <Input
                      id="opp-max"
                      type="number"
                      min="100"
                      value={oppWageMax}
                      onChange={(e) => setOppWageMax(e.target.value)}
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-1">
                <Label htmlFor="opp-terms">Direct wage settlement terms</Label>
                <Input
                  id="opp-terms"
                  value={oppPaymentTerms}
                  onChange={(e) => setOppPaymentTerms(e.target.value)}
                />
              </div>

              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowNewOppForm(false)}
                  className="min-h-[44px]"
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={isCreatingOpp} className="min-h-[44px]">
                  {isCreatingOpp ? "Publishing..." : "Publish Opportunity"}
                </Button>
              </div>
            </form>
          )}

          {opportunities.length === 0 ? (
            <EmptyState
              icon={<Megaphone className="w-6 h-6" aria-hidden="true" />}
              title="No trade opportunities published yet"
              description="Post an open role with clear wage bands so skilled craftspeople in Guwahati and Shillong can apply."
            />
          ) : (
            <div className="space-y-4">
              {opportunities.map((opp) => (
                <article
                  key={opp.id}
                  className="rounded-md border border-border bg-card p-5 sm:p-6 space-y-4"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-divider pb-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-bold text-brand-ink">{opp.title}</h3>
                        <Badge variant="outline" className="text-xs">
                          {opp.trade_category}
                        </Badge>
                        <Badge
                          variant={opp.status === "open" ? "verified" : "outline"}
                          className="text-xs capitalize"
                        >
                          {opp.status}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {opp.location_district} · {opp.expected_duration_days} days
                        {opp.daily_wage_range_min || opp.daily_wage_range_max
                          ? ` · ₹${opp.daily_wage_range_min || opp.daily_wage_range_max} to ₹${opp.daily_wage_range_max || opp.daily_wage_range_min}/day`
                          : ""}
                      </p>
                    </div>

                    {canWriteOpportunities && (
                      <div className="flex items-center gap-2 shrink-0">
                        <select
                          aria-label={`Status for ${opp.title}`}
                          value={opp.status}
                          disabled={updatingOppKey === opp.id}
                          onChange={(e) =>
                            handleOpportunityStatusChange(
                              opp.id,
                              e.target.value as "open" | "matching" | "filled" | "closed"
                            )
                          }
                          className="min-h-[44px] px-3 rounded-sm border border-border-strong bg-card text-foreground text-xs"
                        >
                          <option value="open">Open</option>
                          <option value="matching">Matching</option>
                          <option value="filled">Filled</option>
                          <option value="closed">Closed</option>
                        </select>
                      </div>
                    )}
                  </div>

                  {/* Applicants */}
                  <div className="space-y-2.5">
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Worker Applications ({opp.applications.length})
                    </h4>
                    {opp.applications.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        No applications received yet.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {opp.applications.map((app) => (
                          <div
                            key={app.id}
                            className="rounded-sm border border-border bg-surface-elevated p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="space-y-0.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-semibold text-sm text-foreground">
                                  {app.workerName}
                                </span>
                                <Badge variant="sand" className="text-[11px] tabular-nums">
                                  {Math.round(app.match_score)}% match
                                </Badge>
                                <Badge variant="outline" className="text-[11px] capitalize">
                                  {app.status}
                                </Badge>
                                {app.worker_consent_given && (
                                  <span className="text-[11px] text-status-success font-medium">
                                    Consent recorded
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-muted-foreground">
                                {app.workerTrade} · {app.workerCity}
                              </p>
                            </div>

                            {canWriteOpportunities && (
                              <div className="flex flex-wrap items-center gap-2 shrink-0">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={updatingOppKey === `${opp.id}:${app.id}`}
                                  onClick={() =>
                                    handleReviewApplication(opp.id, app.id, "shortlisted")
                                  }
                                  className="min-h-[44px] text-xs"
                                >
                                  Shortlist
                                </Button>
                                <Button
                                  size="sm"
                                  disabled={updatingOppKey === `${opp.id}:${app.id}`}
                                  onClick={() =>
                                    handleReviewApplication(opp.id, app.id, "accepted")
                                  }
                                  className="min-h-[44px] text-xs"
                                >
                                  Accept
                                </Button>
                                <Button
                                  size="sm"
                                  variant="destructive"
                                  disabled={updatingOppKey === `${opp.id}:${app.id}`}
                                  onClick={() =>
                                    handleReviewApplication(opp.id, app.id, "rejected")
                                  }
                                  className="min-h-[44px] text-xs"
                                >
                                  Reject
                                </Button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* ===================================================================== */}
      {/* TAB 5: TEAM PERMISSIONS & ORGANIZATION SETTINGS                       */}
      {/* ===================================================================== */}
      {activeTab === "team" && (
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6" aria-label="Organization profile and team roles">
          {/* Organization Profile */}
          <div className="rounded-md border border-border bg-card p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-brand-ink">Organization Profile</h2>
              {!canUpdateOrg && (
                <Badge variant="outline" className="text-xs">
                  Owner Only
                </Badge>
              )}
            </div>
            <form onSubmit={handleSaveOrgProfile} className="space-y-3.5">
              <div className="space-y-1">
                <Label htmlFor="edit-company-name">Company name</Label>
                <Input
                  id="edit-company-name"
                  required
                  disabled={!canUpdateOrg}
                  value={orgEditName}
                  onChange={(e) => setOrgEditName(e.target.value)}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="edit-business-type">Business structure</Label>
                  <select
                    id="edit-business-type"
                    disabled={!canUpdateOrg}
                    value={orgEditType}
                    onChange={(e) => setOrgEditType(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-sm border border-border-strong bg-card text-foreground text-sm"
                  >
                    {BUSINESS_TYPES.map((bt) => (
                      <option key={bt.value} value={bt.value}>
                        {bt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="edit-gstin">GSTIN</Label>
                  <Input
                    id="edit-gstin"
                    disabled={!canUpdateOrg}
                    value={orgEditGstin}
                    onChange={(e) => setOrgEditGstin(e.target.value.toUpperCase())}
                    placeholder="18AAAAA0000A1Z5"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="edit-city">Operating city</Label>
                  <Input
                    id="edit-city"
                    required
                    disabled={!canUpdateOrg}
                    value={orgEditCity}
                    onChange={(e) => setOrgEditCity(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="edit-state">State</Label>
                  <Input
                    id="edit-state"
                    required
                    disabled={!canUpdateOrg}
                    value={orgEditState}
                    onChange={(e) => setOrgEditState(e.target.value)}
                  />
                </div>
              </div>
              {canUpdateOrg && (
                <Button type="submit" disabled={isSavingOrg} className="min-h-[44px]">
                  {isSavingOrg ? "Saving..." : "Save Organization Details"}
                </Button>
              )}
            </form>
          </div>

          {/* Role-Based Team Access */}
          <div className="rounded-md border border-border bg-card p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-brand-ink">Team Members &amp; Roles</h2>
                <p className="text-xs text-muted-foreground tabular-nums">
                  Active seats: {teamMembers.filter((m) => m.status === "active").length} /{" "}
                  {entitlements.maxTeamMembers} ({entitlements.effectiveTier.toUpperCase()} entitlement)
                </p>
              </div>
            </div>

            {/* Role Legend */}
            <div className="rounded-sm border border-border bg-surface-elevated p-3 space-y-1.5 text-xs">
              {(["owner", "manager", "supervisor", "viewer"] as ContractorMemberRole[]).map((r) => (
                <p key={r} className="text-muted-foreground">
                  <strong className="text-foreground">{ROLE_LABELS[r]}:</strong> {ROLE_SUMMARIES[r]}
                </p>
              ))}
            </div>

            {canManageTeam && (
              <form
                onSubmit={handleAddTeamMember}
                className="rounded-sm border border-border bg-surface-subtle p-3.5 space-y-3"
              >
                <p className="text-xs font-semibold text-foreground">Add Registered Team Member</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <Input
                    aria-label="Team member mobile number"
                    placeholder="+91 9876543210"
                    value={teamPhone}
                    onChange={(e) => setTeamPhone(e.target.value)}
                  />
                  <Input
                    aria-label="Team member full name"
                    placeholder="Full name (optional)"
                    value={teamFullName}
                    onChange={(e) => setTeamFullName(e.target.value)}
                  />
                  <select
                    aria-label="Team member role"
                    value={teamRole}
                    onChange={(e) =>
                      setTeamRole(e.target.value as "manager" | "supervisor" | "viewer")
                    }
                    className="min-h-[44px] px-3 rounded-sm border border-border-strong bg-card text-foreground text-sm"
                  >
                    <option value="manager">Manager</option>
                    <option value="supervisor">Site Supervisor</option>
                    <option value="viewer">Viewer</option>
                  </select>
                </div>
                <Button
                  type="submit"
                  size="sm"
                  disabled={isAddingTeamMember}
                  className="min-h-[44px]"
                >
                  {isAddingTeamMember ? "Adding..." : "Add Team Member"}
                </Button>
              </form>
            )}

            <div className="space-y-2">
              {teamMembers.map((tm) => {
                const isOwnerRow = tm.member_role === "owner";
                return (
                  <div
                    key={tm.id}
                    className="rounded-sm border border-border bg-surface-elevated p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-sm text-foreground">{tm.fullName}</span>
                        <Badge
                          variant={tm.status === "active" ? "verified" : "outline"}
                          className="text-[11px] capitalize"
                        >
                          {tm.status}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {ROLE_LABELS[tm.member_role]} · {tm.phoneMasked}
                      </p>
                    </div>

                    {canManageTeam && !isOwnerRow && (
                      <div className="flex items-center gap-2 shrink-0">
                        <select
                          aria-label={`Role for ${tm.fullName}`}
                          value={tm.member_role}
                          disabled={updatingTeamMemberId === tm.id || tm.status === "revoked"}
                          onChange={(e) =>
                            handleUpdateTeamMember(tm.id, {
                              memberRole: e.target.value as "manager" | "supervisor" | "viewer",
                            })
                          }
                          className="min-h-[44px] px-2.5 rounded-sm border border-border-strong bg-card text-foreground text-xs"
                        >
                          <option value="manager">Manager</option>
                          <option value="supervisor">Site Supervisor</option>
                          <option value="viewer">Viewer</option>
                        </select>
                        {tm.status === "active" && (
                          <Button
                            variant="destructive"
                            size="sm"
                            disabled={updatingTeamMemberId === tm.id}
                            onClick={() => handleUpdateTeamMember(tm.id, { status: "revoked" })}
                            className="min-h-[44px] text-xs"
                          >
                            Revoke
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* ===================================================================== */}
      {/* TAB 6: SUBSCRIPTION, SERVER-VERIFIED BILLING & GST HISTORY            */}
      {/* ===================================================================== */}
      {activeTab === "billing" && canReadBilling && (
        <section className="space-y-6" aria-label="Subscription and billing ledger">
          {/* Entitlements & Zero Commission Charter */}
          <div className="rounded-md border border-border bg-card p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-bold text-brand-ink">
                  {CONTRACTOR_PLANS[entitlements.effectiveTier].name}
                </h2>
                <Badge
                  variant={entitlements.isPaidActive ? "verified" : "sand"}
                  className="text-xs uppercase"
                >
                  {entitlements.subscriptionStatus}
                </Badge>
              </div>
              <p className="text-sm text-muted-foreground">{entitlements.statusNote}</p>
              <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-status-success shrink-0" aria-hidden="true" />
                Subscriptions cover organization software tools only. Worker profiles remain permanently free with ₹0.00 commission on wages.
              </p>
            </div>
            {canManageBilling && entitlements.isPaidActive && (
              <Button
                variant="outline"
                disabled={isProcessingBilling}
                onClick={handleCancelSubscription}
                className="min-h-[44px] shrink-0"
              >
                Cancel Paid Subscription
              </Button>
            )}
          </div>

          {/* Upgrade Checkout Panel (Owner Only) */}
          {canManageBilling && (
            <div className="rounded-md border border-border bg-card p-5 sm:p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-lg font-bold text-brand-ink">Upgrade Organization Plan</h3>
                  <p className="text-xs text-muted-foreground">
                    Plan capacity activates only after server-side payment verification succeeds. Failed payments never elevate entitlements.
                  </p>
                </div>
                <div className="inline-flex rounded-sm border border-border bg-surface-subtle p-1">
                  <button
                    type="button"
                    onClick={() => setCheckoutCycle("monthly")}
                    className={`px-3 min-h-[38px] text-xs font-semibold rounded-xs ${
                      checkoutCycle === "monthly"
                        ? "bg-card text-brand-ink shadow-sovereign-sm"
                        : "text-muted-foreground"
                    }`}
                  >
                    Monthly
                  </button>
                  <button
                    type="button"
                    onClick={() => setCheckoutCycle("annual")}
                    className={`px-3 min-h-[38px] text-xs font-semibold rounded-xs ${
                      checkoutCycle === "annual"
                        ? "bg-card text-brand-ink shadow-sovereign-sm"
                        : "text-muted-foreground"
                    }`}
                  >
                    Annual (2 months free)
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {(["starter", "pro", "business"] as SubscriptionTier[]).map((tierKey) => {
                  const plan = CONTRACTOR_PLANS[tierKey];
                  const isCurrent = entitlements.effectiveTier === tierKey;
                  const isSelected = tierKey !== "starter" && checkoutTier === tierKey;
                  const price =
                    checkoutCycle === "annual" ? plan.priceAnnualInr : plan.priceMonthlyInr;
                  return (
                    <div
                      key={tierKey}
                      className={`rounded-md border p-4 flex flex-col justify-between gap-4 ${
                        isSelected
                          ? "border-primary bg-surface-subtle"
                          : "border-border bg-surface-elevated"
                      }`}
                    >
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="font-bold text-brand-ink">{plan.name}</h4>
                          {isCurrent && (
                            <Badge variant="verified" className="text-[11px]">
                              Active
                            </Badge>
                          )}
                        </div>
                        <p className="text-2xl font-bold text-foreground tabular-nums">
                          ₹{price.toLocaleString("en-IN")}
                          <span className="text-xs font-normal text-muted-foreground">
                            {tierKey === "starter"
                              ? " / forever · Free tier"
                              : `/${checkoutCycle === "annual" ? "year" : "month"} + 18% GST`}
                          </span>
                        </p>
                        <ul className="space-y-1.5 text-xs text-muted-foreground">
                          {plan.features.map((feat) => (
                            <li key={feat} className="flex items-start gap-1.5">
                              <Check className="w-3.5 h-3.5 text-status-success shrink-0 mt-0.5" aria-hidden="true" />
                              <span>{feat}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                      {tierKey !== "starter" && (
                        <Button
                          type="button"
                          variant={isSelected ? "default" : "outline"}
                          onClick={() => setCheckoutTier(tierKey)}
                          className="min-h-[44px] w-full"
                        >
                          {isSelected ? `Selected: ${plan.name}` : `Select ${plan.name}`}
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Transparent 18% GST Breakdown & Checkout Controls */}
              <div className="rounded-sm border border-border bg-surface-elevated p-4 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
                  <div>
                    <span className="text-xs text-muted-foreground block">Base Subtotal</span>
                    <strong className="tabular-nums">
                      ₹{checkoutBreakdown.baseAmount.toLocaleString("en-IN")}
                    </strong>
                  </div>
                  <div>
                    <span className="text-xs text-muted-foreground block">GST (18%)</span>
                    <strong className="tabular-nums">
                      ₹{checkoutBreakdown.gstAmount.toLocaleString("en-IN")}
                    </strong>
                  </div>
                  <div>
                    <span className="text-xs text-muted-foreground block">Total Payable</span>
                    <strong className="text-lg text-brand-ink tabular-nums">
                      ₹{checkoutBreakdown.totalAmount.toLocaleString("en-IN")}
                    </strong>
                  </div>
                </div>

                <label className="flex items-start gap-2.5 text-xs text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={billingConsentAgreed}
                    onChange={(e) => setBillingConsentAgreed(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded-xs border-border-strong accent-primary"
                  />
                  <span>
                    I authorize a {checkoutCycle} {CONTRACTOR_PLANS[checkoutTier].name} subscription
                    order for {organization.company_name} with transparent 18% GST and acknowledge
                    that KAAMSETU charges ₹0.00 commission on worker wages.
                  </span>
                </label>

                {lastBillingError && (
                  <div
                    role="alert"
                    className="rounded-sm border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
                  >
                    {lastBillingError}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    type="button"
                    disabled={isProcessingBilling || !billingConsentAgreed}
                    onClick={() => handleBillingCheckout(false)}
                    className="min-h-[44px]"
                  >
                    {isProcessingBilling
                      ? "Verifying on server..."
                      : `Verify & Activate ${CONTRACTOR_PLANS[checkoutTier].name} (Sandbox)`}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isProcessingBilling || !billingConsentAgreed}
                    onClick={() => handleBillingCheckout(true)}
                    className="min-h-[44px]"
                  >
                    Test Failed Payment (No Upgrade)
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* Real Billing History Ledger */}
          <div className="rounded-md border border-border bg-card p-5 sm:p-6 space-y-4">
            <h3 className="text-lg font-bold text-brand-ink">
              Billing History &amp; GST Invoices ({billingHistory.length})
            </h3>
            {billingHistory.length === 0 ? (
              <EmptyState
                icon={<Building2 className="w-6 h-6" aria-hidden="true" />}
                title="No paid subscription orders yet"
                description="Your organization is using the free Starter plan. Paid checkout orders and GST summaries will appear here once generated."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-border bg-surface-subtle text-left text-xs font-semibold text-muted-foreground">
                      <th className="py-3 px-3">Order Reference</th>
                      <th className="py-3 px-3">Plan &amp; Cycle</th>
                      <th className="py-3 px-3">Base</th>
                      <th className="py-3 px-3">GST (18%)</th>
                      <th className="py-3 px-3">Total (INR)</th>
                      <th className="py-3 px-3">Status</th>
                      <th className="py-3 px-3">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-divider">
                    {billingHistory.map((ord) => (
                      <tr key={ord.id}>
                        <td className="py-3 px-3 font-mono text-xs text-foreground">
                          {ord.order_reference}
                        </td>
                        <td className="py-3 px-3 capitalize">
                          {ord.plan_tier} ({ord.billing_cycle})
                        </td>
                        <td className="py-3 px-3 tabular-nums">
                          ₹{Number(ord.base_amount).toLocaleString("en-IN")}
                        </td>
                        <td className="py-3 px-3 tabular-nums">
                          ₹{Number(ord.gst_amount).toLocaleString("en-IN")}
                        </td>
                        <td className="py-3 px-3 font-semibold tabular-nums">
                          ₹{Number(ord.total_amount).toLocaleString("en-IN")}
                        </td>
                        <td className="py-3 px-3">
                          <Badge
                            variant={
                              ord.status === "captured"
                                ? "verified"
                                : ord.status === "failed"
                                  ? "destructive"
                                  : "outline"
                            }
                            className="text-xs capitalize"
                          >
                            {ord.status}
                          </Badge>
                        </td>
                        <td className="py-3 px-3 text-xs text-muted-foreground tabular-nums">
                          {new Date(ord.created_at).toLocaleDateString("en-IN")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}
    </main>
  );
}
