"use client";

import * as React from "react";
import Link from "next/link";
import Image from "next/image";
import {
  Search,
  MapPin,
  X,
  SlidersHorizontal,
  RotateCcw,
  Zap,
  Wrench,
  Hammer,
  Home,
  Brush,
  Fan,
  Car,
  Scissors,
  Shirt,
  HardHat,
  Truck,
  Briefcase,
  CheckCircle2,
  ExternalLink,
  Navigation,
  Shield,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { VerifiedPhoneBadge } from "@/components/ui/verified-phone-badge";
import { BookingRequestDialog } from "@/components/profile/booking-request-dialog";
import { ExploreGridSkeleton } from "@/components/ui/domain-skeletons";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import {
  MARKETPLACE_CATEGORIES,
  getCategoryBySlug,
  getCategoryLocalizedSubtitle,
  searchCategories,
} from "@/lib/constants/marketplace-categories";
import { resolveHonestTrustTier } from "@/lib/worker/trust-tier";
import { useTranslation } from "@/lib/i18n/i18n-context";
import { formatINR } from "@/lib/utils";
import type { MarketplaceSortOption } from "@/schemas/marketplace.schema";

const PAGE_SIZE = 9;

const CATEGORY_ICON_MAP: Record<
  string,
  React.ComponentType<{ className?: string }>
> = {
  Zap,
  Wrench,
  Hammer,
  Home,
  Brush,
  Fan,
  Car,
  Scissors,
  Shirt,
  HardHat,
  Truck,
  Briefcase,
};

interface MarketplaceWorkerView {
  id: string;
  slug: string;
  registryId: string;
  fullName: string;
  primaryTrade: string;
  subTrades: string[];
  yearsExperience: number;
  location: {
    city: string;
    state: string;
    pincode: string;
  };
  languages: string[];
  aadhaarVerified: boolean;
  digiLockerLinked: boolean;
  phoneVerificationStatus: string;
  categorySlug: string;
  dailyRateEstimate: {
    min: number | null;
    max: number | null;
  };
  availabilityStatus: "available" | "on_site" | "unavailable";
  isDispatchEligible: boolean;
  rolloutZone: string | null;
  isDemoRecord: boolean;
  photoUrl: string | null;
  kaamScore: {
    totalScore: number;
    level: number;
    tier: string;
  };
  bio: string;
}

interface PaginationState {
  page: number;
  limit: number;
  offset: number;
  totalCount: number;
  totalPages: number;
  hasMore: boolean;
  nextOffset: number | null;
  nextCursor: string | null;
}

function mapApiWorker(w: any): MarketplaceWorkerView {
  const score = typeof w.kaamscore === "number" ? w.kaamscore : Number(w.kaamScore?.totalScore ?? 300);
  const aadhaarVerified = Boolean(w.aadhaar_verified ?? w.aadhaarVerified);
  const digiLockerLinked = Boolean(w.digilocker_linked ?? w.digiLockerLinked);
  const phoneStatus =
    w.phone_verification_status || w.phoneVerificationStatus || "not_verified";
  const honestTier =
    w.honestTier ||
    resolveHonestTrustTier({
      totalScore: score,
      aadhaarVerified,
      digiLockerLinked,
      phoneVerificationStatus: phoneStatus,
      peerConfirmedSkillsCount: Number(w.peerVerifiedCount || 0),
    }).tier;

  const fullName =
    w.fullName ||
    w.full_name ||
    w.headline?.split("•")[0]?.trim() ||
    "Skilled Professional";
  const city = w.city || "Guwahati";
  const state = w.state || "Assam";
  const rawAvailability = w.availability_status || w.availabilityStatus;
  const availabilityStatus: "available" | "on_site" | "unavailable" =
    rawAvailability === "on_site" || rawAvailability === "unavailable"
      ? rawAvailability
      : "available";

  return {
    id: w.id,
    slug:
      w.slug ||
      `${fullName.toLowerCase().replace(/\s+/g, "-")}-${city.toLowerCase()}`,
    registryId: w.registry_id || w.registryId || "IN-AS-2026-KS",
    fullName,
    primaryTrade: w.headline || w.primaryTrade || "Skilled Trade",
    subTrades: Array.isArray(w.subTrades)
      ? w.subTrades
      : Array.isArray(w.skills)
        ? w.skills
        : [],
    yearsExperience: Number(w.years_experience ?? w.yearsExperience ?? 0),
    location: {
      city,
      state,
      pincode: w.pincode || "",
    },
    languages: Array.isArray(w.languages) ? w.languages : ["Hindi"],
    aadhaarVerified,
    digiLockerLinked,
    phoneVerificationStatus: phoneStatus,
    categorySlug: w.category_slug || w.categorySlug || "other-skilled-services",
    dailyRateEstimate: {
      min: w.daily_rate_min ?? w.dailyRateEstimate?.min ?? null,
      max: w.daily_rate_max ?? w.dailyRateEstimate?.max ?? null,
    },
    availabilityStatus,
    isDispatchEligible: Boolean(w.isDispatchEligible),
    rolloutZone: w.rolloutZone ?? null,
    isDemoRecord: Boolean(w.isDemoRecord),
    photoUrl: w.photoUrl || null,
    kaamScore: {
      totalScore: score,
      level: Number(w.kaamscore_level || w.kaamScore?.level || 1),
      tier: honestTier,
    },
    bio: w.bio || "",
  };
}

function getAvailabilityMeta(status: MarketplaceWorkerView["availabilityStatus"]) {
  if (status === "available") {
    return {
      label: "Available Now",
      dot: "bg-status-success",
      className:
        "bg-status-success-bg text-status-success border-status-success/25",
    };
  }
  if (status === "on_site") {
    return {
      label: "On-Site · Advance Booking",
      dot: "bg-status-warning",
      className:
        "bg-status-warning-bg text-status-warning border-status-warning/25",
    };
  }
  return {
    label: "Currently Unavailable",
    dot: "bg-muted-foreground",
    className: "bg-surface-subtle text-muted-foreground border-border",
  };
}

export default function FindProfessionalsPage() {
  const { locale } = useTranslation();

  const [urlHydrated, setUrlHydrated] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [selectedCategory, setSelectedCategory] = React.useState<string>("all");
  const [selectedSubcategory, setSelectedSubcategory] =
    React.useState<string>("all");
  const [selectedCity, setSelectedCity] = React.useState<string>("all");
  const [rolloutScope, setRolloutScope] = React.useState<"all" | "pilot_only">(
    "all"
  );
  const [phoneFilter, setPhoneFilter] = React.useState<string>("all");
  const [minExperience, setMinExperience] = React.useState<number>(0);
  const [availabilityFilter, setAvailabilityFilter] =
    React.useState<string>("all");
  const [sortBy, setSortBy] =
    React.useState<MarketplaceSortOption>("recommended");
  const [page, setPage] = React.useState<number>(1);

  const [isFilterOpen, setIsFilterOpen] = React.useState(false);
  const [isLoading, setIsLoading] = React.useState(true);
  const [isLoadingMore, setIsLoadingMore] = React.useState(false);
  const [fetchError, setFetchError] = React.useState<string | null>(null);
  const [workers, setWorkers] = React.useState<MarketplaceWorkerView[]>([]);
  const [pagination, setPagination] = React.useState<PaginationState>({
    page: 1,
    limit: PAGE_SIZE,
    offset: 0,
    totalCount: 0,
    totalPages: 1,
    hasMore: false,
    nextOffset: null,
    nextCursor: null,
  });

  const [activeWorkerForBooking, setActiveWorkerForBooking] = React.useState<{
    id: string;
    name: string;
    service?: string;
  } | null>(null);
  const [isSearchFocused, setIsSearchFocused] = React.useState(false);
  const [gpsLoading, setGpsLoading] = React.useState(false);
  const [gpsNotice, setGpsNotice] = React.useState<string | null>(null);

  const popularKeywords = [
    "Electrician",
    "Plumber",
    "AC repair",
    "Carpenter",
    "Deep cleaning",
    "Mason",
    "Mechanic",
    "Tailor",
  ];

  const locations = [
    { label: "All Active Pilot Zones", value: "pilot_all" },
    { label: "Guwahati Urban (Assam)", value: "Guwahati" },
    { label: "Dispur (Guwahati)", value: "Dispur" },
    { label: "Shillong Urban (Meghalaya)", value: "Shillong" },
    { label: "All India (Profile Discovery)", value: "all" },
  ];

  // 1. Hydrate all filter, sort, rollout & pagination state from URL query params once on mount
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const p = new URLSearchParams(window.location.search);
    const q = p.get("search") || p.get("q");
    const cat = p.get("category");
    const sub = p.get("subcategory");
    const city = p.get("city");
    const scope = p.get("rolloutScope");
    const phone = p.get("phoneStatus") || p.get("phoneVerificationStatus");
    const exp = p.get("minExp");
    const avail = p.get("availability");
    const sort = p.get("sort");
    const pg = p.get("page");

    if (q) setSearchQuery(q);
    if (cat) setSelectedCategory(cat);
    if (sub) setSelectedSubcategory(sub);
    if (city) setSelectedCity(city);
    if (scope === "pilot_only" || scope === "all") setRolloutScope(scope);
    if (phone) setPhoneFilter(phone);
    if (exp && !Number.isNaN(Number(exp))) setMinExperience(Number(exp));
    if (avail) setAvailabilityFilter(avail);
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
    if (pg && Number(pg) >= 1) setPage(Math.floor(Number(pg)));
    setUrlHydrated(true);
  }, []);

  // 2. Synchronize active search & filter state back to URL query parameters cleanly
  React.useEffect(() => {
    if (!urlHydrated || typeof window === "undefined") return;
    const params = new URLSearchParams();
    if (searchQuery.trim()) params.set("search", searchQuery.trim());
    if (selectedCategory !== "all") params.set("category", selectedCategory);
    if (selectedSubcategory !== "all") params.set("subcategory", selectedSubcategory);
    if (selectedCity !== "all") params.set("city", selectedCity);
    if (rolloutScope !== "all") params.set("rolloutScope", rolloutScope);
    if (phoneFilter !== "all") params.set("phoneStatus", phoneFilter);
    if (minExperience > 0) params.set("minExp", String(minExperience));
    if (availabilityFilter !== "all") params.set("availability", availabilityFilter);
    if (sortBy !== "recommended") params.set("sort", sortBy);
    if (page > 1) params.set("page", String(page));

    const qs = params.toString();
    const targetUrl = qs
      ? `${window.location.pathname}?${qs}`
      : window.location.pathname;
    if (`${window.location.pathname}${window.location.search}` !== targetUrl) {
      window.history.replaceState(null, "", targetUrl);
    }
  }, [
    urlHydrated,
    searchQuery,
    selectedCategory,
    selectedSubcategory,
    selectedCity,
    rolloutScope,
    phoneFilter,
    minExperience,
    availabilityFilter,
    sortBy,
    page,
  ]);

  const buildApiParams = React.useCallback(
    (opts: { targetPage?: number; cursor?: string | null }) => {
      const params = new URLSearchParams();
      if (searchQuery.trim()) params.set("search", searchQuery.trim());
      if (selectedCategory !== "all") params.set("category", selectedCategory);
      if (selectedSubcategory !== "all")
        params.set("subcategory", selectedSubcategory);
      if (selectedCity !== "all") params.set("city", selectedCity);
      if (rolloutScope !== "all") params.set("rolloutScope", rolloutScope);
      if (phoneFilter !== "all") params.set("phoneStatus", phoneFilter);
      if (minExperience > 0) params.set("minExp", String(minExperience));
      if (availabilityFilter !== "all")
        params.set("availability", availabilityFilter);
      params.set("sort", sortBy);
      params.set("limit", String(PAGE_SIZE));
      if (opts.cursor) {
        params.set("cursor", opts.cursor);
      } else {
        params.set("page", String(opts.targetPage ?? page));
      }
      return params;
    },
    [
      searchQuery,
      selectedCategory,
      selectedSubcategory,
      selectedCity,
      rolloutScope,
      phoneFilter,
      minExperience,
      availabilityFilter,
      sortBy,
      page,
    ]
  );

  // 3. Fetch workers from /api/workers (never fabricates fallback results on error)
  const fetchWorkers = React.useCallback(
    async (mode: "replace" | "append" = "replace") => {
      const isAppend = mode === "append" && Boolean(pagination.nextCursor);
      if (isAppend) {
        setIsLoadingMore(true);
      } else {
        setIsLoading(true);
      }
      setFetchError(null);

      try {
        const params = buildApiParams({
          targetPage: page,
          cursor: isAppend ? pagination.nextCursor : null,
        });
        const res = await fetch(`/api/workers?${params.toString()}`);
        const json = await res.json().catch(() => ({}));

        if (!res.ok) {
          throw new Error(
            json?.error?.message ||
              json?.message ||
              `Directory search returned HTTP ${res.status}. Please try again.`
          );
        }

        if (!Array.isArray(json.data)) {
          throw new Error("Directory returned an unexpected response.");
        }

        const mapped = json.data.map(mapApiWorker);
        const metaPag = json.meta?.pagination;
        setPagination({
          page: metaPag?.page ?? page,
          limit: metaPag?.limit ?? PAGE_SIZE,
          offset: metaPag?.offset ?? 0,
          totalCount: metaPag?.totalCount ?? mapped.length,
          totalPages:
            metaPag?.totalPages ??
            Math.max(
              1,
              Math.ceil((metaPag?.totalCount ?? mapped.length) / PAGE_SIZE)
            ),
          hasMore: Boolean(metaPag?.hasMore),
          nextOffset: metaPag?.nextOffset ?? null,
          nextCursor: metaPag?.nextCursor ?? null,
        });

        setWorkers((prev) => {
          if (!isAppend) return mapped;
          const seen = new Set(prev.map((w) => w.id));
          return [...prev, ...mapped.filter((w: MarketplaceWorkerView) => !seen.has(w.id))];
        });
      } catch (err: unknown) {
        if (!isAppend) setWorkers([]);
        setFetchError(
          err instanceof Error
            ? err.message
            : "Unable to load professionals right now. Check your connection and try again."
        );
      } finally {
        setIsLoading(false);
        setIsLoadingMore(false);
      }
    },
    [buildApiParams, page, pagination.nextCursor]
  );

  // Debounced fetch when filters, sort, or page change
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
    selectedCategory,
    selectedSubcategory,
    selectedCity,
    rolloutScope,
    phoneFilter,
    minExperience,
    availabilityFilter,
    sortBy,
    page,
  ]);

  const activeCategory = React.useMemo(() => {
    if (selectedCategory === "all") return null;
    return getCategoryBySlug(selectedCategory);
  }, [selectedCategory]);

  // Localized category suggestions matching current search text (English, Hindi, Assamese, Bengali)
  const matchedLocalizedCategories = React.useMemo(() => {
    const q = searchQuery.trim();
    if (q.length < 2) return [];
    return searchCategories(q).slice(0, 4);
  }, [searchQuery]);

  const handleLocationSelect = (val: string) => {
    setPage(1);
    if (val === "pilot_all") {
      setSelectedCity("all");
      setRolloutScope("pilot_only");
    } else if (val === "all") {
      setSelectedCity("all");
      setRolloutScope("all");
    } else {
      setSelectedCity(val);
      setRolloutScope("pilot_only");
    }
  };

  const selectedLocationControlValue =
    selectedCity !== "all"
      ? selectedCity
      : rolloutScope === "pilot_only"
        ? "pilot_all"
        : "all";

  const handleCategoryClick = (slug: string) => {
    setPage(1);
    if (selectedCategory === slug) {
      setSelectedCategory("all");
      setSelectedSubcategory("all");
    } else {
      setSelectedCategory(slug);
      setSelectedSubcategory("all");
    }
  };

  const resetAllFilters = () => {
    setSearchQuery("");
    setSelectedCategory("all");
    setSelectedSubcategory("all");
    setSelectedCity("all");
    setRolloutScope("all");
    setPhoneFilter("all");
    setMinExperience(0);
    setAvailabilityFilter("all");
    setSortBy("recommended");
    setPage(1);
    setGpsNotice(null);
  };

  const handleRequestGps = () => {
    if (!navigator.geolocation) {
      setGpsNotice("Geolocation is not supported by your browser. Select a city manually.");
      return;
    }
    setGpsLoading(true);
    setGpsNotice(null);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setGpsLoading(false);
        const lat = position.coords.latitude;
        const lon = position.coords.longitude;
        setPage(1);
        if (lat >= 25.8 && lat <= 26.4 && lon >= 91.4 && lon <= 92.1) {
          setSelectedCity("Guwahati");
          setRolloutScope("pilot_only");
          setGpsNotice("Located in Guwahati Urban (active commercial pilot zone).");
        } else if (lat >= 25.3 && lat <= 25.8 && lon >= 91.6 && lon <= 92.2) {
          setSelectedCity("Shillong");
          setRolloutScope("pilot_only");
          setGpsNotice("Located in Shillong Urban (active commercial pilot zone).");
        } else {
          setSelectedCity("all");
          setRolloutScope("all");
          setGpsNotice(
            "Your current location is outside the Guwahati & Shillong active dispatch pilot. Showing public discovery profiles."
          );
        }
      },
      () => {
        setGpsLoading(false);
        setGpsNotice("Location access was not granted. You can select Guwahati, Shillong, or All India manually.");
      },
      { timeout: 8000 }
    );
  };

  return (
    <div className="min-h-screen bg-ivory dark:bg-background text-foreground pb-16">
      {/* 1. Marketplace Search Header */}
      <section className="bg-forest dark:bg-forest-900 text-ivory border-b border-forest-700/60 dark:border-border pt-10 pb-12 px-4 sm:px-6 lg:px-8">
        <div className="max-w-6xl mx-auto space-y-6">
          {/* Pilot Scope & Zero-Commission Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-mono text-sand font-bold tracking-wider uppercase text-[11px] bg-sand/15 px-2 py-0.5 rounded-xs border border-sand/30">
                Controlled Service Pilot
              </span>
              <span className="text-ivory/70 hidden sm:inline">·</span>
              <span className="text-ivory/85 hidden sm:inline">
                Active Dispatch: Guwahati Urban &amp; Shillong Urban
              </span>
            </div>
            <span className="text-sand text-xs font-mono font-medium">
              ₹0.00 Platform Commission on Worker Wages
            </span>
          </div>

          {/* Heading */}
          <div className="space-y-2 max-w-3xl">
            <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-ivory">
              Find the right professional
            </h1>
            <p className="text-sm sm:text-base text-ivory/85 leading-relaxed">
              Search by profession, skill, name, or locality in English, Hindi, Assamese, or Bengali. Every badge reflects real backing records.
            </p>
          </div>

          {/* Search & Location Bar */}
          <div className="bg-ivory dark:bg-card rounded-md p-2.5 sm:p-3 shadow-sovereign-md border border-forest/20 dark:border-border grid grid-cols-1 md:grid-cols-12 gap-2 text-foreground">
            {/* Search Input */}
            <div className="relative md:col-span-6 flex items-center">
              <Search
                className="w-5 h-5 text-forest/65 dark:text-brand-ink ml-3 shrink-0"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                onFocus={() => setIsSearchFocused(true)}
                onBlur={() => setTimeout(() => setIsSearchFocused(false), 200)}
                placeholder="What service do you need? Try electrician, plumber, carpenter..."
                className="w-full min-h-[44px] pl-3 pr-9 py-2.5 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
                aria-label="Search professions, skills, names, or localized trade keywords"
                data-testid="input-marketplace-search"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setPage(1);
                  }}
                  className="p-2 mr-1 text-muted-foreground hover:text-brand-ink min-w-[36px] min-h-[36px] flex items-center justify-center"
                  aria-label="Clear search"
                >
                  <X className="w-4 h-4" />
                </button>
              )}

              {isSearchFocused && !searchQuery && (
                <div className="absolute top-full left-0 right-0 mt-1.5 bg-card border border-border rounded-md shadow-sovereign-md z-30 p-3 space-y-2">
                  <span className="text-[11px] font-mono font-bold text-brand-ink uppercase tracking-wider block">
                    Popular Services
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {popularKeywords.map((kw) => (
                      <button
                        key={kw}
                        type="button"
                        onMouseDown={() => {
                          setSearchQuery(kw);
                          setPage(1);
                        }}
                        className="min-h-[36px] text-xs px-2.5 py-1 rounded-xs bg-surface-subtle hover:bg-surface-elevated border border-border text-brand-ink font-medium transition-colors"
                      >
                        {kw}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Controlled Rollout Location Selector */}
            <div className="relative md:col-span-4 flex items-center border-t md:border-t-0 md:border-l border-border pt-2 md:pt-0 md:pl-2">
              <MapPin
                className="w-4 h-4 text-forest/75 dark:text-brand-ink ml-2 shrink-0"
                aria-hidden="true"
              />
              <select
                value={selectedLocationControlValue}
                onChange={(e) => handleLocationSelect(e.target.value)}
                className="w-full min-h-[44px] pl-2 pr-6 py-2 bg-transparent text-xs sm:text-sm font-medium text-brand-ink focus:outline-none cursor-pointer"
                aria-label="Filter by rollout pilot zone or locality"
                data-testid="select-city"
              >
                {locations.map((loc) => (
                  <option
                    key={loc.value}
                    value={loc.value}
                    className="bg-card text-foreground"
                  >
                    {loc.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Search Action + Optional Permission-Based Geolocation */}
            <div className="md:col-span-2 flex items-center gap-1.5">
              <Button
                type="button"
                onClick={() => fetchWorkers("replace")}
                className="w-full min-h-[44px] bg-forest text-ivory hover:bg-forest-600 dark:bg-primary dark:text-primary-foreground text-xs sm:text-sm font-semibold"
                data-testid="btn-search-professionals"
              >
                Search
              </Button>
              <button
                type="button"
                onClick={handleRequestGps}
                title="Check pilot zone locally in your browser (coordinates never leave your device)"
                aria-label="Detect my location using browser geolocation (checked locally in browser only)"
                data-testid="btn-detect-gps"
                className="min-w-[44px] min-h-[44px] rounded-sm border border-border text-brand-ink hover:bg-surface-subtle shrink-0 flex items-center justify-center transition-colors"
              >
                <Navigation
                  className={`w-4 h-4 ${gpsLoading ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
              </button>
            </div>
          </div>

          <p className="text-[11px] text-ivory/75">
            Optional location detection runs strictly inside your browser to suggest Guwahati or Shillong filters; GPS coordinates are never sent to or stored on KAAMSETU servers.
          </p>

          {/* Localized category quick matches when typing in Hindi / Assamese / Bengali / English */}
          {matchedLocalizedCategories.length > 0 && (
            <div
              className="flex flex-wrap items-center gap-2 text-xs"
              data-testid="localized-category-suggestions"
            >
              <span className="text-sand/85 font-mono text-[11px] uppercase">
                Matching categories:
              </span>
              {matchedLocalizedCategories.map((cat) => (
                <button
                  key={cat.slug}
                  type="button"
                  onClick={() => {
                    setSelectedCategory(cat.slug);
                    setSelectedSubcategory("all");
                    setPage(1);
                  }}
                  className="min-h-[36px] px-2.5 py-1 rounded-xs bg-sand/15 hover:bg-sand/25 border border-sand/35 text-ivory font-medium transition-colors"
                >
                  {cat.title} ({getCategoryLocalizedSubtitle(cat, locale)})
                </button>
              ))}
            </div>
          )}

          {/* GPS Feedback Notice */}
          {gpsNotice && (
            <div
              role="status"
              data-testid="gps-status-notice"
              className="text-xs text-sand font-mono bg-forest-950/60 px-3.5 py-2 rounded-xs border border-sand/30 inline-block"
            >
              {gpsNotice}
            </div>
          )}

          {/* Popular Service Pills */}
          <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
            <span className="text-ivory/75 text-[11px] font-mono uppercase tracking-wider">
              Popular searches:
            </span>
            {popularKeywords.slice(0, 6).map((kw) => (
              <button
                key={kw}
                type="button"
                onClick={() => {
                  setSearchQuery(kw);
                  setPage(1);
                }}
                className="min-h-[34px] text-xs px-2.5 py-1 rounded-xs bg-forest-600/75 hover:bg-forest-500 border border-forest-400/35 text-ivory font-medium transition-colors"
              >
                {kw}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* 2. Structured 12-Category Discovery Grid */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-forest/15 dark:border-border pb-3">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold text-forest dark:text-brand-ink">
              Browse by Profession
            </h2>
            <p className="text-xs text-muted-foreground">
              12 structured trade categories with Hindi, Assamese, and Bengali search support
            </p>
          </div>
          {selectedCategory !== "all" && (
            <button
              type="button"
              onClick={() => {
                setSelectedCategory("all");
                setSelectedSubcategory("all");
                setPage(1);
              }}
              className="min-h-[44px] px-2 text-xs text-forest dark:text-brand-ink underline font-semibold flex items-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Reset Category
            </button>
          )}
        </div>

        <div
          className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3"
          data-testid="category-grid"
        >
          {MARKETPLACE_CATEGORIES.map((cat) => {
            const Icon = CATEGORY_ICON_MAP[cat.iconName] || Briefcase;
            const isSelected = selectedCategory === cat.slug;
            const localizedSub = getCategoryLocalizedSubtitle(cat, locale);

            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => handleCategoryClick(cat.slug)}
                className={`group relative flex flex-col items-center justify-center p-3.5 min-h-[108px] rounded-md border text-center transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  isSelected
                    ? "bg-primary text-primary-foreground border-primary shadow-sovereign-sm"
                    : "bg-card text-foreground border-forest/15 dark:border-border hover:border-border-strong hover:bg-surface-subtle"
                }`}
                data-testid={`category-card-${cat.slug}`}
                aria-pressed={isSelected}
              >
                <div
                  className={`w-10 h-10 rounded-sm flex items-center justify-center mb-2 border transition-colors ${
                    isSelected
                      ? "bg-sand text-forest border-sand"
                      : "bg-surface-subtle text-forest dark:text-brand-ink border-border"
                  }`}
                >
                  <Icon className="w-5 h-5" aria-hidden="true" />
                </div>
                <span className="font-semibold text-xs leading-snug line-clamp-2">
                  {cat.title}
                </span>
                <span
                  className={`text-[10px] mt-0.5 line-clamp-1 ${
                    isSelected
                      ? "text-sand dark:text-primary-foreground/85 font-medium"
                      : "text-muted-foreground"
                  }`}
                >
                  {localizedSub}
                </span>
              </button>
            );
          })}
        </div>

        {/* Active Category Subcategory Filter Bar */}
        {activeCategory && (
          <div
            className="bg-surface-elevated border border-border rounded-md p-4 space-y-3"
            data-testid="active-category-panel"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-brand-ink font-mono">
                  Category:
                </span>
                <span className="text-sm font-bold text-brand-ink">
                  {activeCategory.title} ({getCategoryLocalizedSubtitle(activeCategory, locale)})
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory("all");
                  setSelectedSubcategory("all");
                  setPage(1);
                }}
                className="min-h-[36px] text-xs text-muted-foreground hover:text-brand-ink underline"
              >
                Clear Category
              </button>
            </div>

            <p className="text-xs text-muted-foreground leading-relaxed">
              {activeCategory.description}
            </p>

            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <span className="text-[11px] font-mono text-muted-foreground mr-1">
                Specializations:
              </span>
              <button
                type="button"
                onClick={() => {
                  setSelectedSubcategory("all");
                  setPage(1);
                }}
                className={`min-h-[38px] text-xs px-3 py-1.5 rounded-xs border font-medium transition-colors ${
                  selectedSubcategory === "all"
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-card text-foreground border-border hover:bg-surface-subtle"
                }`}
              >
                All {activeCategory.title}
              </button>
              {activeCategory.subcategories.map((sub) => {
                const isSubSelected = selectedSubcategory === sub.name;
                return (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => {
                      setSelectedSubcategory(isSubSelected ? "all" : sub.name);
                      setPage(1);
                    }}
                    className={`min-h-[38px] text-xs px-3 py-1.5 rounded-xs border font-medium transition-colors ${
                      isSubSelected
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-card text-foreground border-border hover:bg-surface-subtle"
                    }`}
                  >
                    {sub.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* 3. Filter Controls & Results Grid */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 bg-card border border-forest/15 dark:border-border rounded-md p-3.5 shadow-sovereign-xs">
          {/* Left: Count & Active Badges */}
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="text-xs font-mono font-bold text-forest dark:text-brand-ink tabular-nums"
              data-testid="results-count"
            >
              {isLoading
                ? "Searching directory..."
                : `Showing ${workers.length} of ${pagination.totalCount} professional${pagination.totalCount === 1 ? "" : "s"}`}
            </span>
            {selectedCity !== "all" && (
              <Badge variant="outline" className="text-[10px]">
                {selectedCity}
              </Badge>
            )}
            {rolloutScope === "pilot_only" && selectedCity === "all" && (
              <Badge variant="sand" className="text-[10px] font-mono">
                Guwahati &amp; Shillong Pilot
              </Badge>
            )}
            {phoneFilter !== "all" && (
              <Badge variant="outline" className="text-[10px]">
                {phoneFilter === "sms_verified"
                  ? "SMS Phone Verified"
                  : phoneFilter === "sandbox_verified"
                    ? "Test Verified"
                    : "Verified Phone Only"}
              </Badge>
            )}
          </div>

          {/* Right: Verification Filter, Sort, More Filters, Reset */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1.5 text-xs">
              <label
                htmlFor="phone-filter-select"
                className="text-muted-foreground text-[11px] font-mono"
              >
                Verification:
              </label>
              <select
                id="phone-filter-select"
                value={phoneFilter}
                onChange={(e) => {
                  setPhoneFilter(e.target.value);
                  setPage(1);
                }}
                className="min-h-[40px] bg-card border border-border rounded-xs px-2.5 py-1 text-xs text-brand-ink focus:outline-none focus:ring-2 focus:ring-ring"
                data-testid="filter-phone-verification"
              >
                <option value="all">All Verification States</option>
                <option value="sms_verified">Phone Verified (SMS OTP)</option>
                <option value="sandbox_verified">Test Verified (Sandbox)</option>
                <option value="verified_any">Any Verified Phone</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5 text-xs">
              <label
                htmlFor="sort-select"
                className="text-muted-foreground text-[11px] font-mono"
              >
                Sort:
              </label>
              <select
                id="sort-select"
                value={sortBy}
                onChange={(e) => {
                  setSortBy(e.target.value as MarketplaceSortOption);
                  setPage(1);
                }}
                className="min-h-[40px] bg-card border border-border rounded-xs px-2.5 py-1 text-xs text-brand-ink focus:outline-none focus:ring-2 focus:ring-ring"
                data-testid="sort-select"
              >
                <option value="recommended">Recommended</option>
                <option value="availability">Available First</option>
                <option value="score">Highest KAAMSCORE</option>
                <option value="experience">Most Experienced</option>
                <option value="rate_asc">Daily Rate: Low to High</option>
                <option value="rate_desc">Daily Rate: High to Low</option>
              </select>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsFilterOpen(!isFilterOpen)}
              className="text-xs min-h-[40px] gap-1.5"
              aria-expanded={isFilterOpen}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Filters</span>
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={resetAllFilters}
              className="text-xs min-h-[40px]"
            >
              Reset
            </Button>
          </div>
        </div>

        {/* Collapsible Detailed Filter Panel */}
        {isFilterOpen && (
          <div className="bg-card border border-border rounded-md p-4 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div className="space-y-1.5">
              <label
                htmlFor="min-exp-select"
                className="font-semibold text-brand-ink block"
              >
                Minimum Experience
              </label>
              <select
                id="min-exp-select"
                value={minExperience}
                onChange={(e) => {
                  setMinExperience(Number(e.target.value));
                  setPage(1);
                }}
                className="w-full min-h-[44px] bg-card border border-border rounded-xs px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              >
                <option value={0}>Any Experience Level</option>
                <option value={3}>3+ Years</option>
                <option value={5}>5+ Years</option>
                <option value={10}>10+ Years</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="availability-select"
                className="font-semibold text-brand-ink block"
              >
                Work Availability
              </label>
              <select
                id="availability-select"
                value={availabilityFilter}
                onChange={(e) => {
                  setAvailabilityFilter(e.target.value);
                  setPage(1);
                }}
                className="w-full min-h-[44px] bg-card border border-border rounded-xs px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              >
                <option value="all">Any Availability</option>
                <option value="available">Available Now</option>
                <option value="on_site">On-Site · Advance Booking</option>
              </select>
            </div>

            <div className="flex items-end">
              <Button
                type="button"
                variant="outline"
                onClick={resetAllFilters}
                className="w-full min-h-[44px] text-xs"
              >
                Clear All Criteria
              </Button>
            </div>
          </div>
        )}

        {/* 4. Loading, Error, Empty, or Results Grid */}
        {isLoading ? (
          <ExploreGridSkeleton count={6} />
        ) : fetchError ? (
          <ErrorState
            title="Could not load professionals"
            description={fetchError}
            onRetry={() => fetchWorkers("replace")}
            retryLabel="Retry Search"
          />
        ) : workers.length === 0 ? (
          <EmptyState
            icon={<Search className="w-6 h-6" aria-hidden="true" />}
            title="No matching professionals found"
            description="No published profiles matched your current search, category, and location filters. Try broadening your search or clearing filters."
            action={
              <Button
                type="button"
                onClick={resetAllFilters}
                className="min-h-[44px] text-xs px-5 font-semibold"
              >
                Reset All Filters
              </Button>
            }
          />
        ) : (
          <>
            <div
              className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5"
              data-testid="professionals-results-grid"
            >
              {workers.map((worker) => {
                const avail = getAvailabilityMeta(worker.availabilityStatus);
                const canRequestBooking = worker.availabilityStatus !== "unavailable";

                return (
                  <article
                    key={worker.id}
                    className="group relative flex flex-col justify-between overflow-hidden rounded-md border border-forest/15 dark:border-border bg-card shadow-sovereign-sm hover:shadow-sovereign-md hover:border-border-strong transition-colors duration-150"
                    data-testid={`professional-card-${worker.id}`}
                  >
                    {/* Card Top Ribbon */}
                    <div className="bg-surface-subtle px-4 py-2 border-b border-divider flex items-center justify-between text-[11px] gap-2">
                      <div className="flex items-center gap-1.5 font-mono text-brand-ink min-w-0 truncate">
                        <Shield className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">{worker.registryId}</span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <VerifiedPhoneBadge
                          status={worker.phoneVerificationStatus}
                          size="sm"
                        />
                        {worker.isDemoRecord && (
                          <span className="rounded-xs bg-status-warning-bg text-status-warning px-1.5 py-0.5 text-[9px] font-mono font-bold uppercase border border-status-warning/30">
                            SAMPLE
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Card Body */}
                    <div className="p-5 space-y-4 flex-1 flex flex-col">
                      <div className="flex items-start gap-4">
                        <div className="relative w-16 h-16 min-w-16 min-h-16 shrink-0 overflow-hidden rounded-sm border border-border bg-surface-subtle">
                          {worker.photoUrl ? (
                            <Image
                              src={worker.photoUrl}
                              alt={worker.fullName}
                              width={64}
                              height={64}
                              unoptimized={worker.photoUrl.startsWith("data:")}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center bg-forest text-sand font-bold text-base">
                              {worker.fullName.slice(0, 2).toUpperCase()}
                            </div>
                          )}
                        </div>

                        <div className="space-y-1 flex-1 min-w-0">
                          <div className="flex items-center gap-1.5">
                            <Link
                              href={`/profile/${worker.slug}`}
                              className="font-bold text-forest dark:text-brand-ink text-base leading-snug truncate hover:underline"
                            >
                              {worker.fullName}
                            </Link>
                            {worker.digiLockerLinked && (
                              <CheckCircle2
                                className="h-3.5 w-3.5 text-status-success shrink-0"
                                aria-label="Institution verified"
                              />
                            )}
                          </div>

                          <p className="text-xs font-semibold text-foreground line-clamp-1">
                            {worker.primaryTrade}
                          </p>

                          <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                            <MapPin className="h-3 w-3 text-brand-ink shrink-0" aria-hidden="true" />
                            <span className="truncate">
                              {worker.location.city}, {worker.location.state} ·{" "}
                              {worker.yearsExperience} yrs
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Availability & Rollout Scope Strip */}
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-xs border font-medium ${avail.className}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${avail.dot}`} />
                          {avail.label}
                        </span>
                        <span className="font-mono text-[10px] text-muted-foreground">
                          {worker.isDispatchEligible
                            ? worker.rolloutZone || "Pilot Dispatch"
                            : "Profile Discovery Only"}
                        </span>
                      </div>

                      {/* Honest KAAMSCORE Pill */}
                      <div className="rounded-xs bg-surface-subtle p-2.5 border border-border flex items-center justify-between text-xs">
                        <div>
                          <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block font-mono">
                            KAAMSCORE™
                          </span>
                          <span className="text-[11px] font-semibold text-brand-ink">
                            {worker.kaamScore.tier}
                          </span>
                        </div>
                        <div className="flex items-baseline gap-1 tabular-nums">
                          <span className="text-base font-black text-brand-ink">
                            {worker.kaamScore.totalScore}
                          </span>
                          <span className="text-[10px] text-muted-foreground font-mono">
                            /900
                          </span>
                        </div>
                      </div>

                      {worker.bio && (
                        <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                          {worker.bio}
                        </p>
                      )}

                      {/* Skills Chips */}
                      <div className="space-y-1.5 pt-1 flex-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block font-mono">
                          Skills
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {worker.subTrades.slice(0, 3).map((trade, i) => (
                            <span
                              key={i}
                              className="text-[11px] px-2 py-0.5 rounded-xs bg-surface-elevated border border-border text-brand-ink font-medium"
                            >
                              {trade}
                            </span>
                          ))}
                          {worker.subTrades.length > 3 && (
                            <span className="text-[11px] px-1.5 py-0.5 rounded-xs bg-surface-subtle text-muted-foreground">
                              +{worker.subTrades.length - 3}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Card Footer: Rates & Actions */}
                    <div className="p-4 pt-3 border-t border-divider mt-auto bg-card flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-[10px] text-muted-foreground block font-mono">
                          Estimated Day Rate
                        </span>
                        <span className="text-xs font-bold text-brand-ink tabular-nums">
                          {worker.dailyRateEstimate.min &&
                          worker.dailyRateEstimate.max
                            ? `${formatINR(worker.dailyRateEstimate.min)} – ${formatINR(worker.dailyRateEstimate.max)}`
                            : "Request quote"}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {canRequestBooking ? (
                          <Button
                            type="button"
                            size="sm"
                            onClick={() =>
                              setActiveWorkerForBooking({
                                id: worker.id,
                                name: worker.fullName,
                                service: worker.primaryTrade,
                              })
                            }
                            className="min-h-[44px] text-xs px-3.5 font-semibold"
                            data-testid={`btn-request-service-${worker.id}`}
                          >
                            Request Service
                          </Button>
                        ) : (
                          <Button
                            asChild
                            variant="outline"
                            size="sm"
                            className="min-h-[44px] text-xs px-3.5 font-semibold"
                          >
                            <Link href={`/profile/${worker.slug}`}>
                              View Profile
                            </Link>
                          </Button>
                        )}
                        <Button
                          asChild
                          variant="outline"
                          size="icon"
                          className="min-w-[44px] min-h-[44px]"
                        >
                          <Link
                            href={`/profile/${worker.slug}`}
                            aria-label={`View ${worker.fullName}'s full profile`}
                          >
                            <ExternalLink className="w-4 h-4" aria-hidden="true" />
                          </Link>
                        </Button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            {/* Pagination & Cursor-Based Load More Controls */}
            {(pagination.hasMore || pagination.totalPages > 1) && (
              <div
                className="pt-4 flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-border"
                data-testid="marketplace-pagination"
              >
                <div className="text-xs font-mono text-muted-foreground tabular-nums">
                  Page {pagination.page} of {pagination.totalPages} · Showing{" "}
                  {workers.length} of {pagination.totalCount}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {pagination.hasMore && (
                    <Button
                      type="button"
                      variant="default"
                      disabled={isLoadingMore}
                      onClick={() => fetchWorkers("append")}
                      className="min-h-[44px] text-xs px-5 font-semibold"
                      data-testid="btn-load-more"
                    >
                      {isLoadingMore
                        ? "Loading more..."
                        : "Load More Professionals"}
                    </Button>
                  )}

                  {pagination.totalPages > 1 && (
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={page <= 1 || isLoading}
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                        className="min-h-[44px] text-xs px-3"
                      >
                        <ChevronLeft className="w-4 h-4 mr-1" aria-hidden="true" />
                        Prev
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={page >= pagination.totalPages || isLoading}
                        onClick={() =>
                          setPage((p) => Math.min(pagination.totalPages, p + 1))
                        }
                        className="min-h-[44px] text-xs px-3"
                      >
                        Next
                        <ChevronRight className="w-4 h-4 ml-1" aria-hidden="true" />
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </section>

      {/* 5. Booking Request Dialog */}
      {activeWorkerForBooking && (
        <BookingRequestDialog
          isOpen={Boolean(activeWorkerForBooking)}
          onClose={() => setActiveWorkerForBooking(null)}
          workerProfileId={activeWorkerForBooking.id}
          workerName={activeWorkerForBooking.name}
          prefilledService={activeWorkerForBooking.service}
        />
      )}
    </div>
  );
}
