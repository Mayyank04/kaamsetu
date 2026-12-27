"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ShieldCheck,
  Edit3,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { VerifiedPhoneBadge } from "@/components/ui/verified-phone-badge";
import {
  DashboardWorkerProfile,
  DashboardCompletionTask,
} from "@/types/dashboard";

interface DashboardHeaderProps {
  profile: DashboardWorkerProfile;
  completionPercentage: number;
  completionTasks: DashboardCompletionTask[];
  onTogglePublish: (newStatus: boolean) => Promise<void>;
  onOpenEditModal: () => void;
  isPublishing: boolean;
}

export function DashboardHeader({
  profile,
  completionPercentage,
  completionTasks,
  onTogglePublish,
  onOpenEditModal,
  isPublishing,
}: DashboardHeaderProps) {
  const [showTasks, setShowTasks] = React.useState(false);

  const dailyRateLabel =
    profile.dailyRateMin > 0 && profile.dailyRateMax > 0
      ? `₹${profile.dailyRateMin.toLocaleString("en-IN")} – ₹${profile.dailyRateMax.toLocaleString("en-IN")} / day`
      : profile.dailyRateMin > 0
        ? `From ₹${profile.dailyRateMin.toLocaleString("en-IN")} / day`
        : "Daily rate on consultation";

  return (
    <div className="relative overflow-hidden rounded-md bg-card border border-border shadow-sovereign-sm p-5 sm:p-7 space-y-6">
      {/* Top Banner: Registry Identifier & Public Visibility Control */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-divider">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-sm bg-surface-subtle border border-border flex items-center justify-center text-brand-ink shrink-0">
            <ShieldCheck className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[11px] text-muted-foreground uppercase tracking-wider">
                Skill Registry
              </span>
              <span className="font-mono text-xs font-bold text-brand-ink bg-surface-subtle px-2 py-0.5 rounded-xs border border-border">
                {profile.registryId}
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Worker-Controlled Digital Skill Profile
            </p>
          </div>
        </div>

        {/* Self-Sovereign Public/Private Visibility Toggle */}
        <div className="flex items-center justify-between sm:justify-end gap-3 bg-surface-elevated px-4 py-2.5 rounded-sm border border-border">
          <div className="text-left sm:text-right">
            <span className="block text-xs font-semibold text-brand-ink">
              {profile.isPublished
                ? "Publicly Discoverable"
                : "Private Draft Mode"}
            </span>
            <span className="text-[11px] text-muted-foreground block">
              {profile.isPublished
                ? "Visible in Find Professionals & QR verify"
                : "Hidden from search & public QR lookup"}
            </span>
          </div>
          <Switch
            checked={profile.isPublished}
            disabled={isPublishing}
            onCheckedChange={(checked: boolean) => onTogglePublish(checked)}
            aria-label="Toggle public profile visibility"
          />
        </div>
      </div>

      {/* Main Identity Row */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div className="flex items-start sm:items-center gap-4 sm:gap-5 min-w-0">
          {/* Avatar / Portrait */}
          <div className="relative h-20 w-20 sm:h-24 sm:w-24 shrink-0 rounded-md overflow-hidden border border-border-strong shadow-sovereign-xs bg-forest">
            {profile.avatarUrl ? (
              <Image
                src={profile.avatarUrl}
                alt={profile.fullName}
                fill
                unoptimized={profile.avatarUrl.startsWith("data:")}
                className="object-cover"
                sizes="96px"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-forest text-sand font-serif text-2xl font-bold">
                {profile.fullName.slice(0, 2).toUpperCase()}
              </div>
            )}
            {(profile.aadhaarVerified || profile.digiLockerLinked) && (
              <div
                title="Institutional credential linked"
                className="absolute bottom-1 right-1 bg-status-success rounded-full p-1 border-2 border-card"
              >
                <CheckCircle2 className="w-3 h-3 text-white" aria-hidden="true" />
              </div>
            )}
          </div>

          {/* Name, Honest Badges & Trade Metadata */}
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-serif text-2xl sm:text-3xl font-bold text-brand-ink tracking-tight">
                Namaste, {profile.fullName}
              </h1>
              <VerifiedPhoneBadge
                status={profile.phoneVerificationStatus}
                size="sm"
              />
              {profile.digiLockerLinked && (
                <Badge variant="verified" className="text-[10px] font-mono">
                  INSTITUTION VERIFIED
                </Badge>
              )}
            </div>

            <p className="text-sm font-medium text-foreground">
              {profile.headline}
            </p>

            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground pt-0.5">
              <span>{profile.occupation}</span>
              <span aria-hidden="true">·</span>
              <span>
                {profile.city}, {profile.state}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-brand-ink tabular-nums">
                {dailyRateLabel}
              </span>
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto shrink-0">
          <Button
            variant="outline"
            onClick={onOpenEditModal}
            className="min-h-[44px] px-4 text-xs font-semibold flex-1 sm:flex-initial"
          >
            <Edit3 className="w-4 h-4 mr-2" aria-hidden="true" />
            Edit Profile &amp; Photo
          </Button>

          {profile.slug && (
            <Button
              asChild
              className="min-h-[44px] px-4 text-xs font-semibold flex-1 sm:flex-initial"
            >
              <Link href={`/profile/${profile.slug}`}>
                <ExternalLink className="w-4 h-4 mr-2" aria-hidden="true" />
                View Public Profile
              </Link>
            </Button>
          )}
        </div>
      </div>

      {/* Profile Completion Meter */}
      <div className="pt-3 border-t border-divider space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <span className="font-bold text-brand-ink tracking-wide uppercase text-[11px]">
              Profile Strength
            </span>
            <span className="font-mono font-bold text-brand-ink bg-surface-subtle px-2 py-0.5 rounded-xs border border-border text-[11px] tabular-nums">
              {completionPercentage}% Complete
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowTasks(!showTasks)}
            className="inline-flex items-center gap-1 text-brand-ink hover:underline font-semibold text-xs min-h-[36px] px-1"
          >
            <span>{showTasks ? "Hide Checklist" : "View Profile Milestones"}</span>
            {showTasks ? (
              <ChevronUp className="w-4 h-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>

        <div
          role="progressbar"
          aria-label="Profile completion strength"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.min(100, Math.max(0, completionPercentage))}
          className="w-full h-2.5 rounded-full bg-surface-subtle border border-border overflow-hidden"
        >
          <div
            className="h-full bg-primary transition-all duration-500 rounded-full"
            style={{ width: `${Math.min(100, Math.max(0, completionPercentage))}%` }}
          />
        </div>

        {showTasks && (
          <div className="pt-2 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {completionTasks.map((task) => (
              <div
                key={task.id}
                className={`p-3 rounded-sm border text-xs flex items-start gap-2.5 ${
                  task.completed
                    ? "bg-status-success-bg border-status-success/25 text-foreground"
                    : "bg-surface-elevated border-border text-foreground"
                }`}
              >
                {task.completed ? (
                  <CheckCircle2
                    className="w-4 h-4 text-status-success shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                ) : (
                  <AlertCircle
                    className="w-4 h-4 text-status-warning shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                )}
                <div>
                  <div className="font-bold text-brand-ink">{task.title}</div>
                  <div className="text-[11px] text-muted-foreground mt-0.5">
                    {task.description}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
