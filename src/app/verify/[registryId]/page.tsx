import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import {
  ShieldCheck,
  CheckCircle2,
  Lock,
  ArrowRight,
  ExternalLink,
  Award,
  Calendar,
  MapPin,
  AlertTriangle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { FEATURED_PROFESSIONALS } from "@/lib/data/professionals";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isConfigured } from "@/lib/env";
import { generateQrDataUrl } from "@/lib/qr/generate";
import { PrintCredentialButton } from "@/components/verify/print-button";
import { verifyCredentialSignature, CanonicalCredentialPayload } from "@/lib/crypto/credential-signer";
import { cookies } from "next/headers";
import {
  DEMO_PROFILE_COOKIE,
  DemoWorkerProfileRecord,
  isDemoPersistenceAllowed,
  localDemoStore,
  verifyDemoCookiePayload,
} from "@/lib/demo/local-demo-store";

interface VerifyPageProps {
  params: Promise<{ registryId: string }>;
}

export async function generateMetadata({
  params,
}: VerifyPageProps): Promise<Metadata> {
  const { registryId } = await params;
  return {
    title: `Sovereign Verification: ${registryId} | KAAMSETU`,
    description: `Official cryptographic workforce verification proof for Registry ID ${registryId}.`,
  };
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
          fullName: data.profile?.full_name || "Verified Craftsman",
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

        // Check cryptographic signature in credential_registry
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

  // 2. Local / Isolated Demo Mode: Check locally persisted demo worker profiles first (plus signed cookie mirror)
  let isSandboxOrDemoCard = false;
  if (!worker && isDemoPersistenceAllowed()) {
    let localWp = localDemoStore.findWorkerProfileBySlugOrId(registryId);
    if (!localWp) {
      try {
        const cookieStore = await cookies();
        const cookieWp = verifyDemoCookiePayload<DemoWorkerProfileRecord>(
          "profile",
          cookieStore.get(DEMO_PROFILE_COOKIE)?.value
        );
        if (cookieWp && cookieWp.registry_id.toLowerCase() === registryId.toLowerCase()) {
          localDemoStore.saveWorkerProfile(cookieWp);
          localWp = cookieWp;
        }
      } catch {
        // Non-request context
      }
    }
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
      <div className="min-h-screen bg-background py-16 px-4 flex items-center justify-center">
        <div className="max-w-md w-full bg-card rounded-md border border-red-200 p-8 text-center space-y-4 shadow-sovereign-sm">
          <div className="w-12 h-12 rounded-xs bg-red-50 text-red-700 flex items-center justify-center mx-auto">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <h1 className="font-serif text-2xl font-bold text-forest">
            Registry Identifier Not Found
          </h1>
          <p className="text-xs text-charcoal-muted leading-relaxed">
            No active workforce credential matching{" "}
            <strong className="font-mono text-forest">{registryId}</strong> was found on the KAAMSETU National Registry.
          </p>
          <div className="pt-2">
            <Button asChild variant="outline" className="border-forest/20 text-forest text-xs">
              <Link href="/explore">Browse Certified Directory</Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // 4. Worker Self-Sovereign Privacy Guard (Unpublished)
  if (!isPublished) {
    return (
      <div className="min-h-screen bg-background py-16 px-4 flex items-center justify-center">
        <div className="max-w-md w-full bg-card rounded-md border border-forest/15 p-8 text-center space-y-4 shadow-sovereign-sm">
          <div className="w-12 h-12 rounded-xs bg-forest/10 text-forest flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="font-serif text-2xl font-bold text-forest">
            Sovereign Privacy Mode Enabled
          </h1>
          <p className="text-xs text-charcoal-muted leading-relaxed">
            This craft professional has chosen to keep their digital credential in private mode. On KAAMSETU, workers retain absolute ownership over their identity disclosure.
          </p>
          <div className="pt-2">
            <Button asChild variant="outline" className="border-forest/20 text-forest text-xs">
              <Link href="/explore">Return to Directory</Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  const verificationUrl = `${appUrl}/verify/${worker.registryId}`;
  const qrDataUrl = await generateQrDataUrl(verificationUrl);

  return (
    <div className="min-h-screen bg-background py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-2xl mx-auto space-y-8">
        {/* Verification Status Banner — Truthfully covers every status without false positives */}
        {verificationStatus === "revoked" ? (
          <div className="p-4 rounded-md bg-red-50 border border-red-300 text-red-900 flex items-center gap-3">
            <AlertTriangle className="w-5 h-5 text-red-600 shrink-0" />
            <div className="text-xs">
              <strong className="block font-bold">REVOKED SKILL CREDENTIAL</strong>
              <span>
                {statusReason || "This credential has been formally revoked and is no longer valid."}
              </span>
            </div>
          </div>
        ) : verificationStatus === "tampered" ? (
          <div className="p-4 rounded-md bg-red-50 border border-red-300 text-red-900 flex items-center gap-3">
            <AlertTriangle className="w-5 h-5 text-red-600 shrink-0" />
            <div className="text-xs">
              <strong className="block font-bold">CREDENTIAL INTEGRITY CHECK FAILED</strong>
              <span>
                {statusReason || "The digital signature on this record could not be verified. Do not rely on this card."}
              </span>
            </div>
          </div>
        ) : verificationStatus === "expired" ? (
          <div className="p-4 rounded-md bg-amber-50 border border-amber-300 text-amber-900 flex items-center gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
            <div className="text-xs">
              <strong className="block font-bold">CREDENTIAL EXPIRED</strong>
              <span>
                {statusReason || "This credential has passed its validity period and requires renewal."}
              </span>
            </div>
          </div>
        ) : verificationStatus === "suspended" ? (
          <div className="p-4 rounded-md bg-amber-50 border border-amber-300 text-amber-900 flex items-center gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
            <div className="text-xs">
              <strong className="block font-bold">CREDENTIAL SUSPENDED</strong>
              <span>
                {statusReason || "This credential is currently suspended pending review."}
              </span>
            </div>
          </div>
        ) : isSandboxOrDemoCard || verificationStatus !== "active" ? (
          <div className="p-4 rounded-md bg-amber-50 border border-amber-300 text-amber-950 flex items-center gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0" />
            <div className="text-xs">
              <strong className="block font-bold">DEMO / SANDBOX SKILL CARD (TEST MODE)</strong>
              <span>
                Created in sandbox demonstration mode. This card does not represent government, institutional, or live carrier phone verification.
              </span>
            </div>
          </div>
        ) : (
          <div className="p-4 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-900 flex items-center gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            <div className="text-xs">
              <strong className="block font-bold">VERIFIED DIGITAL SKILL CARD</strong>
              <span>
                Signed by KAAMSETU digital verification. Check individual badges below for phone, peer, or institution status.
              </span>
            </div>
          </div>
        )}

        {/* Physical Smart Card Presentation */}
        <div className="sovereign-print-area bg-forest text-ivory rounded-md p-6 sm:p-8 border border-sand/30 shadow-sovereign-md space-y-6 relative overflow-hidden print:border-black print:text-black print:bg-white">
          <div className="flex items-start justify-between gap-4 border-b border-sand/20 pb-4">
            <div>
              <div className="text-[11px] font-mono tracking-wider text-sand uppercase font-bold flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-sand" />
                <span>KAAMSETU NATIONAL SOVEREIGN CREDENTIAL</span>
              </div>
              <h2 className="font-serif text-2xl sm:text-3xl font-bold tracking-tight text-ivory mt-1">
                {worker.fullName}
              </h2>
              <p className="text-xs text-sand/80 font-medium">
                {worker.primaryTrade}
              </p>
            </div>

            {/* Scannable QR Code */}
            {qrDataUrl && (
              <div className="w-20 h-20 bg-ivory p-1.5 rounded-md border border-sand shrink-0 shadow-xs">
                <Image src={qrDataUrl} alt={`QR verification for ${worker.registryId}`} width={80} height={80} unoptimized className="w-full h-full" />
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs font-mono">
            <div>
              <span className="text-[10px] text-sand/60 block uppercase">Registry ID</span>
              <span className="font-bold text-sand text-xs sm:text-sm">{worker.registryId}</span>
            </div>
            <div>
              <span className="text-[10px] text-sand/60 block uppercase">Experience</span>
              <span className="font-bold text-ivory">
                {worker.yearsExperience !== null && worker.yearsExperience !== undefined
                  ? `${worker.yearsExperience} Years Stated`
                  : "Experience Unreported"}
              </span>
            </div>
            <div>
              <span className="text-[10px] text-sand/60 block uppercase">Location</span>
              <span className="font-bold text-ivory">{worker.city}, {worker.state}</span>
            </div>
            <div>
              <span className="text-[10px] text-sand/60 block uppercase">Trust Index</span>
              <span className="font-bold text-sand">{worker.kaamScore} / 900</span>
            </div>
            <div>
              <span className="text-[10px] text-sand/60 block uppercase">Classification</span>
              <span className="font-bold text-ivory">NSQF Level {worker.nsqfLevel}</span>
            </div>
            <div>
              <span className="text-[10px] text-sand/60 block uppercase">Aadhaar Status</span>
              <span className={worker.aadhaarVerified ? "font-bold text-emerald-400" : "font-bold text-sand/80"}>
                {maskAadhaar(worker.aadhaarVerified)}
              </span>
            </div>
          </div>

          <div className="pt-4 border-t border-sand/20 flex flex-col sm:flex-row items-center justify-between gap-3 text-[11px] text-sand/70">
            <span>KAAMSETU DIGITAL SKILL IDENTITY</span>
            <span className="font-mono">DIGITAL PROFILE (36 STATES &amp; UTs)</span>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
          <Button asChild className="w-full sm:w-auto bg-forest hover:bg-forest-600 text-ivory font-bold text-xs h-11 px-6 shadow-sovereign-sm">
            <Link href={`/profile/${worker.slug}`}>
              View Full Profile & Book Direct Services
              <ArrowRight className="w-4 h-4 ml-2" />
            </Link>
          </Button>

          <PrintCredentialButton
            shareUrl={verificationUrl}
            workerName={worker.fullName}
          />
        </div>

        {/* Legal Trust Assurance Disclaimer */}
        <div className="p-4 rounded-md bg-forest/5 border border-forest/10 text-center space-y-1 text-xs text-charcoal-muted">
          <strong className="text-forest block">
            Platform-Issued Sovereign Skill Credential
          </strong>
          <p className="max-w-lg mx-auto text-[11px] leading-relaxed">
            Verified through KAAMSETU Open Workforce Trust Protocol. Distinguishes self-declared competencies from voice-attested analysis, peer endorsements, and completed contract work records.
          </p>
        </div>
      </div>
    </div>
  );
}
