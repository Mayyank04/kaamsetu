"use client";

import * as React from "react";
import Link from "next/link";
import Image from "next/image";
import QRCode from "qrcode";
import {
  ShieldCheck,
  Download,
  Share2,
  ExternalLink,
  Check,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Printer,
  KeyRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  DashboardCredentialInfo,
  DashboardWorkerProfile,
} from "@/types/dashboard";
import { getCanonicalAppUrl } from "@/lib/config/site";
import { toast } from "sonner";

interface IdentityWidgetProps {
  profile: DashboardWorkerProfile;
  credential?: DashboardCredentialInfo;
  onCredentialUpdated?: (next: DashboardCredentialInfo) => void;
}

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "—";
  return new Date(ms).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function IdentityWidget({
  profile,
  credential,
  onCredentialUpdated,
}: IdentityWidgetProps) {
  const [copied, setCopied] = React.useState(false);
  const [qrDataUrl, setQrDataUrl] = React.useState<string>("");
  const [isRotating, setIsRotating] = React.useState(false);

  const verificationUrl = React.useMemo(() => {
    if (credential?.verificationUrl) return credential.verificationUrl;
    const origin =
      typeof window !== "undefined"
        ? window.location.origin
        : getCanonicalAppUrl();
    return `${origin}/verify/${encodeURIComponent(profile.registryId)}`;
  }, [credential?.verificationUrl, profile.registryId]);

  React.useEffect(() => {
    if (!verificationUrl) return;
    QRCode.toDataURL(verificationUrl, {
      width: 240,
      margin: 2,
      color: {
        dark: "#153E35",
        light: "#F7F5F0",
      },
    })
      .then((url) => setQrDataUrl(url))
      .catch(() => {});
  }, [verificationUrl]);

  const handleCopyLink = async () => {
    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(verificationUrl);
        setCopied(true);
        toast.success("Verification link copied");
        setTimeout(() => setCopied(false), 2000);
      }
    } catch {
      toast.error("Could not copy link");
    }
  };

  const handlePrint = () => {
    if (typeof window !== "undefined") {
      window.print();
    }
  };

  const handleDownloadCardPng = async () => {
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 1040;
      canvas.height = 600;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      // Brand surface (#153E35 forest green)
      ctx.fillStyle = "#153E35";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Tactile warm sand frame
      ctx.strokeStyle = "#E8C999";
      ctx.lineWidth = 4;
      ctx.strokeRect(22, 22, canvas.width - 44, canvas.height - 44);

      // Header band
      ctx.fillStyle = "#E8C999";
      ctx.font = "bold 20px monospace";
      ctx.fillText("KAAMSETU — DIGITAL SKILL IDENTITY CARD", 54, 78);

      ctx.fillStyle = "#F7F5F0";
      ctx.font = "bold 42px sans-serif";
      ctx.fillText(profile.fullName.slice(0, 34), 54, 152);

      ctx.fillStyle = "#E8C999";
      ctx.font = "600 24px sans-serif";
      ctx.fillText((profile.occupation || profile.headline).slice(0, 48), 54, 196);

      ctx.fillStyle = "#F7F5F0";
      ctx.font = "500 20px monospace";
      ctx.fillText(`Registry ID: ${profile.registryId}`, 54, 260);
      ctx.fillText(
        `Location: ${profile.city}, ${profile.state} · ${profile.yearsExperience} yrs stated`,
        54,
        298
      );
      ctx.fillText(`Trust Tier: ${profile.kaamScore.tier}`, 54, 336);
      ctx.fillText(
        `Status: ${(credential?.status || "unverified").toUpperCase()} · Key: ${credential?.keyVersion || "v1"}`,
        54,
        374
      );
      ctx.fillText(
        `Issued: ${formatShortDate(credential?.issuedAt)} · Expires: ${formatShortDate(credential?.expiresAt)}`,
        54,
        412
      );

      // Footer notice
      ctx.fillStyle = "rgba(232, 201, 153, 0.85)";
      ctx.font = "16px monospace";
      ctx.fillText(
        "Scan QR to verify live cryptographic signature · 0% Commission on Worker Wages",
        54,
        536
      );

      // Draw scannable QR on right side
      if (qrDataUrl) {
        const img = new window.Image();
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error("QR load failed"));
          img.src = qrDataUrl;
        });
        ctx.fillStyle = "#F7F5F0";
        ctx.fillRect(746, 130, 232, 232);
        ctx.drawImage(img, 756, 140, 212, 212);
        ctx.fillStyle = "#E8C999";
        ctx.font = "bold 14px monospace";
        ctx.fillText("SCAN TO VERIFY", 796, 392);
      }

      const dataUrl = canvas.toDataURL("image/png");
      const a = document.createElement("a");
      a.href = dataUrl;
      a.download = `KAAMSETU-Skill-Card-${profile.registryId}.png`;
      a.click();
      toast.success("Skill card PNG downloaded");
    } catch {
      toast.error("Could not generate skill card image");
    }
  };

  const handleRotateOrSign = async () => {
    setIsRotating(true);
    try {
      const res = await fetch("/api/worker/credential", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(
          json.error?.message || json.message || "Could not re-sign credential."
        );
      }
      if (json.data?.credential && onCredentialUpdated) {
        onCredentialUpdated(json.data.credential);
      }
      toast.success(
        json.meta?.message || "Digital skill credential updated with active key"
      );
    } catch (err: unknown) {
      toast.error(
        err instanceof Error ? err.message : "Failed to re-sign credential"
      );
    } finally {
      setIsRotating(false);
    }
  };

  const status = credential?.status || "unverified";
  const statusPill = (() => {
    switch (status) {
      case "active":
        return {
          label: "CRYPTOGRAPHICALLY SIGNED",
          tone: "bg-emerald-500/20 text-emerald-200 border-emerald-400/40",
          icon: CheckCircle2,
        };
      case "demo":
        return {
          label: "SANDBOX TEST MODE",
          tone: "bg-sand/20 text-sand border-sand/40",
          icon: AlertTriangle,
        };
      case "expired":
        return {
          label: "EXPIRED — RENEW",
          tone: "bg-amber-500/20 text-amber-200 border-amber-400/40",
          icon: AlertTriangle,
        };
      case "suspended":
        return {
          label: "SUSPENDED",
          tone: "bg-amber-500/25 text-amber-200 border-amber-400/40",
          icon: AlertTriangle,
        };
      case "revoked":
        return {
          label: "REVOKED",
          tone: "bg-red-500/25 text-red-200 border-red-400/40",
          icon: AlertTriangle,
        };
      case "tampered":
        return {
          label: "INTEGRITY MISMATCH",
          tone: "bg-red-500/25 text-red-200 border-red-400/40",
          icon: AlertTriangle,
        };
      default:
        return {
          label: "UNSIGNED PROFILE",
          tone: "bg-ivory/15 text-ivory/90 border-ivory/30",
          icon: AlertTriangle,
        };
    }
  })();

  const StatusIcon = statusPill.icon;
  const canSelfSign =
    status !== "revoked" &&
    status !== "suspended" &&
    profile.registryId !== "PENDING-ONBOARDING";

  return (
    <div className="rounded-md bg-card border border-border shadow-sovereign-sm p-6 sm:p-7 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-divider">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-brand-ink" aria-hidden="true" />
            <h2 className="font-serif text-xl sm:text-2xl font-bold text-brand-ink">
              Digital Skill Identity Card
            </h2>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Scannable QR card signed against the KAAMSETU trust registry. Share, download, or print for site inspections.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleCopyLink}
            className="min-h-[44px] text-xs"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 mr-1.5 text-status-success" />
                Copied
              </>
            ) : (
              <>
                <Share2 className="w-3.5 h-3.5 mr-1.5" />
                Share Link
              </>
            )}
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handleDownloadCardPng}
            className="min-h-[44px] text-xs"
          >
            <Download className="w-3.5 h-3.5 mr-1.5" />
            Download PNG
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handlePrint}
            className="min-h-[44px] text-xs"
          >
            <Printer className="w-3.5 h-3.5 mr-1.5" />
            Print
          </Button>
        </div>
      </div>

      {/* Physical Skill Card Presentation */}
      <div className="max-w-2xl mx-auto">
        <div className="sovereign-print-area relative overflow-hidden rounded-md bg-forest text-ivory p-5 sm:p-6 shadow-credential-card border border-sand/40 space-y-5">
          {/* Top Bar */}
          <div className="flex items-start justify-between gap-3 border-b border-sand/20 pb-4">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-10 h-10 rounded-sm bg-sand/15 border border-sand/30 flex items-center justify-center text-sand shrink-0">
                <ShieldCheck className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <span className="font-serif text-base sm:text-lg font-bold tracking-tight text-ivory block">
                  KAAMSETU
                </span>
                <span className="text-[10px] text-sand/85 font-mono tracking-wider uppercase block">
                  DIGITAL SKILL CREDENTIAL
                </span>
              </div>
            </div>

            <div className="text-right shrink-0">
              <span className="block text-[9px] font-mono text-sand/70 uppercase">
                Registry ID
              </span>
              <span className="font-mono text-xs sm:text-sm font-semibold tracking-wider text-sand">
                {profile.registryId}
              </span>
            </div>
          </div>

          {/* Middle Row: Worker Identity + Real Scannable QR */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-5">
            <div className="space-y-1.5 min-w-0 flex-1">
              <h3 className="font-serif text-xl sm:text-2xl font-bold text-ivory truncate">
                {profile.fullName}
              </h3>
              <p className="text-xs sm:text-sm text-sand font-medium">
                {profile.occupation}
              </p>
              <div className="flex flex-wrap items-center gap-2 text-xs text-ivory/85 font-mono pt-1">
                <span>{profile.yearsExperience} yrs stated</span>
                <span>·</span>
                <span>
                  {profile.city}, {profile.state}
                </span>
              </div>
              <div className="pt-2 flex flex-wrap items-center gap-2">
                <Badge
                  variant="outline"
                  className={`text-[10px] font-mono gap-1 ${statusPill.tone}`}
                >
                  <StatusIcon className="w-3 h-3" aria-hidden="true" />
                  {statusPill.label}
                </Badge>
                <Badge
                  variant="outline"
                  className="bg-ivory/10 text-sand border-sand/30 text-[10px] font-mono"
                >
                  {profile.kaamScore.tier}
                </Badge>
              </div>
            </div>

            {/* Scannable QR Box */}
            <div className="flex sm:flex-col items-center gap-3 sm:gap-1.5 shrink-0">
              <div className="w-24 h-24 bg-[#F7F5F0] p-1.5 rounded-sm border border-sand shadow-xs flex items-center justify-center">
                {qrDataUrl ? (
                  <Image
                    src={qrDataUrl}
                    alt={`Verification QR code for ${profile.registryId}`}
                    width={88}
                    height={88}
                    unoptimized
                    className="w-full h-full"
                  />
                ) : (
                  <span className="text-[10px] font-mono text-forest">QR…</span>
                )}
              </div>
              <span className="text-[10px] font-mono text-sand/85 uppercase tracking-wider">
                Scan to Verify
              </span>
            </div>
          </div>

          {/* Cryptographic Metadata Strip */}
          <div className="pt-3.5 border-t border-sand/20 grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11px] font-mono text-sand/85">
            <div>
              <span className="text-[9px] uppercase text-sand/65 block">Issued</span>
              <span>{formatShortDate(credential?.issuedAt)}</span>
            </div>
            <div>
              <span className="text-[9px] uppercase text-sand/65 block">Expires</span>
              <span>{formatShortDate(credential?.expiresAt)}</span>
            </div>
            <div>
              <span className="text-[9px] uppercase text-sand/65 block">Signing Key</span>
              <span>
                {credential?.keyVersion || "v1"} ({credential?.algorithm || "NONE"})
              </span>
            </div>
            <div>
              <span className="text-[9px] uppercase text-sand/65 block">Visibility</span>
              <span>{profile.isPublished ? "Public" : "Private"}</span>
            </div>
          </div>

          {/* Footer Action Strip */}
          <div className="pt-3 border-t border-sand/20 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
            <Link
              href={`/verify/${encodeURIComponent(profile.registryId)}`}
              className="inline-flex items-center gap-1.5 text-sand hover:text-ivory underline-offset-4 hover:underline min-h-[36px]"
            >
              <span>Open Verification Record</span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>

            {canSelfSign && (
              <button
                type="button"
                onClick={handleRotateOrSign}
                disabled={isRotating}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm bg-sand/15 hover:bg-sand/25 text-sand border border-sand/30 text-[11px] font-mono font-semibold transition-colors disabled:opacity-50 min-h-[36px]"
              >
                {credential?.needsRotation ? (
                  <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${isRotating ? "animate-spin" : ""}`}
                    aria-hidden="true"
                  />
                )}
                <span>
                  {isRotating
                    ? "Signing..."
                    : credential?.needsRotation
                      ? `Rotate to Key ${credential.activeKeyVersion}`
                      : status === "unverified"
                        ? "Sign Credential"
                        : "Refresh Signature"}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Honest Scope Disclosure */}
      {credential?.statusReason && (
        <div className="p-3.5 rounded-sm bg-surface-subtle border border-border text-xs text-muted-foreground leading-relaxed">
          <strong className="text-brand-ink font-semibold">Credential Status Note: </strong>
          {credential.statusReason}
        </div>
      )}
    </div>
  );
}
