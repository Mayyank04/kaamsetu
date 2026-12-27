import * as React from "react";
import { WorkerProfile } from "@/types/identity";
import { Award, QrCode, CheckCircle2, MapPin } from "lucide-react";
import { TrustBadge } from "./trust-badge";

interface SovereignCardProps {
  worker: WorkerProfile;
  className?: string;
}

export function SovereignCard({ worker, className = "" }: SovereignCardProps) {
  return (
    <div
      className={`relative w-full max-w-md overflow-hidden rounded-md border border-border bg-card shadow-credential-card ${className}`}
    >
      {/* 1. Institutional Top Anchor Header in Deep Forest Green */}
      <div className="relative bg-forest px-4 py-3 sm:px-6 sm:py-4 text-ivory">
        <div className="relative flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xs bg-sand text-forest font-black text-xs border border-sand-400">
              KS
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-widest text-sand-300 truncate">
                KAAMSETU SOVEREIGN IDENTITY
              </div>
              <div className="font-mono text-xs font-semibold tracking-wider text-ivory/90 truncate">
                {worker.registryId}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0 rounded-xs bg-forest-700/80 px-2.5 py-1 border border-forest-500/40 text-[10px] font-bold text-sand uppercase tracking-wider">
            <Award className="h-3 w-3 text-sand" aria-hidden="true" />
            <span>LEVEL {worker.kaamScore.level}</span>
          </div>
        </div>
      </div>

      {/* 2. Card Body */}
      <div className="p-4 sm:p-6 bg-card space-y-4 sm:space-y-5">
        {/* Profile Main Row */}
        <div className="flex items-start justify-between gap-3 sm:gap-4">
          <div className="space-y-1 min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h3 className="text-lg sm:text-xl font-bold tracking-tight text-brand-ink truncate">
                {worker.fullName}
              </h3>
              {worker.aadhaarVerified && (
                <CheckCircle2
                  className="h-4 w-4 text-status-success shrink-0"
                  aria-label="Aadhaar and DigiLocker Verified"
                />
              )}
            </div>
            <p className="text-sm font-semibold text-foreground">
              {worker.primaryTrade}
            </p>
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground pt-0.5">
              <MapPin className="h-3.5 w-3.5 text-brand-ink shrink-0" aria-hidden="true" />
              <span>
                {worker.location.city}, {worker.location.state} • {worker.yearsExperience} yrs exp
              </span>
            </div>
          </div>

          {/* Compact KAAMSCORE Display */}
          <div className="shrink-0 flex flex-col items-center justify-center rounded-sm bg-sand/20 dark:bg-sand/10 p-2.5 border border-sand/40 dark:border-sand/25">
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              TRUST SCORE
            </span>
            <span className="text-2xl font-black text-brand-ink tabular-nums leading-none mt-0.5">
              {worker.kaamScore.totalScore}
            </span>
            <span className="text-[10px] font-bold uppercase text-brand-ink mt-0.5">
              {worker.kaamScore.tier.split(" ")[0]}
            </span>
          </div>
        </div>

        {/* Verified Badges Ribbon */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          {worker.aadhaarVerified && <TrustBadge type="aadhaar" />}
          {worker.digiLockerLinked && <TrustBadge type="digilocker" />}
          {worker.endorsements.length > 0 && <TrustBadge type="peer_verified" />}
          {worker.voiceDeclarationTranscript && <TrustBadge type="voice_verified" />}
        </div>

        {/* Core Endorsed Skills */}
        <div className="space-y-1.5 pt-2 border-t border-divider">
          <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Endorsed Specializations
          </span>
          <div className="flex flex-wrap gap-1.5">
            {worker.subTrades.slice(0, 4).map((skill, index) => (
              <span
                key={index}
                className="inline-flex items-center rounded-xs bg-surface-subtle px-2.5 py-1 text-xs font-medium text-brand-ink border border-border"
              >
                {skill}
              </span>
            ))}
          </div>
        </div>

        {/* Card Footer: Verification QR & National Registry Note */}
        <div className="flex items-center justify-between pt-3 border-t border-divider text-xs gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xs bg-surface-subtle border border-border">
              <QrCode className="h-6 w-6 text-brand-ink" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-brand-ink">
                CRYPTOGRAPHICALLY SIGNED
              </div>
              <div className="text-xs text-muted-foreground">
                Scan QR to verify details
              </div>
            </div>
          </div>

          <div className="text-right shrink-0">
            <span className="inline-block text-[11px] font-bold uppercase text-status-success">
              Active &amp; Valid
            </span>
            <div className="text-[11px] text-muted-foreground">
              National Skill Registry Linked
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
