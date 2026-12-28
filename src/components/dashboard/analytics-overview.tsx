"use client";

import * as React from "react";
import {
  CheckCircle2,
  Award,
  Briefcase,
  ShieldCheck,
} from "lucide-react";
import {
  DashboardAnalytics,
  DashboardBooking,
  DashboardCredentialInfo,
  DashboardSkill,
  DashboardWorkerProfile,
} from "@/types/dashboard";
import {
  isInstitutionallyVerifiedSkill,
  isPeerVerifiedSkill,
} from "@/lib/worker/trust-tier";

interface AnalyticsOverviewProps {
  analytics: DashboardAnalytics;
  profile: DashboardWorkerProfile;
  skills: DashboardSkill[];
  bookings: DashboardBooking[];
  portfolioCount: number;
  credential?: DashboardCredentialInfo;
}

export function AnalyticsOverview({
  analytics,
  profile,
  skills,
  bookings,
  portfolioCount,
  credential,
}: AnalyticsOverviewProps) {
  const completedTasks = analytics.completionTasks.filter((t) => t.completed).length;
  const totalTasks = analytics.completionTasks.length || 5;

  const verifiedSkillCount = skills.filter(
    (s) =>
      isInstitutionallyVerifiedSkill(s.verificationType) ||
      isPeerVerifiedSkill(s.verificationType)
  ).length;
  const selfDeclaredCount = Math.max(0, skills.length - verifiedSkillCount);

  const pendingBookings = bookings.filter((b) => b.status === "requested").length;
  const completedBookings = bookings.filter((b) => b.status === "completed").length;

  const credentialFooter = !credential
    ? "Signature pending"
    : credential.status === "active"
      ? `Signed (${credential.keyVersion})`
      : credential.status === "demo"
        ? `Sandbox signed (${credential.keyVersion})`
        : `Card status: ${credential.status}`;

  const cards = [
    {
      label: "Profile Completeness",
      value: `${analytics.completionPercentage}%`,
      subvalue: `${completedTasks} of ${totalTasks} milestones complete`,
      footer: profile.isPublished
        ? "Directory: Publicly visible"
        : "Directory: Private draft mode",
      icon: CheckCircle2,
    },
    {
      label: "Listed Craft Skills",
      value: String(skills.length),
      subvalue: `${verifiedSkillCount} verified · ${selfDeclaredCount} self-declared`,
      footer: `${portfolioCount} portfolio sample${portfolioCount === 1 ? "" : "s"} uploaded`,
      icon: Award,
    },
    {
      label: "Bookings & Inquiries",
      value: String(bookings.length),
      subvalue: `${pendingBookings} pending · ${completedBookings} completed`,
      footer: "Permanent ₹0.00 platform commission",
      icon: Briefcase,
    },
    {
      label: "KAAMSCORE™ Index",
      value: `${profile.kaamScore.totalScore}`,
      subvalue: profile.kaamScore.tier,
      footer: credentialFooter,
      icon: ShieldCheck,
    },
  ];

  return (
    <section aria-label="Worker account summary" className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
        <span className="text-[11px] font-mono font-semibold uppercase tracking-wider text-muted-foreground">
          Live Account Overview
        </span>
        <span className="text-[11px] font-mono text-muted-foreground">
          Registry: {profile.registryId}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="p-5 rounded-md bg-card border border-border shadow-sovereign-xs flex flex-col justify-between space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
                  {card.label}
                </span>
                <div className="w-8 h-8 rounded-sm bg-surface-subtle border border-border flex items-center justify-center text-brand-ink shrink-0">
                  <Icon className="w-4 h-4" aria-hidden="true" />
                </div>
              </div>

              <div className="space-y-1">
                <div className="font-serif text-3xl font-extrabold text-brand-ink tracking-tight tabular-nums">
                  {card.value}
                </div>
                <div className="text-xs text-foreground font-medium">
                  {card.subvalue}
                </div>
              </div>

              <div className="pt-2.5 border-t border-divider text-[11px] font-mono text-muted-foreground">
                {card.footer}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
