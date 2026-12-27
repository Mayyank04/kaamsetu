"use client";

import * as React from "react";
import Link from "next/link";
import {
  Mic,
  Search,
  QrCode,
  ArrowRight,
  Wrench,
  ShieldCheck,
  Languages,
  MapPin,
  Lock,
  ChevronDown,
  Check,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { SovereignCard } from "@/components/identity/sovereign-card";
import { ProfessionalCard } from "@/components/identity/professional-card";
import { PROFESSIONS_DATA } from "@/lib/data/professions";
import { FEATURED_PROFESSIONALS } from "@/lib/data/professionals";
import { useTranslation } from "@/lib/i18n/i18n-context";

export default function HomePage() {
  const { t } = useTranslation();
  const [selectedTradeSlug, setSelectedTradeSlug] = React.useState<string>("all");
  const [searchQuery, setSearchQuery] = React.useState<string>("");
  const [showAllTrades, setShowAllTrades] = React.useState<boolean>(false);

  const filteredProfessions = PROFESSIONS_DATA.filter((p) => {
    if (selectedTradeSlug !== "all" && p.slug !== selectedTradeSlug) return false;
    if (
      searchQuery.trim() &&
      !p.title.toLowerCase().includes(searchQuery.toLowerCase()) &&
      !p.hindiTitle.toLowerCase().includes(searchQuery.toLowerCase()) &&
      !p.popularSkills.some((s) => s.toLowerCase().includes(searchQuery.toLowerCase()))
    ) {
      return false;
    }
    return true;
  });

  const DEFAULT_VISIBLE_TRADES = 12;
  const displayedProfessions = showAllTrades
    ? filteredProfessions
    : filteredProfessions.slice(0, DEFAULT_VISIBLE_TRADES);

  return (
    <div className="space-y-16 sm:space-y-20 pb-16 sm:pb-24 overflow-x-hidden">
      {/* 1. HERO: Dignified worker identity & clear entry paths */}
      <section className="border-b border-border bg-card pt-10 pb-12 sm:pt-14 sm:pb-16">
        <div className="container mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-7 space-y-6">
              <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-brand-ink leading-[1.15]">
                {t.home?.heroTitle || "Every skill deserves to be seen, even without a degree."}
              </h1>

              <p className="text-base sm:text-lg text-muted-foreground leading-relaxed max-w-2xl">
                {t.home?.heroSubtitle ||
                  "If you work as an electrician, carpenter, mason, plumber, weaver, or repair technician, KAAMSETU helps you record your craft in your own language, keep 100% of what you earn, and share a scannable skill profile with customers."}
              </p>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3.5 pt-2">
                <Button
                  variant="default"
                  size="lg"
                  asChild
                  className="min-h-[48px] px-7 text-base font-semibold"
                >
                  <Link href="/onboarding">
                    <Mic className="mr-2 h-5 w-5 text-sand dark:text-primary-foreground" aria-hidden="true" />
                    {t.home?.createProfileBtn || "Create Your Skill Profile"}
                  </Link>
                </Button>

                <Button
                  variant="secondary"
                  size="lg"
                  asChild
                  className="min-h-[48px] px-7 text-base font-semibold"
                >
                  <Link href="/find-professionals">
                    <Search className="mr-2 h-5 w-5" aria-hidden="true" />
                    {t.home?.findCraftspersonBtn || "Find a Professional"}
                  </Link>
                </Button>
              </div>

              {/* Grounded constitutional & capability summary */}
              <div className="pt-6 border-t border-divider grid grid-cols-3 gap-4 max-w-xl">
                <div>
                  <div className="text-lg sm:text-2xl font-bold text-brand-ink font-mono tabular-nums">₹0.00</div>
                  <div className="text-xs text-muted-foreground mt-0.5">Platform Commission</div>
                </div>
                <div>
                  <div className="text-lg sm:text-2xl font-bold text-brand-ink font-mono tabular-nums">39</div>
                  <div className="text-xs text-muted-foreground mt-0.5">Indian Languages</div>
                </div>
                <div>
                  <div className="text-lg sm:text-2xl font-bold text-brand-ink">Guwahati &amp; Shillong</div>
                  <div className="text-xs text-muted-foreground mt-0.5">Active Dispatch Pilot</div>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 flex justify-center animate-in fade-in slide-in-from-bottom-3 duration-300">
              <SovereignCard worker={FEATURED_PROFESSIONALS[0]} />
            </div>
          </div>
        </div>
      </section>

      {/* 2. HOW IT WORKS: Plain editorial sequence */}
      <section className="container mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="max-w-2xl space-y-2">
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-brand-ink">
            How KAAMSETU works in four steps
          </h2>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            Built so any craftsperson can register on an entry-level phone without filling out complicated English forms.
          </p>
        </div>

        <div className="border border-border bg-card rounded-md divide-y md:divide-y-0 md:divide-x divide-divider grid grid-cols-1 md:grid-cols-4">
          <div className="p-6 space-y-2.5">
            <div className="flex items-center justify-between text-brand-ink">
              <span className="font-mono text-sm font-bold text-sand-800 dark:text-sand-300">Step 1</span>
              <Mic className="w-5 h-5" aria-hidden="true" />
            </div>
            <h3 className="font-bold text-brand-ink text-base">Speak or type your craft</h3>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Describe your trade, tools, and years of work in Assamese, Hindi, Bengali, Tamil, Telugu, or any of 39 languages.
            </p>
          </div>

          <div className="p-6 space-y-2.5">
            <div className="flex items-center justify-between text-brand-ink">
              <span className="font-mono text-sm font-bold text-sand-800 dark:text-sand-300">Step 2</span>
              <ShieldCheck className="w-5 h-5" aria-hidden="true" />
            </div>
            <h3 className="font-bold text-brand-ink text-base">Review your draft profile</h3>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Edit your daily rate, service locality, and spoken languages before publishing. Self-declared items stay clearly labeled.
            </p>
          </div>

          <div className="p-6 space-y-2.5">
            <div className="flex items-center justify-between text-brand-ink">
              <span className="font-mono text-sm font-bold text-sand-800 dark:text-sand-300">Step 3</span>
              <QrCode className="w-5 h-5" aria-hidden="true" />
            </div>
            <h3 className="font-bold text-brand-ink text-base">Share your QR skill card</h3>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Show customers and site supervisors your digital card. Any phone camera can scan the QR code to verify your work record.
            </p>
          </div>

          <div className="p-6 space-y-2.5">
            <div className="flex items-center justify-between text-brand-ink">
              <span className="font-mono text-sm font-bold text-sand-800 dark:text-sand-300">Step 4</span>
              <Languages className="w-5 h-5" aria-hidden="true" />
            </div>
            <h3 className="font-bold text-brand-ink text-base">Talk across languages</h3>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Use the built-in voice and text translator with slow audio playback so worker and customer understand each other clearly.
            </p>
          </div>
        </div>
      </section>

      {/* 3. RECOGNIZED TRADES & QUICK SEARCH */}
      <section id="professions" className="container mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-brand-ink">
              Browse craft &amp; repair trades
            </h2>
            <p className="text-sm text-muted-foreground max-w-xl">
              Find electricians, carpenters, plumbers, tailors, mechanics, and local workshops by trade and locality.
            </p>
          </div>

          <Button variant="outline" asChild className="shrink-0 min-h-[44px]">
            <Link href="/find-professionals">
              Search All Professionals
              <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
            </Link>
          </Button>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
          <div className="relative w-full sm:max-w-md">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <input
              type="text"
              aria-label="Filter trades"
              placeholder="Search trade (e.g. Solar, Carpentry, Tailoring)..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-11 pl-10 pr-4 rounded-sm border border-input bg-card text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/35"
            />
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setSelectedTradeSlug("all")}
              className={cn(
                "min-h-[44px] px-3.5 rounded-sm text-xs font-semibold whitespace-nowrap border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                selectedTradeSlug === "all"
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-card border-border text-foreground hover:border-border-strong"
              )}
            >
              All Trades
            </button>
            {PROFESSIONS_DATA.slice(0, 4).map((p) => (
              <button
                key={p.slug}
                type="button"
                onClick={() => setSelectedTradeSlug(p.slug)}
                className={cn(
                  "min-h-[44px] px-3.5 rounded-sm text-xs font-semibold whitespace-nowrap border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  selectedTradeSlug === p.slug
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-card border-border text-foreground hover:border-border-strong"
                )}
              >
                {p.title.split("&")[0]}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {displayedProfessions.map((prof) => (
            <Link
              key={prof.id}
              href={`/explore?category=${prof.slug}`}
              className="rounded-md border border-border bg-card p-5 hover:border-border-strong hover:shadow-sovereign-sm transition-colors flex flex-col justify-between space-y-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-sand/25 dark:bg-sand/15 text-brand-ink border border-sand/40 dark:border-sand/25">
                    <Wrench className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <span className="text-xs font-mono font-semibold text-brand-ink tabular-nums">
                    ₹{prof.averageDailyRate.min}–₹{prof.averageDailyRate.max}/day
                  </span>
                </div>

                <div>
                  <h3 className="font-bold text-brand-ink text-base leading-snug">{prof.title}</h3>
                  <span className="text-xs text-muted-foreground font-medium block mt-0.5">{prof.hindiTitle}</span>
                </div>

                <p className="text-xs text-muted-foreground leading-relaxed line-clamp-2">
                  {prof.description}
                </p>
              </div>

              <div className="pt-2 border-t border-divider flex items-center justify-between text-xs font-semibold text-brand-ink">
                <span>Browse specialists</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </div>
            </Link>
          ))}
        </div>

        {filteredProfessions.length > DEFAULT_VISIBLE_TRADES && (
          <div className="flex justify-center pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setShowAllTrades(!showAllTrades)}
              className="min-h-[44px] font-semibold px-6 text-sm"
              aria-expanded={showAllTrades}
            >
              {showAllTrades ? "Show Fewer Trades" : "Show All Trades"}
              <ChevronDown
                className={cn(
                  "ml-2 h-4 w-4 transition-transform duration-200",
                  showAllTrades && "rotate-180"
                )}
                aria-hidden="true"
              />
            </Button>
          </div>
        )}
      </section>

      {/* 4. ILLUSTRATIVE PROFESSIONALS */}
      <section className="container mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-brand-ink">
                Example worker profiles
              </h2>
              <span className="text-xs font-mono font-semibold text-sand-800 dark:text-sand-200 bg-sand/30 dark:bg-sand/15 px-2 py-0.5 rounded-xs border border-sand/40">
                ILLUSTRATIVE PROFILES
              </span>
            </div>
            <p className="text-sm text-muted-foreground max-w-xl">
              How documented work history, languages spoken, and verification status appear to homeowners and site contractors.
            </p>
          </div>

          <Button variant="outline" asChild className="shrink-0 min-h-[44px]">
            <Link href="/find-professionals">
              Open Full Directory
              <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
            </Link>
          </Button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {FEATURED_PROFESSIONALS.map((professional) => (
            <ProfessionalCard key={professional.id} professional={professional} />
          ))}
        </div>
      </section>

      {/* 4B. BENEFITS FOR WORKERS & CUSTOMERS: Editorial Split Panel */}
      <section className="container mx-auto px-4 sm:px-6 lg:px-8">
        <div className="rounded-md border border-border bg-card overflow-hidden grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-divider">
          <div className="p-6 sm:p-8 space-y-5">
            <div className="space-y-1.5">
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-brand-ink">
                For skilled workers &amp; artisans
              </h2>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Build a lasting work identity you own and carry to every job site.
              </p>
            </div>
            <ul className="space-y-3 text-sm text-foreground">
              <li className="flex items-start gap-2.5">
                <Check className="h-4 w-4 text-brand-ink shrink-0 mt-1" aria-hidden="true" />
                <span>Keep 100% of your wages with permanent ₹0.00 platform commission.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <Check className="h-4 w-4 text-brand-ink shrink-0 mt-1" aria-hidden="true" />
                <span>Speak or type your skills in Hindi, Assamese, Bengali, or 36 more Indian languages.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <Check className="h-4 w-4 text-brand-ink shrink-0 mt-1" aria-hidden="true" />
                <span>Share a scannable QR skill card with customers, homeowners, and contractors.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <Check className="h-4 w-4 text-brand-ink shrink-0 mt-1" aria-hidden="true" />
                <span>Control your own privacy: make your profile public or private anytime.</span>
              </li>
            </ul>
            <div className="pt-1">
              <Button asChild className="min-h-[44px] text-sm font-semibold px-5">
                <Link href="/onboarding">
                  Create My Skill Profile
                  <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
                </Link>
              </Button>
            </div>
          </div>

          <div className="p-6 sm:p-8 space-y-5 bg-surface-elevated">
            <div className="space-y-1.5">
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-brand-ink">
                For homeowners &amp; site contractors
              </h2>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Find reliable trade professionals directly, with clear skills and honest verification labels.
              </p>
            </div>
            <ul className="space-y-3 text-sm text-foreground">
              <li className="flex items-start gap-2.5">
                <Check className="h-4 w-4 text-brand-ink shrink-0 mt-1" aria-hidden="true" />
                <span>Search across 12 structured trade categories, from electricians and plumbers to tailors and masons.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <Check className="h-4 w-4 text-brand-ink shrink-0 mt-1" aria-hidden="true" />
                <span>See clear phone verification status and documented work experience before booking.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <Check className="h-4 w-4 text-brand-ink shrink-0 mt-1" aria-hidden="true" />
                <span>Send direct service requests in Guwahati Urban and Shillong Urban with transparent estimates.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <Check className="h-4 w-4 text-brand-ink shrink-0 mt-1" aria-hidden="true" />
                <span>Communicate easily across languages using the built-in voice and text translator.</span>
              </li>
            </ul>
            <div className="pt-1">
              <Button variant="outline" asChild className="min-h-[44px] text-sm font-semibold px-5">
                <Link href="/find-professionals">
                  Find a Professional
                  <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
                </Link>
              </Button>
            </div>
          </div>
        </div>
      </section>

      {/* 5. TRUST, PRIVACY & REGIONAL AVAILABILITY */}
      <section className="border-t border-b border-border bg-forest dark:bg-forest-900 text-ivory py-14 sm:py-16">
        <div className="container mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-7 space-y-5">
            <h2 className="text-2xl sm:text-4xl font-bold tracking-tight text-ivory leading-tight">
              Your wages stay yours. Your records stay yours.
            </h2>
            <p className="text-sm sm:text-base text-ivory/85 leading-relaxed max-w-2xl">
              Brokers frequently take 30% to 45% of a worker&apos;s wage just for an introduction. KAAMSETU charges zero commission on worker wages and keeps your Aadhaar details private with secure digital verification.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div className="p-4 rounded-sm bg-forest-700/70 border border-forest-500/40 space-y-1.5">
                <div className="flex items-center gap-2 text-sand font-bold text-sm">
                  <Lock className="h-4 w-4" aria-hidden="true" />
                  <span>Privacy-Preserving Verification</span>
                </div>
                <p className="text-xs text-ivory/80 leading-relaxed">
                  No raw Aadhaar numbers are stored. Workers choose whether their profile is public or private at any time.
                </p>
              </div>

              <div className="p-4 rounded-sm bg-forest-700/70 border border-forest-500/40 space-y-1.5">
                <div className="flex items-center gap-2 text-sand font-bold text-sm">
                  <MapPin className="h-4 w-4" aria-hidden="true" />
                  <span>Where Commercial Service Runs</span>
                </div>
                <p className="text-xs text-ivory/80 leading-relaxed">
                  Digital profiles and search work across all 36 States &amp; UTs. Direct booking dispatch is active in Guwahati Urban and Shillong Urban.
                </p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 bg-forest-800 border border-sand/30 rounded-md p-6 space-y-5">
            <div className="space-y-2">
              <div className="text-xs font-mono uppercase tracking-wider text-sand">
                Ready in 3 Minutes
              </div>
              <h3 className="text-xl font-bold text-ivory">
                Verify a skill card or register your trade
              </h3>
              <p className="text-sm text-ivory/80 leading-relaxed">
                Start with voice or simple steps on mobile, or try the 39-language voice translator right now.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <Button variant="sand" asChild className="min-h-[44px] flex-1 font-bold">
                <Link href="/onboarding">Create Skill Profile</Link>
              </Button>
              <Button
                variant="outline"
                asChild
                className="min-h-[44px] flex-1 border-ivory/35 text-ivory hover:bg-ivory/10 hover:text-ivory bg-transparent"
              >
                <Link href="/translate">Open Translator</Link>
              </Button>
            </div>
          </div>
        </div>
      </section>

      {/* 6. FREQUENTLY ASKED QUESTIONS: Plain-language, keyboard & screen-reader accessible */}
      <section className="container mx-auto px-4 sm:px-6 lg:px-8">
        <div className="max-w-3xl mx-auto space-y-6">
          <div className="space-y-1.5">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-brand-ink">
              Common questions
            </h2>
            <p className="text-sm text-muted-foreground">
              Straight answers about registration, privacy, phone verification, and service areas.
            </p>
          </div>

          <div className="rounded-md border border-border bg-card divide-y divide-divider">
            <details className="group p-5" open>
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm sm:text-base font-semibold text-brand-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xs">
                <span>Do I need a degree or English skills to create a profile?</span>
                <ChevronDown className="h-4 w-4 text-brand-ink shrink-0 transition-transform duration-200 group-open:rotate-180" aria-hidden="true" />
              </summary>
              <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
                No. KAAMSETU is built for hands-on craftspeople and trade workers. You can speak or type your trade experience in Hindi, Assamese, Bengali, Tamil, Telugu, or any of 39 Indian languages, and review every detail before publishing.
              </p>
            </details>

            <details className="group p-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm sm:text-base font-semibold text-brand-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xs">
                <span>How much commission does KAAMSETU charge on worker earnings?</span>
                <ChevronDown className="h-4 w-4 text-brand-ink shrink-0 transition-transform duration-200 group-open:rotate-180" aria-hidden="true" />
              </summary>
              <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
                Zero. KAAMSETU charges ₹0.00 commission on worker wages. Workers keep 100% of what they earn from customers and contractors.
              </p>
            </details>

            <details className="group p-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm sm:text-base font-semibold text-brand-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xs">
                <span>What does the Phone Verified badge mean?</span>
                <ChevronDown className="h-4 w-4 text-brand-ink shrink-0 transition-transform duration-200 group-open:rotate-180" aria-hidden="true" />
              </summary>
              <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
                A Phone Verified badge confirms that the worker verified access to their mobile number via a one-time code. It does not claim a government ID check or background check. Accounts verified in testing mode are clearly labeled Test verified.
              </p>
            </details>

            <details className="group p-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm sm:text-base font-semibold text-brand-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xs">
                <span>Where can customers request direct bookings right now?</span>
                <ChevronDown className="h-4 w-4 text-brand-ink shrink-0 transition-transform duration-200 group-open:rotate-180" aria-hidden="true" />
              </summary>
              <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
                Workers across all 36 States and Union Territories can create and share digital skill profiles. Direct booking dispatch is currently active in Guwahati Urban (PIN 781001–781039) and Shillong Urban (PIN 793001–793022).
              </p>
            </details>

            <details className="group p-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm sm:text-base font-semibold text-brand-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xs">
                <span>Is an email address required to sign up?</span>
                <ChevronDown className="h-4 w-4 text-brand-ink shrink-0 transition-transform duration-200 group-open:rotate-180" aria-hidden="true" />
              </summary>
              <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
                No. You only need your mobile number to create an account. Email is completely optional and can be added for account recovery or skipped.
              </p>
            </details>
          </div>
        </div>
      </section>
    </div>
  );
}
