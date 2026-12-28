import * as React from "react";
import Link from "next/link";
import {
  ShieldCheck,
  Award,
  Lock,
  Building2,
  HeartHandshake,
  ArrowRight,
  Scale,
  Compass,
  AlertCircle,
  QrCode,
  MapPin,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { buildPublicMetadata } from "@/lib/seo/metadata";

export const metadata = buildPublicMetadata({
  title: "About KAAMSETU | Digital Skill Identity & Fair Labor Platform",
  description:
    "Why KAAMSETU exists: giving skilled craftspeople direct ownership of their work reputation across 39 Indian languages with permanent ₹0.00 platform commission.",
  path: "/about",
  keywords: [
    "About KAAMSETU",
    "Skilled Worker Identity India",
    "Zero Commission Workforce Platform",
    "Guwahati Shillong Pilot",
  ],
});

const STRUCTURAL_GAPS = [
  {
    title: "No portable record of craft",
    detail:
      "When an experienced carpenter, electrician, or tailor moves to a new city, their years of reliable work exist only in verbal memory and local word of mouth.",
  },
  {
    title: "Middleman wage deductions",
    detail:
      "Without a verifiable public profile, skilled workers often depend on informal brokers who take 30% to 45% of daily earnings solely for an introduction.",
  },
  {
    title: "Language and form barriers",
    detail:
      "Most digital hiring portals assume English fluency and desktop forms, locking out hands-on craftspeople working from entry-level smartphones.",
  },
];

const CORE_PRINCIPLES = [
  {
    icon: Compass,
    title: "Vernacular-First Access",
    description:
      "Workers can speak or write about their craft in 39 Indian languages and switch interface languages at any time without needing English fluency.",
  },
  {
    icon: Lock,
    title: "Worker-Owned Privacy",
    description:
      "Workers control whether their profile is public or private, can edit or delete their record anytime, and never store raw 12-digit Aadhaar numbers on KAAMSETU.",
  },
  {
    icon: Scale,
    title: "Permanent ₹0.00 Commission",
    description:
      "Platform commission on artisan wages is fixed permanently at ₹0.00. Workers keep 100% of what customers and contractors pay for their work.",
  },
  {
    icon: HeartHandshake,
    title: "Honest Verification Labels",
    description:
      "Self-declared skills, phone OTP checks, peer endorsements, and training institute credentials are always labeled distinctly—never blended into unearned badges.",
  },
];

export default function AboutPage() {
  return (
    <div className="space-y-16 sm:space-y-20 pb-20">
      {/* 1. Editorial Hero */}
      <section className="border-b border-border bg-card pt-12 pb-14 sm:pt-16 sm:pb-18">
        <div className="container mx-auto px-4 sm:px-6 lg:px-8 max-w-4xl space-y-5">
          <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-brand-ink leading-[1.14]">
            Recognizing skill across every trade, without requiring a degree
          </h1>
          <p className="text-base sm:text-lg text-muted-foreground leading-relaxed max-w-3xl">
            KAAMSETU is a digital skill identity and direct discovery platform built for India&apos;s skilled craftspeople, repair technicians, local vendors, and small contractors.
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <Button asChild size="lg">
              <Link href="/onboarding">
                Create a Skill Profile
                <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
              </Link>
            </Button>
            <Button variant="outline" size="lg" asChild>
              <Link href="/find-professionals">Find Professionals</Link>
            </Button>
          </div>
        </div>
      </section>

      {/* 2. The Problem We Solve */}
      <section className="container mx-auto px-4 sm:px-6 lg:px-8 max-w-5xl">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-6 space-y-4">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-brand-ink">
              Hands-on expertise deserves lasting proof
            </h2>
            <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
              Across India, skilled electricians, plumbers, carpenters, masons, welders, weavers, and mechanics build and maintain homes and infrastructure every day. Yet because their skills were learned through apprenticeship rather than university diplomas, their work history rarely carries portable digital proof.
            </p>
            <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
              KAAMSETU gives every worker a simple way to document their trade in their own language, share a scannable QR skill card, and receive direct job inquiries without losing part of their daily wage to middlemen.
            </p>
          </div>

          <div className="lg:col-span-6 rounded-md border border-border bg-card p-6 shadow-sovereign-sm space-y-5">
            <h3 className="font-bold text-brand-ink text-lg border-b border-divider pb-3">
              What the trust gap costs workers and customers
            </h3>
            <div className="space-y-4">
              {STRUCTURAL_GAPS.map((item) => (
                <div key={item.title} className="flex items-start gap-3">
                  <div className="flex h-8 w-8 items-center justify-center rounded-sm bg-status-warning-bg text-status-warning border border-status-warning/25 shrink-0 mt-0.5">
                    <AlertCircle className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="space-y-0.5">
                    <div className="text-sm font-bold text-foreground">{item.title}</div>
                    <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                      {item.detail}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 3. Four Core Principles */}
      <section className="border-y border-border bg-forest dark:bg-forest-900 text-ivory py-16">
        <div className="container mx-auto px-4 sm:px-6 lg:px-8 max-w-6xl space-y-10">
          <div className="max-w-2xl space-y-2">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-ivory">
              Four commitments built into the platform
            </h2>
            <p className="text-sm sm:text-base text-ivory/80 leading-relaxed">
              KAAMSETU is structured around worker ownership, transparent verification, and zero wage commissions.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {CORE_PRINCIPLES.map((principle) => {
              const Icon = principle.icon;
              return (
                <div
                  key={principle.title}
                  className="p-6 rounded-md bg-forest-700/75 dark:bg-forest-800/80 border border-forest-500/40 space-y-3"
                >
                  <div className="flex h-10 w-10 items-center justify-center rounded-sm bg-sand text-forest font-bold">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <h3 className="font-bold text-sand text-base">{principle.title}</h3>
                  <p className="text-xs sm:text-sm text-ivory/80 leading-relaxed">
                    {principle.description}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 4. Controlled Rollout & Standards Alignment */}
      <section className="container mx-auto px-4 sm:px-6 lg:px-8 max-w-5xl space-y-8">
        <div className="space-y-2 max-w-2xl">
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-brand-ink">
            Standards alignment and current operating scope
          </h2>
          <p className="text-sm text-muted-foreground leading-relaxed">
            We describe clearly what is live today and which external institutional integrations depend on partner onboarding.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="rounded-md border border-border bg-card p-5 space-y-2.5 shadow-sovereign-sm">
            <div className="flex items-center justify-between">
              <MapPin className="h-5 w-5 text-brand-ink" aria-hidden="true" />
              <Badge variant="verified">Live Scope</Badge>
            </div>
            <h3 className="font-bold text-brand-ink text-base">Class B Controlled Rollout</h3>
            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
              Direct booking dispatch is active in Guwahati Urban (Assam) and Shillong Urban (Meghalaya). Digital skill profiles and search are available across all 36 States &amp; UTs.
            </p>
          </div>

          <div className="rounded-md border border-border bg-card p-5 space-y-2.5 shadow-sovereign-sm">
            <div className="flex items-center justify-between">
              <Award className="h-5 w-5 text-brand-ink" aria-hidden="true" />
              <Badge variant="info">Taxonomy</Badge>
            </div>
            <h3 className="font-bold text-brand-ink text-base">NCO &amp; NSQF Skill Mapping</h3>
            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
              Trade descriptions are structured around National Classification of Occupations (NCO) and NSQF skill categories while always labeling self-declared entries transparently.
            </p>
          </div>

          <div className="rounded-md border border-border bg-card p-5 space-y-2.5 shadow-sovereign-sm">
            <div className="flex items-center justify-between">
              <Building2 className="h-5 w-5 text-brand-ink" aria-hidden="true" />
              <Badge variant="provisional">Partner Pending</Badge>
            </div>
            <h3 className="font-bold text-brand-ink text-base">DigiLocker &amp; Institute Bridges</h3>
            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
              Architecture is prepared for privacy-preserving DigiLocker consent and training institute attestations; live government partner links activate only after formal authorization.
            </p>
          </div>
        </div>

        <div className="rounded-md border border-border bg-surface-elevated p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="font-bold text-brand-ink text-base">Inspect how verification works</div>
            <p className="text-xs sm:text-sm text-muted-foreground">
              Review the four-step protocol, test the skill extractor, or look up a Registry ID.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5 shrink-0">
            <Button variant="outline" asChild>
              <Link href="/how-it-works">How It Works</Link>
            </Button>
            <Button asChild>
              <Link href="/verify">
                <QrCode className="mr-2 h-4 w-4" aria-hidden="true" />
                Verify a Skill Card
              </Link>
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
