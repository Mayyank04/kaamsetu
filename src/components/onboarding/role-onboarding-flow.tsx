"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Store,
  Building2,
  Users,
  GraduationCap,
  MapPin,
  ShieldCheck,
  Check,
  AlertCircle,
  ArrowRight,
  ArrowLeft,
  Save,
  RotateCcw,
  Loader2,
  FlaskConical,
  CheckCircle2,
  Eye,
  Phone,
  Plus,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { GeographicAuthorizationService } from "@/lib/geo/geographic-authorization-service";
import { SUPPORTED_LANGUAGES } from "@/schemas/onboarding.schema";
import { UserProfile } from "@/types/auth";
import { useAuth } from "@/lib/auth/use-auth";
import { cn } from "@/lib/utils";

type ManagedRole = "vendor" | "contractor" | "customer" | "institution";

interface RoleOnboardingFlowProps {
  user: UserProfile;
}

const ROLE_META: Record<
  ManagedRole,
  {
    title: string;
    subtitle: string;
    badge: string;
    icon: React.ComponentType<{ className?: string }>;
    dashboardUrl: string;
    dashboardLabel: string;
  }
> = {
  vendor: {
    title: "Set Up Your Shop or Local Stall",
    subtitle:
      "Add your business name, trade category, operating hours, and location so nearby customers can find you with zero platform commission.",
    badge: "Vendor Onboarding",
    icon: Store,
    dashboardUrl: "/vendor/dashboard",
    dashboardLabel: "Vendor Dashboard",
  },
  contractor: {
    title: "Set Up Your Contracting Firm",
    subtitle:
      "Configure your firm name, trades, crew capacity, and operating region to assemble verified worker rosters.",
    badge: "Contractor Onboarding",
    icon: Building2,
    dashboardUrl: "/contractor/dashboard",
    dashboardLabel: "Contractor Dashboard",
  },
  customer: {
    title: "Set Your Location & Service Preferences",
    subtitle:
      "Tell us your city, PIN code, and preferred language so we can show available tradespeople near you.",
    badge: "Customer Onboarding",
    icon: Users,
    dashboardUrl: "/customer/bookings",
    dashboardLabel: "My Bookings",
  },
  institution: {
    title: "Register Your Training Institution",
    subtitle:
      "Link your ITI, polytechnic, skill mission, or guild record to manage cohorts and issue verifiable digital skill credentials.",
    badge: "Institution Onboarding",
    icon: GraduationCap,
    dashboardUrl: "/institution/dashboard",
    dashboardLabel: "Institution Dashboard",
  },
};

const COMMON_TRADES = [
  "Electrical & Solar",
  "Plumbing & Sanitation",
  "Carpentry & Joinery",
  "Masonry & Civil",
  "Welding & Fabrication",
  "Painting & Finishing",
  "AC & Appliance Repair",
  "Tailoring & Handloom",
  "Bamboo & Cane Craft",
  "Two-Wheeler & Auto Repair",
];

const VENDOR_CATEGORIES = [
  { value: "home_repair", label: "Home Repair & Maintenance Services" },
  { value: "fresh_produce", label: "Fresh Produce & Groceries" },
  { value: "street_food", label: "Local Food & Tea Stall" },
  { value: "tailoring_apparel", label: "Tailoring & Textiles" },
  { value: "handicrafts", label: "Handicrafts & Bamboo Goods" },
  { value: "hardware_tools", label: "Hardware, Electrical & Building Supplies" },
  { value: "local_retail", label: "General Local Retail Shop" },
];

export function RoleOnboardingFlow({ user }: RoleOnboardingFlowProps) {
  const router = useRouter();
  const { refreshSession } = useAuth();
  const role = user.role as ManagedRole;
  const meta = ROLE_META[role];
  const Icon = meta.icon;

  const localDraftKey = `kaamsetu_role_onboarding_draft_${user.id}_${role}`;

  // Step 1: Role details | Step 2: Location & PIN | Step 3: Privacy, Consent & Confirm
  const [step, setStep] = React.useState<1 | 2 | 3>(1);
  const [preferredLanguage, setPreferredLanguage] = React.useState("en");

  // Shared Location State
  const [pincode, setPincode] = React.useState("");
  const [stateName, setStateName] = React.useState("");
  const [district, setDistrict] = React.useState("");
  const [city, setCity] = React.useState("");
  const [locality, setLocality] = React.useState("");

  // Vendor State
  const [businessName, setBusinessName] = React.useState("");
  const [ownerName, setOwnerName] = React.useState(user.fullName || "");
  const [primaryCategory, setPrimaryCategory] = React.useState("home_repair");
  const [subcategory, setSubcategory] = React.useState("");
  const [stallType, setStallType] = React.useState<
    "mobile_cart" | "fixed_stall" | "home_workshop" | "kiosk" | "retail_shop" | "other"
  >("fixed_stall");
  const [operatingHours, setOperatingHours] = React.useState("09:00 AM - 07:00 PM");
  const [yearsInBusiness, setYearsInBusiness] = React.useState("3");
  const [deliveryAvailable, setDeliveryAvailable] = React.useState(false);
  const [businessDescription, setBusinessDescription] = React.useState("");

  // Contractor State
  const [companyName, setCompanyName] = React.useState("");
  const [businessType, setBusinessType] = React.useState<
    "proprietorship" | "partnership" | "private_limited" | "llp" | "cooperative"
  >("proprietorship");
  const [crewSize, setCrewSize] = React.useState("10");
  const [yearsOperating, setYearsOperating] = React.useState("4");
  const [gstin, setGstin] = React.useState("");
  const [selectedTrades, setSelectedTrades] = React.useState<string[]>([]);
  const [customTrade, setCustomTrade] = React.useState("");

  // Customer State
  const [displayName, setDisplayName] = React.useState(user.fullName || "");
  const [serviceInterests, setServiceInterests] = React.useState<string[]>([]);
  const [contactPreference, setContactPreference] = React.useState<"phone" | "whatsapp" | "in_app">("phone");

  // Institution State
  const [institutionName, setInstitutionName] = React.useState("");
  const [institutionType, setInstitutionType] = React.useState<
    "vocational_iti" | "state_mission" | "polytechnic" | "ngo" | "guild" | "training_center"
  >("vocational_iti");
  const [accreditationCode, setAccreditationCode] = React.useState("");
  const [contactEmail, setContactEmail] = React.useState(user.email || "");

  // Privacy & Consent State
  const [publicDirectoryVisible, setPublicDirectoryVisible] = React.useState(
    role !== "customer"
  );
  const [allowDirectContact, setAllowDirectContact] = React.useState(true);
  const [consentAccepted, setConsentAccepted] = React.useState(false);

  // Operational State
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [draftStatus, setDraftStatus] = React.useState<"idle" | "saving" | "saved" | "restored">("idle");
  const [isHydrated, setIsHydrated] = React.useState(false);

  const allStates = React.useMemo(() => GeographicAuthorizationService.getAllStates(), []);
  const availableDistricts = React.useMemo(
    () => (stateName ? GeographicAuthorizationService.getDistrictsForState(stateName) : []),
    [stateName]
  );

  const cleanPin = pincode.replace(/\D/g, "");
  const geoStatus = React.useMemo(() => {
    if (cleanPin.length !== 6) return null;
    return GeographicAuthorizationService.validateLocation({
      city,
      state: stateName,
      district,
      pincode: cleanPin,
    });
  }, [city, stateName, district, cleanPin]);

  // Auto-resolve State/District/City when 6-digit PIN is entered
  React.useEffect(() => {
    if (cleanPin.length === 6) {
      const match = GeographicAuthorizationService.lookupPincode(cleanPin);
      if (match?.found) {
        if (!stateName && match.state) setStateName(match.state);
        if (!district && match.district) setDistrict(match.district);
        if (!city && match.suggestedCity) setCity(match.suggestedCity);
      }
    }
  }, [cleanPin, stateName, district, city]);

  const applyDraftPayload = React.useCallback((payload: Record<string, unknown>, savedStep?: number) => {
    if (typeof payload.preferredLanguage === "string") setPreferredLanguage(payload.preferredLanguage);
    if (typeof payload.pincode === "string") setPincode(payload.pincode);
    if (typeof payload.stateName === "string") setStateName(payload.stateName);
    if (typeof payload.district === "string") setDistrict(payload.district);
    if (typeof payload.city === "string") setCity(payload.city);
    if (typeof payload.locality === "string") setLocality(payload.locality);
    if (typeof payload.businessName === "string") setBusinessName(payload.businessName);
    if (typeof payload.ownerName === "string") setOwnerName(payload.ownerName);
    if (typeof payload.primaryCategory === "string") setPrimaryCategory(payload.primaryCategory);
    if (typeof payload.subcategory === "string") setSubcategory(payload.subcategory);
    if (typeof payload.stallType === "string") setStallType(payload.stallType as typeof stallType);
    if (typeof payload.operatingHours === "string") setOperatingHours(payload.operatingHours);
    if (typeof payload.yearsInBusiness === "string") setYearsInBusiness(payload.yearsInBusiness);
    if (typeof payload.deliveryAvailable === "boolean") setDeliveryAvailable(payload.deliveryAvailable);
    if (typeof payload.businessDescription === "string") setBusinessDescription(payload.businessDescription);
    if (typeof payload.companyName === "string") setCompanyName(payload.companyName);
    if (typeof payload.businessType === "string") setBusinessType(payload.businessType as typeof businessType);
    if (typeof payload.crewSize === "string") setCrewSize(payload.crewSize);
    if (typeof payload.yearsOperating === "string") setYearsOperating(payload.yearsOperating);
    if (typeof payload.gstin === "string") setGstin(payload.gstin);
    if (Array.isArray(payload.selectedTrades)) setSelectedTrades(payload.selectedTrades.map(String));
    if (typeof payload.displayName === "string") setDisplayName(payload.displayName);
    if (Array.isArray(payload.serviceInterests)) setServiceInterests(payload.serviceInterests.map(String));
    if (typeof payload.contactPreference === "string") {
      setContactPreference(payload.contactPreference as typeof contactPreference);
    }
    if (typeof payload.institutionName === "string") setInstitutionName(payload.institutionName);
    if (typeof payload.institutionType === "string") {
      setInstitutionType(payload.institutionType as typeof institutionType);
    }
    if (typeof payload.accreditationCode === "string") setAccreditationCode(payload.accreditationCode);
    if (typeof payload.contactEmail === "string") setContactEmail(payload.contactEmail);
    if (typeof payload.publicDirectoryVisible === "boolean") {
      setPublicDirectoryVisible(payload.publicDirectoryVisible);
    }
    if (typeof payload.allowDirectContact === "boolean") {
      setAllowDirectContact(payload.allowDirectContact);
    }
    if (savedStep === 1 || savedStep === 2 || savedStep === 3) {
      setStep(savedStep);
    }
  }, []);

  // Load persistent draft from server first, falling back to localStorage
  React.useEffect(() => {
    let active = true;
    async function restoreDraft() {
      let restored = false;
      try {
        const res = await fetch("/api/onboarding/draft");
        if (res.ok) {
          const json = await res.json();
          if (active && json.success && json.draft && json.draft.role === role) {
            applyDraftPayload(json.draft.payload || {}, json.draft.currentStep);
            setDraftStatus("restored");
            restored = true;
          }
        }
      } catch {
        // Offline fallback handled below
      }

      if (!restored && active && typeof window !== "undefined") {
        try {
          const raw = window.localStorage.getItem(localDraftKey);
          if (raw) {
            const parsed = JSON.parse(raw) as { step?: number; payload?: Record<string, unknown> };
            if (parsed.payload) {
              applyDraftPayload(parsed.payload, parsed.step);
              setDraftStatus("restored");
            }
          }
        } catch {
          // Ignore malformed draft
        }
      }
      if (active) setIsHydrated(true);
    }
    restoreDraft();
    return () => {
      active = false;
    };
  }, [applyDraftPayload, localDraftKey, role]);

  const buildDraftPayload = React.useCallback((): Record<string, unknown> => {
    return {
      preferredLanguage,
      pincode,
      stateName,
      district,
      city,
      locality,
      businessName,
      ownerName,
      primaryCategory,
      subcategory,
      stallType,
      operatingHours,
      yearsInBusiness,
      deliveryAvailable,
      businessDescription,
      companyName,
      businessType,
      crewSize,
      yearsOperating,
      gstin,
      selectedTrades,
      displayName,
      serviceInterests,
      contactPreference,
      institutionName,
      institutionType,
      accreditationCode,
      contactEmail,
      publicDirectoryVisible,
      allowDirectContact,
    };
  }, [
    preferredLanguage,
    pincode,
    stateName,
    district,
    city,
    locality,
    businessName,
    ownerName,
    primaryCategory,
    subcategory,
    stallType,
    operatingHours,
    yearsInBusiness,
    deliveryAvailable,
    businessDescription,
    companyName,
    businessType,
    crewSize,
    yearsOperating,
    gstin,
    selectedTrades,
    displayName,
    serviceInterests,
    contactPreference,
    institutionName,
    institutionType,
    accreditationCode,
    contactEmail,
    publicDirectoryVisible,
    allowDirectContact,
  ]);

  const persistDraftNow = React.useCallback(
    async (explicit = false) => {
      const payload = buildDraftPayload();
      try {
        window.localStorage.setItem(
          localDraftKey,
          JSON.stringify({ step, payload, savedAt: new Date().toISOString() })
        );
      } catch {
        // Ignore storage errors
      }
      if (explicit) setDraftStatus("saving");
      try {
        const res = await fetch("/api/onboarding/draft", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            workflowStyle: "role_guided",
            language: preferredLanguage,
            currentStep: step,
            payload,
          }),
        });
        if (res.ok) {
          setDraftStatus("saved");
        }
      } catch {
        if (explicit) setDraftStatus("saved"); // Safely saved locally even if offline
      }
    },
    [buildDraftPayload, localDraftKey, preferredLanguage, step]
  );

  // Auto-save draft locally immediately & sync to server with debounce
  React.useEffect(() => {
    if (!isHydrated) return;
    const payload = buildDraftPayload();
    try {
      window.localStorage.setItem(
        localDraftKey,
        JSON.stringify({ step, payload, savedAt: new Date().toISOString() })
      );
    } catch {
      // Ignore
    }
    const timer = setTimeout(() => {
      void persistDraftNow(false);
    }, 900);
    return () => clearTimeout(timer);
  }, [isHydrated, buildDraftPayload, localDraftKey, persistDraftNow, step]);

  const handleToggleTrade = (trade: string, target: "trades" | "interests") => {
    if (target === "trades") {
      setSelectedTrades((prev) =>
        prev.includes(trade) ? prev.filter((t) => t !== trade) : [...prev, trade]
      );
    } else {
      setServiceInterests((prev) =>
        prev.includes(trade) ? prev.filter((t) => t !== trade) : [...prev, trade]
      );
    }
  };

  const handleAddCustomTrade = () => {
    const clean = customTrade.trim();
    if (!clean) return;
    if (!selectedTrades.includes(clean)) {
      setSelectedTrades((prev) => [...prev, clean]);
    }
    setCustomTrade("");
  };

  const validateStep1 = (): boolean => {
    const errors: Record<string, string> = {};
    if (role === "vendor") {
      if (businessName.trim().length < 2) errors.businessName = "Enter your shop or business name.";
      if (ownerName.trim().length < 2) errors.ownerName = "Enter the owner name.";
      if (subcategory.trim().length < 2) errors.subcategory = "Specify your goods or service focus.";
      if (operatingHours.trim().length < 3) errors.operatingHours = "Enter your operating hours.";
      const yrs = Number(yearsInBusiness);
      if (Number.isNaN(yrs) || yrs < 0 || yrs > 60) errors.yearsInBusiness = "Enter valid years (0 to 60).";
      if (businessDescription.trim().length < 10) {
        errors.businessDescription = "Describe your shop or services in at least 10 characters.";
      }
    } else if (role === "contractor") {
      if (companyName.trim().length < 2) errors.companyName = "Enter your contracting firm or company name.";
      if (selectedTrades.length === 0) errors.selectedTrades = "Select at least one trade your crew handles.";
      const size = Number(crewSize);
      if (Number.isNaN(size) || size < 1 || size > 5000) errors.crewSize = "Enter a valid crew size (1 to 5000).";
      const yrs = Number(yearsOperating);
      if (Number.isNaN(yrs) || yrs < 0 || yrs > 80) errors.yearsOperating = "Enter valid years operating.";
      const cleanGstin = gstin.trim().toUpperCase();
      if (cleanGstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(cleanGstin)) {
        errors.gstin = "Enter a valid 15-character GSTIN or leave blank.";
      }
    } else if (role === "customer") {
      if (displayName.trim().length < 2) errors.displayName = "Enter your display name.";
    } else if (role === "institution") {
      if (institutionName.trim().length < 3) errors.institutionName = "Enter your official institution name.";
      if (accreditationCode.trim().length < 3) {
        errors.accreditationCode = "Enter your NCVT, NSDC, university, or society registration code.";
      }
      if (selectedTrades.length === 0) {
        errors.selectedTrades = "Select at least one trade trained by your institution.";
      }
      if (contactEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail.trim())) {
        errors.contactEmail = "Enter a valid institutional contact email or leave blank.";
      }
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const validateStep2 = (): boolean => {
    const errors: Record<string, string> = {};
    if (!/^[1-9][0-9]{5}$/.test(cleanPin)) {
      errors.pincode = "Enter a valid 6-digit Indian PIN code (e.g. 781001).";
    }
    if (!stateName.trim()) errors.stateName = "Select your State or Union Territory.";
    if (role !== "customer" && !district.trim()) errors.district = "Select or enter your District.";
    if (city.trim().length < 2) errors.city = "Enter your city or town name.";
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleNext = () => {
    setSubmitError(null);
    if (step === 1 && validateStep1()) {
      setStep(2);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } else if (step === 2 && validateStep2()) {
      setStep(3);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const handleBack = () => {
    setFieldErrors({});
    setSubmitError(null);
    if (step > 1) {
      setStep((prev) => (prev - 1) as 1 | 2 | 3);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const handleClearDraft = async () => {
    try {
      window.localStorage.removeItem(localDraftKey);
    } catch {
      // Ignore
    }
    await fetch("/api/onboarding/draft", { method: "DELETE" }).catch(() => {});
    setStep(1);
    setPincode("");
    setStateName("");
    setDistrict("");
    setCity("");
    setLocality("");
    setBusinessName("");
    setSubcategory("");
    setBusinessDescription("");
    setCompanyName("");
    setGstin("");
    setSelectedTrades([]);
    setServiceInterests([]);
    setInstitutionName("");
    setAccreditationCode("");
    setConsentAccepted(false);
    setFieldErrors({});
    setSubmitError(null);
    setDraftStatus("idle");
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isSubmitting) return;
    setSubmitError(null);

    if (!consentAccepted) {
      setFieldErrors({
        consentAccepted: "Please confirm your onboarding declaration and privacy settings.",
      });
      return;
    }

    setFieldErrors({});
    setIsSubmitting(true);

    const commonConsent = {
      publicDirectoryVisible,
      allowDirectContact,
      voiceConsentGranted: false,
      consentAccepted: true as const,
      preferredLanguage,
    };

    const body =
      role === "vendor"
        ? {
            role: "vendor" as const,
            businessName: businessName.trim(),
            ownerName: ownerName.trim(),
            primaryCategory,
            subcategory: subcategory.trim(),
            stallType,
            operatingHours: operatingHours.trim(),
            yearsInBusiness: Math.max(0, parseInt(yearsInBusiness, 10) || 0),
            city: city.trim(),
            state: stateName.trim(),
            district: district.trim(),
            locality: locality.trim(),
            pincode: cleanPin,
            deliveryAvailable,
            contactPreference: contactPreference === "in_app" ? "phone" : contactPreference,
            businessDescription: businessDescription.trim(),
            ...commonConsent,
          }
        : role === "contractor"
        ? {
            role: "contractor" as const,
            companyName: companyName.trim(),
            businessType,
            primaryTrades: selectedTrades,
            crewSize: Math.max(1, parseInt(crewSize, 10) || 1),
            yearsOperating: Math.max(0, parseInt(yearsOperating, 10) || 0),
            gstin: gstin.trim() || undefined,
            operatingCity: city.trim(),
            operatingState: stateName.trim(),
            district: district.trim(),
            pincode: cleanPin,
            ...commonConsent,
          }
        : role === "customer"
        ? {
            role: "customer" as const,
            displayName: displayName.trim(),
            city: city.trim(),
            state: stateName.trim(),
            district: district.trim(),
            locality: locality.trim(),
            pincode: cleanPin,
            serviceInterests,
            contactPreference,
            ...commonConsent,
          }
        : {
            role: "institution" as const,
            institutionName: institutionName.trim(),
            institutionType,
            accreditationCode: accreditationCode.trim(),
            primaryTrades: selectedTrades,
            contactEmail: contactEmail.trim() || undefined,
            city: city.trim(),
            state: stateName.trim(),
            district: district.trim(),
            pincode: cleanPin,
            ...commonConsent,
          };

    try {
      const res = await fetch("/api/onboarding/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(
          json.error?.message ||
            json.message ||
            "Could not save your onboarding profile right now. Your progress is preserved."
        );
      }

      try {
        window.localStorage.removeItem(localDraftKey);
      } catch {
        // Ignore
      }
      await refreshSession();
      router.push(json.data?.redirectUrl || meta.dashboardUrl);
    } catch (err: unknown) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : "Network error while saving your profile. Your progress is safely preserved — please retry."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const phoneIsSmsVerified = user.phoneVerificationStatus === "sms_verified";
  const phoneIsSandboxVerified = user.phoneVerificationStatus === "sandbox_verified";

  return (
    <div className="w-full max-w-3xl mx-auto px-4 py-8 sm:py-12 space-y-6">
      {/* Header */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-xs bg-surface-subtle border border-border text-brand-ink text-xs font-mono">
            <Icon className="w-3.5 h-3.5" />
            <span>{meta.badge}</span>
          </div>

          {/* Truthful Phone Verification Status */}
          {phoneIsSmsVerified ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xs bg-status-success-bg border border-status-success/30 text-status-success text-xs font-semibold">
              <Check className="w-3.5 h-3.5" />
              <span>Phone verified</span>
            </span>
          ) : phoneIsSandboxVerified ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xs bg-status-warning-bg border border-status-warning/30 text-status-warning text-xs font-semibold">
              <FlaskConical className="w-3.5 h-3.5" />
              <span>Phone verified — Sandbox mode</span>
            </span>
          ) : null}
        </div>

        <h1 className="font-serif text-2xl sm:text-3xl font-bold text-brand-ink tracking-tight">
          {meta.title}
        </h1>
        <p className="text-sm text-muted-foreground leading-relaxed">{meta.subtitle}</p>
      </div>

      {/* Already Completed Banner (allows safe update without blocking dashboard access) */}
      {user.onboardingCompleted && (
        <div className="p-3.5 rounded-sm bg-status-success-bg border border-status-success/30 text-xs text-status-success flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>Your onboarding profile is active. You can update details below or open your dashboard.</span>
          </div>
          <Link
            href={meta.dashboardUrl}
            className="font-semibold underline whitespace-nowrap"
          >
            Go to {meta.dashboardLabel}
          </Link>
        </div>
      )}

      {/* Draft Restored / Saved Notice */}
      {draftStatus === "restored" && (
        <div className="p-3 rounded-sm bg-surface-elevated border border-border text-xs text-brand-ink flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <RotateCcw className="w-4 h-4 shrink-0" />
            <span>Resumed your saved onboarding draft. Your progress is synced automatically.</span>
          </div>
          <button
            type="button"
            onClick={handleClearDraft}
            className="text-xs font-semibold text-destructive underline shrink-0 min-h-[36px] px-2"
          >
            Start Fresh
          </button>
        </div>
      )}

      {/* 3-Step Progress Bar */}
      <nav aria-label="Onboarding steps" className="grid grid-cols-3 gap-2">
        {[
          { num: 1 as const, label: "1. Profile Details" },
          { num: 2 as const, label: "2. Location & PIN" },
          { num: 3 as const, label: "3. Privacy & Confirm" },
        ].map((item) => {
          const isCurrent = step === item.num;
          const isDone = step > item.num;
          return (
            <button
              key={item.num}
              type="button"
              disabled={item.num > step}
              onClick={() => {
                if (item.num < step) setStep(item.num);
              }}
              className={cn(
                "min-h-[44px] px-3 py-2 rounded-sm border text-xs font-semibold text-left flex items-center gap-2 transition-colors",
                isCurrent
                  ? "bg-primary text-primary-foreground border-primary"
                  : isDone
                  ? "bg-surface-subtle text-brand-ink border-border-strong cursor-pointer"
                  : "bg-card text-muted-foreground border-border opacity-70"
              )}
            >
              {isDone ? <Check className="w-3.5 h-3.5 shrink-0" /> : null}
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Main Onboarding Card */}
      <form
        onSubmit={handleSubmit}
        className="bg-card rounded-md border border-border p-5 sm:p-7 shadow-sovereign-sm space-y-6"
      >
        {/* STEP 1: ROLE-SPECIFIC DETAILS */}
        {step === 1 && (
          <div className="space-y-5">
            {/* Preferred Language */}
            <div className="space-y-1.5">
              <Label htmlFor="role-preferred-lang">Preferred Language</Label>
              <Select
                id="role-preferred-lang"
                value={preferredLanguage}
                onChange={(e) => setPreferredLanguage(e.target.value)}
              >
                {SUPPORTED_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.nativeName} ({l.name})
                  </option>
                ))}
              </Select>
            </div>

            {role === "vendor" && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="vendor-business-name">
                      Shop or Business Name <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      id="vendor-business-name"
                      value={businessName}
                      onChange={(e) => setBusinessName(e.target.value)}
                      placeholder="e.g. Brahmaputra Electricals & Repair"
                      aria-invalid={Boolean(fieldErrors.businessName)}
                    />
                    {fieldErrors.businessName && (
                      <p className="text-xs text-destructive">{fieldErrors.businessName}</p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="vendor-owner-name">
                      Owner Full Name <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      id="vendor-owner-name"
                      value={ownerName}
                      onChange={(e) => setOwnerName(e.target.value)}
                      placeholder="Your legal name"
                      aria-invalid={Boolean(fieldErrors.ownerName)}
                    />
                    {fieldErrors.ownerName && (
                      <p className="text-xs text-destructive">{fieldErrors.ownerName}</p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="vendor-category">
                      Primary Category <span className="text-destructive">*</span>
                    </Label>
                    <Select
                      id="vendor-category"
                      value={primaryCategory}
                      onChange={(e) => setPrimaryCategory(e.target.value)}
                    >
                      {VENDOR_CATEGORIES.map((c) => (
                        <option key={c.value} value={c.value}>
                          {c.label}
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="vendor-subcategory">
                      Specialty / Goods Offered <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      id="vendor-subcategory"
                      value={subcategory}
                      onChange={(e) => setSubcategory(e.target.value)}
                      placeholder="e.g. Fan winding, switches, fresh vegetables"
                      aria-invalid={Boolean(fieldErrors.subcategory)}
                    />
                    {fieldErrors.subcategory && (
                      <p className="text-xs text-destructive">{fieldErrors.subcategory}</p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="vendor-stall-type">Setup Type</Label>
                    <Select
                      id="vendor-stall-type"
                      value={stallType}
                      onChange={(e) => setStallType(e.target.value as typeof stallType)}
                    >
                      <option value="fixed_stall">Fixed Market Stall</option>
                      <option value="retail_shop">Retail Shop</option>
                      <option value="home_workshop">Home Workshop</option>
                      <option value="mobile_cart">Mobile Cart / Thela</option>
                      <option value="kiosk">Street Kiosk</option>
                      <option value="other">Other</option>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="vendor-hours">
                      Operating Hours <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      id="vendor-hours"
                      value={operatingHours}
                      onChange={(e) => setOperatingHours(e.target.value)}
                      placeholder="09:00 AM - 07:00 PM"
                      aria-invalid={Boolean(fieldErrors.operatingHours)}
                    />
                    {fieldErrors.operatingHours && (
                      <p className="text-xs text-destructive">{fieldErrors.operatingHours}</p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="vendor-years">
                      Years Operating <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      id="vendor-years"
                      type="number"
                      min={0}
                      max={60}
                      value={yearsInBusiness}
                      onChange={(e) => setYearsInBusiness(e.target.value)}
                      aria-invalid={Boolean(fieldErrors.yearsInBusiness)}
                    />
                    {fieldErrors.yearsInBusiness && (
                      <p className="text-xs text-destructive">{fieldErrors.yearsInBusiness}</p>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="vendor-description">
                    About Your Shop or Services <span className="text-destructive">*</span>
                  </Label>
                  <Textarea
                    id="vendor-description"
                    rows={3}
                    value={businessDescription}
                    onChange={(e) => setBusinessDescription(e.target.value)}
                    placeholder="Describe what customers can buy or repair at your stall, including landmarks if helpful."
                    aria-invalid={Boolean(fieldErrors.businessDescription)}
                  />
                  {fieldErrors.businessDescription && (
                    <p className="text-xs text-destructive">{fieldErrors.businessDescription}</p>
                  )}
                </div>

                <label className="flex items-center gap-2.5 text-sm text-foreground cursor-pointer min-h-[44px]">
                  <input
                    type="checkbox"
                    checked={deliveryAvailable}
                    onChange={(e) => setDeliveryAvailable(e.target.checked)}
                    className="w-4 h-4 rounded-xs border-border-strong"
                  />
                  <span>Local doorstep delivery or home-visit service available</span>
                </label>
              </>
            )}

            {role === "contractor" && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="contractor-company">
                      Company or Contracting Firm Name <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      id="contractor-company"
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      placeholder="e.g. Kamrup Solar & Civil Works"
                      aria-invalid={Boolean(fieldErrors.companyName)}
                    />
                    {fieldErrors.companyName && (
                      <p className="text-xs text-destructive">{fieldErrors.companyName}</p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="contractor-type">Business Structure</Label>
                    <Select
                      id="contractor-type"
                      value={businessType}
                      onChange={(e) => setBusinessType(e.target.value as typeof businessType)}
                    >
                      <option value="proprietorship">Sole Proprietorship</option>
                      <option value="partnership">Partnership Firm</option>
                      <option value="private_limited">Private Limited Company</option>
                      <option value="llp">Limited Liability Partnership (LLP)</option>
                      <option value="cooperative">Worker Cooperative</option>
                    </Select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="contractor-crew">
                      Typical Crew Size <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      id="contractor-crew"
                      type="number"
                      min={1}
                      max={5000}
                      value={crewSize}
                      onChange={(e) => setCrewSize(e.target.value)}
                      aria-invalid={Boolean(fieldErrors.crewSize)}
                    />
                    {fieldErrors.crewSize && (
                      <p className="text-xs text-destructive">{fieldErrors.crewSize}</p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="contractor-years">
                      Years Operating <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      id="contractor-years"
                      type="number"
                      min={0}
                      max={80}
                      value={yearsOperating}
                      onChange={(e) => setYearsOperating(e.target.value)}
                      aria-invalid={Boolean(fieldErrors.yearsOperating)}
                    />
                    {fieldErrors.yearsOperating && (
                      <p className="text-xs text-destructive">{fieldErrors.yearsOperating}</p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="contractor-gstin">GSTIN (Optional)</Label>
                    <Input
                      id="contractor-gstin"
                      value={gstin}
                      onChange={(e) => setGstin(e.target.value.toUpperCase())}
                      placeholder="18AABCU9603R1ZM"
                      maxLength={15}
                      className="font-mono uppercase"
                      aria-invalid={Boolean(fieldErrors.gstin)}
                    />
                    {fieldErrors.gstin && (
                      <p className="text-xs text-destructive">{fieldErrors.gstin}</p>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <Label>
                    Primary Trades Handled <span className="text-destructive">*</span>
                  </Label>
                  <div className="flex flex-wrap gap-2">
                    {COMMON_TRADES.map((trade) => {
                      const active = selectedTrades.includes(trade);
                      return (
                        <button
                          key={trade}
                          type="button"
                          onClick={() => handleToggleTrade(trade, "trades")}
                          className={cn(
                            "min-h-[40px] px-3 py-1.5 rounded-sm border text-xs font-medium transition-colors",
                            active
                              ? "bg-primary text-primary-foreground border-primary"
                              : "bg-surface-elevated text-foreground border-border hover:border-border-strong"
                          )}
                        >
                          {trade}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex gap-2 pt-1">
                    <Input
                      value={customTrade}
                      onChange={(e) => setCustomTrade(e.target.value)}
                      placeholder="Add another trade..."
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleAddCustomTrade();
                        }
                      }}
                    />
                    <Button type="button" variant="outline" onClick={handleAddCustomTrade}>
                      <Plus className="w-4 h-4 mr-1" />
                      Add
                    </Button>
                  </div>
                  {selectedTrades.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {selectedTrades.map((t) => (
                        <span
                          key={t}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-sm bg-surface-subtle border border-border text-xs text-brand-ink font-medium"
                        >
                          {t}
                          <button
                            type="button"
                            onClick={() => handleToggleTrade(t, "trades")}
                            aria-label={`Remove ${t}`}
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  {fieldErrors.selectedTrades && (
                    <p className="text-xs text-destructive">{fieldErrors.selectedTrades}</p>
                  )}
                </div>
              </>
            )}

            {role === "customer" && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="customer-display-name">
                      Your Name <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      id="customer-display-name"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="e.g. Ananya Bora"
                      aria-invalid={Boolean(fieldErrors.displayName)}
                    />
                    {fieldErrors.displayName && (
                      <p className="text-xs text-destructive">{fieldErrors.displayName}</p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="customer-contact-pref">Preferred Contact Method</Label>
                    <Select
                      id="customer-contact-pref"
                      value={contactPreference}
                      onChange={(e) =>
                        setContactPreference(e.target.value as typeof contactPreference)
                      }
                    >
                      <option value="phone">Direct Phone Call</option>
                      <option value="whatsapp">WhatsApp Message</option>
                      <option value="in_app">In-App Booking Updates</option>
                    </Select>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label>Services You Often Need (Optional)</Label>
                  <div className="flex flex-wrap gap-2">
                    {COMMON_TRADES.slice(0, 8).map((trade) => {
                      const active = serviceInterests.includes(trade);
                      return (
                        <button
                          key={trade}
                          type="button"
                          onClick={() => handleToggleTrade(trade, "interests")}
                          className={cn(
                            "min-h-[40px] px-3 py-1.5 rounded-sm border text-xs font-medium transition-colors",
                            active
                              ? "bg-primary text-primary-foreground border-primary"
                              : "bg-surface-elevated text-foreground border-border hover:border-border-strong"
                          )}
                        >
                          {trade}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            {role === "institution" && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="inst-name">
                      Official Institution Name <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      id="inst-name"
                      value={institutionName}
                      onChange={(e) => setInstitutionName(e.target.value)}
                      placeholder="e.g. Government ITI Dispur"
                      aria-invalid={Boolean(fieldErrors.institutionName)}
                    />
                    {fieldErrors.institutionName && (
                      <p className="text-xs text-destructive">{fieldErrors.institutionName}</p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="inst-type">Institution Type</Label>
                    <Select
                      id="inst-type"
                      value={institutionType}
                      onChange={(e) =>
                        setInstitutionType(e.target.value as typeof institutionType)
                      }
                    >
                      <option value="vocational_iti">Vocational ITI</option>
                      <option value="state_mission">State Skill Mission</option>
                      <option value="polytechnic">Polytechnic Institute</option>
                      <option value="ngo">Skill NGO / Foundation</option>
                      <option value="guild">Artisan Guild / Council</option>
                      <option value="training_center">Accredited Training Center</option>
                    </Select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="inst-code">
                      Registration / Accreditation Code <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      id="inst-code"
                      value={accreditationCode}
                      onChange={(e) => setAccreditationCode(e.target.value)}
                      placeholder="e.g. NCVT-AS-2026-041"
                      className="font-mono"
                      aria-invalid={Boolean(fieldErrors.accreditationCode)}
                    />
                    {fieldErrors.accreditationCode && (
                      <p className="text-xs text-destructive">{fieldErrors.accreditationCode}</p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="inst-email">Official Contact Email (Optional)</Label>
                    <Input
                      id="inst-email"
                      type="email"
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                      placeholder="principal@institution.edu.in"
                      aria-invalid={Boolean(fieldErrors.contactEmail)}
                    />
                    {fieldErrors.contactEmail && (
                      <p className="text-xs text-destructive">{fieldErrors.contactEmail}</p>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <Label>
                    Trades Trained & Certified <span className="text-destructive">*</span>
                  </Label>
                  <div className="flex flex-wrap gap-2">
                    {COMMON_TRADES.map((trade) => {
                      const active = selectedTrades.includes(trade);
                      return (
                        <button
                          key={trade}
                          type="button"
                          onClick={() => handleToggleTrade(trade, "trades")}
                          className={cn(
                            "min-h-[40px] px-3 py-1.5 rounded-sm border text-xs font-medium transition-colors",
                            active
                              ? "bg-primary text-primary-foreground border-primary"
                              : "bg-surface-elevated text-foreground border-border hover:border-border-strong"
                          )}
                        >
                          {trade}
                        </button>
                      );
                    })}
                  </div>
                  {fieldErrors.selectedTrades && (
                    <p className="text-xs text-destructive">{fieldErrors.selectedTrades}</p>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {/* STEP 2: LOCATION & PIN VERIFICATION */}
        {step === 2 && (
          <div className="space-y-5">
            <div className="flex items-center gap-2 text-brand-ink">
              <MapPin className="w-4 h-4" />
              <h2 className="text-base font-bold">Location & Operating Region</h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="role-pincode">
                  6-Digit Postal PIN Code <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="role-pincode"
                  inputMode="numeric"
                  maxLength={6}
                  value={pincode}
                  onChange={(e) => setPincode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  placeholder="e.g. 781001"
                  className="font-mono"
                  aria-invalid={Boolean(fieldErrors.pincode)}
                />
                {fieldErrors.pincode && (
                  <p className="text-xs text-destructive">{fieldErrors.pincode}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="role-state">
                  State / Union Territory <span className="text-destructive">*</span>
                </Label>
                <Select
                  id="role-state"
                  value={stateName}
                  onChange={(e) => {
                    setStateName(e.target.value);
                    setDistrict("");
                  }}
                  aria-invalid={Boolean(fieldErrors.stateName)}
                >
                  <option value="">Select State</option>
                  {allStates.map((st) => (
                    <option key={st.code} value={st.name}>
                      {st.name}
                    </option>
                  ))}
                </Select>
                {fieldErrors.stateName && (
                  <p className="text-xs text-destructive">{fieldErrors.stateName}</p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="role-district">
                  District {role !== "customer" && <span className="text-destructive">*</span>}
                </Label>
                {availableDistricts.length > 0 ? (
                  <Select
                    id="role-district"
                    value={district}
                    onChange={(e) => setDistrict(e.target.value)}
                    aria-invalid={Boolean(fieldErrors.district)}
                  >
                    <option value="">Select District</option>
                    {availableDistricts.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <Input
                    id="role-district"
                    value={district}
                    onChange={(e) => setDistrict(e.target.value)}
                    placeholder="e.g. Kamrup Metropolitan"
                    aria-invalid={Boolean(fieldErrors.district)}
                  />
                )}
                {fieldErrors.district && (
                  <p className="text-xs text-destructive">{fieldErrors.district}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="role-city">
                  City / Town <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="role-city"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="e.g. Guwahati"
                  aria-invalid={Boolean(fieldErrors.city)}
                />
                {fieldErrors.city && (
                  <p className="text-xs text-destructive">{fieldErrors.city}</p>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="role-locality">Area / Locality / Landmark (Optional)</Label>
              <Input
                id="role-locality"
                value={locality}
                onChange={(e) => setLocality(e.target.value)}
                placeholder="e.g. Dispur, Beltola, Police Bazar"
              />
            </div>

            {/* Live Controlled Rollout Notice */}
            {geoStatus && (
              <div
                className={cn(
                  "p-3.5 rounded-sm border text-xs leading-relaxed",
                  geoStatus.isDispatchEligible
                    ? "bg-status-success-bg border-status-success/30 text-status-success"
                    : "bg-status-warning-bg border-status-warning/30 text-status-warning"
                )}
              >
                <strong className="block font-semibold">
                  {geoStatus.isDispatchEligible
                    ? "Active Controlled Rollout Zone (Guwahati / Shillong)"
                    : "Nationwide Identity & Account Active — Dispatch Expanding"}
                </strong>
                <p className="mt-1">
                  {geoStatus.isDispatchEligible
                    ? "Live booking and local workforce dispatch are active for this PIN code."
                    : "Your KAAMSETU account and profile work nationwide. Live job dispatch is currently rolling out in Guwahati Urban and Shillong Urban."}
                </p>
              </div>
            )}
          </div>
        )}

        {/* STEP 3: PRIVACY, CONSENT & REVIEW */}
        {step === 3 && (
          <div className="space-y-5">
            <div className="flex items-center gap-2 text-brand-ink">
              <ShieldCheck className="w-4 h-4" />
              <h2 className="text-base font-bold">Review, Privacy Controls & Confirmation</h2>
            </div>

            {/* Summary Table */}
            <div className="rounded-sm border border-border bg-surface-elevated divide-y divide-divider text-sm">
              <div className="p-3.5 flex items-center justify-between gap-2">
                <div>
                  <span className="text-xs text-muted-foreground block">Account & Role</span>
                  <strong className="text-foreground">
                    {role === "vendor"
                      ? businessName
                      : role === "contractor"
                      ? companyName
                      : role === "institution"
                      ? institutionName
                      : displayName}
                  </strong>
                  <span className="text-xs text-muted-foreground ml-2 capitalize">({role})</span>
                </div>
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="text-xs font-semibold text-brand-ink underline min-h-[36px] px-2"
                >
                  Edit
                </button>
              </div>

              <div className="p-3.5 flex items-center justify-between gap-2">
                <div>
                  <span className="text-xs text-muted-foreground block">Location</span>
                  <span className="text-foreground font-medium">
                    {[locality, city, district, stateName].filter(Boolean).join(", ")} —{" "}
                    <span className="font-mono">{cleanPin}</span>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="text-xs font-semibold text-brand-ink underline min-h-[36px] px-2"
                >
                  Edit
                </button>
              </div>

              {(role === "contractor" || role === "institution") && selectedTrades.length > 0 && (
                <div className="p-3.5">
                  <span className="text-xs text-muted-foreground block mb-1.5">Trades</span>
                  <div className="flex flex-wrap gap-1.5">
                    {selectedTrades.map((t) => (
                      <span
                        key={t}
                        className="px-2 py-0.5 rounded-xs bg-surface-subtle border border-border text-xs text-brand-ink"
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Granular Privacy Controls */}
            <div className="space-y-3 rounded-sm border border-border p-4 bg-background">
              <div className="text-xs font-bold uppercase tracking-wide text-brand-ink">
                Privacy & Visibility Preferences
              </div>

              {role !== "customer" && (
                <label className="flex items-start gap-3 cursor-pointer text-sm">
                  <input
                    type="checkbox"
                    checked={publicDirectoryVisible}
                    onChange={(e) => setPublicDirectoryVisible(e.target.checked)}
                    className="mt-1 w-4 h-4 rounded-xs border-border-strong"
                  />
                  <span>
                    <span className="font-medium text-foreground flex items-center gap-1.5">
                      <Eye className="w-3.5 h-3.5 text-brand-ink" />
                      Make profile discoverable in public directory
                    </span>
                    <span className="text-xs text-muted-foreground block mt-0.5">
                      You can switch visibility to private at any time from your dashboard.
                    </span>
                  </span>
                </label>
              )}

              <label className="flex items-start gap-3 cursor-pointer text-sm">
                <input
                  type="checkbox"
                  checked={allowDirectContact}
                  onChange={(e) => setAllowDirectContact(e.target.checked)}
                  className="mt-1 w-4 h-4 rounded-xs border-border-strong"
                />
                <span>
                  <span className="font-medium text-foreground flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-brand-ink" />
                    Allow booking updates on my verified mobile number
                  </span>
                  <span className="text-xs text-muted-foreground block mt-0.5">
                    Phone OTP verifies reachability only; government ID or trade certificates are verified separately.
                  </span>
                </span>
              </label>
            </div>

            {/* Permanent Zero Commission Guarantee */}
            <div className="p-3.5 rounded-sm bg-surface-subtle border border-border text-xs text-foreground leading-relaxed">
              <strong className="text-brand-ink">Zero Commission Guarantee:</strong> KAAMSETU charges{" "}
              <span className="font-mono font-semibold">₹0.00</span> platform commission on artisan wages.
            </div>

            {/* Mandatory Onboarding Consent Checkbox */}
            <div className="space-y-1.5">
              <label
                htmlFor="role-onboarding-consent"
                className="flex items-start gap-2.5 cursor-pointer text-xs text-foreground leading-relaxed"
              >
                <input
                  id="role-onboarding-consent"
                  type="checkbox"
                  checked={consentAccepted}
                  onChange={(e) => {
                    setConsentAccepted(e.target.checked);
                    if (fieldErrors.consentAccepted) {
                      setFieldErrors((prev) => ({ ...prev, consentAccepted: "" }));
                    }
                  }}
                  className="mt-0.5 w-4 h-4 rounded-xs border-border-strong"
                />
                <span>
                  I confirm that the information entered above is accurate and agree to the{" "}
                  <Link href="/terms" target="_blank" className="font-semibold text-brand-ink underline">
                    Terms of Service
                  </Link>{" "}
                  and{" "}
                  <Link href="/privacy" target="_blank" className="font-semibold text-brand-ink underline">
                    Privacy Policy
                  </Link>
                  .
                </span>
              </label>
              {fieldErrors.consentAccepted && (
                <p role="alert" className="text-xs text-destructive font-medium">
                  {fieldErrors.consentAccepted}
                </p>
              )}
            </div>
          </div>
        )}

        {/* Recoverable Network / Save Error Alert with One-Click Retry */}
        {submitError && (
          <div
            role="alert"
            className="p-4 rounded-sm bg-destructive/10 border border-destructive/30 text-xs text-destructive space-y-2.5"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-semibold">Unable to complete onboarding right now</p>
                <p>{submitError}</p>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleSubmit()}
              disabled={isSubmitting}
              className="border-destructive/40 text-destructive"
            >
              <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
              Retry & Finish Onboarding
            </Button>
          </div>
        )}

        {/* Footer Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-divider">
          <div className="flex items-center gap-2">
            {step > 1 && (
              <Button type="button" variant="outline" onClick={handleBack} disabled={isSubmitting}>
                <ArrowLeft className="w-4 h-4 mr-1.5" />
                Back
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              onClick={() => void persistDraftNow(true)}
              disabled={isSubmitting || draftStatus === "saving"}
              className="text-muted-foreground"
            >
              <Save className="w-4 h-4 mr-1.5" />
              {draftStatus === "saving"
                ? "Saving..."
                : draftStatus === "saved"
                ? "Progress Saved"
                : "Save Draft"}
            </Button>
          </div>

          {step < 3 ? (
            <Button type="button" onClick={handleNext}>
              <span>Continue</span>
              <ArrowRight className="w-4 h-4 ml-1.5" />
            </Button>
          ) : (
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                  <span>Completing Setup...</span>
                </>
              ) : (
                <>
                  <span>Complete Onboarding</span>
                  <ArrowRight className="w-4 h-4 ml-1.5" />
                </>
              )}
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}
