"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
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
  FileCheck2,
  Users,
  Building2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { SovereignCard } from "@/components/identity/sovereign-card";
import { ProfessionalCard } from "@/components/identity/professional-card";
import { PROFESSIONS_DATA } from "@/lib/data/professions";
import { FEATURED_PROFESSIONALS } from "@/lib/data/professionals";
import { useTranslation } from "@/lib/i18n/i18n-context";

const QUICK_SEARCH_TRADES = [
  { label: "Electrician", query: "Electrician" },
  { label: "Plumber", query: "Plumber" },
  { label: "Carpenter", query: "Carpenter" },
  { label: "AC Repair", query: "AC repair" },
  { label: "Mason", query: "Mason" },
  { label: "Tailor", query: "Tailor" },
];

const ROLLOUT_ZONES = [
  {
    region: "Guwahati Urban, Assam",
    pinRange: "781001–781039",
    profiles: "Open",
    dispatch: "Active Direct Booking",
    commission: "₹0.00",
    badge: "verified" as const,
  },
  {
    region: "Shillong Urban, Meghalaya",
    pinRange: "793001–793022",
    profiles: "Open",
    dispatch: "Active Direct Booking",
    commission: "₹0.00",
    badge: "verified" as const,
  },
  {
    region: "All 36 States & Union Territories",
    pinRange: "All valid Indian PINs",
    profiles: "Open",
    dispatch: "Skill Profiles, QR & Search",
    commission: "₹0.00",
    badge: "info" as const,
  },
];

export default function HomePage() {
  const { t } = useTranslation();
  const router = useRouter();
  const [heroSearch, setHeroSearch] = React.useState("");
  const [heroCity, setHeroCity] = React.useState("all");
  const [selectedTradeSlug, setSelectedTradeSlug] = React.useState<string>("all");
  const [searchQuery, setSearchQuery] = React.useState<string>("");
  const [showAllTrades, setShowAllTrades] = React.useState<boolean>(false);

  const handleMarketplaceSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const params = new URLSearchParams();
    if (heroSearch.trim()) params.set("search", heroSearch.trim());
    if (heroCity !== "all") params.set("city", heroCity);
    const qs = params.toString();
    router.push(qs ? `/find-professionals?${qs}` : "/find-professionals");
  };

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
      {/* 1. MISSION-LED HERO */}
      <section className="border-b border-border bg-card pt-10 pb-12 sm:pt-14 sm:pb-16">
        <div className="container mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-7 space-y-6">
              <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-brand-ink leading-[1.14]">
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

            <div className="lg:col-span-5 flex justify-center">
              <SovereignCard worker={FEATURED_PROFESSIONALS[0]} />
            </div>
          </div>
        </div>
      </section>

      {/* 2. PROFESSIONAL SEARCH */}
      <section aria-labelledby="home-search-heading" className="container mx-auto px-4 sm:px-6 lg:px-8">
        <div className="rounded-md border border-border bg-card p-6 sm:p-8 shadow-sovereign-sm space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div className="space-y-1">
              <h2 id="home-search-heading" className="text-xl sm:text-2xl font-bold tracking-tight text-brand-ink">
                Find skilled professionals near you
              </h2>
              <p className="text-sm text-muted-foreground">
                Search by craft, tool specialty, or city and filter by phone-verified accounts.
              </p>
            </div>
            <Link
              href="/verify"
              className="inline-flex items-center min-h-[44px] text-xs font-semibold text-brand-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xs shrink-0"
            >
              <QrCode className="mr-1.5 h-4 w-4" aria-hidden="true" />
              Have a Registry ID? Verify a skill card
            </Link>
          </div>

          <form onSubmit={handleMarketplaceSearch} className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-6 relative">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                type="search"
                value={heroSearch}
                onChange={(e) => setHeroSearch(e.target.value)}
                aria-label="Search trade or skill"
                placeholder="Try electrician, plumber, carpenter, tailor, or solar..."
                className="pl-10"
              />
            </div>

            <div className="md:col-span-3">
              <Select
                aria-label="Select city or rollout zone"
                value={heroCity}
                onChange={(e) => setHeroCity(e.target.value)}
              >
                <option value="all">All Service Areas</option>
                <option value="Guwahati">Guwahati Urban</option>
                <option value="Dispur">Dispur</option>
                <option value="Shillong">Shillong Urban</option>
              </Select>
            </div>

            <div className="md:col-span-3">
              <Button type="submit" className="w-full min-h-[44px] font-semibold">
                <Search className="mr-2 h-4 w-4" aria-hidden="true" />
                Search Directory
              </Button>
            </div>
          </form>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-xs font-semibold text-muted-foreground mr-1">Common searches:</span>
            {QUICK_SEARCH_TRADES.map((item) => (
              <Link
                key={item.query}
                href={`/find-professionals?search=${encodeURIComponent(item.query)}`}
                className="inline-flex items-center min-h-[36px] px-3 rounded-sm border border-border bg-surface-elevated text-xs font-semibold text-brand-ink hover:bg-surface-subtle transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {item.label}
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* 3. WORKER AND CUSTOMER PATHWAYS */}
      <section aria-labelledby="home-pathways-heading" className="container mx-auto px-4 sm:px-6 lg:px-8 space-y-5">
        <div className="max-w-2xl space-y-1.5">
          <h2 id="home-pathways-heading" className="text-2xl sm:text-3xl font-bold tracking-tight text-brand-ink">
            Built for both sides of every job
          </h2>
          <p className="text-sm text-muted-foreground">
            Clear workflows for craftspeople documenting their experience and customers hiring directly.
          </p>
        </div>

        <div className="rounded-md border border-border bg-card overflow-hidden grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-divider">
          <div className="p-6 sm:p-8 space-y-5">
            <div className="space-y-1.5">
              <h3 className="text-xl sm:text-2xl font-bold tracking-tight text-brand-ink">
                For skilled workers &amp; artisans
              </h3>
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
            <div className="pt-1 flex flex-wrap gap-3">
              <Button asChild className="min-h-[44px] text-sm font-semibold px-5">
                <Link href="/onboarding">
                  Create My Skill Profile
                  <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
                </Link>
              </Button>
              <Button variant="ghost" asChild className="min-h-[44px] text-sm font-semibold text-brand-ink">
                <Link href="/translate">Try Voice Translator</Link>
              </Button>
            </div>
          </div>

          <div className="p-6 sm:p-8 space-y-5 bg-surface-elevated">
            <div className="space-y-1.5">
              <h3 className="text-xl sm:text-2xl font-bold tracking-tight text-brand-ink">
                For homeowners &amp; site contractors
              </h3>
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
                <span>Verify any worker&apos;s Registry ID directly through the public verification lookup.</span>
              </li>
            </ul>
            <div className="pt-1 flex flex-wrap gap-3">
              <Button variant="outline" asChild className="min-h-[44px] text-sm font-semibold px-5">
                <Link href="/find-professionals">
                  Find a Professional
                  <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
                </Link>
              </Button>
              <Button variant="ghost" asChild className="min-h-[44px] text-sm font-semibold text-brand-ink">
                <Link href="/verify">Verify a Skill Card</Link>
              </Button>
            </div>
          </div>
        </div>
      </section>

      {/* 4. PROFESSIONAL CATEGORIES */}
      <section id="professions" aria-labelledby="home-categories-heading" className="container mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <h2 id="home-categories-heading" className="text-2xl sm:text-3xl font-bold tracking-tight text-brand-ink">
              Browse craft &amp; repair trades
            </h2>
            <p className="text-sm text-muted-foreground max-w-xl">
              Find electricians, carpenters, plumbers, tailors, mechanics, and local workshops by trade and locality.
            </p>
          </div>

          <Button variant="outline" asChild className="shrink-0 min-h-[44px]">
            <Link href="/explore-professions">
              Explore All Professions
              <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
            </Link>
          </Button>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
          <div className="relative w-full sm:max-w-md">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <Input
              type="text"
              aria-label="Filter trades"
              placeholder="Search trade (e.g. Solar, Carpentry, Tailoring)..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-10"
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

      {/* 5. DIGITAL SKILL IDENTITY EXPLANATION & ILLUSTRATIVE PROFILES */}
      <section aria-labelledby="home-identity-heading" className="container mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="rounded-md border border-border bg-surface-elevated p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 space-y-3">
            <h2 id="home-identity-heading" className="text-2xl sm:text-3xl font-bold tracking-tight text-brand-ink">
              What a KAAMSETU Digital Skill Card holds
            </h2>
            <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
              Every worker receives a portable Registry ID and QR link that travels across cities and job sites. Instead of starting from zero whenever work moves to a new locality, your craft record stays under your control.
            </p>
          </div>

          <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="rounded-sm border border-border bg-card p-4 space-y-1">
              <div className="font-bold text-brand-ink">Structured Trade Record</div>
              <p className="text-muted-foreground leading-relaxed">
                Primary trade, tools handled, spoken languages, and stated years of craft work.
              </p>
            </div>
            <div className="rounded-sm border border-border bg-card p-4 space-y-1">
              <div className="font-bold text-brand-ink">Scannable QR Lookup</div>
              <p className="text-muted-foreground leading-relaxed">
                Customers or supervisors scan your QR card to check status at <span className="font-mono">/verify</span>.
              </p>
            </div>
            <div className="rounded-sm border border-border bg-card p-4 space-y-1">
              <div className="font-bold text-brand-ink">Worker Privacy Toggle</div>
              <p className="text-muted-foreground leading-relaxed">
                Publish to customer search or pause into private mode anytime from your dashboard.
              </p>
            </div>
            <div className="rounded-sm border border-border bg-card p-4 space-y-1">
              <div className="font-bold text-brand-ink">Honest Status Labels</div>
              <p className="text-muted-foreground leading-relaxed">
                Clearly separates self-declared testimony, phone checks, and peer or institute records.
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-6">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-xl sm:text-2xl font-bold tracking-tight text-brand-ink">
                  Example worker profiles
                </h3>
                <Badge variant="sand">Illustrative Profiles</Badge>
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
            {FEATURED_PROFESSIONALS.slice(0, 4).map((professional) => (
              <ProfessionalCard key={professional.id} professional={professional} />
            ))}
          </div>
        </div>
      </section>

      {/* 6. HOW KAAMSETU WORKS */}
      <section aria-labelledby="home-how-heading" className="container mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="max-w-2xl space-y-2">
            <h2 id="home-how-heading" className="text-2xl sm:text-3xl font-bold tracking-tight text-brand-ink">
              How KAAMSETU works in four steps
            </h2>
            <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
              Built so any craftsperson can register on an entry-level phone without filling out complicated English forms.
            </p>
          </div>
          <Button variant="outline" asChild className="shrink-0 min-h-[44px]">
            <Link href="/how-it-works">
              Explore Full Process
              <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
            </Link>
          </Button>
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

      {/* 7. TRUST AND VERIFICATION EXPLANATION */}
      <section aria-labelledby="home-trust-heading" className="container mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="max-w-3xl space-y-2">
          <h2 id="home-trust-heading" className="text-2xl sm:text-3xl font-bold tracking-tight text-brand-ink">
            Honest trust labels, never unearned badges
          </h2>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            Brokers frequently take 30% to 45% of a worker&apos;s wage just for an introduction. KAAMSETU charges zero commission on worker wages and keeps your Aadhaar details private with secure digital verification. KAAMSETU is an independent skill platform—not a government portal or UIDAI eKYC service—and never collects or stores raw 12-digit Aadhaar numbers.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-md border border-border bg-card p-5 space-y-2.5">
            <div className="flex items-center justify-between">
              <Badge variant="provisional">Self-Declared</Badge>
              <FileCheck2 className="h-4 w-4 text-brand-ink" aria-hidden="true" />
            </div>
            <h3 className="font-bold text-brand-ink text-sm">Worker Testimony</h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Skills, tools, and years stated directly by the worker during onboarding. Always labeled clearly until corroborated.
            </p>
          </div>

          <div className="rounded-md border border-border bg-card p-5 space-y-2.5">
            <div className="flex items-center justify-between">
              <Badge variant="verified">Phone Verified</Badge>
              <Lock className="h-4 w-4 text-brand-ink" aria-hidden="true" />
            </div>
            <h3 className="font-bold text-brand-ink text-sm">Mobile Access Check</h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Proves one-time code access to the phone number on file. Does not claim a government ID check or background check.
            </p>
          </div>

          <div className="rounded-md border border-border bg-card p-5 space-y-2.5">
            <div className="flex items-center justify-between">
              <Badge variant="sand">Peer Endorsed</Badge>
              <Users className="h-4 w-4 text-brand-ink" aria-hidden="true" />
            </div>
            <h3 className="font-bold text-brand-ink text-sm">Site &amp; Guild References</h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Endorsements recorded by site supervisors, contractors, or customers after completed work engagements.
            </p>
          </div>

          <div className="rounded-md border border-border bg-card p-5 space-y-2.5">
            <div className="flex items-center justify-between">
              <Badge variant="info">Institution Verified</Badge>
              <Building2 className="h-4 w-4 text-brand-ink" aria-hidden="true" />
            </div>
            <h3 className="font-bold text-brand-ink text-sm">Training Institute Records</h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Certificates issued by authorized vocational training centers or linked trade bodies when verified on the platform.
            </p>
          </div>
        </div>
      </section>

      {/* 8. CONTROLLED ROLLOUT AVAILABILITY */}
      <section aria-labelledby="home-rollout-heading" className="container mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <h2 id="home-rollout-heading" className="text-2xl sm:text-3xl font-bold tracking-tight text-brand-ink">
              Where KAAMSETU is active today
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              We publish our exact operating scope transparently. Direct booking dispatch runs in our authorized Class B pilot cities while digital skill profiles stay open across India.
            </p>
          </div>
          <Button variant="outline" asChild className="shrink-0 min-h-[44px]">
            <Link href="/about">
              Read Mission &amp; Governance
              <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
            </Link>
          </Button>
        </div>

        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Region</TableHead>
              <TableHead>PIN Coverage</TableHead>
              <TableHead>Digital Profiles</TableHead>
              <TableHead>Service Scope</TableHead>
              <TableHead className="text-right">Worker Commission</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {ROLLOUT_ZONES.map((row) => (
              <TableRow key={row.region}>
                <TableCell className="font-semibold text-brand-ink">
                  <span className="inline-flex items-center gap-2">
                    <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{row.region}</span>
                  </span>
                </TableCell>
                <TableCell className="font-mono text-xs tabular-nums text-muted-foreground">
                  {row.pinRange}
                </TableCell>
                <TableCell>{row.profiles}</TableCell>
                <TableCell>
                  <Badge variant={row.badge}>{row.dispatch}</Badge>
                </TableCell>
                <TableCell className="text-right font-mono font-bold text-brand-ink tabular-nums">
                  {row.commission}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>

      {/* 9. FREQUENTLY ASKED QUESTIONS */}
      <section aria-labelledby="home-faq-heading" className="container mx-auto px-4 sm:px-6 lg:px-8">
        <div className="max-w-3xl mx-auto space-y-6">
          <div className="space-y-1.5">
            <h2 id="home-faq-heading" className="text-2xl sm:text-3xl font-bold tracking-tight text-brand-ink">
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

            <details className="group p-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm sm:text-base font-semibold text-brand-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xs">
                <span>How can a customer or contractor verify a skill card?</span>
                <ChevronDown className="h-4 w-4 text-brand-ink shrink-0 transition-transform duration-200 group-open:rotate-180" aria-hidden="true" />
              </summary>
              <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
                Scan the QR code printed on the worker&apos;s skill card or enter their Registry ID on the public{" "}
                <Link href="/verify" className="text-brand-ink underline font-semibold">
                  credential verification page
                </Link>
                . You will immediately see whether the card is active, sandbox-issued, expired, suspended, or revoked.
              </p>
            </details>
          </div>
        </div>
      </section>

      {/* 10. CLEAR CONVERSION ACTIONS */}
      <section aria-labelledby="home-cta-heading" className="border-t border-b border-border bg-forest dark:bg-forest-900 text-ivory py-14 sm:py-16">
        <div className="container mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 space-y-3">
            <h2 id="home-cta-heading" className="text-2xl sm:text-4xl font-bold tracking-tight text-ivory leading-tight">
              Your wages stay yours. Your records stay yours.
            </h2>
            <p className="text-sm sm:text-base text-ivory/85 leading-relaxed max-w-2xl">
              Start a worker profile in your own language, hire a skilled local professional directly, or check an existing skill card right now.
            </p>
          </div>

          <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Button variant="sand" asChild className="min-h-[48px] font-bold">
              <Link href="/onboarding">Create Skill Profile</Link>
            </Button>
            <Button
              variant="outline"
              asChild
              className="min-h-[48px] border-ivory/35 text-ivory hover:bg-ivory/10 hover:text-ivory bg-transparent"
            >
              <Link href="/find-professionals">Find Professionals</Link>
            </Button>
            <Button
              variant="outline"
              asChild
              className="min-h-[44px] border-ivory/30 text-ivory/90 hover:bg-ivory/10 hover:text-ivory bg-transparent text-xs"
            >
              <Link href="/verify">
                <QrCode className="mr-1.5 h-4 w-4 text-sand" aria-hidden="true" />
                Verify Skill Card
              </Link>
            </Button>
            <Button
              variant="outline"
              asChild
              className="min-h-[44px] border-ivory/30 text-ivory/90 hover:bg-ivory/10 hover:text-ivory bg-transparent text-xs"
            >
              <Link href="/translate">
                <Languages className="mr-1.5 h-4 w-4 text-sand" aria-hidden="true" />
                Open 39-Language Translator
              </Link>
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
