import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import {
  ShieldCheck,
  CheckCircle2,
  Lock,
  ArrowRight,
  ArrowLeft,
  AlertTriangle,
  KeyRound,
  CalendarClock,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { buildPublicMetadata } from "@/lib/seo/metadata";
import { generateQrDataUrl } from "@/lib/qr/generate";
import { PrintCredentialButton } from "@/components/verify/print-button";
import { CredentialService } from "@/server/services/credential.service";

export const dynamic = "force-dynamic";

interface VerifyPageProps {
  params: Promise<{ registryId: string }>;
}

export async function generateMetadata({
  params,
}: VerifyPageProps): Promise<Metadata> {
  const { registryId } = await params;
  return buildPublicMetadata({
    title: `Skill Card Verification: ${registryId} | KAAMSETU`,
    description: `Cryptographic verification status lookup for KAAMSETU Registry ID ${registryId}.`,
    path: `/verify/${encodeURIComponent(registryId)}`,
    noIndex: true,
  });
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "Not specified";
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return "Not specified";
  return new Date(parsed).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatPhoneStatusLabel(status: string): string {
  if (status === "sms_verified") return "Phone Verified (SMS)";
  if (status === "sandbox_verified") return "Test Verified (Sandbox)";
  return "Phone Not Verified";
}

export default async function VerifyRegistryPage({ params }: VerifyPageProps) {
  const { registryId } = await params;
  const verification = await CredentialService.verifyPublicCredential(registryId);

  // 1. Not Found State
  if (!verification.found || verification.status === "missing") {
    return (
      <div className="min-h-[70vh] bg-background py-16 px-4 flex items-center justify-center">
        <div className="max-w-md w-full bg-card rounded-md border border-destructive/35 p-8 text-center space-y-4 shadow-sovereign-sm">
          <div className="w-12 h-12 rounded-sm bg-destructive/10 text-destructive flex items-center justify-center mx-auto">
            <AlertTriangle className="w-6 h-6" aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-bold text-brand-ink">
            Registry Identifier Not Found
          </h1>
          <p className="text-sm text-muted-foreground leading-relaxed">
            No active workforce credential matching{" "}
            <strong className="font-mono text-brand-ink">{registryId}</strong> was found on the KAAMSETU registry.
          </p>
          <div className="pt-2 flex flex-col sm:flex-row gap-2.5 justify-center">
            <Button asChild variant="default">
              <Link href="/verify">Check Another ID</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/find-professionals">Find Professionals</Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // 2. Worker Self-Sovereign Privacy Guard
  if (verification.status === "private" || !verification.worker) {
    return (
      <div className="min-h-[70vh] bg-background py-16 px-4 flex items-center justify-center">
        <div className="max-w-md w-full bg-card rounded-md border border-border p-8 text-center space-y-4 shadow-sovereign-sm">
          <div className="w-12 h-12 rounded-sm bg-surface-subtle text-brand-ink border border-border flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-bold text-brand-ink">
            Skill Card Privacy Mode Enabled
          </h1>
          <p className="text-sm text-muted-foreground leading-relaxed">
            This craftsperson has chosen to keep their digital skill card in private mode. On KAAMSETU, workers control when their record is publicly shared.
          </p>
          <div className="pt-2 flex flex-col sm:flex-row gap-2.5 justify-center">
            <Button asChild variant="outline">
              <Link href="/verify">Check Another ID</Link>
            </Button>
            <Button asChild variant="default">
              <Link href="/find-professionals">Browse Directory</Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const worker = verification.worker;
  const cred = verification.credential;
  const qrDataUrl = await generateQrDataUrl(verification.verificationUrl);

  return (
    <div className="min-h-screen bg-background py-10 sm:py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-2xl mx-auto space-y-6">
        <div>
          <Button variant="ghost" size="sm" asChild className="min-h-[44px]">
            <Link href="/verify" className="inline-flex items-center gap-1.5 text-xs font-semibold">
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Check another Registry ID</span>
            </Link>
          </Button>
        </div>

        {/* Truthful Cryptographic Lifecycle Status Banner */}
        {verification.status === "revoked" ? (
          <div role="alert" className="p-4 rounded-md bg-destructive/10 border border-destructive/35 text-destructive flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="text-xs sm:text-sm space-y-0.5">
              <strong className="block font-bold">REVOKED SKILL CREDENTIAL</strong>
              <span className="text-foreground">{verification.reason}</span>
            </div>
          </div>
        ) : verification.status === "tampered" ? (
          <div role="alert" className="p-4 rounded-md bg-destructive/10 border border-destructive/35 text-destructive flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="text-xs sm:text-sm space-y-0.5">
              <strong className="block font-bold">CREDENTIAL INTEGRITY CHECK FAILED (TAMPERED)</strong>
              <span className="text-foreground">{verification.reason}</span>
            </div>
          </div>
        ) : verification.status === "expired" ? (
          <div role="alert" className="p-4 rounded-md bg-status-warning-bg border border-status-warning/35 text-status-warning flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="text-xs sm:text-sm space-y-0.5">
              <strong className="block font-bold">CREDENTIAL EXPIRED</strong>
              <span className="text-foreground">{verification.reason}</span>
            </div>
          </div>
        ) : verification.status === "suspended" ? (
          <div role="alert" className="p-4 rounded-md bg-status-warning-bg border border-status-warning/35 text-status-warning flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="text-xs sm:text-sm space-y-0.5">
              <strong className="block font-bold">CREDENTIAL SUSPENDED</strong>
              <span className="text-foreground">{verification.reason}</span>
            </div>
          </div>
        ) : verification.status === "unverified" ? (
          <div role="alert" className="p-4 rounded-md bg-status-warning-bg border border-status-warning/35 text-status-warning flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="text-xs sm:text-sm space-y-0.5">
              <strong className="block font-bold">UNSIGNED / UNVERIFIED CREDENTIAL RECORD</strong>
              <span className="text-foreground">{verification.reason}</span>
            </div>
          </div>
        ) : verification.status === "demo" || verification.isDemo ? (
          <div role="status" className="p-4 rounded-md bg-status-warning-bg border border-status-warning/35 text-status-warning flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="text-xs sm:text-sm space-y-0.5">
              <strong className="block font-bold">DEMO / SANDBOX SKILL CARD (TEST MODE)</strong>
              <span className="text-foreground">{verification.reason}</span>
            </div>
          </div>
        ) : (
          <div role="status" className="p-4 rounded-md bg-status-success-bg border border-status-success/35 text-status-success flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="text-xs sm:text-sm space-y-0.5">
              <strong className="block font-bold">CRYPTOGRAPHICALLY VALID SKILL CARD</strong>
              <span className="text-foreground">
                {verification.reason} Review individual skill rows on the profile to distinguish self-declared trades from peer or institutional endorsements.
              </span>
            </div>
          </div>
        )}

        {/* Physical Smart Card Presentation */}
        <div className="sovereign-print-area bg-forest text-ivory rounded-md p-6 sm:p-8 border border-sand/35 shadow-sovereign-md space-y-6 relative overflow-hidden print:border-black print:text-black print:bg-white">
          <div className="flex items-start justify-between gap-4 border-b border-sand/20 pb-4">
            <div className="min-w-0">
              <div className="text-[11px] font-mono tracking-wider text-sand uppercase font-bold flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-sand shrink-0" aria-hidden="true" />
                <span>KAAMSETU DIGITAL SKILL CREDENTIAL</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-ivory mt-1">
                {worker.fullName}
              </h1>
              <p className="text-xs sm:text-sm text-sand/90 font-medium mt-0.5">
                {worker.primaryTrade}
              </p>
            </div>

            {qrDataUrl && (
              <div className="w-20 h-20 bg-ivory p-1.5 rounded-sm border border-sand shrink-0">
                <Image
                  src={qrDataUrl}
                  alt={`QR verification code for ${worker.registryId}`}
                  width={80}
                  height={80}
                  unoptimized
                  className="w-full h-full"
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs font-mono">
            <div>
              <span className="text-[10px] text-sand/70 block uppercase">Registry ID</span>
              <span className="font-bold text-sand text-xs sm:whitespace-nowrap break-words">{worker.registryId}</span>
            </div>
            <div>
              <span className="text-[10px] text-sand/70 block uppercase">Experience</span>
              <span className="font-bold text-ivory">
                {worker.yearsExperience > 0
                  ? `${worker.yearsExperience} Years Stated`
                  : "Entry / Unstated"}
              </span>
            </div>
            <div>
              <span className="text-[10px] text-sand/70 block uppercase">Location</span>
              <span className="font-bold text-ivory">{worker.city}, {worker.state}</span>
            </div>
            <div>
              <span className="text-[10px] text-sand/70 block uppercase">Trust Tier</span>
              <span className="font-bold text-sand">{worker.kaamScoreTier}</span>
            </div>
            <div>
              <span className="text-[10px] text-sand/70 block uppercase">Qualification</span>
              <span className="font-bold text-ivory">
                {worker.nsqfLevel ? `NSQF Level ${worker.nsqfLevel}` : "Self-Declared Trade"}
              </span>
            </div>
            <div>
              <span className="text-[10px] text-sand/70 block uppercase">Phone Check</span>
              <span className={worker.phoneVerificationStatus === "sms_verified" ? "font-bold text-emerald-300" : "font-bold text-sand/90"}>
                {formatPhoneStatusLabel(worker.phoneVerificationStatus)}
              </span>
            </div>
          </div>

          {/* Cryptographic Audit Strip */}
          {cred && (
            <div className="pt-4 border-t border-sand/20 grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11px] font-mono text-sand/85">
              <div>
                <span className="text-[10px] text-sand/65 block uppercase">Issued</span>
                <span>{formatDate(cred.issuedAt)}</span>
              </div>
              <div>
                <span className="text-[10px] text-sand/65 block uppercase">Expires</span>
                <span>{formatDate(cred.expiresAt)}</span>
              </div>
              <div>
                <span className="text-[10px] text-sand/65 block uppercase flex items-center gap-1">
                  <KeyRound className="w-3 h-3" aria-hidden="true" /> Key
                </span>
                <span>
                  {cred.keyVersion} ({cred.algorithm})
                </span>
              </div>
              <div>
                <span className="text-[10px] text-sand/65 block uppercase flex items-center gap-1">
                  <CalendarClock className="w-3 h-3" aria-hidden="true" /> Digest
                </span>
                <span>
                  {cred.canonicalHash ? `${cred.canonicalHash.slice(0, 12)}…` : "Unsigned"}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Action Controls */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3">
          <Button asChild className="min-h-[44px] px-6 font-semibold">
            <Link href={`/profile/${worker.slug}`}>
              View Full Profile &amp; Request Service
              <ArrowRight className="w-4 h-4 ml-2" aria-hidden="true" />
            </Link>
          </Button>

          <PrintCredentialButton />
        </div>

        {/* Truthful Governance Note */}
        <div className="p-4 rounded-md bg-surface-elevated border border-border text-center space-y-1 text-xs text-muted-foreground">
          <strong className="text-brand-ink block">
            Platform-Issued Digital Skill Record
          </strong>
          <p className="max-w-lg mx-auto leading-relaxed">
            Distinguishes self-declared competencies from OTP phone checks, peer endorsements, and institutional credentials. Permanent ₹0.00 platform commission on worker wages.
          </p>
        </div>
      </div>
    </div>
  );
}
