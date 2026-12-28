"use client";

import * as React from "react";
import Link from "next/link";
import {
  Mic,
  Cpu,
  Users,
  ShieldCheck,
  ArrowRight,
  FileCheck2,
  Lock,
  HelpCircle,
  QrCode,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Slider } from "@/components/ui/slider";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { KaamScoreGauge } from "@/components/identity/kaamscore-gauge";
import { toast } from "sonner";

const COMPARISON_ROWS = [
  {
    dimension: "Skill proof",
    traditional: "Unverified verbal claims and physical presence only",
    kaamsetu: "Structured profile, voice record, peer endorsements, and scannable QR card",
  },
  {
    dimension: "Middleman cut",
    traditional: "30% to 45% daily wage deducted by local brokers",
    kaamsetu: "₹0.00 platform commission; 100% of wages paid directly to the worker",
  },
  {
    dimension: "Portability across cities",
    traditional: "Reputation resets to zero whenever a worker relocates",
    kaamsetu: "Portable Registry ID & public verification link across all 36 States & UTs",
  },
  {
    dimension: "Language accessibility",
    traditional: "English-heavy portals exclude non-English craftspeople",
    kaamsetu: "Voice onboarding and real-time translation across 39 Indian languages",
  },
];

export default function HowItWorksPage() {
  const [spokenAudio, setSpokenAudio] = React.useState(140);
  const [aiDomain, setAiDomain] = React.useState(142);
  const [peerEndorse, setPeerEndorse] = React.useState(185);
  const [completedTenures, setCompletedTenures] = React.useState(230);
  const [institutionalProof, setInstitutionalProof] = React.useState(135);

  const calculatedTotal =
    spokenAudio + aiDomain + peerEndorse + completedTenures + institutionalProof;

  const [sampleAudioText, setSampleAudioText] = React.useState(
    "Namaste, main Mohammed Rafiq. 16 saal se heavy diesel truck overhaul aur electric vehicle battery retrofitting ka kaam kar raha hoon. 6 logon ki team lead karta hoon Bosch diagnostics tools ke saath."
  );
  const [isProcessing, setIsProcessing] = React.useState(false);
  const [extractedResult, setExtractedResult] = React.useState<Record<string, unknown> | null>(null);

  const handleRunVoiceExtraction = async () => {
    setIsProcessing(true);
    try {
      const res = await fetch("/api/ai/extract-skill", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transcript: sampleAudioText,
          language: "hi-IN",
        }),
      });
      const data = await res.json();
      if (data.success) {
        setExtractedResult(data.data);
        toast.success("Structured craft draft extracted", {
          description: `Suggested trade: ${data.data.primaryTrade} (${data.data.yearsOfExperience} yrs stated). Review and edit before saving.`,
        });
      } else {
        toast.error("Extraction failed", {
          description: data.error?.message || "Please check your text and try again.",
        });
      }
    } catch {
      toast.error("Could not connect to skill extraction API.");
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="space-y-16 sm:space-y-20 pb-20">
      {/* 1. Page Header */}
      <section className="border-b border-border bg-card pt-12 pb-14 sm:pt-16 sm:pb-18">
        <div className="container mx-auto px-4 sm:px-6 lg:px-8 max-w-4xl space-y-5">
          <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-brand-ink leading-[1.14]">
            How KAAMSETU skill identity and verification work
          </h1>
          <p className="text-base sm:text-lg text-muted-foreground leading-relaxed max-w-3xl">
            From speaking your trade in your mother tongue to sharing a scannable QR skill card, every stage separates self-declared claims from phone, peer, and institutional proof.
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <Button asChild size="lg">
              <Link href="/onboarding">
                <Mic className="mr-2 h-4 w-4 text-sand dark:text-primary-foreground" aria-hidden="true" />
                Start Your Profile
              </Link>
            </Button>
            <Button variant="outline" size="lg" asChild>
              <Link href="/verify">
                <QrCode className="mr-2 h-4 w-4" aria-hidden="true" />
                Verify a Skill Card
              </Link>
            </Button>
          </div>
        </div>
      </section>

      {/* 2. The 4 Clear Stages */}
      <section className="container mx-auto px-4 sm:px-6 lg:px-8 max-w-5xl space-y-14">
        {/* Stage 1 */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-start">
          <div className="md:col-span-5 space-y-3">
            <span className="font-mono text-xs font-bold text-sand-800 dark:text-sand-300 uppercase tracking-widest">
              Stage 1 · Voice or Text Draft
            </span>
            <h2 className="text-2xl sm:text-3xl font-bold text-brand-ink">
              Voice-first self-declaration in 39 languages
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Instead of wrestling with long English web forms, a craftsperson speaks or types their trade, tools, and years of experience in their own language and edits every field before publishing.
            </p>
            <div className="pt-1 flex flex-wrap gap-2">
              <Badge variant="outline">39 Indian Languages</Badge>
              <Badge variant="provisional">Self-Declared Until Corroborated</Badge>
            </div>
          </div>

          <div className="md:col-span-7 rounded-md border border-border bg-card p-5 sm:p-6 shadow-sovereign-sm space-y-4">
            <div className="flex items-center justify-between gap-2 border-b border-divider pb-3">
              <span className="text-xs font-bold uppercase tracking-wider text-brand-ink">
                Interactive Draft Extraction Preview
              </span>
              <Badge variant="sand">Review &amp; Edit Required</Badge>
            </div>

            <Textarea
              aria-label="Sample spoken craft description"
              value={sampleAudioText}
              onChange={(e) => setSampleAudioText(e.target.value)}
              rows={3}
            />

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <span className="text-xs text-muted-foreground">
                Edit the sample statement above to preview draft trade extraction.
              </span>
              <Button
                type="button"
                variant="default"
                onClick={handleRunVoiceExtraction}
                disabled={isProcessing}
                className="min-h-[44px] text-xs shrink-0"
              >
                <FileCheck2 className="mr-1.5 h-4 w-4 text-sand dark:text-primary-foreground" aria-hidden="true" />
                {isProcessing ? "Extracting..." : "Preview Skill Draft"}
              </Button>
            </div>

            {extractedResult && (
              <div className="p-4 rounded-sm bg-surface-elevated border border-border text-xs space-y-2">
                <div className="flex flex-wrap justify-between items-center gap-2">
                  <span className="font-bold text-brand-ink">
                    {String(extractedResult.primaryTrade)}
                  </span>
                  <Badge variant="provisional">
                    {Number(extractedResult.yearsOfExperience)} yrs stated · Review required
                  </Badge>
                </div>
                {Array.isArray(extractedResult.equipmentHandled) &&
                  extractedResult.equipmentHandled.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {extractedResult.equipmentHandled.map((tool, i) => (
                        <span
                          key={i}
                          className="px-2 py-0.5 rounded-xs bg-card border border-border text-xs text-brand-ink"
                        >
                          {String(tool)}
                        </span>
                      ))}
                    </div>
                  )}
              </div>
            )}
          </div>
        </div>

        {/* Stage 2 */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-center">
          <div className="md:col-span-7 order-2 md:order-1 rounded-md border border-border bg-card p-5 sm:p-6 shadow-sovereign-sm">
            <div className="text-xs font-mono text-foreground space-y-2.5 bg-surface-subtle p-4 rounded-sm border border-border">
              <div className="flex justify-between text-muted-foreground border-b border-divider pb-2">
                <span>OCCUPATION CLASSIFICATION</span>
                <span className="text-brand-ink font-bold">NCO / NSQF ALIGNED</span>
              </div>
              <div className="text-muted-foreground">
                Input: &quot;14 years of teakwood furniture and modular kitchen joinery...&quot;
              </div>
              <div className="text-brand-ink font-bold">
                Suggested Trade: Teak Wood Carpenter &amp; Joiner (QP-CON/Q0104)
              </div>
              <div>Core Skills: Precision Mitering, Pocket Hole Joinery, Concealed Hinges</div>
              <div>Tools Listed: Circular Saw, Router, Laser Level</div>
            </div>
          </div>

          <div className="md:col-span-5 order-1 md:order-2 space-y-3">
            <span className="font-mono text-xs font-bold text-sand-800 dark:text-sand-300 uppercase tracking-widest">
              Stage 2 · Structured Classification
            </span>
            <h2 className="text-2xl sm:text-3xl font-bold text-brand-ink">
              Standardized trade taxonomy
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Spoken descriptions are mapped to clear trade categories and NCO/NSQF qualification packs so homeowners and contractors can search accurately by skill rather than guessing spellings.
            </p>
          </div>
        </div>

        {/* Stage 3 */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-center">
          <div className="md:col-span-5 space-y-3">
            <span className="font-mono text-xs font-bold text-sand-800 dark:text-sand-300 uppercase tracking-widest">
              Stage 3 · Phone &amp; Peer Signals
            </span>
            <h2 className="text-2xl sm:text-3xl font-bold text-brand-ink">
              OTP phone checks and peer endorsements
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              One normalized phone number maps to one KAAMSETU account. SMS OTP verification proves access to the listed phone number (never claiming a background check). Completed bookings and supervisor references build documented credibility over time.
            </p>
          </div>

          <div className="md:col-span-7 rounded-md border border-border bg-card p-5 sm:p-6 shadow-sovereign-sm space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-divider pb-2.5 font-bold text-brand-ink">
              <span>EXAMPLE CORROBORATION SIGNALS</span>
              <Badge variant="outline">Illustrative</Badge>
            </div>

            <div className="p-3.5 rounded-sm bg-surface-elevated border border-border space-y-1">
              <div className="flex flex-wrap justify-between gap-2 font-bold text-brand-ink">
                <span>Site Supervisor Reference</span>
                <span className="font-mono text-[11px] text-muted-foreground">Peer Endorsed</span>
              </div>
              <p className="text-muted-foreground leading-relaxed">
                Other registered craftspeople and site supervisors can vouch for specific work tenures they directly observed.
              </p>
            </div>

            <div className="p-3.5 rounded-sm bg-surface-elevated border border-border space-y-1">
              <div className="flex flex-wrap justify-between gap-2 font-bold text-brand-ink">
                <span>Training Institute Attestation</span>
                <span className="font-mono text-[11px] text-muted-foreground">Institution Verified</span>
              </div>
              <p className="text-muted-foreground leading-relaxed">
                Authorized vocational training institutes can record completed cohorts and issue verifiable skill entries for trainees.
              </p>
            </div>
          </div>
        </div>

        {/* Stage 4 */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-center">
          <div className="md:col-span-7 order-2 md:order-1 rounded-md border border-border bg-card p-5 sm:p-6 shadow-sovereign-sm">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="p-4 rounded-sm bg-surface-elevated border border-border space-y-2">
                <ShieldCheck className="h-6 w-6 text-brand-ink" aria-hidden="true" />
                <div className="text-sm font-bold text-brand-ink">Signed QR Skill Card</div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Every published card carries a Registry ID and cryptographic signature verified at <span className="font-mono">/verify</span>.
                </p>
              </div>

              <div className="p-4 rounded-sm bg-surface-elevated border border-border space-y-2">
                <Lock className="h-6 w-6 text-brand-ink" aria-hidden="true" />
                <div className="text-sm font-bold text-brand-ink">Instant Revocation &amp; Privacy</div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Workers can pause public visibility anytime; suspended, expired, or revoked credentials display unmistakable status warnings.
                </p>
              </div>
            </div>
          </div>

          <div className="md:col-span-5 order-1 md:order-2 space-y-3">
            <span className="font-mono text-xs font-bold text-sand-800 dark:text-sand-300 uppercase tracking-widest">
              Stage 4 · Portable Credential
            </span>
            <h2 className="text-2xl sm:text-3xl font-bold text-brand-ink">
              Shareable skill card and public lookup
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Workers can share their profile link over WhatsApp, show the QR code on-site, or print a physical card. Anyone can inspect the status without creating an account.
            </p>
          </div>
        </div>
      </section>

      {/* 3. Interactive KAAMSCORE Estimator */}
      <section className="border-y border-border bg-surface-elevated py-16">
        <div className="container mx-auto px-4 sm:px-6 lg:px-8 max-w-5xl space-y-8">
          <div className="max-w-2xl space-y-2">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-brand-ink">
              Explore how KAAMSCORE™ signals combine
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Move the five controls below to see how an illustrative KAAMSCORE (300–900 scale) responds as more corroborated signals are added. This simulator is educational and does not guarantee loans or employment.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center bg-card p-5 sm:p-8 rounded-md border border-border shadow-sovereign-sm">
            <div className="lg:col-span-7 space-y-5">
              <div>
                <div className="flex justify-between text-xs font-semibold text-brand-ink mb-1">
                  <span>1. Spoken craft detail</span>
                  <span className="font-mono tabular-nums">{spokenAudio} / 150</span>
                </div>
                <Slider
                  value={[spokenAudio]}
                  min={50}
                  max={150}
                  step={5}
                  aria-label="Spoken craft detail score"
                  onValueChange={([v]) => setSpokenAudio(v)}
                />
              </div>

              <div>
                <div className="flex justify-between text-xs font-semibold text-brand-ink mb-1">
                  <span>2. Structured trade &amp; tool clarity</span>
                  <span className="font-mono tabular-nums">{aiDomain} / 150</span>
                </div>
                <Slider
                  value={[aiDomain]}
                  min={50}
                  max={150}
                  step={5}
                  aria-label="Structured trade clarity score"
                  onValueChange={([v]) => setAiDomain(v)}
                />
              </div>

              <div>
                <div className="flex justify-between text-xs font-semibold text-brand-ink mb-1">
                  <span>3. Peer &amp; supervisor endorsements</span>
                  <span className="font-mono tabular-nums">{peerEndorse} / 200</span>
                </div>
                <Slider
                  value={[peerEndorse]}
                  min={50}
                  max={200}
                  step={5}
                  aria-label="Peer endorsements score"
                  onValueChange={([v]) => setPeerEndorse(v)}
                />
              </div>

              <div>
                <div className="flex justify-between text-xs font-semibold text-brand-ink mb-1">
                  <span>4. Completed work records</span>
                  <span className="font-mono tabular-nums">{completedTenures} / 250</span>
                </div>
                <Slider
                  value={[completedTenures]}
                  min={50}
                  max={250}
                  step={5}
                  aria-label="Completed work records score"
                  onValueChange={([v]) => setCompletedTenures(v)}
                />
              </div>

              <div>
                <div className="flex justify-between text-xs font-semibold text-brand-ink mb-1">
                  <span>5. Institutional &amp; identity verification</span>
                  <span className="font-mono tabular-nums">{institutionalProof} / 150</span>
                </div>
                <Slider
                  value={[institutionalProof]}
                  min={50}
                  max={150}
                  step={5}
                  aria-label="Institutional verification score"
                  onValueChange={([v]) => setInstitutionalProof(v)}
                />
              </div>
            </div>

            <div className="lg:col-span-5 flex flex-col items-center justify-center p-6 bg-surface-subtle rounded-sm border border-border">
              <KaamScoreGauge score={calculatedTotal} size="lg" showBreakdown />
              <p className="text-xs text-muted-foreground text-center mt-4 max-w-xs leading-relaxed">
                Illustrative composite signal across five documented trust pillars. Individual verification badges remain visible separately on every profile.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 4. Comparison Table */}
      <section className="container mx-auto px-4 sm:px-6 lg:px-8 max-w-5xl space-y-6">
        <div className="space-y-1.5 max-w-2xl">
          <h2 className="text-2xl sm:text-3xl font-bold text-brand-ink">
            Traditional informal hiring vs. KAAMSETU
          </h2>
          <p className="text-sm text-muted-foreground">
            How structured digital identity changes everyday hiring for workers and customers.
          </p>
        </div>

        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Dimension</TableHead>
              <TableHead>Traditional Informal Hiring</TableHead>
              <TableHead>KAAMSETU Platform</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {COMPARISON_ROWS.map((row) => (
              <TableRow key={row.dimension}>
                <TableCell className="font-bold text-brand-ink">{row.dimension}</TableCell>
                <TableCell className="text-muted-foreground">{row.traditional}</TableCell>
                <TableCell className="font-semibold text-foreground">{row.kaamsetu}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>

      {/* 5. Frequently Asked Questions */}
      <section className="container mx-auto px-4 sm:px-6 lg:px-8 max-w-5xl space-y-6">
        <div className="space-y-1.5 max-w-2xl">
          <h2 className="text-2xl sm:text-3xl font-bold text-brand-ink">
            Verification questions
          </h2>
          <p className="text-sm text-muted-foreground">
            Clear answers about scoring, zero commission, and rollout scope.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-md border border-border bg-card p-5 space-y-2">
            <h3 className="font-bold text-brand-ink text-sm flex items-center gap-2">
              <HelpCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>How does KAAMSETU document craft without degrees?</span>
            </h3>
            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
              Workers record skills by voice or text in 39 languages, verify mobile access via OTP, collect peer references from completed jobs, and optionally link training institute records.
            </p>
          </div>

          <div className="rounded-md border border-border bg-card p-5 space-y-2">
            <h3 className="font-bold text-brand-ink text-sm flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Does KAAMSETU charge commission on wages?</span>
            </h3>
            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
              No. Platform commission on artisan earnings is permanently ₹0.00. Workers keep 100% of the compensation agreed with customers and contractors.
            </p>
          </div>

          <div className="rounded-md border border-border bg-card p-5 space-y-2">
            <h3 className="font-bold text-brand-ink text-sm flex items-center gap-2">
              <Cpu className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>What is KAAMSCORE?</span>
            </h3>
            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
              KAAMSCORE summarizes documented trade detail, completed work records, peer endorsements, and verified credentials on a transparent 300–900 scale alongside individual badges.
            </p>
          </div>

          <div className="rounded-md border border-border bg-card p-5 space-y-2">
            <h3 className="font-bold text-brand-ink text-sm flex items-center gap-2">
              <Users className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Where is KAAMSETU currently operating?</span>
            </h3>
            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
              Skill profiles and search work nationwide across all 36 States and Union Territories. Direct booking dispatch runs in Guwahati Urban and Shillong Urban under Class B Controlled Rollout.
            </p>
          </div>
        </div>

        <div className="pt-4 flex flex-col sm:flex-row justify-center gap-3">
          <Button variant="default" size="lg" asChild>
            <Link href="/onboarding">
              <Mic className="mr-2 h-4 w-4 text-sand dark:text-primary-foreground" aria-hidden="true" />
              Create Your Skill Profile
            </Link>
          </Button>
          <Button variant="outline" size="lg" asChild>
            <Link href="/find-professionals">
              Find Professionals
              <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </section>
    </div>
  );
}
