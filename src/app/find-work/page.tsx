"use client";

import * as React from "react";
import Link from "next/link";
import {
  Search,
  MapPin,
  Briefcase,
  Calendar,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Flag,
  X,
  ArrowRight,
  Loader2,
  FlaskConical,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { MARKETPLACE_CATEGORIES } from "@/lib/constants/marketplace-categories";
import { useAuth } from "@/lib/auth/use-auth";
import { formatINR } from "@/lib/utils";
import type { WorkOpportunityListing } from "@/lib/data/demo-opportunities";

interface OpportunityWithStatus extends WorkOpportunityListing {
  applicationStatus?: string | null;
}

const PILOT_CITIES = [
  { label: "All Pilot Zones", value: "all" },
  { label: "Guwahati", value: "Guwahati" },
  { label: "Dispur", value: "Dispur" },
  { label: "Shillong", value: "Shillong" },
];

const REPORT_REASONS = [
  "Unfair or misleading wage terms",
  "Suspected scam or advance-fee demand",
  "Unsafe working conditions",
  "Inaccurate location or job scope",
];

export default function FindWorkPage() {
  const { isAuthenticated, user } = useAuth();

  const [searchQuery, setSearchQuery] = React.useState("");
  const [selectedCategory, setSelectedCategory] = React.useState("all");
  const [selectedCity, setSelectedCity] = React.useState("all");
  const [opportunities, setOpportunities] = React.useState<OpportunityWithStatus[]>([]);
  const [isDemoDataset, setIsDemoDataset] = React.useState(false);
  const [isLoading, setIsLoading] = React.useState(true);
  const [fetchError, setFetchError] = React.useState<string | null>(null);

  // Selected opportunity for Apply modal
  const [activeOpp, setActiveOpp] = React.useState<OpportunityWithStatus | null>(null);
  const [applyNote, setApplyNote] = React.useState("");
  const [ageConfirmed, setAgeConfirmed] = React.useState(false);
  const [consentGiven, setConsentGiven] = React.useState(false);
  const [isApplying, setIsApplying] = React.useState(false);
  const [applyError, setApplyError] = React.useState<string | null>(null);
  const [applySuccess, setApplySuccess] = React.useState<string | null>(null);

  // Trust & Safety Report Modal
  const [reportOpp, setReportOpp] = React.useState<OpportunityWithStatus | null>(null);
  const [reportReason, setReportReason] = React.useState(REPORT_REASONS[0]);
  const [reportDetails, setReportDetails] = React.useState("");
  const [isReporting, setIsReporting] = React.useState(false);
  const [reportFeedback, setReportFeedback] = React.useState<string | null>(null);

  const requestSeqRef = React.useRef(0);

  // Hydrate initial filters from URL query params
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const q = params.get("search") || params.get("q");
    const cat = params.get("category");
    const city = params.get("city");
    if (q) setSearchQuery(q);
    if (cat) setSelectedCategory(cat);
    if (city) setSelectedCity(city);
  }, []);

  const fetchOpportunities = React.useCallback(
    async (signal?: AbortSignal) => {
      const seq = ++requestSeqRef.current;
      setIsLoading(true);
      setFetchError(null);
      try {
        const params = new URLSearchParams();
        if (searchQuery.trim()) params.set("search", searchQuery.trim());
        if (selectedCategory !== "all") params.set("category", selectedCategory);
        if (selectedCity !== "all") params.set("city", selectedCity);

        const res = await fetch(`/api/opportunities?${params.toString()}`, { signal });
        if (seq !== requestSeqRef.current) return;

        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json.message || `Could not load opportunities (HTTP ${res.status}).`);
        }

        setOpportunities(Array.isArray(json.data) ? json.data : []);
        setIsDemoDataset(Boolean(json.meta?.isDemoDataset));
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (seq !== requestSeqRef.current) return;
        setOpportunities([]);
        setFetchError(
          err instanceof Error
            ? err.message
            : "Unable to load work opportunities right now. Please try again."
        );
      } finally {
        if (seq === requestSeqRef.current) {
          setIsLoading(false);
        }
      }
    },
    [searchQuery, selectedCategory, selectedCity]
  );

  React.useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetchOpportunities(controller.signal);
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [fetchOpportunities]);

  const handleOpenApply = (opp: OpportunityWithStatus) => {
    setActiveOpp(opp);
    setApplyNote("");
    setAgeConfirmed(false);
    setConsentGiven(false);
    setApplyError(null);
    setApplySuccess(null);
  };

  const handleSubmitApplication = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOpp) return;
    setApplyError(null);

    if (!ageConfirmed) {
      setApplyError("Please confirm that you are 18 years or older to apply for work.");
      return;
    }
    if (!consentGiven) {
      setApplyError("Please confirm consent to share your skill profile with the requester.");
      return;
    }

    setIsApplying(true);
    try {
      const res = await fetch("/api/opportunities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          opportunityId: activeOpp.id,
          note: applyNote.trim() || undefined,
          ageEligibleConfirmed: true,
          consentGiven: true,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || "Could not submit your application.");
      }

      setApplySuccess(json.message || "Application submitted.");
      setOpportunities((prev) =>
        prev.map((o) =>
          o.id === activeOpp.id ? { ...o, applicationStatus: "applied" } : o
        )
      );
      setActiveOpp((prev) => (prev ? { ...prev, applicationStatus: "applied" } : null));
    } catch (err: unknown) {
      setApplyError(err instanceof Error ? err.message : "Failed to submit application.");
    } finally {
      setIsApplying(false);
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportOpp) return;
    setIsReporting(true);
    setReportFeedback(null);
    try {
      const res = await fetch("/api/reports/abuse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetType: "opportunity",
          targetId: reportOpp.id,
          reason: reportReason,
          details: reportDetails.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || "Sign in to submit a safety report.");
      }
      setReportFeedback(json.message || "Report submitted for safety review.");
    } catch (err: unknown) {
      setReportFeedback(err instanceof Error ? err.message : "Unable to submit report.");
    } finally {
      setIsReporting(false);
    }
  };

  const clearFilters = () => {
    setSearchQuery("");
    setSelectedCategory("all");
    setSelectedCity("all");
  };

  const featuredCategories = MARKETPLACE_CATEGORIES.slice(0, 8);

  return (
    <div className="min-h-screen bg-background pb-16">
      {/* Header Band */}
      <section className="bg-forest text-ivory border-b border-forest-700 py-10 sm:py-14">
        <div className="container mx-auto px-4 sm:px-6 lg:px-8 max-w-6xl space-y-6">
          <div className="max-w-2xl space-y-2.5">
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-ivory">
              Find direct trade work near you
            </h1>
            <p className="text-sm sm:text-base text-ivory/85 leading-relaxed">
              Browse open craft and repair projects in Guwahati and Shillong. Apply directly with your KAAMSETU skill profile and keep 100% of your wages.
            </p>
          </div>

          {/* Search & Location Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              fetchOpportunities();
            }}
            className="bg-card p-2.5 rounded-md border border-forest/20 grid grid-cols-1 md:grid-cols-[1fr_200px_auto] gap-2.5"
          >
            <div className="relative flex items-center">
              <Search className="w-4 h-4 text-charcoal-muted absolute left-3 pointer-events-none" aria-hidden="true" />
              <input
                type="search"
                aria-label="Search work opportunities by trade or skill"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by trade, skill, or area (e.g. electrician, plumbing, Beltola)"
                className="w-full h-11 pl-9 pr-3 text-sm bg-surface border border-forest/15 rounded-sm text-charcoal placeholder:text-charcoal-muted focus:outline-none focus:ring-2 focus:ring-forest"
              />
            </div>

            <div className="relative flex items-center">
              <MapPin className="w-4 h-4 text-charcoal-muted absolute left-3 pointer-events-none" aria-hidden="true" />
              <select
                aria-label="Filter by pilot city"
                value={selectedCity}
                onChange={(e) => setSelectedCity(e.target.value)}
                className="w-full h-11 pl-9 pr-3 text-sm bg-surface border border-forest/15 rounded-sm text-charcoal focus:outline-none focus:ring-2 focus:ring-forest"
              >
                {PILOT_CITIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <Button
              type="submit"
              className="h-11 px-6 bg-forest hover:bg-forest-600 text-ivory font-semibold text-sm rounded-sm"
            >
              Search Work
            </Button>
          </form>

          {/* Category Filter Chips */}
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by trade category">
            <button
              type="button"
              onClick={() => setSelectedCategory("all")}
              className={`min-h-[38px] px-3 py-1.5 rounded-sm text-xs font-semibold border transition-colors ${
                selectedCategory === "all"
                  ? "bg-sand text-forest border-sand"
                  : "bg-forest-700/60 text-ivory border-ivory/20 hover:bg-forest-600"
              }`}
            >
              All Trades
            </button>
            {featuredCategories.map((cat) => (
              <button
                key={cat.slug}
                type="button"
                onClick={() => setSelectedCategory(cat.slug)}
                className={`min-h-[38px] px-3 py-1.5 rounded-sm text-xs font-semibold border transition-colors ${
                  selectedCategory === cat.slug
                    ? "bg-sand text-forest border-sand"
                    : "bg-forest-700/60 text-ivory border-ivory/20 hover:bg-forest-600"
                }`}
              >
                {cat.title}
              </button>
            ))}
          </div>
        </div>
      </section>

      <div className="container mx-auto px-4 sm:px-6 lg:px-8 max-w-6xl pt-8 space-y-6">
        {/* Honest Demo Dataset Notice */}
        {isDemoDataset && (
          <div className="p-3.5 rounded-md bg-amber-50 border border-amber-300 text-xs text-amber-950 flex items-start gap-2.5">
            <FlaskConical className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-0.5">
              <p className="font-semibold">Demonstration Work Listings (Sandbox Mode)</p>
              <p className="text-amber-900 leading-relaxed">
                These sample opportunities in Guwahati and Shillong let you test searching and applying in demo mode. Live production listings come directly from verified contractors and homeowners.
              </p>
            </div>
          </div>
        )}

        {/* Toolbar & Count */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-forest/10 pb-3">
          <p className="text-sm font-semibold text-forest" aria-live="polite">
            {isLoading
              ? "Loading open opportunities..."
              : `${opportunities.length} open ${opportunities.length === 1 ? "opportunity" : "opportunities"}`}
          </p>
          <div className="flex items-center gap-3 text-xs text-charcoal-muted">
            <span className="inline-flex items-center gap-1.5 font-medium text-forest">
              <ShieldCheck className="w-4 h-4 text-emerald-700" aria-hidden="true" />
              0% platform commission on wages
            </span>
            {(searchQuery || selectedCategory !== "all" || selectedCity !== "all") && (
              <button
                type="button"
                onClick={clearFilters}
                className="text-forest font-semibold underline hover:opacity-80"
              >
                Clear filters
              </button>
            )}
          </div>
        </div>

        {/* Error State */}
        {fetchError && (
          <div role="alert" className="p-5 rounded-md bg-red-50 border border-red-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-2.5 text-sm text-red-900">
              <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Could not load work opportunities</p>
                <p className="text-xs text-red-800 mt-0.5">{fetchError}</p>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={() => fetchOpportunities()}
              className="min-h-[44px] border-red-300 text-red-900 hover:bg-red-100 shrink-0"
            >
              Try Again
            </Button>
          </div>
        )}

        {/* Loading Skeleton */}
        {isLoading && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5" aria-busy="true">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="p-6 rounded-md bg-card border border-forest/10 space-y-3 animate-pulse"
              >
                <div className="h-4 w-28 bg-forest/10 rounded-xs" />
                <div className="h-6 w-3/4 bg-forest/15 rounded-xs" />
                <div className="h-12 w-full bg-forest/5 rounded-xs" />
                <div className="h-10 w-40 bg-forest/10 rounded-sm" />
              </div>
            ))}
          </div>
        )}

        {/* Empty State */}
        {!isLoading && !fetchError && opportunities.length === 0 && (
          <div className="p-10 rounded-md bg-card border border-forest/15 text-center space-y-4">
            <div className="w-12 h-12 rounded-sm bg-forest/10 text-forest flex items-center justify-center mx-auto">
              <Briefcase className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h2 className="text-lg font-bold text-forest">No matching opportunities found</h2>
              <p className="text-sm text-charcoal-muted max-w-md mx-auto">
                Try clearing your filters or create your skill profile so local contractors and homeowners can invite you directly.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <Button type="button" variant="outline" onClick={clearFilters} className="min-h-[44px]">
                Show All Opportunities
              </Button>
              <Button asChild className="min-h-[44px] bg-forest text-ivory hover:bg-forest-600">
                <Link href="/onboarding">Create My Skill Profile</Link>
              </Button>
            </div>
          </div>
        )}

        {/* Opportunities List */}
        {!isLoading && !fetchError && opportunities.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {opportunities.map((opp) => {
              const hasApplied = Boolean(opp.applicationStatus);
              return (
                <article
                  key={opp.id}
                  className="bg-card rounded-md border border-forest/15 p-5 sm:p-6 flex flex-col justify-between gap-4 shadow-sovereign-sm"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline" className="text-xs border-forest/20 text-forest bg-forest/5">
                          {opp.tradeCategory}
                        </Badge>
                        {opp.isDemoRecord && (
                          <Badge variant="outline" className="text-[11px] border-amber-300 bg-amber-50 text-amber-900">
                            Demo Listing
                          </Badge>
                        )}
                        {hasApplied && (
                          <Badge className="text-[11px] bg-emerald-100 text-emerald-900 border border-emerald-300 hover:bg-emerald-100">
                            <CheckCircle2 className="w-3 h-3 mr-1" />
                            Applied
                          </Badge>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setReportOpp(opp);
                          setReportDetails("");
                          setReportFeedback(null);
                        }}
                        aria-label={`Report listing ${opp.title}`}
                        className="p-2 text-charcoal-muted hover:text-red-700 rounded-xs transition-colors"
                        title="Report unsafe or misleading listing"
                      >
                        <Flag className="w-4 h-4" />
                      </button>
                    </div>

                    <div>
                      <h2 className="text-lg font-bold text-forest leading-snug">{opp.title}</h2>
                      <p className="text-xs text-charcoal-muted mt-1 font-medium">
                        {opp.organizationName}
                      </p>
                    </div>

                    <p className="text-sm text-charcoal leading-relaxed">{opp.description}</p>

                    <div className="grid grid-cols-2 gap-2.5 text-xs bg-surface p-3 rounded-sm border border-forest/10">
                      <div>
                        <span className="text-charcoal-muted block">Daily Wage Range</span>
                        <span className="font-mono font-bold text-forest text-sm">
                          {formatINR(opp.dailyWageMin)} – {formatINR(opp.dailyWageMax)}/day
                        </span>
                      </div>
                      <div>
                        <span className="text-charcoal-muted block">Location &amp; Duration</span>
                        <span className="font-semibold text-charcoal flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-forest shrink-0" />
                          {opp.locationCity} ({opp.expectedDurationDays}d)
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {opp.requiredSkills.map((skill) => (
                        <span
                          key={skill}
                          className="text-xs px-2 py-0.5 rounded-xs bg-forest/5 text-forest border border-forest/10 font-medium"
                        >
                          {skill}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-forest/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <span className="text-xs text-charcoal-muted flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-forest" />
                      <span>18+ eligible workers · 0% fee</span>
                    </span>

                    <Button
                      type="button"
                      onClick={() => handleOpenApply(opp)}
                      disabled={hasApplied}
                      className="min-h-[44px] px-5 bg-forest hover:bg-forest-600 text-ivory text-xs font-semibold rounded-sm"
                    >
                      {hasApplied ? (
                        <>
                          <CheckCircle2 className="w-4 h-4 mr-1.5" />
                          Application Sent
                        </>
                      ) : (
                        <>
                          View &amp; Apply
                          <ArrowRight className="w-4 h-4 ml-1.5" />
                        </>
                      )}
                    </Button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Apply Opportunity Modal */}
      {activeOpp && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="apply-opp-title"
          className="fixed inset-0 z-50 bg-forest-950/70 flex items-center justify-center p-4 overflow-y-auto"
        >
          <div className="bg-card w-full max-w-lg rounded-md border border-forest/20 p-6 shadow-sovereign-lg space-y-4 relative my-auto">
            <button
              type="button"
              onClick={() => setActiveOpp(null)}
              aria-label="Close application dialog"
              className="absolute right-4 top-4 p-2 text-charcoal-muted hover:text-forest"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="space-y-1 pr-8">
              <span className="text-xs font-semibold text-forest">{activeOpp.tradeCategory}</span>
              <h2 id="apply-opp-title" className="text-xl font-bold text-forest">
                {activeOpp.title}
              </h2>
              <p className="text-xs text-charcoal-muted">
                {activeOpp.locationCity}, {activeOpp.locationState} ({activeOpp.locationPincode}) ·{" "}
                {formatINR(activeOpp.dailyWageMin)}–{formatINR(activeOpp.dailyWageMax)}/day
              </p>
            </div>

            <div className="p-3 rounded-sm bg-surface border border-forest/10 text-xs text-charcoal space-y-1">
              <p className="font-semibold text-forest">Payment &amp; Safety Terms</p>
              <p>{activeOpp.paymentTerms}</p>
              <p className="text-charcoal-muted">
                Your phone number stays protected until the requester shortlists you. Never pay registration or placement fees.
              </p>
            </div>

            {!isAuthenticated ? (
              <div className="p-4 rounded-sm bg-forest/5 border border-forest/15 space-y-3 text-sm">
                <p className="font-semibold text-forest">Sign in to apply with your skill profile</p>
                <p className="text-xs text-charcoal-muted">
                  Create a free KAAMSETU worker account or sign in so the requester can verify your skills and contact you safely.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button asChild className="min-h-[44px] bg-forest text-ivory hover:bg-forest-600 text-xs">
                    <Link href="/signup">Create Account</Link>
                  </Button>
                  <Button asChild variant="outline" className="min-h-[44px] text-xs">
                    <Link href={`/login?redirect=${encodeURIComponent("/find-work")}`}>Sign In</Link>
                  </Button>
                </div>
              </div>
            ) : applySuccess ? (
              <div className="p-4 rounded-sm bg-emerald-50 border border-emerald-200 text-emerald-950 space-y-3">
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                  <div className="text-sm">
                    <p className="font-bold">Application Recorded</p>
                    <p className="text-xs mt-0.5">{applySuccess}</p>
                  </div>
                </div>
                <Button type="button" onClick={() => setActiveOpp(null)} className="w-full min-h-[44px] bg-forest text-ivory">
                  Done
                </Button>
              </div>
            ) : (
              <form onSubmit={handleSubmitApplication} className="space-y-4">
                {applyError && (
                  <div role="alert" className="p-3 rounded-sm bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <span>{applyError}</span>
                  </div>
                )}

                <div className="space-y-1">
                  <label htmlFor="opp-note" className="text-xs font-semibold text-charcoal block">
                    Short note about your availability &amp; tools (optional)
                  </label>
                  <textarea
                    id="opp-note"
                    rows={3}
                    maxLength={500}
                    value={applyNote}
                    onChange={(e) => setApplyNote(e.target.value)}
                    placeholder={`Hi, I am ${user?.fullName || "available"} with my own tools and can start this week.`}
                    className="w-full p-3 text-sm bg-surface border border-forest/20 rounded-sm text-charcoal focus:outline-none focus:ring-2 focus:ring-forest"
                  />
                </div>

                <div className="space-y-2.5 text-xs text-charcoal">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ageConfirmed}
                      onChange={(e) => setAgeConfirmed(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded-xs border-forest/30 text-forest"
                    />
                    <span>I confirm I am 18 years or older and legally eligible to perform this trade work.</span>
                  </label>
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={consentGiven}
                      onChange={(e) => setConsentGiven(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded-xs border-forest/30 text-forest"
                    />
                    <span>I consent to share my KAAMSETU skill profile with this requester for this job.</span>
                  </label>
                </div>

                <Button
                  type="submit"
                  disabled={isApplying}
                  className="w-full min-h-[44px] bg-forest hover:bg-forest-600 text-ivory font-semibold text-sm"
                >
                  {isApplying ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      Submitting Application...
                    </>
                  ) : (
                    "Submit Application"
                  )}
                </Button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Trust & Safety Report Modal */}
      {reportOpp && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="report-opp-title"
          className="fixed inset-0 z-50 bg-forest-950/70 flex items-center justify-center p-4"
        >
          <div className="bg-card w-full max-w-md rounded-md border border-forest/20 p-6 shadow-sovereign-lg space-y-4 relative">
            <button
              type="button"
              onClick={() => setReportOpp(null)}
              aria-label="Close report dialog"
              className="absolute right-4 top-4 p-2 text-charcoal-muted hover:text-forest"
            >
              <X className="w-5 h-5" />
            </button>
            <h2 id="report-opp-title" className="text-lg font-bold text-forest pr-6">
              Report Listing
            </h2>
            <p className="text-xs text-charcoal-muted">
              Help keep KAAMSETU safe. Report misleading wages, advance-fee scams, or unsafe listings.
            </p>
            {reportFeedback ? (
              <div className="p-3.5 rounded-sm bg-forest/5 border border-forest/15 text-xs text-forest space-y-3">
                <p>{reportFeedback}</p>
                <Button type="button" onClick={() => setReportOpp(null)} className="w-full min-h-[44px] bg-forest text-ivory">
                  Close
                </Button>
              </div>
            ) : (
              <form onSubmit={handleSubmitReport} className="space-y-3">
                <div className="space-y-1">
                  <label htmlFor="report-reason" className="text-xs font-semibold text-charcoal block">
                    Reason
                  </label>
                  <select
                    id="report-reason"
                    value={reportReason}
                    onChange={(e) => setReportReason(e.target.value)}
                    className="w-full h-11 px-3 text-sm bg-surface border border-forest/20 rounded-sm text-charcoal"
                  >
                    {REPORT_REASONS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="report-details" className="text-xs font-semibold text-charcoal block">
                    Additional details (optional)
                  </label>
                  <textarea
                    id="report-details"
                    rows={3}
                    value={reportDetails}
                    onChange={(e) => setReportDetails(e.target.value)}
                    className="w-full p-2.5 text-sm bg-surface border border-forest/20 rounded-sm text-charcoal"
                    placeholder="Describe what happened..."
                  />
                </div>
                <Button
                  type="submit"
                  disabled={isReporting}
                  className="w-full min-h-[44px] bg-red-700 hover:bg-red-800 text-white text-sm font-semibold"
                >
                  {isReporting ? "Submitting..." : "Submit Safety Report"}
                </Button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
