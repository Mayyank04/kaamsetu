"use client";

import * as React from "react";
import Link from "next/link";
import Image from "next/image";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import {
  Mic,
  Search,
  Menu,
  X,
  LogOut,
  ChevronDown,
  LayoutDashboard,
  ShieldCheck,
  Globe,
  Check,
  Languages,
  Lock,
} from "lucide-react";
import { useModalFocusTrap } from "@/lib/a11y/use-modal-focus";

// Code-split modal translator out of the root layout's initial JS bundle
const TranslationDialog = dynamic(
  () =>
    import("@/components/translation/translation-dialog").then(
      (mod) => mod.TranslationDialog
    ),
  { ssr: false }
);
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth/use-auth";
import { useTranslation } from "@/lib/i18n/i18n-context";
import { SUPPORTED_LOCALES_METADATA } from "@/lib/i18n/translations";

function getDashboardForRole(role?: string | null) {
  switch (role) {
    case "admin":
      return { href: "/admin/dashboard", label: "Admin Console" };
    case "contractor":
      return { href: "/contractor/dashboard", label: "Contractor Workspace" };
    case "vendor":
      return { href: "/vendor/dashboard", label: "Vendor Hub" };
    case "institution":
      return { href: "/institution/dashboard", label: "Institute Registry" };
    case "customer":
      return { href: "/customer/bookings", label: "My Bookings" };
    default:
      return { href: "/dashboard", label: "Worker Dashboard" };
  }
}

export function InstitutionalHeader() {
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const [isTranslationDialogOpen, setIsTranslationDialogOpen] = React.useState(false);
  const pathname = usePathname();
  const { user, isAuthenticated, logout } = useAuth();
  const { locale, setLocale, t, textSize, setTextSize } = useTranslation();

  const mobileMenuRef = useModalFocusTrap<HTMLDivElement>(mobileMenuOpen, () =>
    setMobileMenuOpen(false)
  );

  React.useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  const roleDashboard = getDashboardForRole(user?.role);

  const primaryNavLinks = React.useMemo(() => {
    const base = [
      { href: "/", label: t.header?.home || "Home" },
      { href: "/find-professionals", label: t.header?.findProfessionals || "Find Professionals" },
      { href: "/translate", label: "Translator" },
      { href: "/how-it-works", label: t.header?.howItWorks || "How It Works" },
    ];
    if (isAuthenticated && user) {
      base.push({ href: roleDashboard.href, label: roleDashboard.label });
    }
    return base;
  }, [t, isAuthenticated, user, roleDashboard]);

  const partnerLinks = [
    {
      href: "/verify",
      label: "Verify a Skill Card",
      desc: "Check any Registry ID or QR card status",
    },
    {
      href: "/explore-professions",
      label: "Explore Professions",
      desc: "Browse all recognized craft & repair trades",
    },
    {
      href: "/vendor/dashboard",
      label: t.header?.vendorHub || "Local Vendors & Shops",
      desc: "Manage shop catalogue & trade hours",
    },
    {
      href: "/contractor/dashboard",
      label: t.header?.contractorPro || "Contractor Pro",
      desc: "Crew invitations & site projects",
    },
    {
      href: "/institution/dashboard",
      label: t.header?.institutions || "Training Institutes",
      desc: "Trainee cohorts & skill certificates",
    },
    {
      href: "/about",
      label: t.header?.about || "About KAAMSETU",
      desc: "Mission, zero commission & pilot zones",
    },
  ];

  const activeLocaleMeta = SUPPORTED_LOCALES_METADATA.find((m) => m.code === locale);

  return (
    <header className="sticky top-0 z-50 w-full border-b border-border surface-glass-nav safe-area-top">
      {/* Top Status Bar */}
      <div className="bg-forest text-ivory text-xs py-1.5 px-4 hidden sm:block border-b border-forest-500/25">
        <div className="container mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 min-w-0 truncate">
            <span className="font-semibold text-sand-300 shrink-0">
              {t.header?.bannerTitle || "Direct Worker Recognition Platform"}
            </span>
            <span className="text-ivory/60 hidden md:inline" aria-hidden="true">•</span>
            <span className="text-ivory/85 truncate hidden md:inline">
              {t.header?.bannerSub || "0% Commission on Worker Earnings"}
            </span>
          </div>
          <div className="flex items-center text-ivory/90 text-xs shrink-0">
            <span className="bg-sand/20 text-sand px-2 py-0.5 rounded-xs font-medium">
              {t.header?.controlledNotice || "Dispatch Pilot: Guwahati & Shillong"}
            </span>
          </div>
        </div>
      </div>

      <div className="container mx-auto flex h-16 sm:h-18 items-center justify-between px-3 sm:px-6 lg:px-4 xl:px-6 2xl:px-8 gap-2 xl:gap-3">
        {/* Brand Logo */}
        <Link
          href="/"
          className="flex items-center gap-2 sm:gap-2.5 min-w-0 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background rounded-sm py-1"
        >
          <div className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-sm bg-forest text-sand font-extrabold text-sm border border-forest-700">
            KS
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 sm:gap-2">
              <span className="text-base sm:text-lg xl:text-xl font-bold tracking-tight text-brand-ink leading-none">
                KAAMSETU
              </span>
              <span className="hidden xl:inline-block text-xs font-semibold text-sand-800 dark:text-sand-200 px-1.5 py-0.5 rounded-xs bg-sand/30 dark:bg-sand/15 border border-sand/40 leading-none">
                कामसेतु
              </span>
            </div>
            <p className="text-[10px] sm:text-[11px] font-semibold text-muted-foreground leading-tight mt-0.5 truncate lg:hidden xl:block">
              Skill Identity &amp; Recognition
            </p>
          </div>
        </Link>

        {/* Desktop Navigation Links */}
        <nav aria-label="Primary Navigation" className="hidden lg:flex items-center gap-3 xl:gap-4 2xl:gap-6 text-[13px] xl:text-sm font-semibold text-foreground">
          {primaryNavLinks.map((link) => {
            const isActive = pathname === link.href;
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "transition-colors relative py-2 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xs",
                  isActive
                    ? "text-brand-ink font-bold after:absolute after:bottom-0 after:left-0 after:right-0 after:h-0.5 after:bg-brand-ink"
                    : "text-muted-foreground hover:text-brand-ink"
                )}
              >
                {link.label}
              </Link>
            );
          })}

          {!isAuthenticated && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className={cn(
                    "flex items-center gap-1 transition-colors relative py-2 outline-none cursor-pointer focus-visible:ring-2 focus-visible:ring-ring rounded-xs whitespace-nowrap",
                    partnerLinks.some((p) => pathname === p.href)
                      ? "text-brand-ink font-bold"
                      : "text-muted-foreground hover:text-brand-ink"
                  )}
                >
                  <span>Partners</span>
                  <ChevronDown className="w-3.5 h-3.5 opacity-75" aria-hidden="true" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-64 p-2 shadow-sovereign-md">
                <DropdownMenuLabel className="text-xs font-bold text-muted-foreground px-2 py-1">
                  Partner &amp; Community Portals
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                {partnerLinks.map((p) => (
                  <DropdownMenuItem key={p.href} asChild className="cursor-pointer py-2 px-2.5 rounded-sm">
                    <Link href={p.href} prefetch={false} className="flex flex-col items-start gap-0.5">
                      <span className="font-bold text-xs text-brand-ink">{p.label}</span>
                      <span className="text-xs text-muted-foreground">{p.desc}</span>
                    </Link>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </nav>

        {/* Right Actions & User Menu */}
        <div className="hidden md:flex items-center gap-1.5 xl:gap-2 shrink-0">
          {/* Accessibility: Text Size Toggle */}
          <button
            type="button"
            onClick={() => setTextSize(textSize === "normal" ? "large" : "normal")}
            className={cn(
              "min-h-[44px] min-w-[44px] px-2.5 rounded-sm border text-xs font-bold transition-colors cursor-pointer md:inline-flex lg:hidden xl:inline-flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
              textSize === "large"
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card hover:bg-surface-subtle text-brand-ink"
            )}
            title={textSize === "normal" ? t.accessibility?.textSizeLarge : t.accessibility?.textSizeNormal}
            aria-label={textSize === "normal" ? t.accessibility?.textSizeLarge : t.accessibility?.textSizeNormal}
            aria-pressed={textSize === "large"}
          >
            <span>{textSize === "large" ? "A+" : "A"}</span>
          </button>

          {/* Persistent Light / Dark / System Theme Toggle */}
          <ThemeToggle />

          {/* Language Switcher (All 39 Languages) */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="min-h-[44px] flex items-center gap-1.5 px-2.5 xl:px-3 rounded-sm border border-border bg-card hover:bg-surface-subtle text-xs text-brand-ink font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                aria-label={`${activeLocaleMeta?.nativeName || "English"} (${activeLocaleMeta?.code?.toUpperCase() || "EN"}) — Select language`}
              >
                <Globe className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="font-bold uppercase xl:hidden">
                  {activeLocaleMeta?.code || "EN"}
                </span>
                <span className="hidden xl:inline font-bold">
                  {activeLocaleMeta?.nativeName || "English"}
                </span>
                <ChevronDown className="w-3.5 h-3.5 opacity-70 shrink-0" aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60 max-h-80 overflow-y-auto p-1.5">
              <DropdownMenuLabel className="text-xs font-bold text-muted-foreground px-2 py-1">
                {t.accessibility?.languageSelector || "39 Indian Languages"}
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              {SUPPORTED_LOCALES_METADATA.map((meta) => {
                const isSelected = locale === meta.code;
                return (
                  <DropdownMenuItem
                    key={meta.code}
                    onClick={() => setLocale(meta.code)}
                    className={cn(
                      "text-xs flex items-center justify-between cursor-pointer py-2 px-2.5 rounded-sm",
                      isSelected ? "bg-surface-subtle font-bold text-brand-ink" : "text-foreground"
                    )}
                  >
                    <div className="flex flex-col">
                      <span className="font-bold">{meta.nativeName}</span>
                      <span className="text-[11px] text-muted-foreground">{meta.name}</span>
                    </div>
                    {isSelected && <Check className="w-3.5 h-3.5 text-brand-ink shrink-0 ml-2" aria-hidden="true" />}
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>

          <Button
            variant="outline"
            size="default"
            onClick={() => setIsTranslationDialogOpen(true)}
            className="hidden xl:inline-flex h-11 min-w-[44px] text-xs px-3 py-0"
            title="Open Universal Content & Voice Translator"
            aria-label="Open Universal Content & Voice Translator"
          >
            <Languages className="h-4 w-4 text-brand-ink shrink-0" aria-hidden="true" />
            <span className="hidden 2xl:inline ml-1.5">Translate</span>
          </Button>

          {!isAuthenticated && (
            <Button
              variant="default"
              size="default"
              asChild
              className="h-11 text-xs px-3.5 py-0"
            >
              <Link href="/onboarding">
                <Mic className="mr-1.5 h-4 w-4 text-sand dark:text-primary-foreground shrink-0" aria-hidden="true" />
                <span>{t.header?.register || "Create Profile"}</span>
              </Link>
            </Button>
          )}

          {/* Role-Scoped User Auth Menu */}
          {isAuthenticated && user ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="min-h-[44px] flex items-center gap-2 pl-2 pr-2.5 py-1 rounded-sm border border-border hover:border-border-strong bg-card hover:bg-surface-subtle transition-colors text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                >
                  <div className="w-7 h-7 rounded-sm bg-forest text-ivory font-bold text-xs flex items-center justify-center overflow-hidden shrink-0 border border-forest-600">
                    {user.avatarUrl ? (
                      <Image src={user.avatarUrl} alt={user.fullName} width={28} height={28} unoptimized className="w-full h-full object-cover" />
                    ) : (
                      user.fullName.slice(0, 1)
                    )}
                  </div>
                  <div className="text-left hidden xl:block leading-tight">
                    <div className="font-bold text-brand-ink truncate max-w-[110px]">
                      {user.fullName.split(" ")[0]}
                    </div>
                    <div className="text-[11px] text-muted-foreground capitalize">
                      {user.role}
                    </div>
                  </div>
                  <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" aria-hidden="true" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56 p-2">
                <DropdownMenuLabel className="space-y-1">
                  <div className="font-bold text-brand-ink text-xs">{user.fullName}</div>
                  <div className="text-xs text-muted-foreground font-mono">{user.phone || user.email || "Signed In"}</div>
                  <Badge variant="outline" className="text-[11px] capitalize font-semibold">
                    {user.role}
                  </Badge>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <Link href={roleDashboard.href} className="flex items-center gap-2 py-2">
                    <LayoutDashboard className="w-4 h-4 text-brand-ink" aria-hidden="true" />
                    <span>{roleDashboard.label}</span>
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/account/security" className="flex items-center gap-2 py-2">
                    <ShieldCheck className="w-4 h-4 text-brand-ink" aria-hidden="true" />
                    <span>Account Security &amp; MFA</span>
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/account/privacy" className="flex items-center gap-2 py-2">
                    <Lock className="w-4 h-4 text-brand-ink" aria-hidden="true" />
                    <span>Privacy &amp; Data Rights</span>
                  </Link>
                </DropdownMenuItem>
                {(user.role === "worker" || user.role === "vendor") && (
                  <DropdownMenuItem asChild>
                    <Link href="/onboarding" className="flex items-center gap-2 py-2">
                      <Mic className="w-4 h-4 text-brand-ink" aria-hidden="true" />
                      <span>Update Profile by Voice</span>
                    </Link>
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={logout} className="text-destructive focus:text-destructive flex items-center gap-2 py-2 cursor-pointer">
                  <LogOut className="w-4 h-4" aria-hidden="true" />
                  <span>Sign Out</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <div className="flex items-center gap-1.5">
              <Button
                variant="ghost"
                size="default"
                asChild
                className="h-11 text-xs text-brand-ink font-bold px-3.5 py-0"
              >
                <Link href="/login" prefetch={false}>Sign In</Link>
              </Button>
            </div>
          )}
        </div>

        {/* Mobile / Tablet Hamburger Button */}
        <div className="flex lg:hidden items-center gap-1.5 shrink-0">
          <div className="md:hidden">
            <ThemeToggle />
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-sm border border-border text-brand-ink bg-card hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background transition-colors"
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-navigation"
            aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
          >
            {mobileMenuOpen ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer Menu & Backdrop */}
      {mobileMenuOpen && (
        <>
          <div
            className="fixed inset-0 top-16 z-40 bg-forest-900/55 backdrop-blur-xs lg:hidden"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />

          <div
            ref={mobileMenuRef}
            id="mobile-navigation"
            role="dialog"
            aria-modal="true"
            aria-label="Mobile Navigation Menu"
            className="lg:hidden relative border-t border-border bg-card p-5 space-y-4 shadow-sovereign-lg z-50 max-h-[calc(100dvh-4rem)] overflow-y-auto"
          >
            {user && (
              <div className="p-3 rounded-md bg-surface-subtle border border-border flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-10 h-10 rounded-sm bg-forest text-ivory font-bold text-sm flex items-center justify-center overflow-hidden shrink-0">
                    {user.avatarUrl ? (
                      <Image src={user.avatarUrl} alt={user.fullName} width={40} height={40} unoptimized className="w-full h-full object-cover" />
                    ) : (
                      user.fullName.slice(0, 1)
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-brand-ink truncate">{user.fullName}</div>
                    <div className="text-xs text-muted-foreground capitalize">{user.role}</div>
                  </div>
                </div>
                <Button variant="outline" size="sm" asChild className="min-h-[44px] text-xs shrink-0">
                  <Link href={roleDashboard.href} onClick={() => setMobileMenuOpen(false)}>
                    Open Hub
                  </Link>
                </Button>
              </div>
            )}

            {/* Theme Selector inside Mobile Drawer */}
            <div className="space-y-2">
              <span className="text-xs font-bold text-muted-foreground block">
                Appearance
              </span>
              <ThemeToggle variant="segmented" className="w-full" />
            </div>

            {/* Vernacular & Text Size Controls */}
            <div className="p-3.5 bg-surface-subtle rounded-md border border-border space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                  <Globe className="w-4 h-4 text-brand-ink shrink-0" aria-hidden="true" />
                  <span>Language / भाषा / ভাষা (39 Languages)</span>
                </span>
                <button
                  type="button"
                  onClick={() => setTextSize(textSize === "normal" ? "large" : "normal")}
                  className={cn(
                    "min-h-[44px] min-w-[44px] px-3 rounded-sm border text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    textSize === "large"
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-card text-brand-ink border-border"
                  )}
                  aria-label={textSize === "normal" ? t.accessibility?.textSizeLarge : t.accessibility?.textSizeNormal}
                  aria-pressed={textSize === "large"}
                >
                  {textSize === "large" ? "Text: A+" : "Text: A"}
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-48 overflow-y-auto pr-1 text-xs">
                {SUPPORTED_LOCALES_METADATA.map((meta) => {
                  const isSelected = locale === meta.code;
                  return (
                    <button
                      key={meta.code}
                      type="button"
                      onClick={() => setLocale(meta.code)}
                      className={cn(
                        "min-h-[44px] py-1.5 px-2.5 rounded-sm border text-left font-medium transition-colors flex items-center justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        isSelected
                          ? "bg-primary text-primary-foreground border-primary font-bold"
                          : "bg-card text-foreground border-border hover:bg-surface-elevated"
                      )}
                    >
                      <div className="truncate">
                        <span className="block font-bold">{meta.nativeName}</span>
                        <span className="block text-[11px] opacity-80">{meta.name}</span>
                      </div>
                      {isSelected && <Check className="w-3.5 h-3.5 shrink-0 ml-1" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            </div>

            <nav aria-label="Mobile Menu Navigation" className="flex flex-col space-y-1 text-sm font-medium">
              {primaryNavLinks.map((link) => {
                const isActive = pathname === link.href;
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    aria-current={isActive ? "page" : undefined}
                    onClick={() => setMobileMenuOpen(false)}
                    className={cn(
                      "px-3 min-h-[44px] flex items-center rounded-sm transition-colors text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      isActive
                        ? "bg-surface-subtle text-brand-ink font-bold"
                        : "text-foreground hover:bg-surface-subtle"
                    )}
                  >
                    {link.label}
                  </Link>
                );
              })}

              {!isAuthenticated && (
                <>
                  <span className="text-xs font-bold text-muted-foreground px-3 pt-3 pb-1">
                    Partners &amp; Info
                  </span>
                  {partnerLinks.map((link) => (
                    <Link
                      key={link.href}
                      href={link.href}
                      onClick={() => setMobileMenuOpen(false)}
                      className="px-3 min-h-[44px] py-2 rounded-sm transition-colors text-xs text-foreground hover:bg-surface-subtle flex flex-col justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <div className="font-bold text-brand-ink text-sm">{link.label}</div>
                      <div className="text-xs text-muted-foreground">{link.desc}</div>
                    </Link>
                  ))}
                </>
              )}
            </nav>

            <div className="pt-3 border-t border-divider flex flex-col gap-2.5">
              <Button variant="outline" className="w-full min-h-[44px] justify-center text-sm" asChild>
                <Link href="/find-professionals" onClick={() => setMobileMenuOpen(false)}>
                  <Search className="mr-2 h-4 w-4" aria-hidden="true" />
                  {t.header?.findProfessionals || "Find Professionals"}
                </Link>
              </Button>
              <Button variant="default" className="w-full min-h-[44px] justify-center text-sm" asChild>
                <Link href="/onboarding" onClick={() => setMobileMenuOpen(false)}>
                  <Mic className="mr-2 h-4 w-4 text-sand dark:text-primary-foreground" aria-hidden="true" />
                  {t.header?.register || "Create Profile"}
                </Link>
              </Button>
              {isAuthenticated ? (
                <Button
                  variant="ghost"
                  onClick={() => {
                    logout();
                    setMobileMenuOpen(false);
                  }}
                  className="w-full min-h-[44px] justify-center text-sm text-destructive hover:bg-destructive/10"
                >
                  <LogOut className="mr-2 h-4 w-4" aria-hidden="true" />
                  Sign Out
                </Button>
              ) : (
                <div className="flex flex-col gap-2">
                  <Button variant="outline" className="w-full min-h-[44px] justify-center text-sm font-semibold" asChild>
                    <Link href="/login" prefetch={false} onClick={() => setMobileMenuOpen(false)}>
                      Sign In
                    </Link>
                  </Button>
                  <Button variant="secondary" className="w-full min-h-[44px] justify-center text-sm font-bold" asChild>
                    <Link href="/signup" onClick={() => setMobileMenuOpen(false)}>
                      Sign Up (Verify Mobile)
                    </Link>
                  </Button>
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {isTranslationDialogOpen && (
        <TranslationDialog
          isOpen={isTranslationDialogOpen}
          onClose={() => setIsTranslationDialogOpen(false)}
          title="Universal Content & Spoken Translator"
        />
      )}
    </header>
  );
}
