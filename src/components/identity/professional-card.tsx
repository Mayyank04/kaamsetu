"use client";

import * as React from "react";
import Image from "next/image";
import { WorkerProfile } from "@/types/identity";
import { TrustBadge } from "@/components/identity/trust-badge";
import { VerifiedPhoneBadge } from "@/components/ui/verified-phone-badge";
import { CredentialDialog } from "@/components/identity/credential-dialog";
import { formatINR } from "@/lib/utils";
import { MapPin, CheckCircle2, Shield, Eye, Clock, Store } from "lucide-react";
import { Button } from "@/components/ui/button";

interface ProfessionalCardProps {
  professional: WorkerProfile & {
    photoUrl?: string;
    isDemoRecord?: boolean;
    bio?: string;
  };
}

export function ProfessionalCard({ professional }: ProfessionalCardProps) {
  const workerSlug = `${professional.fullName.toLowerCase().replace(/\s+/g, "-")}-${professional.location.city.toLowerCase()}`;
  const isVendor = professional.profileType === "goods_vendor" || professional.profileType === "hybrid_artisan";
  const stallTypeLabel: Record<string, string> = {
    fixed_stall: "Fixed Stall",
    mobile_cart: "Mobile Cart",
    home_workshop: "Home Workshop",
    kiosk: "Kiosk",
    retail_shop: "Retail Shop",
  };

  return (
    <div className="group relative flex flex-col justify-between overflow-hidden rounded-md border border-border bg-card shadow-sovereign-sm hover:shadow-sovereign-md hover:border-border-strong transition-colors duration-150">
      {/* Top Banner Ribbon */}
      <div className="bg-surface-subtle px-4 py-2 border-b border-divider flex items-center justify-between text-xs gap-2">
        <div className="flex items-center gap-1.5 font-mono text-brand-ink min-w-0 truncate">
          <Shield className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{professional.registryId}</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {isVendor && professional.stallType && (
            <span className="rounded-xs bg-card text-brand-ink px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider border border-border flex items-center gap-1">
              <Store className="h-2.5 w-2.5" aria-hidden="true" />
              {stallTypeLabel[professional.stallType] || "Local Vendor"}
            </span>
          )}
          <span className="rounded-xs bg-sand/30 dark:bg-sand/15 text-sand-800 dark:text-sand-200 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider border border-sand/40">
            [DEMO RECORD]
          </span>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="p-5 space-y-4 flex-1 flex flex-col">
        {/* Worker Header: Portrait & Essential Info */}
        <div className="flex items-start gap-4">
          <div className="relative w-[72px] h-[72px] min-w-[72px] min-h-[72px] max-w-[72px] max-h-[72px] shrink-0 overflow-hidden rounded-sm border border-border bg-surface-subtle">
            {professional.photoUrl ? (
              <Image
                src={professional.photoUrl}
                alt={`Dignified portrait of ${professional.fullName}, ${professional.primaryTrade}`}
                width={72}
                height={72}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-forest text-ivory font-bold text-lg">
                {professional.fullName.slice(0, 2).toUpperCase()}
              </div>
            )}
          </div>

          <div className="space-y-1 flex-1 min-w-0">
            <div className="flex items-center gap-1.5">
              <a
                href={`/profile/${workerSlug}`}
                className="font-bold text-brand-ink text-base leading-snug truncate hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xs transition-colors"
              >
                {professional.businessName ? professional.businessName : professional.fullName}
              </a>
              {professional.aadhaarVerified && (
                <CheckCircle2
                  className="h-3.5 w-3.5 text-status-success shrink-0"
                  aria-label="Verified Identity"
                />
              )}
            </div>

            <p className="text-xs font-semibold text-foreground line-clamp-1">
              {professional.businessName ? `${professional.fullName} • ${professional.primaryTrade}` : professional.primaryTrade}
            </p>

            <div className="flex items-center gap-1 text-xs text-muted-foreground">
              <MapPin className="h-3.5 w-3.5 text-brand-ink shrink-0" aria-hidden="true" />
              <span className="truncate">
                {professional.location.city}, {professional.location.state} • {professional.yearsExperience} yrs
              </span>
            </div>

            {professional.operatingHours && (
              <div className="flex items-center gap-1 text-xs text-brand-ink font-medium pt-0.5">
                <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span className="truncate">{professional.operatingHours}</span>
              </div>
            )}
          </div>
        </div>

        {/* KAAMSCORE Index Pill */}
        <div className="rounded-xs bg-surface-subtle p-2.5 border border-border flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block">
              KAAMSCORE™ Trust Index
            </span>
            <span className="text-xs font-semibold text-brand-ink">
              {professional.kaamScore.tier}
            </span>
          </div>
          <div className="flex items-baseline gap-1 tabular-nums">
            <span className="text-xl font-black text-brand-ink">
              {professional.kaamScore.totalScore}
            </span>
            <span className="text-xs text-muted-foreground font-mono">/900</span>
          </div>
        </div>

        {/* Badges Row */}
        <div className="flex flex-wrap items-center gap-1.5">
          <VerifiedPhoneBadge status={professional.phoneVerificationStatus} />
          {professional.aadhaarVerified && <TrustBadge type="aadhaar" />}
          {professional.digiLockerLinked && <TrustBadge type="digilocker" />}
          <TrustBadge type="peer_verified" />
        </div>

        {/* Sub-Trades or Products Chips */}
        <div className="space-y-1.5 pt-1 flex-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            {isVendor && professional.productCatalog && professional.productCatalog.length > 0
              ? "Featured Goods & Items"
              : "Specialized Skills"}
          </span>
          <div className="flex flex-wrap gap-1.5">
            {isVendor && professional.productCatalog && professional.productCatalog.length > 0 ? (
              professional.productCatalog.slice(0, 3).map((item, i) => (
                <span
                  key={item.id || i}
                  className="text-xs px-2 py-0.5 rounded-xs bg-sand/20 dark:bg-sand/10 border border-sand/40 dark:border-sand/25 text-foreground font-medium flex items-center gap-1"
                >
                  <span>{item.name}</span>
                  <span className="font-bold text-brand-ink tabular-nums">₹{item.price}/{item.unit}</span>
                </span>
              ))
            ) : (
              professional.subTrades.slice(0, 3).map((trade, i) => (
                <span
                  key={i}
                  className="text-xs px-2 py-0.5 rounded-xs bg-surface-elevated border border-border text-brand-ink font-medium"
                >
                  {trade}
                </span>
              ))
            )}
            {isVendor && professional.productCatalog && professional.productCatalog.length > 3 && (
              <span className="text-xs px-1.5 py-0.5 rounded-xs bg-surface-subtle text-muted-foreground">
                +{professional.productCatalog.length - 3} items
              </span>
            )}
            {!isVendor && professional.subTrades.length > 3 && (
              <span className="text-xs px-1.5 py-0.5 rounded-xs bg-surface-subtle text-muted-foreground">
                +{professional.subTrades.length - 3}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Card Footer: Rate & Action Button */}
      <div className="p-4 pt-3 border-t border-divider mt-auto bg-card flex items-center justify-between gap-2">
        <div className="min-w-0">
          <span className="text-xs text-muted-foreground block">
            {isVendor && professional.productCatalog && professional.productCatalog.length > 0
              ? "Starting Price"
              : "Estimated Daily Rate"}
          </span>
          <span className="text-xs font-bold text-brand-ink tabular-nums">
            {isVendor && professional.productCatalog && professional.productCatalog.length > 0
              ? `₹${professional.productCatalog[0].price} / ${professional.productCatalog[0].unit}`
              : professional.dailyRateEstimate
                ? `${formatINR(professional.dailyRateEstimate.min)} – ${formatINR(professional.dailyRateEstimate.max)}`
                : "Standard Rate"}
          </span>
        </div>

        <CredentialDialog
          worker={professional}
          trigger={
            <Button variant="default" size="sm" className="min-h-[40px] text-xs px-3 shrink-0">
              <Eye className="mr-1.5 h-3.5 w-3.5 text-sand dark:text-primary-foreground" aria-hidden="true" />
              View Credential
            </Button>
          }
        />
      </div>
    </div>
  );
}
