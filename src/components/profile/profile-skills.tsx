"use client";

import * as React from "react";
import { Award, CheckCircle2, HelpCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { DashboardSkill, SkillVerificationType } from "@/types/dashboard";
import { useTranslation } from "@/lib/i18n/i18n-context";
import {
  isInstitutionallyVerifiedSkill,
  isPeerVerifiedSkill,
} from "@/lib/worker/trust-tier";

interface ProfileSkillsProps {
  skills: DashboardSkill[];
}

function getSkillBadge(type: SkillVerificationType, t: any) {
  switch (type) {
    case "official_government_verified":
    case "digilocker_verified":
      return (
        <Badge variant="verified" className="text-[10px] font-mono shrink-0">
          INSTITUTION / DIGILOCKER VERIFIED
        </Badge>
      );
    case "third_party_verified":
      return (
        <Badge variant="verified" className="text-[10px] font-mono shrink-0">
          THIRD-PARTY AUDITED
        </Badge>
      );
    case "customer_confirmed":
      return (
        <Badge variant="sand" className="text-[10px] font-mono shrink-0">
          CUSTOMER CONFIRMED
        </Badge>
      );
    case "peer_endorsed":
    case "peer_confirmed":
      return (
        <Badge variant="sand" className="text-[10px] font-mono shrink-0">
          PEER ENDORSED
        </Badge>
      );
    case "voice_attested":
      return (
        <Badge variant="outline" className="text-[10px] font-mono shrink-0">
          VOICE SELF-ATTESTED
        </Badge>
      );
    case "worker_confirmed":
      return (
        <Badge variant="outline" className="text-[10px] font-mono shrink-0">
          WORKER STATED
        </Badge>
      );
    case "ai_extracted":
      return (
        <Badge variant="provisional" className="text-[10px] font-mono shrink-0">
          AI EXTRACTED (SELF-DECLARED)
        </Badge>
      );
    case "self_declared":
    default:
      return (
        <Badge variant="outline" className="text-[10px] font-mono shrink-0">
          {t?.profile?.selfDeclared || "SELF-DECLARED"}
        </Badge>
      );
  }
}

export function ProfileSkills({ skills }: ProfileSkillsProps) {
  const { t } = useTranslation();
  const verified = skills.filter(
    (s) =>
      isInstitutionallyVerifiedSkill(s.verificationType) ||
      isPeerVerifiedSkill(s.verificationType)
  );
  const selfDeclared = skills.filter(
    (s) =>
      !isInstitutionallyVerifiedSkill(s.verificationType) &&
      !isPeerVerifiedSkill(s.verificationType)
  );

  return (
    <div className="rounded-md bg-card border border-border shadow-sovereign-sm p-5 sm:p-7 space-y-6">
      <div className="pb-4 border-b border-divider">
        <div className="flex items-center gap-2">
          <Award className="w-5 h-5 text-brand-ink" aria-hidden="true" />
          <h2 className="font-serif text-xl sm:text-2xl font-bold text-brand-ink">
            Skills &amp; Craft Evidence
          </h2>
        </div>
        <p className="text-xs text-muted-foreground mt-0.5">
          KAAMSETU separates externally verified or peer-endorsed evidence from self-declared craft skills.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Externally Verified / Peer-Confirmed */}
        <div className="space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-divider">
            <div className="flex items-center gap-1.5 text-xs font-bold text-status-success uppercase tracking-wide">
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              <span>Verified &amp; Endorsed ({verified.length})</span>
            </div>
            <span className="text-[11px] text-muted-foreground font-mono">
              External Proof
            </span>
          </div>

          {verified.length === 0 ? (
            <div className="p-4 rounded-sm bg-surface-elevated border border-border text-xs text-muted-foreground">
              No institution-verified or peer-confirmed skills on this profile yet.
            </div>
          ) : (
            <div className="space-y-2.5">
              {verified.map((s) => (
                <div
                  key={s.id}
                  className="p-3.5 rounded-sm border border-border bg-surface-elevated flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <div className="font-semibold text-sm text-brand-ink">
                      {s.name}
                    </div>
                    <div className="text-[11px] text-muted-foreground font-mono mt-0.5">
                      {s.category}
                      {s.yearsPracticed ? ` · ${s.yearsPracticed} yrs` : ""}
                    </div>
                  </div>
                  {getSkillBadge(s.verificationType, t)}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Self-Declared */}
        <div className="space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-divider">
            <div className="flex items-center gap-1.5 text-xs font-bold text-brand-ink uppercase tracking-wide">
              <HelpCircle className="w-4 h-4" aria-hidden="true" />
              <span>
                {t.profile?.selfDeclared || "Self-Declared Skills"} ({selfDeclared.length})
              </span>
            </div>
            <span className="text-[11px] text-muted-foreground font-mono">
              Worker Stated
            </span>
          </div>

          {selfDeclared.length === 0 ? (
            <div className="p-4 rounded-sm bg-surface-elevated border border-border text-xs text-muted-foreground">
              No self-declared skills listed.
            </div>
          ) : (
            <div className="space-y-2.5">
              {selfDeclared.map((s) => (
                <div
                  key={s.id}
                  className="p-3.5 rounded-sm border border-border bg-surface-elevated flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <div className="font-semibold text-sm text-brand-ink">
                      {s.name}
                    </div>
                    <div className="text-[11px] text-muted-foreground font-mono mt-0.5">
                      {s.category}
                      {s.yearsPracticed ? ` · ${s.yearsPracticed} yrs` : ""}
                    </div>
                  </div>
                  {getSkillBadge(s.verificationType, t)}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
