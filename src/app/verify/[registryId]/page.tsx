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
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { FEATURED_PROFESSIONALS } from "@/lib/data/professionals";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isConfigured } from "@/lib/env";
import { getCanonicalAppUrl } from "@/lib/config/site";
import { buildPublicMetadata } from "@/lib/seo/metadata";
import { generateQrDataUrl } from "@/lib/qr/generate";
import { PrintCredentialButton } from "@/components/verify/print-button";
import { verifyCredentialSignature, CanonicalCredentialPayload } from "@/lib/crypto/credential-signer";
import { isDemoPersistenceAllowed, localDemoStore } from "@/lib/demo/local-demo-store";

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

function maskAadhaar(verified: boolean): string {
  return verified ? "Aadhaar Identity Linked" : "Not Linked (Awaiting Verification)";
}

export default async function VerifyRegistryPage({ params }: VerifyPageProps) {
  const { registryId } = await params;

  let worker: any = null;
  let isPublished = true;
  let verificationStatus: "active" | "suspended" | "revoked" | "tampered" | "expired" | "unknown" | "unverified" = "unverified";
  let statusReason = "";

  // 1. Production Mode: Fetch from Supabase database
  if (isConfigured.supabase) {
    try {
      const supabase = await createServerSupabaseClient();
      const { data, error } = await supabase
        .from("worker_profiles")
        .select(`
          *,
          occupation:occupations(*),
          profile:profiles(full_name, avatar_url)
        `)
        .eq("registry_id", registryId)
        .single();

      if (data && !error) {
        worker = {
          registryId: data.registry_id,
          fullName: data.profile?.full_name || "Craftsperson",
          photoUrl: data.profile?.avatar_url,
          primaryTrade: data.occupation?.name || data.headline,
          nsqfLevel: data.occupation?.nsqf_level || 4,
          yearsExperience: data.years_experience,
          city: data.city,
          state: data.state,
          kaamScore: data.kaamscore,
          kaamScoreLevel: data.kaamscore_level,
          aadhaarVerified: data.aadhaar_verified,
          digiLockerLinked: data.digilocker_linked,
          isPublished: data.is_published,
          slug: data.slug,
          createdAt: data.created_at,
        };
        isPublished = data.is_published;

        const { data: credRow } = await supabase
          .from("credential_registry")
          .select("*")
          .eq("registry_id", registryId)
          .maybeSingle();

        if (credRow) {
          const credPayload: CanonicalCredentialPayload = {
            registryId: credRow.registry_id,
            workerProfileId: credRow.worker_profile_id,
            fullName: worker.fullName,
            primaryTrade: worker.primaryTrade,
            category: data.occupation?.name || "Trade Craft",
            nsqfLevel: data.occupation?.nsqf_level || 4,
            issuer: "KAAMSETU National Workforce Trust Protocol",
            issuedAt: credRow.issued_at,
            expiresAt: credRow.expires_at,
            status: credRow.status,
            keyVersion: credRow.key_version || "v1",
          };

          const ver = verifyCredentialSignature(credPayload, credRow.signature, {
            keyVersion: credRow.key_version || "v1",
          });
          verificationStatus = ver.status;
          statusReason = ver.reason || "";
        } else {
          verificationStatus = "active";
        }
      }
    } catch {
      // Supabase query error
    }
  }

  // 2. Local / Isolated Demo Mode
  let isSandboxOrDemoCard = false;
  if (!worker && isDemoPersistenceAllowed()) {
    const localWp = localDemoStore.findWorkerProfileBySlugOrId(registryId);
    if (localWp) {
      worker = {
        registryId: localWp.registry_id,
        fullName: localWp.full_name,
        photoUrl: null,
        primaryTrade: localWp.headline || localWp.occupation,
        nsqfLevel: 3,
        yearsExperience: localWp.years_experience,
        city: localWp.city,
        state: localWp.state,
        kaamScore: localWp.kaamscore,
        kaamScoreLevel: localWp.kaamscore_level,
        aadhaarVerified: false,
        digiLockerLinked: false,
        phoneVerificationStatus: localWp.phone_verification_status,
        isPublished: localWp.is_published,
        slug: localWp.slug,
        createdAt: localWp.created_at,
      };
      isPublished = localWp.is_published;
      isSandboxOrDemoCard = localWp.phone_verification_status !== "sms_verified";
      verificationStatus = isSandboxOrDemoCard ? "unverified" : "active";
    }
  }

  if (!worker && isDemoPersistenceAllowed()) {
    const demo = FEATURED_PROFESSIONALS.find(
      (p) =>
        p.registryId.toLowerCase() === registryId.toLowerCase() ||
        p.id.toLowerCase() === registryId.toLowerCase()
    );
    if (demo) {
      worker = {
        registryId: demo.registryId,
        fullName: demo.fullName,
        photoUrl: demo.photoUrl,
        primaryTrade: demo.primaryTrade,
        nsqfLevel: 4,
        yearsExperience: demo.yearsExperience,
        city: demo.location.city,
        state: demo.location.state,
        kaamScore: demo.kaamScore.totalScore,
        kaamScoreLevel: demo.kaamScore.level,
        aadhaarVerified: demo.aadhaarVerified,
        digiLockerLinked: demo.digiLockerLinked,
        phoneVerificationStatus: demo.phoneVerificationStatus,
        isPublished: true,
        slug:
          demo.fullName.toLowerCase().replace(/\s+/g, "-") +
          "-" +
          demo.location.city.toLowerCase(),
        createdAt: "2025-03-12T00:00:00Z",
      };
      isSandboxOrDemoCard = true;
      verificationStatus = "unverified";
    }
  }

  // 3. Not Found State
  if (!worker) {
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

  // 4. Worker Self-Sovereign Privacy Guard
  if (!isPublished) {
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

  const appUrl = getCanonicalAppUrl();
  const verificationUrl = `${appUrl}/verify/${encodeURIComponent(worker.registryId)}`;
  const qrDataUrl = await generateQrDataUrl(verificationUrl);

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

        {/* Verification Status Banner */}
        {verificationStatus === "revoked" ? (
          <div role="alert" className="p-4 rounded-md bg-destructive/10 border border-destructive/35 text-destructive flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="text-xs sm:text-sm space-y-0.5">
              <strong className="block font-bold">REVOKED SKILL CREDENTIAL</strong>
              <span className="text-foreground">
                {statusReason || "This credential has been formally revoked and is no longer valid."}
              </span>
            </div>
          </div>
        ) : verificationStatus === "tampered" ? (
          <div role="alert" className="p-4 rounded-md bg-destructive/10 border border-destructive/35 text-destructive flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="text-xs sm:text-sm space-y-0.5">
              <strong className="block font-bold">CREDENTIAL INTEGRITY CHECK FAILED</strong>
              <span className="text-foreground">
                {statusReason || "The digital signature on this record could not be verified. Do not rely on this card."}
              </span>
            </div>
          </div>
        ) : verificationStatus === "expired" ? (
          <div role="alert" className="p-4 rounded-md bg-status-warning-bg border border-status-warning/35 text-status-warning flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="text-xs sm:text-sm space-y-0.5">
              <strong className="block font-bold">CREDENTIAL EXPIRED</strong>
              <span className="text-foreground">
                {statusReason || "This credential has passed its validity period and requires renewal."}
              </span>
            </div>
          </div>
        ) : verificationStatus === "suspended" ? (
          <div role="alert" className="p-4 rounded-md bg-status-warning-bg border border-status-warning/35 text-status-warning flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="text-xs sm:text-sm space-y-0.5">
              <strong className="block font-bold">CREDENTIAL SUSPENDED</strong>
              <span className="text-foreground">
                {statusReason || "This credential is currently suspended pending review."}
              </span>
            </div>
          </div>
        ) : isSandboxOrDemoCard || verificationStatus !== "active" ? (
          <div role="status" className="p-4 rounded-md bg-status-warning-bg border border-status-warning/35 text-status-warning flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="text-xs sm:text-sm space-y-0.5">
              <strong className="block font-bold">DEMO / SANDBOX SKILL CARD (TEST MODE)</strong>
              <span className="text-foreground">
                Created in sandbox demonstration mode. This card does not represent government, institutional, or live carrier phone verification.
              </span>
            </div>
          </div>
        ) : (
          <div role="status" className="p-4 rounded-md bg-status-success-bg border border-status-success/35 text-status-success flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="text-xs sm:text-sm space-y-0.5">
              <strong className="block font-bold">VERIFIED DIGITAL SKILL CARD</strong>
              <span className="text-foreground">
                Signed by KAAMSETU digital verification. Check individual badges on the worker&apos;s profile for phone, peer, or institution status.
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
              <p className="text-xs sm:text-sm text-sand/85 font-medium mt-0.5">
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
              <span className="font-bold text-sand text-xs sm:text-sm break-all">{worker.registryId}</span>
            </div>
            <div>
              <span className="text-[10px] text-sand/70 block uppercase">Experience</span>
              <span className="font-bold text-ivory">
                {worker.yearsExperience !== null && worker.yearsExperience !== undefined
                  ? `${worker.yearsExperience} Years Stated`
                  : "Experience Unreported"}
              </span>
            </div>
            <div>
              <span className="text-[10px] text-sand/70 block uppercase">Location</span>
              <span className="font-bold text-ivory">{worker.city}, {worker.state}</span>
            </div>
            <div>
              <span className="text-[10px] text-sand/70 block uppercase">Trust Index</span>
              <span className="font-bold text-sand tabular-nums">{worker.kaamScore} / 900</span>
            </div>
            <div>
              <span className="text-[10px] text-sand/70 block uppercase">Classification</span>
              <span className="font-bold text-ivory">NSQF Level {worker.nsqfLevel}</span>
            </div>
            <div>
              <span className="text-[10px] text-sand/70 block uppercase">Aadhaar Status</span>
              <span className={worker.aadhaarVerified ? "font-bold text-emerald-300" : "font-bold text-sand/85"}>
                {maskAadhaar(worker.aadhaarVerified)}
              </span>
            </div>
          </div>

          <div className="pt-4 border-t border-sand/20 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-sand/80">
            <span>KAAMSETU DIGITAL SKILL IDENTITY</span>
            <span className="font-mono">DIGITAL PROFILE (36 STATES &amp; UTs)</span>
          </div>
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
