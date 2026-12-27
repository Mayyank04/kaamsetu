"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ShieldCheck,
  CheckCircle2,
  MapPin,
  Calendar,
  Languages,
  QrCode,
  Copy,
  Check,
  Send,
  ExternalLink,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { VerifiedPhoneBadge } from "@/components/ui/verified-phone-badge";
import {
  DashboardCredentialInfo,
  DashboardWorkerProfile,
} from "@/types/dashboard";
import { useTranslation } from "@/lib/i18n/i18n-context";
import { TranslatedContent } from "@/components/translation/translated-content";
import { getCanonicalAppUrl } from "@/lib/config/site";

interface ProfileHeroProps {
  profile: DashboardWorkerProfile;
  credential?: DashboardCredentialInfo;
  onRequestBooking: () => void;
  onOpenQR: () => void;
}

export function ProfileHero({
  profile,
  credential,
  onRequestBooking,
  onOpenQR,
}: ProfileHeroProps) {
  const { t } = useTranslation();
  const [copied, setCopied] = React.useState(false);

  const profileUrl =
    typeof window !== "undefined"
      ? window.location.href
      : `${getCanonicalAppUrl()}/profile/${profile.slug}`;

  const handleCopy = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(profileUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleWhatsAppShare = () => {
    const text = encodeURIComponent(
      `View ${profile.fullName}'s KAAMSETU Digital Skill Profile: ${profileUrl}`
    );
    window.open(`https://api.whatsapp.com/send?text=${text}`, "_blank", "noopener,noreferrer");
  };

  const statusBadge = (() => {
    const s = credential?.status;
    if (s === "active") {
      return { label: "CRYPTOGRAPHICALLY SIGNED", variant: "verified" as const };
    }
    if (s === "demo") {
      return { label: "SANDBOX TEST CARD", variant: "provisional" as const };
    }
    if (s === "revoked") {
      return { label: "CREDENTIAL REVOKED", variant: "destructive" as const };
    }
    if (s === "suspended") {
      return { label: "CREDENTIAL SUSPENDED", variant: "provisional" as const };
    }
    if (s === "expired") {
      return { label: "CREDENTIAL EXPIRED", variant: "provisional" as const };
    }
    if (profile.aadhaarVerified || profile.digiLockerLinked) {
      return { label: "INSTITUTION VERIFIED", variant: "verified" as const };
    }
    return { label: "SELF-DECLARED PROFILE", variant: "outline" as const };
  })();

  return (
    <div className="relative overflow-hidden rounded-md bg-card border border-border shadow-sovereign-sm p-5 sm:p-6 lg:p-8 space-y-6">
      {/* Top Registry Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-5 border-b border-divider text-xs">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-sm bg-surface-subtle border border-border flex items-center justify-center text-brand-ink shrink-0">
            <ShieldCheck className="w-4 h-4" aria-hidden="true" />
          </div>
          <div>
            <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-wider block">
              {t.profile?.trustProtocol || "KAAMSETU Digital Skill Registry"}
            </span>
            <div className="flex flex-wrap items-center gap-2 mt-0.5">
              <span className="font-mono font-bold text-brand-ink">
                {profile.registryId}
              </span>
              <Badge variant={statusBadge.variant} className="text-[10px] font-mono">
                {statusBadge.label}
              </Badge>
            </div>
          </div>
        </div>

        {/* Share & Verify Actions */}
        <div className="flex items-center gap-2 flex-wrap">
          <Button
            variant="outline"
            size="sm"
            onClick={onOpenQR}
            className="min-h-[44px] text-xs font-mono"
          >
            <QrCode className="w-4 h-4 mr-1.5" aria-hidden="true" />
            {t.profile?.scanQr || "Verify QR"}
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handleCopy}
            className="min-h-[44px] text-xs font-medium"
          >
            {copied ? (
              <>
                <Check className="w-4 h-4 mr-1 text-status-success" aria-hidden="true" />
                {t.profile?.copied || "Copied"}
              </>
            ) : (
              <>
                <Copy className="w-4 h-4 mr-1" aria-hidden="true" />
                {t.profile?.shareProfile || "Share"}
              </>
            )}
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handleWhatsAppShare}
            className="min-h-[44px] text-xs font-medium"
          >
            <Send className="w-4 h-4 mr-1" aria-hidden="true" />
            WhatsApp
          </Button>
        </div>
      </div>

      {/* Main Identity Hero Section */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
        <div className="lg:col-span-2 flex flex-col sm:flex-row items-start gap-5 sm:gap-6">
          <div className="relative h-28 w-28 sm:h-36 sm:w-36 shrink-0 rounded-md overflow-hidden border border-border-strong shadow-sovereign-xs bg-forest">
            {profile.avatarUrl ? (
              <Image
                src={profile.avatarUrl}
                alt={profile.fullName}
                fill
                unoptimized={profile.avatarUrl.startsWith("data:")}
                className="object-cover"
                sizes="(max-width: 640px) 112px, 144px"
                priority
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-forest text-sand font-serif text-3xl font-bold">
                {profile.fullName.slice(0, 2).toUpperCase()}
              </div>
            )}
            {(profile.aadhaarVerified || profile.digiLockerLinked) && (
              <div
                title="Institutional credential linked"
                className="absolute bottom-1.5 right-1.5 bg-status-success rounded-full p-1 border-2 border-card"
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-white" aria-hidden="true" />
              </div>
            )}
          </div>

          <div className="space-y-2.5 flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-serif text-2xl sm:text-3xl font-bold text-brand-ink tracking-tight">
                {profile.fullName}
              </h1>
              <VerifiedPhoneBadge status={profile.phoneVerificationStatus} size="sm" />
              {profile.aadhaarVerified && (
                <Badge variant="verified" className="text-[10px] font-mono">
                  AADHAAR LINKED
                </Badge>
              )}
              {profile.digiLockerLinked && (
                <Badge variant="verified" className="text-[10px] font-mono">
                  DIGILOCKER LINKED
                </Badge>
              )}
            </div>

            <p className="font-semibold text-sm sm:text-base text-foreground">
              {profile.headline}
            </p>

            {profile.bio && (
              <TranslatedContent
                content={profile.bio}
                contentType="public_profile"
                textClassName="text-xs sm:text-sm text-muted-foreground leading-relaxed"
              />
            )}

            <div className="flex flex-wrap items-center gap-2.5 text-xs text-muted-foreground pt-1 font-mono">
              <span className="inline-flex items-center gap-1.5 bg-surface-subtle px-2.5 py-1 rounded-xs border border-border">
                <Calendar className="w-3.5 h-3.5 text-brand-ink" aria-hidden="true" />
                {profile.yearsExperience} {t.profile?.yearsExperience || "Years Stated"}
              </span>

              <span className="inline-flex items-center gap-1.5 bg-surface-subtle px-2.5 py-1 rounded-xs border border-border">
                <MapPin className="w-3.5 h-3.5 text-brand-ink" aria-hidden="true" />
                {profile.city}, {profile.state} (within {profile.serviceRadiusKm} km)
              </span>

              <span className="inline-flex items-center gap-1.5 bg-surface-subtle px-2.5 py-1 rounded-xs border border-border">
                <Languages className="w-3.5 h-3.5 text-brand-ink" aria-hidden="true" />
                {profile.languages.join(", ")}
              </span>
            </div>
          </div>
        </div>

        {/* Right Col: Honest Trust Summary & Direct Booking CTA */}
        <div className="lg:col-span-1 p-5 rounded-md bg-surface-elevated border border-border space-y-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-mono text-muted-foreground uppercase tracking-wider font-semibold">
              {t.profile?.kaamScoreTrust || "KAAMSCORE™ Index"}
            </span>
            <Badge variant="sand" className="text-[10px] font-mono">
              LEVEL {profile.kaamScore.level}
            </Badge>
          </div>

          <div className="flex items-baseline gap-2">
            <span className="font-serif text-4xl sm:text-5xl font-black text-brand-ink tabular-nums">
              {profile.kaamScore.totalScore}
            </span>
            <span className="text-xs font-mono text-muted-foreground">/ 900</span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-brand-ink">
              {profile.kaamScore.tier}
            </span>
            <Link
              href={`/verify/${encodeURIComponent(profile.registryId)}`}
              className="font-mono text-[11px] text-brand-ink hover:underline inline-flex items-center gap-1"
            >
              Inspect Proof <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </Link>
          </div>

          <div className="pt-3 border-t border-divider flex items-center justify-between text-xs">
            <span className="text-muted-foreground font-medium">
              {t.profile?.dailyRate || "Daily Wage Range"}:
            </span>
            <span className="font-bold text-brand-ink font-mono tabular-nums">
              {profile.dailyRateMin > 0 && profile.dailyRateMax > 0
                ? `₹${profile.dailyRateMin.toLocaleString("en-IN")} – ₹${profile.dailyRateMax.toLocaleString("en-IN")}`
                : "On Consultation"}
            </span>
          </div>

          <Button
            size="lg"
            onClick={onRequestBooking}
            className="w-full min-h-[44px] font-semibold text-sm"
          >
            <Send className="w-4 h-4 mr-2" aria-hidden="true" />
            {t.profile?.bookService || "Request Service / Book"}
          </Button>
        </div>
      </div>
    </div>
  );
}
