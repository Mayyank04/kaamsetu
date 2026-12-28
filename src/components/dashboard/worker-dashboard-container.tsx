"use client";

import * as React from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import {
  WorkerDashboardData,
  DashboardSkill,
  DashboardPortfolioItem,
  DashboardWorkerProfile,
  DashboardCredentialInfo,
} from "@/types/dashboard";
import { AvailabilityState } from "@/types/database.types";
import { DashboardHeader } from "@/components/dashboard/dashboard-header";
import { AnalyticsOverview } from "@/components/dashboard/analytics-overview";
import { IdentityWidget } from "@/components/dashboard/identity-widget";
import { SkillsManager } from "@/components/dashboard/skills-manager";
import { PortfolioManager } from "@/components/dashboard/portfolio-manager";
import { JobRequests } from "@/components/dashboard/job-requests";
import { AvailabilitySettings } from "@/components/dashboard/availability-settings";
import { WorkHistoryView } from "@/components/dashboard/work-history-view";
import { ReviewsView } from "@/components/dashboard/reviews-view";
import { useModalFocusTrap } from "@/lib/a11y/use-modal-focus";
import type { ExtractedVoiceIntent } from "@/components/voice/intelligent-voice-assistant";

const ProfileEditorModal = dynamic(
  () =>
    import("@/components/dashboard/profile-editor-modal").then(
      (mod) => mod.ProfileEditorModal
    ),
  { ssr: false }
);

const IntelligentVoiceAssistant = dynamic(
  () =>
    import("@/components/voice/intelligent-voice-assistant").then(
      (mod) => mod.IntelligentVoiceAssistant
    ),
  { ssr: false }
);
import {
  LayoutDashboard,
  User,
  Award,
  Briefcase,
  CalendarCheck,
  Layers,
  ShieldCheck,
  TrendingUp,
  Bell,
  Settings,
  Mail,
  Building2,
  CheckCircle2,
  ChevronRight,
  ExternalLink,
  Edit3,
  MapPin,
  Check,
  X as XIcon,
  Mic,
  Eye,
  KeyRound,
  AlertTriangle,
  Lock,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth/use-auth";
import { useTranslation } from "@/lib/i18n/i18n-context";
import { SUPPORTED_LOCALES_METADATA } from "@/lib/i18n/translations";

export type WorkerDashboardTab =
  | "dashboard"
  | "profile"
  | "skills"
  | "opportunities"
  | "bookings"
  | "portfolio"
  | "credentials"
  | "earnings"
  | "notifications"
  | "settings";

interface WorkerDashboardContainerProps {
  initialData: WorkerDashboardData;
}

function recomputeAnalytics(
  prev: WorkerDashboardData
): WorkerDashboardData["analytics"] {
  const tasks = [
    {
      id: "task-profile",
      title: "Trade Headline & Biography",
      description:
        prev.profile.headline && prev.profile.bio
          ? "Craft headline and bio saved"
          : "Add your trade headline and work summary",
      completed: Boolean(prev.profile.headline?.trim() && prev.profile.bio?.trim()),
      impactScore: 20,
    },
    {
      id: "task-photo",
      title: "Profile Photograph",
      description: prev.profile.avatarUrl
        ? "Profile photo uploaded"
        : "Upload a clear profile photo so customers recognize you",
      completed: Boolean(prev.profile.avatarUrl),
      impactScore: 20,
    },
    {
      id: "task-skills",
      title: "Craft Skills Listed",
      description:
        prev.skills.length > 0
          ? `${prev.skills.length} skill(s) listed on profile`
          : "Add at least one hands-on skill",
      completed: prev.skills.length >= 1,
      impactScore: 20,
    },
    {
      id: "task-portfolio",
      title: "Work Sample Photos",
      description:
        prev.portfolio.length > 0
          ? `${prev.portfolio.length} project photo(s) uploaded`
          : "Upload at least 1 photo of your completed work",
      completed: prev.portfolio.length >= 1,
      impactScore: 20,
    },
    {
      id: "task-publish",
      title: "Public Directory Visibility",
      description: prev.profile.isPublished
        ? "Discoverable in the public directory"
        : "Switch visibility on when ready to receive bookings",
      completed: Boolean(prev.profile.isPublished),
      impactScore: 20,
    },
  ];
  const completionPercentage = tasks.reduce(
    (sum, item) => sum + (item.completed ? item.impactScore : 0),
    0
  );
  return {
    ...prev.analytics,
    inquiriesCount: prev.bookings.length,
    completionPercentage,
    completionTasks: tasks,
  };
}

export function WorkerDashboardContainer({
  initialData,
}: WorkerDashboardContainerProps) {
  const { logout } = useAuth();
  const { t } = useTranslation();
  const [data, setData] = React.useState<WorkerDashboardData>(initialData);
  const [activeTab, setActiveTab] =
    React.useState<WorkerDashboardTab>("dashboard");
  const [isEditModalOpen, setIsEditModalOpen] = React.useState(false);
  const [isVoiceAssistantOpen, setIsVoiceAssistantOpen] = React.useState(false);
  const voiceModalRef = useModalFocusTrap<HTMLDivElement>(isVoiceAssistantOpen, () =>
    setIsVoiceAssistantOpen(false)
  );
  const [isPublishing, setIsPublishing] = React.useState(false);
  const [pendingInvitations, setPendingInvitations] = React.useState<any[]>([]);
  const [openOpportunities, setOpenOpportunities] = React.useState<any[]>([]);
  const [applyingOppId, setApplyingOppId] = React.useState<string | null>(null);
  const [institutionalCredentials, setInstitutionalCredentials] = React.useState<
    Array<{
      id: string;
      credential_identifier: string;
      trade_title: string;
      nsqf_level?: number | null;
      status: string;
      is_simulated?: boolean;
      evidence_origin?: string;
      worker_disclosure_enabled?: boolean;
      issued_at?: string;
      expires_at?: string | null;
      institutionName?: string;
      institutions?: { name?: string } | null;
    }>
  >([]);
  const [togglingCredId, setTogglingCredId] = React.useState<string | null>(null);

  const updateDataWithAnalytics = (
    updater: (prev: WorkerDashboardData) => WorkerDashboardData
  ) => {
    setData((prev) => {
      const next = updater(prev);
      return { ...next, analytics: recomputeAnalytics(next) };
    });
  };

  const handleVoiceIntentConfirmed = async (intent: ExtractedVoiceIntent) => {
    setIsVoiceAssistantOpen(false);
    if (!intent) return;

    try {
      const updates: Partial<DashboardWorkerProfile> = {};
      if (intent.primaryTrade) {
        updates.occupation = intent.primaryTrade;
        updates.headline = intent.primaryTrade;
      }
      if (intent.city) updates.city = intent.city;
      if (intent.state) updates.state = intent.state;
      if (intent.yearsExperience) updates.yearsExperience = intent.yearsExperience;

      const res = await fetch("/api/worker/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: data.profile.id,
          occupation: intent.primaryTrade,
          headline: intent.primaryTrade,
          city: intent.city,
          state: intent.state,
          years_experience: intent.yearsExperience,
        }),
      });
      if (!res.ok) throw new Error("Failed to save voice update");

      updateDataWithAnalytics((prev) => ({
        ...prev,
        profile: { ...prev.profile, ...updates },
      }));
      toast.success("Profile updated via voice input");
    } catch {
      toast.error("Failed to save voice updates");
    }
  };

  React.useEffect(() => {
    fetch("/api/worker/invitations")
      .then((res) => res.json())
      .then((res) => {
        if (Array.isArray(res.data)) setPendingInvitations(res.data);
      })
      .catch(() => {});

    fetch("/api/worker/opportunities")
      .then((res) => res.json())
      .then((res) => {
        if (Array.isArray(res.data?.opportunities)) {
          setOpenOpportunities(res.data.opportunities);
        }
      })
      .catch(() => {});

    fetch("/api/institution/credentials")
      .then((res) => res.json())
      .then((res) => {
        if (Array.isArray(res.data?.credentials)) {
          setInstitutionalCredentials(res.data.credentials);
        }
      })
      .catch(() => {});
  }, []);

  const handleToggleCredentialDisclosure = async (
    credentialId: string,
    nextEnabled: boolean
  ) => {
    setTogglingCredId(credentialId);
    try {
      const res = await fetch("/api/institution/credentials", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          credentialId,
          action: "toggle_disclosure",
          workerDisclosureEnabled: nextEnabled,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error?.message || "Could not update credential disclosure");
      }
      setInstitutionalCredentials((prev) =>
        prev.map((c) =>
          c.id === credentialId
            ? { ...c, worker_disclosure_enabled: nextEnabled }
            : c
        )
      );
      toast.success(
        nextEnabled
          ? "Institutional credential is now publicly verifiable"
          : "Institutional credential hidden from public verification"
      );
    } catch (err: unknown) {
      toast.error(
        err instanceof Error ? err.message : "Failed to update credential disclosure"
      );
    } finally {
      setTogglingCredId(null);
    }
  };

  const handleApplyOpportunity = async (opportunityId: string, matchScore?: number) => {
    setApplyingOppId(opportunityId);
    try {
      const res = await fetch("/api/worker/opportunities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          opportunityId,
          matchScore: matchScore ?? 80,
          workerConsentGiven: true,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error?.message || "Could not submit application");
      }
      toast.success(json.meta?.message || "Application submitted with your consent");
      setOpenOpportunities((prev) =>
        prev.map((opp) =>
          opp.id === opportunityId
            ? { ...opp, hasApplied: true, applicationStatus: "applied" }
            : opp
        )
      );
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to apply");
    } finally {
      setApplyingOppId(null);
    }
  };

  const handleRespondInvitation = async (
    invitationId: string,
    action: "accept" | "reject"
  ) => {
    try {
      const res = await fetch(
        `/api/worker/invitations/${invitationId}/respond`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        }
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Failed to respond");

      toast.success(json.meta?.message || "Response recorded");
      setPendingInvitations((prev) =>
        prev.filter((i) => i.id !== invitationId)
      );
    } catch (err: unknown) {
      toast.error(
        err instanceof Error ? err.message : "Failed to process invitation"
      );
    }
  };

  const handleTogglePublish = async (newStatus: boolean) => {
    setIsPublishing(true);
    try {
      const res = await fetch("/api/worker/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: data.profile.id,
          is_published: newStatus,
        }),
      });

      if (!res.ok) throw new Error("Failed to update visibility");

      updateDataWithAnalytics((prev) => ({
        ...prev,
        profile: {
          ...prev.profile,
          isPublished: newStatus,
        },
      }));
      toast.success(
        newStatus
          ? "Profile is now publicly discoverable"
          : "Profile switched to private draft mode"
      );
    } catch {
      toast.error("Failed to update visibility status");
    } finally {
      setIsPublishing(false);
    }
  };

  const handleUpdateAvailability = async (
    status: AvailabilityState,
    radiusKm: number
  ) => {
    try {
      const res = await fetch("/api/worker/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: data.profile.id,
          availability_status: status,
          service_radius_km: radiusKm,
        }),
      });

      if (!res.ok) throw new Error("Failed to save availability");

      updateDataWithAnalytics((prev) => ({
        ...prev,
        profile: {
          ...prev.profile,
          availabilityStatus: status,
          serviceRadiusKm: radiusKm,
        },
      }));
      toast.success("Availability and service radius saved");
    } catch {
      toast.error("Failed to save availability");
    }
  };

  const handleSaveProfile = async (
    updates: Partial<DashboardWorkerProfile>
  ) => {
    const res = await fetch("/api/worker/profile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: data.profile.id,
        occupation: updates.occupation,
        headline: updates.headline,
        bio: updates.bio,
        years_experience: updates.yearsExperience,
        daily_rate_min: updates.dailyRateMin,
        daily_rate_max: updates.dailyRateMax,
        city: updates.city,
        state: updates.state,
        service_radius_km: updates.serviceRadiusKm,
        avatar_url: updates.avatarUrl,
      }),
    });

    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg =
        json.error?.message || json.message || "Failed to save profile changes.";
      toast.error(msg);
      throw new Error(msg);
    }

    updateDataWithAnalytics((prev) => ({
      ...prev,
      profile: {
        ...prev.profile,
        ...updates,
      },
    }));
    toast.success("Profile updated successfully");
  };

  const handleAddSkill = async (
    name: string,
    category: string,
    years: number
  ) => {
    const res = await fetch("/api/worker/skills", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        worker_profile_id: data.profile.id || undefined,
        name,
        category,
        years_practiced: years,
      }),
    });

    const json = await res.json();
    if (!res.ok || !json.success) {
      const msg =
        json.error?.message || json.error || "Could not save skill.";
      toast.error(msg);
      throw new Error(msg);
    }

    const savedSkill: DashboardSkill = json.data || {
      id: `sk-decl-${Date.now()}`,
      name,
      category,
      isPrimary: false,
      verificationType: "self_declared",
      yearsPracticed: years,
      declaredAt: new Date().toISOString().split("T")[0],
    };

    updateDataWithAnalytics((prev) => ({
      ...prev,
      skills: [
        ...prev.skills.filter((s) => s.id !== savedSkill.id),
        savedSkill,
      ],
    }));
    toast.success(`Self-declared skill "${name}" saved`);
  };

  const handleRemoveSkill = async (skillId: string) => {
    const res = await fetch(
      `/api/worker/skills?id=${encodeURIComponent(skillId)}`,
      { method: "DELETE" }
    );
    const json = await res.json();
    if (!res.ok || !json.success) {
      toast.error(json.error?.message || json.error || "Could not remove skill.");
      return;
    }

    updateDataWithAnalytics((prev) => ({
      ...prev,
      skills: prev.skills.filter((s) => s.id !== skillId),
    }));
    toast.success("Skill removed from profile");
  };

  const handleAddPortfolioItem = async (item: {
    title: string;
    description: string;
    imageUrl: string;
    category: string;
    projectDate: string;
    clientTestimony: string;
  }) => {
    const res = await fetch("/api/worker/portfolio", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        worker_profile_id: data.profile.id,
        title: item.title,
        description: item.description,
        image_url: item.imageUrl,
        category: item.category,
        project_date: item.projectDate,
        client_testimony: item.clientTestimony,
      }),
    });

    const json = await res.json();
    if (!res.ok || !json.success) {
      const msg =
        json.error?.message || json.message || "Could not save portfolio project.";
      toast.error(msg);
      throw new Error(msg);
    }

    const newPortItem: DashboardPortfolioItem = {
      id: json.data?.id || `port-${Date.now()}`,
      workerProfileId: data.profile.id,
      title: item.title,
      description: item.description,
      imageUrl: item.imageUrl,
      category: item.category,
      projectDate: item.projectDate,
      clientTestimony: item.clientTestimony,
      createdAt: json.data?.createdAt || new Date().toISOString(),
    };

    updateDataWithAnalytics((prev) => ({
      ...prev,
      portfolio: [newPortItem, ...prev.portfolio],
    }));
    toast.success("Portfolio project added");
  };

  const handleDeletePortfolioItem = async (id: string) => {
    const res = await fetch(
      `/api/worker/portfolio?id=${encodeURIComponent(id)}`,
      { method: "DELETE" }
    );
    if (!res.ok) {
      toast.error("Could not delete portfolio project");
      return;
    }

    updateDataWithAnalytics((prev) => ({
      ...prev,
      portfolio: prev.portfolio.filter((p) => p.id !== id),
    }));
    toast.success("Portfolio project deleted");
  };

  const handleUpdateBookingStatus = async (
    bookingId: string,
    status: "confirmed" | "in_progress" | "completed" | "cancelled",
    cancellationReason?: string
  ) => {
    const res = await fetch(`/api/worker/bookings/${bookingId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status,
        cancellation_reason: cancellationReason?.trim() || undefined,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(
        json.error?.message ||
          (typeof json.error === "string" ? json.error : null) ||
          json.message ||
          "Failed to update booking status"
      );
      return;
    }

    updateDataWithAnalytics((prev) => {
      const nextBookings = prev.bookings.map((b) =>
        b.id === bookingId
          ? {
              ...b,
              status,
              cancellationReason: cancellationReason?.trim() || b.cancellationReason,
              finalCost:
                status === "completed"
                  ? b.finalCost ?? b.estimatedCost
                  : b.finalCost,
            }
          : b
      );
      const completedBooking = nextBookings.find(
        (b) => b.id === bookingId && status === "completed"
      );
      const nextWorkRecords =
        completedBooking &&
        !prev.workRecords.some((wr) => wr.id === `wr-bk-${completedBooking.id}`)
          ? [
              {
                id: `wr-bk-${completedBooking.id}`,
                projectTitle: completedBooking.serviceTitle,
                contractorOrClient: completedBooking.clientName,
                location: completedBooking.locationCity || prev.profile.city,
                startDate: completedBooking.scheduledStart.split("T")[0],
                endDate: (
                  completedBooking.scheduledEnd ||
                  completedBooking.scheduledStart
                ).split("T")[0],
                hoursLogged: null,
                tradeCategory: prev.profile.category || prev.profile.occupation,
                verifiedByContractor: false,
                verificationHash: null,
              },
              ...prev.workRecords,
            ]
          : prev.workRecords;

      return {
        ...prev,
        bookings: nextBookings,
        workRecords: nextWorkRecords,
      };
    });
    toast.success(`Booking marked as ${status}`);
  };

  const handleCredentialUpdated = (next: DashboardCredentialInfo) => {
    setData((prev) => ({ ...prev, credential: next }));
  };

  // Real Earnings Ledger derived strictly from actual bookings (₹0.00 permanent commission)
  const completedBookings = data.bookings.filter(
    (b) => b.status === "completed"
  );
  const confirmedBookings = data.bookings.filter(
    (b) => b.status === "confirmed" || b.status === "in_progress"
  );
  const completedGrossEarnings = completedBookings.reduce(
    (sum, b) => sum + Number(b.finalCost ?? b.estimatedCost ?? 0),
    0
  );
  const scheduledCommittedEarnings = confirmedBookings.reduce(
    (sum, b) => sum + Number(b.estimatedCost ?? 0),
    0
  );
  const ledgerBookings = [...completedBookings, ...confirmedBookings];

  // Dynamic Notifications derived strictly from real worker state
  const pendingBookingsCount = data.bookings.filter(
    (b) => b.status === "requested"
  ).length;
  const incompleteTasks = data.analytics.completionTasks.filter(
    (task) => !task.completed
  );

  const notifications = React.useMemo(() => {
    const items: {
      id: string;
      tone: "info" | "warning" | "success";
      title: string;
      body: string;
      tag: string;
      actionTab?: WorkerDashboardTab;
      actionLabel?: string;
    }[] = [];

    if (pendingBookingsCount > 0) {
      items.push({
        id: "notif-pending-bookings",
        tone: "warning",
        title: `${pendingBookingsCount} Pending Client Booking Request${pendingBookingsCount === 1 ? "" : "s"}`,
        body: "Review scheduled dates and respond promptly so customers know your availability.",
        tag: "Booking Action",
        actionTab: "bookings",
        actionLabel: "Review Bookings",
      });
    }

    if (pendingInvitations.length > 0) {
      items.push({
        id: "notif-invitations",
        tone: "warning",
        title: `${pendingInvitations.length} Contractor Crew Invitation${pendingInvitations.length === 1 ? "" : "s"}`,
        body: "Explicit worker consent is required before joining any contractor roster.",
        tag: "Work Opportunity",
        actionTab: "opportunities",
        actionLabel: "Review Invitations",
      });
    }

    if (data.credential?.needsRotation) {
      items.push({
        id: "notif-key-rotation",
        tone: "warning",
        title: `Signing Key Update Available (${data.credential.keyVersion} → ${data.credential.activeKeyVersion})`,
        body: "Re-sign your digital skill card with the active KAAMSETU trust key from the Credentials tab.",
        tag: "Credential Security",
        actionTab: "credentials",
        actionLabel: "Rotate Key",
      });
    }

    items.push({
      id: "notif-visibility",
      tone: data.profile.isPublished ? "success" : "info",
      title: data.profile.isPublished
        ? "Public Directory Listing Active"
        : "Profile Currently in Private Mode",
      body: data.profile.isPublished
        ? `Your profile (${data.profile.registryId}) is discoverable in Find Professionals and QR verification.`
        : "Your profile is hidden from Find Professionals and public QR verification until you switch visibility on.",
      tag: "Visibility Status",
      actionTab: "settings",
      actionLabel: "Privacy Settings",
    });

    if (incompleteTasks.length > 0) {
      items.push({
        id: "notif-milestones",
        tone: "info",
        title: `${incompleteTasks.length} Profile Milestone${incompleteTasks.length === 1 ? "" : "s"} Remaining`,
        body: `Next recommended item: ${incompleteTasks[0].title} — ${incompleteTasks[0].description}.`,
        tag: "Profile Strength",
        actionTab:
          incompleteTasks[0].id === "task-portfolio"
            ? "portfolio"
            : incompleteTasks[0].id === "task-skills"
              ? "skills"
              : "profile",
        actionLabel: "Complete Now",
      });
    }

    return items;
  }, [
    pendingBookingsCount,
    pendingInvitations.length,
    data.credential?.needsRotation,
    data.credential?.keyVersion,
    data.credential?.activeKeyVersion,
    data.profile.isPublished,
    data.profile.registryId,
    incompleteTasks,
  ]);

  const navTabs = [
    {
      id: "dashboard",
      label: t.dashboard?.tabDashboard || "Dashboard",
      icon: LayoutDashboard,
    },
    {
      id: "profile",
      label: t.dashboard?.tabProfile || "My Profile",
      icon: User,
    },
    {
      id: "skills",
      label: `${t.dashboard?.tabSkills || "My Skills"} (${data.skills.length})`,
      icon: Award,
    },
    {
      id: "opportunities",
      label: `${t.dashboard?.tabOpportunities || "Opportunities"} (${pendingInvitations.length})`,
      icon: Briefcase,
    },
    {
      id: "bookings",
      label: `${t.dashboard?.tabBookings || "Bookings"} (${data.bookings.length})`,
      icon: CalendarCheck,
    },
    {
      id: "portfolio",
      label: `${t.dashboard?.tabPortfolio || "Portfolio"} (${data.portfolio.length})`,
      icon: Layers,
    },
    {
      id: "credentials",
      label: t.dashboard?.tabCredentials || "Skill Card & Trust",
      icon: ShieldCheck,
    },
    {
      id: "earnings",
      label: t.dashboard?.tabEarnings || "Earnings & Payouts",
      icon: TrendingUp,
    },
    {
      id: "notifications",
      label: `${t.dashboard?.tabNotifications || "Notifications"} (${notifications.length})`,
      icon: Bell,
    },
    {
      id: "settings",
      label: t.dashboard?.tabSettings || "Settings & Security",
      icon: Settings,
    },
  ] as const;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      {/* 1. Header with Welcome, Publish Switch & Completion Meter */}
      <DashboardHeader
        profile={data.profile}
        completionPercentage={data.analytics.completionPercentage}
        completionTasks={data.analytics.completionTasks}
        onTogglePublish={handleTogglePublish}
        onOpenEditModal={() => setIsEditModalOpen(true)}
        isPublishing={isPublishing}
      />

      {/* 2. Grounded Account Metrics Bar */}
      <AnalyticsOverview
        analytics={data.analytics}
        profile={data.profile}
        skills={data.skills}
        bookings={data.bookings}
        portfolioCount={data.portfolio.length}
        credential={data.credential}
      />

      {/* 3. Navigation Tab Bar */}
      <div
        role="tablist"
        aria-label="Worker dashboard sections"
        className="flex items-center gap-1.5 overflow-x-auto pb-2 border-b border-border"
      >
        {navTabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id as WorkerDashboardTab)}
              className={`flex items-center gap-2 px-3.5 py-2.5 min-h-[44px] rounded-xs font-semibold text-xs whitespace-nowrap transition-colors border ${
                isActive
                  ? "bg-primary text-primary-foreground border-primary shadow-xs font-bold"
                  : "bg-card text-muted-foreground border-border hover:text-brand-ink hover:bg-surface-subtle"
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* 4. Active Tab Content Panels */}
      <div className="space-y-8">
        {/* PANEL 1: DASHBOARD OVERVIEW */}
        {activeTab === "dashboard" && (
          <div className="space-y-8">
            <div className="rounded-md border border-border bg-card p-5 sm:p-6 shadow-sovereign-sm space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-divider">
                <div>
                  <Badge variant="outline" className="text-[10px] uppercase font-mono mb-1.5">
                    Action Hub
                  </Badge>
                  <h2 className="font-serif text-xl sm:text-2xl font-bold text-brand-ink">
                    Next Steps to Get Booked
                  </h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Control your availability, public visibility, service radius, and incoming requests from one place.
                  </p>
                </div>

                <Button
                  size="sm"
                  onClick={() => setIsVoiceAssistantOpen(true)}
                  className="min-h-[44px] text-xs px-4 self-start sm:self-auto"
                >
                  <Mic className="w-4 h-4 mr-1.5" aria-hidden="true" />
                  Speak to Update Profile
                </Button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 text-xs">
                <div className="p-4 rounded-sm border border-border bg-surface-elevated space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-mono text-muted-foreground uppercase">
                      Availability
                    </span>
                    <span
                      className={`w-2.5 h-2.5 rounded-full ${
                        data.profile.availabilityStatus === "available"
                          ? "bg-status-success"
                          : "bg-status-warning"
                      }`}
                    />
                  </div>
                  <p className="font-bold text-brand-ink text-sm">
                    {data.profile.availabilityStatus === "available"
                      ? "Available for Bookings"
                      : data.profile.availabilityStatus === "on_site"
                        ? "Currently On-Site"
                        : "Paused / Unavailable"}
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      handleUpdateAvailability(
                        data.profile.availabilityStatus === "available"
                          ? "unavailable"
                          : "available",
                        data.profile.serviceRadiusKm
                      )
                    }
                    className="text-xs text-brand-ink underline font-semibold min-h-[36px] flex items-center"
                  >
                    Switch to{" "}
                    {data.profile.availabilityStatus === "available"
                      ? "Unavailable"
                      : "Available"}
                  </button>
                </div>

                <div className="p-4 rounded-sm border border-border bg-surface-elevated space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-mono text-muted-foreground uppercase">
                      Public Directory
                    </span>
                    <Eye className="w-4 h-4 text-brand-ink" aria-hidden="true" />
                  </div>
                  <p className="font-bold text-brand-ink text-sm">
                    {data.profile.isPublished
                      ? "Visible to Customers"
                      : "Private Draft Mode"}
                  </p>
                  <button
                    type="button"
                    onClick={() => handleTogglePublish(!data.profile.isPublished)}
                    className="text-xs text-brand-ink underline font-semibold min-h-[36px] flex items-center"
                  >
                    Turn {data.profile.isPublished ? "Off (Private)" : "On (Public)"}
                  </button>
                </div>

                <div className="p-4 rounded-sm border border-border bg-surface-elevated space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-mono text-muted-foreground uppercase">
                      Bookings &amp; Invites
                    </span>
                    <Badge variant="sand" className="text-[10px] font-mono tabular-nums">
                      {pendingInvitations.length + pendingBookingsCount}
                    </Badge>
                  </div>
                  <p className="font-bold text-brand-ink text-sm">
                    {pendingBookingsCount > 0
                      ? `${pendingBookingsCount} Pending Booking${pendingBookingsCount === 1 ? "" : "s"}`
                      : pendingInvitations.length > 0
                        ? `${pendingInvitations.length} Crew Invite${pendingInvitations.length === 1 ? "" : "s"}`
                        : "All Caught Up"}
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      setActiveTab(
                        pendingBookingsCount > 0 ? "bookings" : "opportunities"
                      )
                    }
                    className="text-xs text-brand-ink underline font-semibold min-h-[36px] flex items-center"
                  >
                    Open Queue
                  </button>
                </div>

                <div className="p-4 rounded-sm border border-border bg-surface-elevated space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-mono text-muted-foreground uppercase">
                      Service Area
                    </span>
                    <MapPin className="w-4 h-4 text-brand-ink" aria-hidden="true" />
                  </div>
                  <p className="font-bold text-brand-ink text-sm tabular-nums">
                    {data.profile.serviceRadiusKm} km around {data.profile.city}
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab("settings")}
                    className="text-xs text-brand-ink underline font-semibold min-h-[36px] flex items-center"
                  >
                    Adjust Radius
                  </button>
                </div>
              </div>
            </div>

            {/* Recommended Next Steps */}
            <div className="rounded-md border border-border bg-card p-5 sm:p-6 shadow-sovereign-xs space-y-4">
              <div className="flex items-center justify-between border-b border-divider pb-3">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-5 h-5 text-brand-ink" aria-hidden="true" />
                  <h2 className="font-bold text-brand-ink text-base">
                    Profile Readiness Checklist
                  </h2>
                </div>
                <span className="text-xs font-mono text-muted-foreground tabular-nums">
                  {data.analytics.completionPercentage}% Complete
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="p-4 rounded-sm border border-border bg-surface-elevated space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-mono font-bold text-brand-ink uppercase">
                      Step 1
                    </span>
                    {data.skills.length >= 1 ? (
                      <Check className="w-4 h-4 text-status-success" aria-hidden="true" />
                    ) : (
                      <span className="text-[11px] text-status-warning font-semibold">
                        Pending
                      </span>
                    )}
                  </div>
                  <h3 className="font-bold text-brand-ink text-sm">
                    List Your Craft Skills
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Add your sub-trades and practical years so customers find you by skill.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab("skills")}
                    className="text-xs font-bold text-brand-ink hover:underline inline-flex items-center min-h-[36px]"
                  >
                    Manage Skills <ChevronRight className="w-4 h-4 ml-0.5" />
                  </button>
                </div>

                <div className="p-4 rounded-sm border border-border bg-surface-elevated space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-mono font-bold text-brand-ink uppercase">
                      Step 2
                    </span>
                    {data.portfolio.length > 0 ? (
                      <Check className="w-4 h-4 text-status-success" aria-hidden="true" />
                    ) : (
                      <span className="text-[11px] text-status-warning font-semibold">
                        Pending
                      </span>
                    )}
                  </div>
                  <h3 className="font-bold text-brand-ink text-sm">
                    Upload Work Photos
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Add real photographs of finished projects to showcase workmanship.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab("portfolio")}
                    className="text-xs font-bold text-brand-ink hover:underline inline-flex items-center min-h-[36px]"
                  >
                    Add Portfolio <ChevronRight className="w-4 h-4 ml-0.5" />
                  </button>
                </div>

                <div className="p-4 rounded-sm border border-border bg-surface-elevated space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-mono font-bold text-brand-ink uppercase">
                      Step 3
                    </span>
                    <span className="text-[11px] text-brand-ink font-semibold">
                      Ready
                    </span>
                  </div>
                  <h3 className="font-bold text-brand-ink text-sm">
                    Download &amp; Share Skill Card
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Save your QR-enabled skill card PNG or share your verification link with clients.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab("credentials")}
                    className="text-xs font-bold text-brand-ink hover:underline inline-flex items-center min-h-[36px]"
                  >
                    Open Skill Card <ChevronRight className="w-4 h-4 ml-0.5" />
                  </button>
                </div>
              </div>
            </div>

            {/* Split Row: Digital Skill Card & Availability */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
              <IdentityWidget
                profile={data.profile}
                credential={data.credential}
                onCredentialUpdated={handleCredentialUpdated}
              />
              <AvailabilitySettings
                currentStatus={data.profile.availabilityStatus}
                serviceRadiusKm={data.profile.serviceRadiusKm}
                city={data.profile.city}
                state={data.profile.state}
                onUpdateAvailability={handleUpdateAvailability}
              />
            </div>
          </div>
        )}

        {/* PANEL 2: MY PROFILE */}
        {activeTab === "profile" && (
          <div className="rounded-md border border-border bg-card p-5 sm:p-7 space-y-6 shadow-sovereign-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-divider pb-4">
              <div>
                <h2 className="font-serif text-xl sm:text-2xl font-bold text-brand-ink">
                  Worker Profile Details
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Public fields shown to customers when your visibility switch is turned on. Private phone and email are never exposed publicly.
                </p>
              </div>
              <Button
                size="sm"
                onClick={() => setIsEditModalOpen(true)}
                className="min-h-[44px] text-xs px-4 shrink-0"
              >
                <Edit3 className="w-4 h-4 mr-1.5" aria-hidden="true" />
                Edit Profile &amp; Photo
              </Button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-4">
                <div>
                  <span className="text-xs text-muted-foreground uppercase tracking-wider block">
                    Full Name
                  </span>
                  <span className="text-base font-bold text-brand-ink">
                    {data.profile.fullName}
                  </span>
                </div>
                <div>
                  <span className="text-xs text-muted-foreground uppercase tracking-wider block">
                    Primary Trade
                  </span>
                  <span className="text-base font-bold text-brand-ink">
                    {data.profile.occupation}
                  </span>
                </div>
                <div>
                  <span className="text-xs text-muted-foreground uppercase tracking-wider block">
                    Professional Headline
                  </span>
                  <p className="text-sm text-foreground mt-0.5">
                    {data.profile.headline || "Not provided yet"}
                  </p>
                </div>
                <div>
                  <span className="text-xs text-muted-foreground uppercase tracking-wider block">
                    Work Summary
                  </span>
                  <p className="text-sm text-foreground leading-relaxed mt-0.5 whitespace-pre-wrap">
                    {data.profile.bio ||
                      "No work summary written yet. Add a short description of your craft."}
                  </p>
                </div>
              </div>

              <div className="space-y-4">
                <div>
                  <span className="text-xs text-muted-foreground uppercase tracking-wider block">
                    Operating Area
                  </span>
                  <span className="text-base font-bold text-brand-ink flex items-center gap-1.5 mt-0.5">
                    <MapPin className="w-4 h-4" aria-hidden="true" />
                    {data.profile.city}, {data.profile.state} (PIN{" "}
                    {data.profile.pincode})
                  </span>
                </div>
                <div>
                  <span className="text-xs text-muted-foreground uppercase tracking-wider block">
                    Stated Experience
                  </span>
                  <span className="text-base font-bold text-brand-ink tabular-nums">
                    {data.profile.yearsExperience} Years
                  </span>
                </div>
                <div>
                  <span className="text-xs text-muted-foreground uppercase tracking-wider block">
                    Daily Wage Range
                  </span>
                  <span className="text-base font-bold text-brand-ink tabular-nums">
                    {data.profile.dailyRateMin > 0 && data.profile.dailyRateMax > 0
                      ? `₹${data.profile.dailyRateMin.toLocaleString("en-IN")} – ₹${data.profile.dailyRateMax.toLocaleString("en-IN")} / day`
                      : "On consultation"}
                  </span>
                </div>
                <div>
                  <span className="text-xs text-muted-foreground uppercase tracking-wider block">
                    Service Radius
                  </span>
                  <span className="text-sm text-foreground font-medium tabular-nums">
                    Up to {data.profile.serviceRadiusKm} km
                  </span>
                </div>
                <div>
                  <span className="text-xs text-muted-foreground uppercase tracking-wider block">
                    Public Links
                  </span>
                  <div className="flex flex-wrap gap-4 pt-1">
                    {data.profile.slug && (
                      <Link
                        href={`/profile/${data.profile.slug}`}
                        className="text-xs text-brand-ink hover:underline font-bold inline-flex items-center gap-1 min-h-[36px]"
                      >
                        Public Profile <ExternalLink className="w-3.5 h-3.5" />
                      </Link>
                    )}
                    <Link
                      href={`/verify/${encodeURIComponent(data.profile.registryId)}`}
                      className="text-xs text-brand-ink hover:underline font-bold inline-flex items-center gap-1 min-h-[36px]"
                    >
                      QR Verification Page <ExternalLink className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* PANEL 3: MY SKILLS */}
        {activeTab === "skills" && (
          <SkillsManager
            skills={data.skills}
            onAddSkill={handleAddSkill}
            onRemoveSkill={handleRemoveSkill}
          />
        )}

        {/* PANEL 4: WORK OPPORTUNITIES */}
        {activeTab === "opportunities" && (
          <div className="space-y-6">
            {pendingInvitations.length > 0 ? (
              <div className="bg-card border border-border rounded-md p-6 space-y-4 shadow-sovereign-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-divider pb-3">
                  <div className="flex items-center gap-2">
                    <Mail className="w-5 h-5 text-brand-ink" aria-hidden="true" />
                    <h2 className="font-bold text-brand-ink text-base">
                      Incoming Contractor Crew Invitations ({pendingInvitations.length})
                    </h2>
                  </div>
                  <Badge variant="sand" className="text-[10px] font-mono">
                    WORKER CONSENT REQUIRED
                  </Badge>
                </div>

                <div className="space-y-3">
                  {pendingInvitations.map((inv) => (
                    <div
                      key={inv.id}
                      className="bg-surface-elevated border border-border p-4 rounded-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4"
                    >
                      <div>
                        <div className="font-bold text-brand-ink text-sm flex items-center gap-2">
                          <Building2 className="w-4 h-4" aria-hidden="true" />
                          {inv.organizationName} ({inv.organizationCity})
                        </div>
                        <div className="text-xs text-foreground mt-1">
                          Role: <strong>{inv.proposed_role}</strong> · Daily Wage:{" "}
                          <strong className="tabular-nums">
                            ₹{inv.proposed_daily_wage || "Standard"} / day
                          </strong>
                        </div>
                        {inv.message && (
                          <p className="text-xs text-muted-foreground mt-1 italic">
                            &ldquo;{inv.message}&rdquo;
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleRespondInvitation(inv.id, "reject")}
                          className="min-h-[44px] text-xs"
                        >
                          Decline
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => handleRespondInvitation(inv.id, "accept")}
                          className="min-h-[44px] text-xs"
                        >
                          Accept &amp; Join Crew
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="rounded-md border border-border bg-card p-8 text-center space-y-3">
                <Briefcase
                  className="w-8 h-8 text-muted-foreground mx-auto"
                  aria-hidden="true"
                />
                <h3 className="font-bold text-brand-ink text-base">
                  No Open Crew Invitations Right Now
                </h3>
                <p className="text-xs text-muted-foreground max-w-md mx-auto leading-relaxed">
                  When contractors in {data.profile.city} invite you to a project crew, the invitation will appear here for your explicit approval.
                </p>
                <div className="pt-2">
                  <Button variant="outline" asChild size="sm" className="min-h-[44px] text-xs">
                    <Link href="/find-professionals">Browse Directory</Link>
                  </Button>
                </div>
              </div>
            )}

            {/* Open Contractor Trade Opportunities */}
            <div className="bg-card border border-border rounded-md p-6 space-y-4 shadow-sovereign-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-divider pb-3">
                <div>
                  <h2 className="font-bold text-brand-ink text-base">
                    Open Trade Opportunities ({openOpportunities.length})
                  </h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Apply directly to contractor openings. Your profile details are shared only when you apply.
                  </p>
                </div>
                <Badge variant="verified" className="text-[11px] font-mono">
                  ₹0.00 COMMISSION
                </Badge>
              </div>

              {openOpportunities.length > 0 ? (
                <div className="space-y-3">
                  {openOpportunities.map((opp) => (
                    <div
                      key={opp.id}
                      className="bg-surface-elevated border border-border p-4 rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-brand-ink text-sm">{opp.title}</span>
                          <Badge variant="outline" className="text-[11px]">
                            {opp.trade_category}
                          </Badge>
                          {typeof opp.matchScore === "number" && (
                            <Badge variant="sand" className="text-[11px] tabular-nums">
                              {Math.round(opp.matchScore)}% match
                            </Badge>
                          )}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {opp.organizationName || "Contracting Firm"} · {opp.location_district}
                          {opp.expected_duration_days ? ` · ${opp.expected_duration_days} days` : ""}
                        </div>
                        {(opp.daily_wage_range_min || opp.daily_wage_range_max) && (
                          <div className="text-xs font-medium text-foreground tabular-nums">
                            Daily wage: ₹{opp.daily_wage_range_min || opp.daily_wage_range_max}
                            {opp.daily_wage_range_max && opp.daily_wage_range_max !== opp.daily_wage_range_min
                              ? ` to ₹${opp.daily_wage_range_max}`
                              : ""}
                            /day ({opp.payment_terms || "Direct wage settlement"})
                          </div>
                        )}
                      </div>
                      <div className="shrink-0">
                        {opp.hasApplied ? (
                          <Badge variant="verified" className="min-h-[36px] px-3 text-xs capitalize">
                            Applied ({opp.applicationStatus || "applied"})
                          </Badge>
                        ) : (
                          <Button
                            size="sm"
                            disabled={applyingOppId === opp.id}
                            onClick={() => handleApplyOpportunity(opp.id, opp.matchScore)}
                            className="min-h-[44px] text-xs"
                          >
                            {applyingOppId === opp.id ? "Applying..." : "Apply with Consent"}
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground py-4">
                  No open contractor trade opportunities match right now. Check back soon or keep your availability set to Available.
                </p>
              )}
            </div>
          </div>
        )}

        {/* PANEL 5: BOOKINGS & INQUIRIES */}
        {activeTab === "bookings" && (
          <JobRequests
            bookings={data.bookings}
            onUpdateStatus={handleUpdateBookingStatus}
          />
        )}

        {/* PANEL 6: PORTFOLIO */}
        {activeTab === "portfolio" && (
          <PortfolioManager
            portfolio={data.portfolio}
            workerProfileId={data.profile.id}
            onAddPortfolioItem={handleAddPortfolioItem}
            onDeletePortfolioItem={handleDeletePortfolioItem}
          />
        )}

        {/* PANEL 7: DIGITAL SKILL CARD & TRUST */}
        {activeTab === "credentials" && (
          <div className="space-y-8">
            <IdentityWidget
              profile={data.profile}
              credential={data.credential}
              onCredentialUpdated={handleCredentialUpdated}
            />

            {/* INSTITUTIONAL CREDENTIALS & WORKER DISCLOSURE CONTROL */}
            <div className="rounded-md border border-border bg-card p-5 sm:p-6 space-y-4 shadow-sovereign-xs">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-divider pb-3">
                <div>
                  <h3 className="font-serif text-lg sm:text-xl font-bold text-brand-ink">
                    Institutional Credentials &amp; Disclosure Control
                  </h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Credentials issued after verified assessments. You choose whether each record appears on public verification.
                  </p>
                </div>
                <Badge variant="outline" className="text-xs self-start sm:self-center">
                  {institutionalCredentials.length} issued
                </Badge>
              </div>

              {institutionalCredentials.length === 0 ? (
                <p className="text-xs text-muted-foreground py-3">
                  No institutional skill credentials have been issued to your profile yet. Self-declared skills on your profile are kept separate from institutional attestations.
                </p>
              ) : (
                <div className="space-y-3">
                  {institutionalCredentials.map((cred) => {
                    const isPublic = cred.worker_disclosure_enabled !== false;
                    const instLabel =
                      cred.institutionName ||
                      cred.institutions?.name ||
                      "Partner Institution";
                    return (
                      <div
                        key={cred.id}
                        className="rounded-sm border border-border bg-surface-elevated p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-sm text-foreground">
                              {cred.trade_title}
                            </span>
                            {cred.nsqf_level ? (
                              <Badge variant="outline" className="text-[11px]">
                                NSQF Level {cred.nsqf_level}
                              </Badge>
                            ) : null}
                            <Badge
                              variant={
                                cred.status === "active" || cred.status === "issued" || cred.status === "verified"
                                  ? "verified"
                                  : cred.status === "revoked"
                                    ? "destructive"
                                    : "provisional"
                              }
                              className="text-[11px] capitalize"
                            >
                              {cred.status}
                            </Badge>
                            {cred.is_simulated ? (
                              <Badge variant="provisional" className="text-[11px]">
                                Simulated Sandbox
                              </Badge>
                            ) : null}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            Issued by {instLabel} · Registry ID:{" "}
                            <span className="font-mono text-foreground">
                              {cred.credential_identifier}
                            </span>
                          </div>
                          <div className="text-xs text-muted-foreground">
                            Public status:{" "}
                            <span className="font-medium text-foreground">
                              {isPublic ? "Publicly verifiable" : "Private (hidden by you)"}
                            </span>
                            {cred.expires_at
                              ? ` · Expires ${new Date(cred.expires_at).toLocaleDateString("en-IN")}`
                              : ""}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <Link
                            href={`/verify/${cred.credential_identifier}`}
                            className="inline-flex items-center justify-center gap-1.5 rounded-sm border border-border bg-card px-3 min-h-[44px] text-xs font-medium text-brand-ink hover:bg-surface-subtle transition-colors"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            Verify Page
                          </Link>
                          <Button
                            type="button"
                            size="sm"
                            variant={isPublic ? "outline" : "default"}
                            disabled={togglingCredId === cred.id}
                            data-testid={`toggle-disclosure-${cred.credential_identifier}`}
                            onClick={() =>
                              handleToggleCredentialDisclosure(cred.id, !isPublic)
                            }
                            className="min-h-[44px] text-xs"
                          >
                            {togglingCredId === cred.id
                              ? "Saving..."
                              : isPublic
                                ? "Hide from Public"
                                : "Allow Public Check"}
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
              <WorkHistoryView workRecords={data.workRecords} />
              <ReviewsView reviews={data.reviews} />
            </div>
          </div>
        )}

        {/* PANEL 8: EARNINGS & PAYMENT HISTORY (REAL RECORDS) */}
        {activeTab === "earnings" && (
          <div className="rounded-md border border-border bg-card p-5 sm:p-7 space-y-6 shadow-sovereign-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-divider pb-4">
              <div>
                <h2 className="font-serif text-xl sm:text-2xl font-bold text-brand-ink">
                  Earnings &amp; Payment History
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Derived directly from your completed and confirmed bookings. 100% of wages belong to the artisan.
                </p>
              </div>
              <Badge variant="verified" className="text-xs font-mono font-bold self-start sm:self-center">
                PLATFORM COMMISSION = ₹0.00
              </Badge>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="p-4 rounded-sm border border-border bg-surface-elevated space-y-1">
                <span className="text-[11px] text-muted-foreground uppercase tracking-wider block">
                  Completed Job Earnings
                </span>
                <span className="text-2xl font-extrabold text-brand-ink font-serif tabular-nums block">
                  ₹{completedGrossEarnings.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
                <span className="text-[11px] text-muted-foreground block">
                  {completedBookings.length} completed booking{completedBookings.length === 1 ? "" : "s"}
                </span>
              </div>

              <div className="p-4 rounded-sm border border-border bg-surface-elevated space-y-1">
                <span className="text-[11px] text-muted-foreground uppercase tracking-wider block">
                  Platform Commission Fee
                </span>
                <span className="text-2xl font-extrabold text-brand-ink font-serif tabular-nums block">
                  ₹0.00
                </span>
                <span className="text-[11px] text-status-success font-semibold block">
                  Permanent Invariant: 0.00%
                </span>
              </div>

              <div className="p-4 rounded-sm border border-border bg-surface-elevated space-y-1">
                <span className="text-[11px] text-muted-foreground uppercase tracking-wider block">
                  Confirmed Upcoming Value
                </span>
                <span className="text-2xl font-extrabold text-brand-ink font-serif tabular-nums block">
                  ₹{scheduledCommittedEarnings.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
                <span className="text-[11px] text-muted-foreground block">
                  {confirmedBookings.length} active confirmed booking{confirmedBookings.length === 1 ? "" : "s"}
                </span>
              </div>
            </div>

            <div className="rounded-sm border border-border overflow-x-auto">
              <table className="w-full text-left text-xs min-w-[640px]">
                <thead className="bg-surface-subtle text-brand-ink font-bold border-b border-border">
                  <tr>
                    <th className="p-3">Date</th>
                    <th className="p-3">Reference</th>
                    <th className="p-3">Service</th>
                    <th className="p-3">Client</th>
                    <th className="p-3 text-right">Gross Wage</th>
                    <th className="p-3 text-right">Platform Fee</th>
                    <th className="p-3 text-right">Net Worker Wage</th>
                    <th className="p-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-divider">
                  {ledgerBookings.length === 0 ? (
                    <tr>
                      <td
                        colSpan={8}
                        className="p-8 text-center text-muted-foreground"
                      >
                        No confirmed or completed bookings recorded yet. Real booking settlements appear here automatically.
                      </td>
                    </tr>
                  ) : (
                    ledgerBookings.map((bk) => {
                      const gross = Number(bk.finalCost ?? bk.estimatedCost ?? 0);
                      return (
                        <tr key={bk.id} className="bg-card">
                          <td className="p-3 font-mono text-muted-foreground">
                            {new Date(bk.scheduledStart).toLocaleDateString("en-IN", {
                              day: "2-digit",
                              month: "short",
                              year: "numeric",
                            })}
                          </td>
                          <td className="p-3 font-mono font-semibold text-brand-ink">
                            {bk.bookingReference}
                          </td>
                          <td className="p-3 font-medium text-foreground">
                            {bk.serviceTitle}
                          </td>
                          <td className="p-3 text-muted-foreground">
                            {bk.clientName}
                          </td>
                          <td className="p-3 text-right font-mono font-semibold text-foreground tabular-nums">
                            ₹{gross.toLocaleString("en-IN")}
                          </td>
                          <td className="p-3 text-right font-mono text-status-success tabular-nums">
                            ₹0.00
                          </td>
                          <td className="p-3 text-right font-mono font-bold text-brand-ink tabular-nums">
                            ₹{gross.toLocaleString("en-IN")}
                          </td>
                          <td className="p-3">
                            <Badge
                              variant={
                                bk.status === "completed" ? "verified" : "sand"
                              }
                              className="text-[10px] font-mono uppercase"
                            >
                              {bk.status}
                            </Badge>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* PANEL 9: NOTIFICATIONS (REAL ACCOUNT-DERIVED) */}
        {activeTab === "notifications" && (
          <div className="rounded-md border border-border bg-card p-5 sm:p-7 space-y-5 shadow-sovereign-xs">
            <div className="border-b border-divider pb-4">
              <h2 className="font-serif text-xl sm:text-2xl font-bold text-brand-ink">
                Notifications &amp; Account Alerts
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Live operational reminders generated from your actual profile, booking, and credential status.
              </p>
            </div>

            <div className="space-y-3">
              {notifications.map((n) => (
                <div
                  key={n.id}
                  className="p-4 rounded-sm border border-border bg-surface-elevated flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-3">
                    {n.tone === "warning" ? (
                      <AlertTriangle
                        className="w-5 h-5 text-status-warning shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                    ) : n.tone === "success" ? (
                      <CheckCircle2
                        className="w-5 h-5 text-status-success shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                    ) : (
                      <Lock
                        className="w-5 h-5 text-brand-ink shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                    )}
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-bold text-brand-ink text-xs sm:text-sm">
                          {n.title}
                        </h3>
                        <Badge variant="outline" className="text-[10px] font-mono">
                          {n.tag}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
                        {n.body}
                      </p>
                    </div>
                  </div>

                  {n.actionTab && n.actionLabel && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setActiveTab(n.actionTab!)}
                      className="min-h-[40px] text-xs shrink-0 self-start sm:self-center"
                    >
                      {n.actionLabel}
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* PANEL 10: SETTINGS, LANGUAGES & SECURITY */}
        {activeTab === "settings" && (
          <div className="space-y-6">
            <div className="rounded-md border border-border bg-card p-5 sm:p-7 space-y-6 shadow-sovereign-xs">
              <div className="border-b border-divider pb-4">
                <h2 className="font-serif text-xl sm:text-2xl font-bold text-brand-ink">
                  Settings, Languages &amp; Account Security
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Manage spoken languages, public visibility, service radius, MFA, and active sessions.
                </p>
              </div>

              {/* Spoken Languages Manager */}
              <div className="space-y-3 pb-6 border-b border-divider">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="font-bold text-brand-ink text-sm">
                      Languages You Speak with Customers
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      Displayed on your public skill card so customers can reach you in a shared language.
                    </p>
                  </div>
                  <span className="text-xs font-mono text-brand-ink font-semibold">
                    {data.profile.languages.length} selected
                  </span>
                </div>

                <div className="flex flex-wrap gap-2">
                  {SUPPORTED_LOCALES_METADATA.slice(0, 14).map((langMeta) => {
                    const isSelected = data.profile.languages.some(
                      (l) => l.toLowerCase() === langMeta.name.toLowerCase()
                    );
                    return (
                      <button
                        key={langMeta.code}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={async () => {
                          const nextLangs = isSelected
                            ? data.profile.languages.filter(
                                (l) =>
                                  l.toLowerCase() !== langMeta.name.toLowerCase()
                              )
                            : [...data.profile.languages, langMeta.name];
                          if (nextLangs.length === 0) {
                            toast.error("Select at least one language.");
                            return;
                          }
                          const res = await fetch("/api/worker/profile", {
                            method: "PATCH",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                              id: data.profile.id,
                              languages: nextLangs,
                            }),
                          });
                          if (res.ok) {
                            updateDataWithAnalytics((prev) => ({
                              ...prev,
                              profile: { ...prev.profile, languages: nextLangs },
                            }));
                            toast.success("Spoken languages updated");
                          } else {
                            toast.error("Could not save language preference");
                          }
                        }}
                        className={`min-h-[44px] px-3 py-2 rounded-sm border text-xs font-semibold transition-colors ${
                          isSelected
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-surface-elevated text-foreground border-border hover:border-border-strong"
                        }`}
                      >
                        {langMeta.nativeName} ({langMeta.name})
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Public Visibility, Account Security & Voice Controls */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pb-6 border-b border-divider">
                <div className="p-4 rounded-sm border border-border bg-surface-elevated flex items-center justify-between gap-3">
                  <div>
                    <div className="font-bold text-sm text-brand-ink">
                      Public Directory Visibility
                    </div>
                    <div className="text-xs text-muted-foreground mt-0.5">
                      Hide or show your profile in Find Professionals &amp; QR verification.
                    </div>
                  </div>
                  <Switch
                    checked={data.profile.isPublished}
                    disabled={isPublishing}
                    onCheckedChange={(checked: boolean) =>
                      handleTogglePublish(checked)
                    }
                    aria-label="Toggle public profile visibility"
                  />
                </div>

                <div className="p-4 rounded-sm border border-border bg-surface-elevated flex items-center justify-between gap-3">
                  <div>
                    <div className="font-bold text-sm text-brand-ink">
                      Account Security &amp; MFA
                    </div>
                    <div className="text-xs text-muted-foreground mt-0.5">
                      Manage password, recovery email, 2FA, and active devices.
                    </div>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    asChild
                    className="min-h-[44px] text-xs shrink-0"
                  >
                    <Link href="/account/security">
                      <KeyRound className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                      Security
                    </Link>
                  </Button>
                </div>

                <div className="p-4 rounded-sm border border-border bg-surface-elevated flex items-center justify-between gap-3">
                  <div>
                    <div className="font-bold text-sm text-brand-ink">
                      Voice Guidance
                    </div>
                    <div className="text-xs text-muted-foreground mt-0.5">
                      Enable spoken audio playback across translator &amp; intake.
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={async () => {
                      const res = await fetch("/api/user/preferences", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ enable_voice_playback: true }),
                      });
                      if (res.ok) toast.success("Voice guidance preference saved");
                    }}
                    className="min-h-[44px] text-xs shrink-0"
                  >
                    Enable Audio
                  </Button>
                </div>
              </div>

              <AvailabilitySettings
                currentStatus={data.profile.availabilityStatus}
                serviceRadiusKm={data.profile.serviceRadiusKm}
                city={data.profile.city}
                state={data.profile.state}
                onUpdateAvailability={handleUpdateAvailability}
              />

              <div className="pt-6 border-t border-divider flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div>
                  <h3 className="font-bold text-brand-ink text-sm">
                    Need Help or Support?
                  </h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Contact KAAMSETU support for profile corrections, disputes, or account assistance.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <Button
                    variant="outline"
                    size="sm"
                    asChild
                    className="min-h-[44px] text-xs"
                  >
                    <Link href="/about">Support &amp; Trust Policy</Link>
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={logout}
                    className="min-h-[44px] text-xs text-destructive border-destructive/30 hover:bg-destructive/10"
                  >
                    Sign Out
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Edit Profile & Photo Modal (mounted lazily on open) */}
      {isEditModalOpen && (
        <ProfileEditorModal
          profile={data.profile}
          isOpen={isEditModalOpen}
          onClose={() => setIsEditModalOpen(false)}
          onSave={handleSaveProfile}
        />
      )}

      {/* Voice Assistant Modal */}
      {isVoiceAssistantOpen && (
        <div
          ref={voiceModalRef}
          role="dialog"
          aria-modal="true"
          aria-label="Voice profile assistant"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
        >
          <div className="relative w-full max-w-xl max-h-[90vh] overflow-y-auto bg-card rounded-md border border-border-strong shadow-sovereign-lg">
            <button
              type="button"
              onClick={() => setIsVoiceAssistantOpen(false)}
              className="absolute top-3 right-3 text-muted-foreground hover:text-brand-ink p-2 min-w-[44px] min-h-[44px] flex items-center justify-center z-10"
              aria-label="Close voice assistant"
            >
              <XIcon className="w-5 h-5" />
            </button>
            <IntelligentVoiceAssistant
              targetMode="onboarding"
              onIntentConfirmed={handleVoiceIntentConfirmed}
            />
          </div>
        </div>
      )}
    </div>
  );
}
