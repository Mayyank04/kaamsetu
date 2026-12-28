"use client";

import * as React from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import {
  Search,
  ShieldCheck,
  RotateCcw,
  Briefcase,
  Layers,
  Store,
  Mic,
  Zap,
  Scissors,
  Hammer,
  Wrench,
  Utensils,
  Car,
  Sprout,
  BookOpen,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ProfessionalCard } from "@/components/identity/professional-card";
import { ExploreGridSkeleton } from "@/components/ui/domain-skeletons";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { PROFESSIONS_DATA } from "@/lib/data/professions";
import { GeographicAuthorizationService } from "@/lib/geo/geographic-authorization-service";
import { SUPPORTED_LOCALES_METADATA } from "@/lib/i18n/translations";
import { useTranslation } from "@/lib/i18n/i18n-context";
import { resolveHonestTrustTier } from "@/lib/worker/trust-tier";
import type { ExtractedVoiceIntent } from "@/components/voice/intelligent-voice-assistant";
import type { MarketplaceSortOption } from "@/schemas/marketplace.schema";

const IntelligentVoiceAssistant = dynamic(
  () =>
    import("@/components/voice/intelligent-voice-assistant").then(
      (mod) => mod.IntelligentVoiceAssistant
    ),
  { ssr: false }
);

const EXPLORE_PAGE_SIZE = 12;

export default function ExplorePage() {
  const { t } = useTranslation();
  const [urlHydrated, setUrlHydrated] = React.useState(false);
  const [isVoiceOpen, setIsVoiceOpen] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [selectedProfileType, setSelectedProfileType] = React.useState<
    "all" | "service_professional" | "goods_vendor"
  >("all");
  const [selectedCategory, setSelectedCategory] = React.useState("all");
  const [selectedState, setSelectedState] = React.useState("all");
  const [selectedDistrict, setSelectedDistrict] = React.useState("all");
  const [selectedLocation, setSelectedLocation] = React.useState("all");
  const [selectedExperience, setSelectedExperience] = React.useState("all");
  const [selectedAvailability, setSelectedAvailability] = React.useState("all");
  const [selectedPincode, setSelectedPincode] = React.useState("");
  const [selectedLanguage, setSelectedLanguage] = React.useState("all");
  const [sortBy, setSortBy] =
    React.useState<MarketplaceSortOption>("recommended");
  const [recentSearches, setRecentSearches] = React.useState<string[]>([]);

  const [professionals, setProfessionals] = React.useState<any[]>([]);
  const [totalCount, setTotalCount] = React.useState(0);
  const [hasMore, setHasMore] = React.useState(false);
  const [nextCursor, setNextCursor] = React.useState<string | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [isLoadingMore, setIsLoadingMore] = React.useState(false);
  const [fetchError, setFetchError] = React.useState<string | null>(null);

  React.useEffect(() => {
    try {
      const saved = localStorage.getItem("kaamsetu_recent_searches");
      if (saved) setRecentSearches(JSON.parse(saved));
    } catch {}
    if (typeof window !== "undefined") {
      const urlParams = new URLSearchParams(window.location.search);
      const q = urlParams.get("search") || urlParams.get("q");
      const cat = urlParams.get("category");
      const city = urlParams.get("city");
      const state = urlParams.get("state");
      const pin = urlParams.get("pincode");
      const lang = urlParams.get("language");
      const sort = urlParams.get("sort");
      if (q) setSearchQuery(q);
      if (cat) setSelectedCategory(cat);
      if (city) setSelectedLocation(city);
      if (state) setSelectedState(state);
      if (pin) setSelectedPincode(pin);
      if (lang) setSelectedLanguage(lang);
      if (
        sort === "recommended" ||
        sort === "score" ||
        sort === "experience" ||
        sort === "rate_asc" ||
        sort === "rate_desc" ||
        sort === "availability"
      ) {
        setSortBy(sort);
      }
    }
    setUrlHydrated(true);
  }, []);

  // Sync filters back to URL query parameters
  React.useEffect(() => {
    if (!urlHydrated || typeof window === "undefined") return;
    const params = new URLSearchParams();
    if (searchQuery.trim()) params.set("search", searchQuery.trim());
    if (selectedProfileType !== "all") params.set("profileType", selectedProfileType);
    if (selectedCategory !== "all") params.set("category", selectedCategory);
    if (selectedState !== "all") params.set("state", selectedState);
    if (selectedDistrict !== "all") params.set("district", selectedDistrict);
    if (selectedLocation !== "all") params.set("city", selectedLocation);
    if (selectedPincode.trim()) params.set("pincode", selectedPincode.trim());
    if (selectedLanguage !== "all") params.set("language", selectedLanguage);
    if (selectedExperience !== "all") params.set("minExp", selectedExperience);
    if (selectedAvailability !== "all") params.set("availability", selectedAvailability);
    if (sortBy !== "recommended") params.set("sort", sortBy);

    const qs = params.toString();
    const target = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    if (`${window.location.pathname}${window.location.search}` !== target) {
      window.history.replaceState(null, "", target);
    }
  }, [
    urlHydrated,
    searchQuery,
    selectedProfileType,
    selectedCategory,
    selectedState,
    selectedDistrict,
    selectedLocation,
    selectedPincode,
    selectedLanguage,
    selectedExperience,
    selectedAvailability,
    sortBy,
  ]);

  const addRecentSearch = (term: string) => {
    if (!term.trim()) return;
    setRecentSearches((prev) => {
      const updated = [
        term.trim(),
        ...prev.filter((tItem) => tItem.toLowerCase() !== term.trim().toLowerCase()),
      ].slice(0, 5);
      try {
        localStorage.setItem("kaamsetu_recent_searches", JSON.stringify(updated));
      } catch {}
      return updated;
    });
  };

  const clearRecentSearches = () => {
    setRecentSearches([]);
    try {
      localStorage.removeItem("kaamsetu_recent_searches");
    } catch {}
  };

  const allStates = React.useMemo(
    () => GeographicAuthorizationService.getAllStates(),
    []
  );
  const availableDistricts = React.useMemo(() => {
    return selectedState !== "all"
      ? GeographicAuthorizationService.getDistrictsForState(selectedState)
      : [];
  }, [selectedState]);

  const mapExploreWorker = (w: any) => {
    const score = typeof w.kaamscore === "number" ? w.kaamscore : 300;
    const aadhaarVerified = Boolean(w.aadhaar_verified);
    const digiLockerLinked = Boolean(w.digilocker_linked);
    const phoneStatus = w.phone_verification_status || "not_verified";
    const honestTier =
      w.honestTier ||
      resolveHonestTrustTier({
        totalScore: score,
        aadhaarVerified,
        digiLockerLinked,
        phoneVerificationStatus: phoneStatus,
        peerConfirmedSkillsCount: Number(w.peerVerifiedCount || 0),
      }).tier;

    return {
      id: w.id,
      slug: w.slug,
      isDemoRecord: Boolean(w.isDemoRecord),
      registryId: w.registry_id || "IN-KS",
      fullName: w.fullName || w.headline || "Skilled Professional",
      photoUrl: w.photoUrl || "",
      primaryTrade: w.headline || "Trade Specialist",
      subTrades: Array.isArray(w.subTrades) ? w.subTrades : [],
      yearsExperience: w.years_experience ?? 0,
      location: {
        city: w.city || "",
        state: w.state || "",
        pincode: w.pincode || "",
      },
      languages: Array.isArray(w.languages) ? w.languages : [],
      aadhaarVerified,
      digiLockerLinked,
      phoneVerificationStatus: phoneStatus,
      peerVerifiedCount: Number(w.peerVerifiedCount || 0),
      isDispatchEligible: Boolean(w.isDispatchEligible),
      rolloutZone: w.rolloutZone ?? null,
      bio: w.bio || "",
      kaamScore: {
        totalScore: score,
        tier: honestTier as any,
        level: w.kaamscore_level || 1,
        percentileRank: 0,
        trajectory: "stable" as const,
        lastVerifiedDate: w.updated_at ? String(w.updated_at).split("T")[0] : "",
        breakdown: {
          spokenAudioProof: 0,
          domainAIExtraction: 0,
          peerEndorsements: 0,
          completedJobs: 0,
          sovereignDigiLocker: 0,
        },
      },
      badges: [],
      experience: [],
      endorsements: [],
      qrVerificationUrl: `/verify/${w.registry_id}`,
      dailyRateEstimate: {
        min: w.daily_rate_min || 0,
        max: w.daily_rate_max || 0,
      },
      profileType: w.profile_type || "service_professional",
      businessName: w.business_name || undefined,
      vendorType: w.vendor_type || undefined,
      stallType: w.stall_type || undefined,
      operatingHours: w.operating_hours || undefined,
      productCatalog: w.product_catalog || [],
      deliveryAvailable: Boolean(w.delivery_available),
      contactPreference: w.contact_preference || "phone",
      availabilityStatus: (w.availability_status as any) || "available",
      createdAt: w.created_at || new Date().toISOString(),
      updatedAt: w.updated_at || new Date().toISOString(),
    };
  };

  const fetchWorkers = React.useCallback(
    async (mode: "replace" | "append" = "replace") => {
      const isAppend = mode === "append" && Boolean(nextCursor);
      if (isAppend) setIsLoadingMore(true);
      else setIsLoading(true);
      setFetchError(null);

      try {
        const params = new URLSearchParams();
        if (searchQuery.trim()) params.set("search", searchQuery.trim());
        if (selectedProfileType !== "all")
          params.set("profileType", selectedProfileType);
        if (selectedCategory !== "all") params.set("category", selectedCategory);
        if (selectedState !== "all") params.set("state", selectedState);
        if (selectedDistrict !== "all") params.set("district", selectedDistrict);
        if (selectedLocation !== "all") params.set("city", selectedLocation);
        if (selectedAvailability !== "all")
          params.set("availability", selectedAvailability);
        if (selectedPincode.trim()) params.set("pincode", selectedPincode.trim());
        if (selectedLanguage !== "all") params.set("language", selectedLanguage);
        if (selectedExperience !== "all") {
          const exp = parseInt(selectedExperience, 10);
          if (!Number.isNaN(exp)) params.set("minExp", String(exp));
        }
        params.set("sort", sortBy);
        params.set("limit", String(EXPLORE_PAGE_SIZE));
        if (isAppend && nextCursor) params.set("cursor", nextCursor);

        const res = await fetch(`/api/workers?${params.toString()}`);
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(
            json?.error?.message ||
              json?.message ||
              `Directory search returned HTTP ${res.status}.`
          );
        }

        if (!Array.isArray(json.data)) {
          throw new Error("Directory returned an unexpected response.");
        }

        const mapped = json.data.map(mapExploreWorker);
        const pag = json.meta?.pagination;
        setTotalCount(pag?.totalCount ?? mapped.length);
        setHasMore(Boolean(pag?.hasMore));
        setNextCursor(pag?.nextCursor ?? null);

        setProfessionals((prev) => {
          if (!isAppend) return mapped;
          const seen = new Set(prev.map((p) => p.id));
          return [...prev, ...mapped.filter((p: any) => !seen.has(p.id))];
        });
      } catch (err: unknown) {
        if (!isAppend) setProfessionals([]);
        setFetchError(
          err instanceof Error
            ? err.message
            : "Could not load directory listings right now."
        );
      } finally {
        setIsLoading(false);
        setIsLoadingMore(false);
      }
    },
    [
      searchQuery,
      selectedProfileType,
      selectedCategory,
      selectedState,
      selectedDistrict,
      selectedLocation,
      selectedAvailability,
      selectedPincode,
      selectedLanguage,
      selectedExperience,
      sortBy,
      nextCursor,
    ]
  );

  React.useEffect(() => {
    if (!urlHydrated) return;
    const timer = setTimeout(() => {
      fetchWorkers("replace");
    }, 180);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    urlHydrated,
    searchQuery,
    selectedProfileType,
    selectedCategory,
    selectedState,
    selectedDistrict,
    selectedLocation,
    selectedExperience,
    selectedAvailability,
    selectedPincode,
    selectedLanguage,
    sortBy,
  ]);

  const handleResetFilters = () => {
    setSearchQuery("");
    setSelectedProfileType("all");
    setSelectedCategory("all");
    setSelectedState("all");
    setSelectedDistrict("all");
    setSelectedLocation("all");
    setSelectedExperience("all");
    setSelectedAvailability("all");
    setSelectedPincode("");
    setSelectedLanguage("all");
    setSortBy("recommended");
  };

  const hasActiveFilters =
    searchQuery.trim() !== "" ||
    selectedProfileType !== "all" ||
    selectedCategory !== "all" ||
    selectedState !== "all" ||
    selectedDistrict !== "all" ||
    selectedLocation !== "all" ||
    selectedExperience !== "all" ||
    selectedAvailability !== "all" ||
    selectedPincode.trim() !== "" ||
    selectedLanguage !== "all" ||
    sortBy !== "recommended";

  return (
    <div className="space-y-12 pb-24">
      {/* 1. Header Banner */}
      <section className="border-b border-border bg-card pt-12 pb-14">
        <div className="container mx-auto px-4 sm:px-6 lg:px-8 max-w-4xl text-center space-y-4">
          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-brand-ink leading-tight">
            {t.explore?.pageTitle || "Find Skilled Professionals Across Trades"}
          </h1>

          <p className="text-sm sm:text-base text-muted-foreground max-w-2xl mx-auto leading-relaxed">
            {t.explore?.pageSubtitle ||
              "Explore recognized craft and repair trades with documented work experience, spoken languages, and truthful verification labels."}
          </p>

          <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
            <Button asChild variant="default" size="sm" className="min-h-[44px] text-xs px-4">
              <Link href="/find-professionals">
                <Search className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                Open Guided Marketplace
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm" className="min-h-[44px] text-xs px-4">
              <Link href="/customer/bookings" prefetch={false}>
                <Briefcase className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                View My Bookings
              </Link>
            </Button>
          </div>
        </div>
      </section>

      {/* 2. Search & Filters Bar */}
      <section className="container mx-auto px-4 sm:px-6 lg:px-8 max-w-6xl">
        <div className="rounded-md border border-border bg-card p-4 sm:p-6 shadow-sovereign-sm space-y-5">
          {/* Profile Type Navigation */}
          <div className="flex flex-wrap items-center gap-2 border-b border-divider pb-4">
            <button
              type="button"
              onClick={() => setSelectedProfileType("all")}
              className={`min-h-[44px] px-3.5 py-2 rounded-xs text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer ${
                selectedProfileType === "all"
                  ? "bg-primary text-primary-foreground shadow-xs font-bold"
                  : "bg-surface-subtle text-brand-ink hover:bg-surface-elevated border border-border"
              }`}
            >
              <Layers className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.explore?.allListings || "All Listings"}</span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedProfileType("service_professional")}
              className={`min-h-[44px] px-3.5 py-2 rounded-xs text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer ${
                selectedProfileType === "service_professional"
                  ? "bg-primary text-primary-foreground shadow-xs font-bold"
                  : "bg-surface-subtle text-brand-ink hover:bg-surface-elevated border border-border"
              }`}
            >
              <Briefcase className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.explore?.serviceProfessionals || "Service Professionals"}</span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedProfileType("goods_vendor")}
              className={`min-h-[44px] px-3.5 py-2 rounded-xs text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer ${
                selectedProfileType === "goods_vendor"
                  ? "bg-primary text-primary-foreground shadow-xs font-bold"
                  : "bg-surface-subtle text-brand-ink hover:bg-surface-elevated border border-border"
              }`}
            >
              <Store className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.explore?.vendorsAndArtisans || "Local Vendors & Goods"}</span>
            </button>
          </div>

          {/* 1-Click Category Shortcuts */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1 text-xs">
            <span className="text-xs font-semibold text-muted-foreground shrink-0 mr-1">
              Trades:
            </span>
            {[
              { label: "All", value: "all", icon: Layers },
              { label: "Electrical", value: "electrical", icon: Zap },
              { label: "Tailoring", value: "tailoring-fashion", icon: Scissors },
              { label: "Carpentry", value: "carpentry-furniture", icon: Hammer },
              { label: "Plumbing", value: "plumbing", icon: Wrench },
              { label: "Automotive", value: "automotive", icon: Car },
              { label: "Cleaning", value: "cleaning-housekeeping", icon: Utensils },
              { label: "Home Repair", value: "home-repair-maintenance", icon: Sprout },
              { label: "Other Skilled", value: "other-skilled-services", icon: BookOpen },
            ].map((cat) => {
              const Icon = cat.icon;
              return (
                <button
                  key={cat.value}
                  type="button"
                  onClick={() => {
                    setSelectedCategory(cat.value);
                    if (cat.value === "all") setSearchQuery("");
                  }}
                  className={`min-h-[40px] px-3 py-1.5 rounded-sm text-xs whitespace-nowrap border transition-colors inline-flex items-center gap-1.5 ${
                    selectedCategory === cat.value
                      ? "bg-primary text-primary-foreground border-primary font-bold"
                      : "bg-surface-elevated text-foreground border-border hover:border-border-strong"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{cat.label}</span>
                </button>
              );
            })}
          </div>

          {/* Main Search Input & Voice Trigger */}
          <div className="space-y-2">
            <div className="relative flex items-center">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" aria-hidden="true" />
              <input
                type="text"
                placeholder={
                  t.explore?.searchPlaceholder ||
                  "Search by trade, craft, skill, locality, or name..."
                }
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && searchQuery.trim()) {
                    addRecentSearch(searchQuery.trim());
                  }
                }}
                className="w-full min-h-[48px] pl-12 pr-28 rounded-sm border border-border-strong bg-background text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />
              <button
                type="button"
                onClick={() => setIsVoiceOpen((prev) => !prev)}
                className={`absolute right-2 top-1/2 -translate-y-1/2 px-3 py-2 min-h-[36px] rounded-xs text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                  isVoiceOpen
                    ? "bg-primary text-primary-foreground"
                    : "bg-surface-subtle text-brand-ink border border-border hover:bg-surface-elevated"
                }`}
                aria-label="Voice Search"
              >
                <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Voice</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-brand-ink">Try searching:</span>
                {["Electrician", "Plumber", "Carpenter", "Mechanic", "Tailor"].map(
                  (eg) => (
                    <button
                      key={eg}
                      type="button"
                      onClick={() => {
                        setSearchQuery(eg);
                        addRecentSearch(eg);
                      }}
                      className="underline text-brand-ink hover:opacity-80"
                    >
                      {eg}
                    </button>
                  )
                )}
              </div>

              {recentSearches.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <span>Recent:</span>
                  {recentSearches.map((rec) => (
                    <button
                      key={rec}
                      type="button"
                      onClick={() => setSearchQuery(rec)}
                      className="px-2 py-0.5 rounded-xs bg-surface-subtle border border-border text-brand-ink"
                    >
                      {rec}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={clearRecentSearches}
                    className="text-destructive hover:underline text-[11px]"
                  >
                    Clear
                  </button>
                </div>
              )}
            </div>

            {isVoiceOpen && (
              <div className="p-1">
                <IntelligentVoiceAssistant
                  targetMode="search"
                  onIntentConfirmed={(intent: ExtractedVoiceIntent) => {
                    if (intent.primaryTrade) {
                      setSearchQuery(intent.primaryTrade);
                      addRecentSearch(intent.primaryTrade);
                    }
                    if (intent.city && intent.city !== "Guwahati")
                      setSelectedLocation(intent.city);
                    if (intent.state && intent.state !== "Assam")
                      setSelectedState(intent.state);
                    setIsVoiceOpen(false);
                  }}
                />
              </div>
            )}
          </div>

          {/* Secondary Filter Dropdowns */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1 items-end">
            <div className="min-w-0">
              <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block mb-1 truncate">
                Trade / Craft
              </label>
              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="w-full min-h-[44px] px-2.5 rounded-sm border border-border bg-card text-xs text-brand-ink font-semibold focus:outline-none focus:ring-2 focus:ring-ring"
              >
                <option value="all">All Professions</option>
                {PROFESSIONS_DATA.map((cat) => (
                  <option key={cat.slug} value={cat.slug}>
                    {cat.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="min-w-0">
              <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block mb-1 truncate">
                State / UT
              </label>
              <select
                value={selectedState}
                onChange={(e) => {
                  setSelectedState(e.target.value);
                  setSelectedDistrict("all");
                }}
                className="w-full min-h-[44px] px-2.5 rounded-sm border border-border bg-card text-xs text-brand-ink font-semibold focus:outline-none focus:ring-2 focus:ring-ring"
              >
                <option value="all">All States &amp; UTs</option>
                {allStates.map((st) => (
                  <option key={st.code} value={st.name}>
                    {st.name} {st.isUnionTerritory ? "(UT)" : ""}
                  </option>
                ))}
              </select>
            </div>

            <div className="min-w-0">
              <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block mb-1 truncate">
                District
              </label>
              <select
                value={selectedDistrict}
                onChange={(e) => setSelectedDistrict(e.target.value)}
                disabled={selectedState === "all" || availableDistricts.length === 0}
                className="w-full min-h-[44px] px-2.5 rounded-sm border border-border bg-card text-xs text-brand-ink font-semibold focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50"
              >
                <option value="all">
                  {selectedState === "all" ? "Select State First" : "All Districts"}
                </option>
                {availableDistricts.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            <div className="min-w-0">
              <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block mb-1 truncate">
                PIN Code
              </label>
              <input
                type="text"
                maxLength={6}
                value={selectedPincode}
                onChange={(e) => setSelectedPincode(e.target.value)}
                placeholder="e.g. 781001"
                className="w-full min-h-[44px] px-2.5 rounded-sm border border-border bg-card text-xs text-foreground font-mono focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>

            <div className="min-w-0">
              <label
                htmlFor="explore-language"
                className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block mb-1 truncate"
              >
                Language (39)
              </label>
              <select
                id="explore-language"
                value={selectedLanguage}
                onChange={(e) => setSelectedLanguage(e.target.value)}
                className="w-full min-h-[44px] px-2.5 rounded-sm border border-border bg-card text-xs text-brand-ink font-semibold focus:outline-none focus:ring-2 focus:ring-ring"
              >
                <option value="all">All 39 Languages</option>
                {SUPPORTED_LOCALES_METADATA.map((lang) => (
                  <option key={lang.code} value={lang.name}>
                    {lang.name} ({lang.nativeName})
                  </option>
                ))}
              </select>
            </div>

            <div className="min-w-0">
              <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block mb-1 truncate">
                Experience
              </label>
              <select
                value={selectedExperience}
                onChange={(e) => setSelectedExperience(e.target.value)}
                className="w-full min-h-[44px] px-2.5 rounded-sm border border-border bg-card text-xs text-brand-ink font-semibold focus:outline-none focus:ring-2 focus:ring-ring"
              >
                <option value="all">Any Experience</option>
                <option value="3">3+ Years</option>
                <option value="5">5+ Years</option>
                <option value="10">10+ Years</option>
              </select>
            </div>

            <div className="min-w-0">
              <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block mb-1 truncate">
                Availability
              </label>
              <select
                value={selectedAvailability}
                onChange={(e) => setSelectedAvailability(e.target.value)}
                className="w-full min-h-[44px] px-2.5 rounded-sm border border-border bg-card text-xs text-brand-ink font-semibold focus:outline-none focus:ring-2 focus:ring-ring"
              >
                <option value="all">All Statuses</option>
                <option value="available">Available Now</option>
                <option value="on_site">Currently On-Site</option>
              </select>
            </div>

            <div className="min-w-0">
              <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block mb-1 truncate">
                Sort By
              </label>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as MarketplaceSortOption)}
                className="w-full min-h-[44px] px-2.5 rounded-sm border border-border bg-card text-xs text-brand-ink font-semibold focus:outline-none focus:ring-2 focus:ring-ring"
              >
                <option value="recommended">Recommended</option>
                <option value="availability">Available First</option>
                <option value="experience">Experience (High to Low)</option>
                <option value="score">KAAMSCORE™ Ranking</option>
                <option value="rate_asc">Daily Rate: Low to High</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-divider text-xs">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-brand-ink tabular-nums">
                {isLoading
                  ? "Searching directory..."
                  : `Showing ${professionals.length} of ${totalCount} professional${totalCount === 1 ? "" : "s"}`}
              </span>
              <span className="text-muted-foreground">·</span>
              <span className="text-[11px] text-muted-foreground">
                Permanent ₹0.00 Platform Commission
              </span>
            </div>

            {hasActiveFilters && (
              <Button
                variant="ghost"
                size="sm"
                onClick={handleResetFilters}
                className="text-xs min-h-[38px] gap-1.5 px-2.5 font-medium"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Reset All Filters
              </Button>
            )}
          </div>
        </div>
      </section>

      {/* 3. Results Grid (Real Loading, Error, Empty, or Paginated Cards) */}
      <section className="container mx-auto px-4 sm:px-6 lg:px-8 max-w-6xl space-y-6">
        {isLoading ? (
          <ExploreGridSkeleton count={6} />
        ) : fetchError ? (
          <ErrorState
            title="Could not load directory listings"
            description={fetchError}
            onRetry={() => fetchWorkers("replace")}
            retryLabel="Retry Search"
          />
        ) : professionals.length === 0 ? (
          <EmptyState
            icon={<Search className="w-6 h-6" aria-hidden="true" />}
            title="No matching professionals found"
            description="No published profiles matched your current filters. Try broadening your search keywords or clearing filters."
            action={
              <Button
                type="button"
                variant="outline"
                onClick={handleResetFilters}
                className="min-h-[44px] text-xs px-5 font-semibold"
              >
                Clear All Filters
              </Button>
            }
          />
        ) : (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {professionals.map((pro) => (
                <ProfessionalCard key={pro.id} professional={pro} />
              ))}
            </div>

            {hasMore && (
              <div className="flex justify-center pt-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={isLoadingMore}
                  onClick={() => fetchWorkers("append")}
                  className="min-h-[44px] text-xs px-6 font-semibold"
                >
                  {isLoadingMore ? "Loading more..." : "Load More Professionals"}
                </Button>
              </div>
            )}
          </>
        )}
      </section>

      {/* 4. Honest Worker Onboarding Callout */}
      <section className="container mx-auto px-4 sm:px-6 lg:px-8 max-w-6xl">
        <div className="rounded-md bg-forest text-ivory p-8 sm:p-10 border border-sand/30 shadow-sovereign-md flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="space-y-2 max-w-xl">
            <div className="flex items-center gap-2 text-sand text-xs font-mono">
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              <span>TRANSPARENT SKILL RECOGNITION</span>
            </div>
            <h3 className="font-serif text-2xl sm:text-3xl font-bold tracking-tight text-ivory">
              List Your Craft on KAAMSETU at Zero Commission
            </h3>
            <p className="text-xs sm:text-sm text-ivory/85 leading-relaxed">
              Create a free digital skill profile, showcase real work photographs, and receive direct customer requests. Self-declared trades, phone checks, peer confirmations, and institutional credentials are always labeled separately and honestly.
            </p>
          </div>

          <Button
            asChild
            size="lg"
            className="bg-sand text-forest hover:bg-sand-400 font-semibold text-sm min-h-[48px] px-7 shrink-0"
          >
            <Link href="/onboarding">Create Your Skill Profile</Link>
          </Button>
        </div>
      </section>
    </div>
  );
}
