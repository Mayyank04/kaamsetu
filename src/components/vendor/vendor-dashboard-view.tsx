"use client";

import * as React from "react";
import Link from "next/link";
import Image from "next/image";
import {
  VendorAvailabilityStatus,
  VendorDashboardData,
  VendorEnquiry,
  VendorMediaAsset,
  VendorNotificationPreferences,
  VendorProductItem,
  VendorServiceItem,
} from "@/types/vendor";
import { INDIAN_BUSINESS_CATEGORIES } from "@/lib/taxonomy/business-categories";
import { DynamicVendorForm } from "@/components/vendor/dynamic-vendor-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { EmptyState } from "@/components/ui/empty-state";
import { toast } from "sonner";
import {
  Store,
  Briefcase,
  Inbox,
  Image as ImageIcon,
  MapPin,
  Settings,
  RefreshCw,
  Edit3,
  ExternalLink,
  Plus,
  Trash2,
  ShieldCheck,
  Upload,
  CheckCircle2,
  XCircle,
  Clock,
  Lock,
} from "lucide-react";

type VendorTab =
  | "overview"
  | "services"
  | "enquiries"
  | "media"
  | "availability"
  | "settings";

interface VendorDashboardViewProps {
  initialData: VendorDashboardData | null;
}

const AVAILABILITY_LABELS: Record<VendorAvailabilityStatus, string> = {
  open_today: "Open Today",
  by_appointment: "By Appointment",
  closed_today: "Closed Today",
  temporarily_paused: "Temporarily Paused",
};

const ENQUIRY_STATUS_VARIANT: Record<
  VendorEnquiry["status"],
  "verified" | "info" | "provisional" | "outline" | "destructive"
> = {
  new: "provisional",
  accepted: "info",
  scheduled: "info",
  completed: "verified",
  declined: "destructive",
  cancelled: "outline",
};

export function VendorDashboardView({ initialData }: VendorDashboardViewProps) {
  const [dashboard, setDashboard] = React.useState<VendorDashboardData | null>(initialData);
  const [activeTab, setActiveTab] = React.useState<VendorTab>("overview");
  const [isEditingFull, setIsEditingFull] = React.useState(!initialData?.vendor);
  const [isRefreshing, setIsRefreshing] = React.useState(false);

  // Quick services & offerings state
  const [newSvcName, setNewSvcName] = React.useState("");
  const [newSvcPrice, setNewSvcPrice] = React.useState("");
  const [newSvcType, setNewSvcType] = React.useState<VendorServiceItem["priceType"]>("fixed");
  const [newSvcDuration, setNewSvcDuration] = React.useState("1-2 hours");
  const [newProdName, setNewProdName] = React.useState("");
  const [newProdPrice, setNewProdPrice] = React.useState("");
  const [newProdUnit, setNewProdUnit] = React.useState("piece");
  const [savingOfferings, setSavingOfferings] = React.useState(false);

  // Enquiries response state
  const [noteByEnquiryId, setNoteByEnquiryId] = React.useState<Record<string, string>>({});
  const [updatingEnquiryId, setUpdatingEnquiryId] = React.useState<string | null>(null);

  // Media upload state
  const [mediaKind, setMediaKind] = React.useState<VendorMediaAsset["kind"]>("storefront");
  const [mediaCaption, setMediaCaption] = React.useState("");
  const [uploadingMedia, setUploadingMedia] = React.useState(false);
  const [deletingAssetId, setDeletingAssetId] = React.useState<string | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  // Availability & service area form state
  const vendor = dashboard?.vendor || null;
  const [availability, setAvailability] = React.useState<VendorAvailabilityStatus>(
    vendor?.availability || "open_today"
  );
  const [operatingHours, setOperatingHours] = React.useState(
    vendor?.operatingHours || "09:00 AM - 07:00 PM"
  );
  const [serviceRadiusKm, setServiceRadiusKm] = React.useState(
    String(vendor?.serviceRadiusKm ?? 15)
  );
  const [serviceAreasText, setServiceAreasText] = React.useState(
    (vendor?.serviceAreas || []).join(", ")
  );
  const [deliveryAvailable, setDeliveryAvailable] = React.useState(
    Boolean(vendor?.deliveryAvailable)
  );
  const [savingAvailability, setSavingAvailability] = React.useState(false);

  // Privacy, Notifications & Account settings state
  const [isPublished, setIsPublished] = React.useState(vendor?.isPublished ?? true);
  const [showPhonePublicly, setShowPhonePublicly] = React.useState(
    vendor?.showPhonePublicly ?? true
  );
  const [showAddressPublicly, setShowAddressPublicly] = React.useState(
    vendor?.showAddressPublicly ?? true
  );
  const [allowDirectContact, setAllowDirectContact] = React.useState(
    vendor?.allowDirectContact ?? true
  );
  const [notifPrefs, setNotifPrefs] = React.useState<VendorNotificationPreferences>(
    vendor?.notificationPreferences || {
      newEnquiries: true,
      bookingUpdates: true,
      verificationUpdates: true,
      dailySummary: false,
      preferredChannel: "in_app",
    }
  );
  const [contactPhone, setContactPhone] = React.useState(vendor?.businessPhone || "");
  const [contactEmail, setContactEmail] = React.useState(vendor?.email || "");
  const [licenseRef, setLicenseRef] = React.useState(vendor?.licenseNumber || "");
  const [savingSettings, setSavingSettings] = React.useState(false);

  const syncLocalControls = React.useCallback((next: VendorDashboardData | null) => {
    const v = next?.vendor;
    if (!v) return;
    setAvailability(v.availability || "open_today");
    setOperatingHours(v.operatingHours || "");
    setServiceRadiusKm(String(v.serviceRadiusKm ?? 15));
    setServiceAreasText((v.serviceAreas || []).join(", "));
    setDeliveryAvailable(Boolean(v.deliveryAvailable));
    setIsPublished(Boolean(v.isPublished));
    setShowPhonePublicly(Boolean(v.showPhonePublicly));
    setShowAddressPublicly(Boolean(v.showAddressPublicly));
    setAllowDirectContact(Boolean(v.allowDirectContact));
    setNotifPrefs(
      v.notificationPreferences || {
        newEnquiries: true,
        bookingUpdates: true,
        verificationUpdates: true,
        dailySummary: false,
        preferredChannel: "in_app",
      }
    );
    setContactPhone(v.businessPhone || "");
    setContactEmail(v.email || "");
    setLicenseRef(v.licenseNumber || "");
  }, []);

  const refreshDashboard = React.useCallback(async () => {
    setIsRefreshing(true);
    try {
      const res = await fetch("/api/vendor/profile", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Failed to refresh vendor dashboard.");
      if (json.data) {
        setDashboard(json.data);
        syncLocalControls(json.data);
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not refresh business data.");
    } finally {
      setIsRefreshing(false);
    }
  }, [syncLocalControls]);

  const patchVendorSettings = async (
    payload: Record<string, unknown>,
    successMsg: string
  ) => {
    const res = await fetch("/api/vendor/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.error?.message || json.error || "Update failed.");
    }
    toast.success(successMsg);
    await refreshDashboard();
  };

  // ── Full Onboarding / Edit Form View ───────────────────────────────────────
  if (isEditingFull || !vendor) {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 pb-24 sm:pb-12 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-brand-ink tracking-tight">
              {vendor ? "Edit Business Profile" : "Set Up Your Local Business Profile"}
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              Add accurate trade, service area, and operating details. KAAMSETU charges ₹0.00 commission.
            </p>
          </div>
          {vendor && (
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsEditingFull(false)}
              className="min-h-[44px] self-start sm:self-center"
            >
              Back to Dashboard
            </Button>
          )}
        </div>

        <DynamicVendorForm
          initialData={vendor}
          onSuccess={async () => {
            setIsEditingFull(false);
            await refreshDashboard();
          }}
        />
      </div>
    );
  }

  const enquiries = dashboard?.enquiries || [];
  const mediaAssets = dashboard?.mediaAssets || [];
  const metrics = dashboard!.metrics;
  const verification = dashboard!.verificationSummary;
  const categoryObj = INDIAN_BUSINESS_CATEGORIES.find((c) => c.code === vendor.primaryCategory);
  const subcategoryObj = categoryObj?.subcategories.find((s) => s.code === vendor.subcategory);

  // ── Handlers ───────────────────────────────────────────────────────────────
  const handleAddService = async (e: React.FormEvent) => {
    e.preventDefault();
    const priceNum = Number(newSvcPrice);
    if (!newSvcName.trim() || Number.isNaN(priceNum) || priceNum < 0) {
      toast.error("Enter a valid service name and price.");
      return;
    }
    setSavingOfferings(true);
    try {
      const nextServices: VendorServiceItem[] = [
        ...(vendor.servicesCatalog || []),
        {
          id: `svc-${Date.now()}`,
          name: newSvcName.trim(),
          price: priceNum,
          priceType: newSvcType,
          durationEstimate: newSvcDuration.trim() || undefined,
        },
      ];
      await patchVendorSettings({ servicesCatalog: nextServices }, "Service added.");
      setNewSvcName("");
      setNewSvcPrice("");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not add service.");
    } finally {
      setSavingOfferings(false);
    }
  };

  const handleRemoveService = async (id: string) => {
    setSavingOfferings(true);
    try {
      const nextServices = (vendor.servicesCatalog || []).filter((s) => s.id !== id);
      await patchVendorSettings({ servicesCatalog: nextServices }, "Service removed.");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not remove service.");
    } finally {
      setSavingOfferings(false);
    }
  };

  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const priceNum = Number(newProdPrice);
    if (!newProdName.trim() || Number.isNaN(priceNum) || priceNum < 0) {
      toast.error("Enter a valid offering name and price.");
      return;
    }
    setSavingOfferings(true);
    try {
      const nextProducts: VendorProductItem[] = [
        ...(vendor.productCatalog || []),
        {
          id: `item-${Date.now()}`,
          name: newProdName.trim(),
          price: priceNum,
          unit: newProdUnit.trim() || "piece",
          inStock: true,
        },
      ];
      await patchVendorSettings({ productCatalog: nextProducts }, "Offering added.");
      setNewProdName("");
      setNewProdPrice("");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not add offering.");
    } finally {
      setSavingOfferings(false);
    }
  };

  const handleRemoveProduct = async (id: string) => {
    setSavingOfferings(true);
    try {
      const nextProducts = (vendor.productCatalog || []).filter((p) => p.id !== id);
      await patchVendorSettings({ productCatalog: nextProducts }, "Offering removed.");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not remove offering.");
    } finally {
      setSavingOfferings(false);
    }
  };

  const handleEnquiryAction = async (
    enquiryId: string,
    action: "accept" | "schedule" | "complete" | "decline"
  ) => {
    setUpdatingEnquiryId(enquiryId);
    try {
      const res = await fetch(`/api/vendor/enquiries/${enquiryId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          responseNote: noteByEnquiryId[enquiryId]?.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Could not update enquiry.");
      toast.success(json.message || "Enquiry status updated.");
      await refreshDashboard();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Enquiry update failed.");
    } finally {
      setUpdatingEnquiryId(null);
    }
  };

  const handleUploadMedia = async (e: React.FormEvent) => {
    e.preventDefault();
    const file = fileInputRef.current?.files?.[0];
    if (!file) {
      toast.error("Select a JPG, PNG, or WEBP photo first.");
      return;
    }
    setUploadingMedia(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("kind", mediaKind);
      if (mediaCaption.trim()) fd.append("caption", mediaCaption.trim());

      const res = await fetch("/api/vendor/media", { method: "POST", body: fd });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Photo upload failed.");
      toast.success("Storefront photo verified and uploaded.");
      setMediaCaption("");
      if (fileInputRef.current) fileInputRef.current.value = "";
      await refreshDashboard();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not upload photo.");
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleDeleteMedia = async (assetId: string) => {
    setDeletingAssetId(assetId);
    try {
      const res = await fetch(`/api/vendor/media?assetId=${encodeURIComponent(assetId)}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || "Delete failed.");
      toast.success("Photo removed.");
      await refreshDashboard();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not remove photo.");
    } finally {
      setDeletingAssetId(null);
    }
  };

  const handleSaveAvailability = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAvailability(true);
    try {
      await patchVendorSettings(
        {
          availability,
          operatingHours: operatingHours.trim(),
          serviceRadiusKm: Math.max(1, Math.min(100, Number(serviceRadiusKm) || 15)),
          serviceAreas: serviceAreasText
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          deliveryAvailable,
        },
        "Availability and service area updated."
      );
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not save availability.");
    } finally {
      setSavingAvailability(false);
    }
  };

  const handleSavePrivacyAndSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      await patchVendorSettings(
        {
          isPublished,
          showPhonePublicly,
          showAddressPublicly,
          allowDirectContact,
          notificationPreferences: notifPrefs,
          businessPhone: contactPhone.trim(),
          email: contactEmail.trim() || null,
          licenseNumber: licenseRef.trim() || null,
        },
        "Privacy, notifications, and business settings saved."
      );
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not save settings.");
    } finally {
      setSavingSettings(false);
    }
  };

  const tabs: Array<{ id: VendorTab; label: string; icon: React.ReactNode }> = [
    { id: "overview", label: "Overview", icon: <Store className="w-4 h-4" aria-hidden="true" /> },
    {
      id: "services",
      label: `Services (${metrics.servicesCount + metrics.productsCount})`,
      icon: <Briefcase className="w-4 h-4" aria-hidden="true" />,
    },
    {
      id: "enquiries",
      label: `Enquiries (${metrics.totalEnquiries})`,
      icon: <Inbox className="w-4 h-4" aria-hidden="true" />,
    },
    {
      id: "media",
      label: `Media (${metrics.mediaCount})`,
      icon: <ImageIcon className="w-4 h-4" aria-hidden="true" />,
    },
    {
      id: "availability",
      label: "Service Area",
      icon: <MapPin className="w-4 h-4" aria-hidden="true" />,
    },
    {
      id: "settings",
      label: "Privacy & Settings",
      icon: <Settings className="w-4 h-4" aria-hidden="true" />,
    },
  ];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 pb-24 sm:pb-12 space-y-6">
      {/* Header Bar */}
      <header className="rounded-md border border-border bg-card p-5 sm:p-6 shadow-sovereign-xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={verification.badgeVariant} className="text-xs font-mono">
                {verification.label}
              </Badge>
              <Badge
                variant={vendor.isPublished ? "verified" : "outline"}
                className="text-xs font-mono"
              >
                {vendor.isPublished ? "PUBLIC LISTING ON" : "PRIVATE / HIDDEN"}
              </Badge>
              <Badge variant="outline" className="text-xs font-mono">
                {AVAILABILITY_LABELS[vendor.availability]}
              </Badge>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-brand-ink tracking-tight break-words">
              {vendor.businessName}
            </h1>
            <p className="text-sm text-muted-foreground">
              {categoryObj?.name || vendor.primaryCategory}
              {subcategoryObj ? ` · ${subcategoryObj.name}` : ""}
              {" · "}
              {vendor.locality ? `${vendor.locality}, ` : ""}
              {vendor.city}, {vendor.state} ({vendor.pincode})
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={refreshDashboard}
              disabled={isRefreshing}
              className="min-h-[44px]"
            >
              <RefreshCw
                className={`w-4 h-4 mr-1.5 ${isRefreshing ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              Refresh
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsEditingFull(true)}
              className="min-h-[44px]"
            >
              <Edit3 className="w-4 h-4 mr-1.5" aria-hidden="true" />
              Edit Profile
            </Button>
            {vendor.isPublished && (
              <Button asChild size="sm" className="min-h-[44px]">
                <Link href={`/vendor/${vendor.slug}`}>
                  <ExternalLink className="w-4 h-4 mr-1.5" aria-hidden="true" />
                  Public Page
                </Link>
              </Button>
            )}
          </div>
        </div>
      </header>

      {/* Accessible Horizontal Tab Bar */}
      <nav
        aria-label="Vendor workspace sections"
        className="flex overflow-x-auto gap-1.5 rounded-md border border-border bg-surface-subtle p-1.5"
      >
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 whitespace-nowrap rounded-sm px-3.5 min-h-[44px] text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                active
                  ? "bg-card text-brand-ink border border-border shadow-sovereign-xs font-semibold"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* ===================================================================== */}
      {/* TAB 1: OVERVIEW & REAL BUSINESS ACTIVITY                              */}
      {/* ===================================================================== */}
      {activeTab === "overview" && (
        <section className="space-y-6" aria-label="Business activity overview">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-md border border-border bg-card p-5 space-y-1">
              <span className="text-xs font-mono uppercase text-muted-foreground">
                New Enquiries
              </span>
              <p className="text-3xl font-bold text-brand-ink tabular-nums">
                {metrics.newEnquiries}
              </p>
              <p className="text-xs text-muted-foreground">
                {metrics.activeEnquiries} accepted/scheduled · {metrics.completedEnquiries} completed
              </p>
            </div>

            <div className="rounded-md border border-border bg-card p-5 space-y-1">
              <span className="text-xs font-mono uppercase text-muted-foreground">
                Services &amp; Offerings
              </span>
              <p className="text-3xl font-bold text-brand-ink tabular-nums">
                {metrics.servicesCount + metrics.productsCount}
              </p>
              <p className="text-xs text-muted-foreground">
                {metrics.servicesCount} {metrics.servicesCount === 1 ? "service" : "services"} ·{" "}
                {metrics.productsCount} {metrics.productsCount === 1 ? "local item" : "local items"} ·{" "}
                {metrics.mediaCount} {metrics.mediaCount === 1 ? "photo" : "photos"}
              </p>
            </div>

            <div className="rounded-md border border-border bg-card p-5 space-y-1">
              <span className="text-xs font-mono uppercase text-muted-foreground">
                Profile Completeness
              </span>
              <p className="text-3xl font-bold text-brand-ink tabular-nums">
                {metrics.profileCompletion}%
              </p>
              <p className="text-xs text-muted-foreground">
                {vendor.isPublished ? "Discoverable locally" : "Hidden from public"}
              </p>
            </div>

            <div className="rounded-md border border-border bg-card p-5 space-y-1">
              <span className="text-xs font-mono uppercase text-muted-foreground">
                Platform Commission
              </span>
              <p className="text-3xl font-bold text-brand-ink tabular-nums">₹0.00</p>
              <p className="text-xs text-status-success font-medium">
                Permanent 0.00% commission rule
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Honest Business Verification Status */}
            <div className="rounded-md border border-border bg-card p-5 sm:p-6 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-bold text-brand-ink">Business Verification Status</h2>
                <Badge variant={verification.badgeVariant} className="text-xs">
                  {verification.label}
                </Badge>
              </div>
              <p className="text-sm text-muted-foreground leading-relaxed">
                {verification.description}
              </p>
              <div className="rounded-sm border border-border bg-surface-elevated p-3.5 text-xs text-muted-foreground space-y-1">
                <p>
                  <strong className="text-foreground">Owner:</strong> {vendor.ownerName || dashboard?.accountInfo.fullName}
                </p>
                <p>
                  <strong className="text-foreground">Operating Hours:</strong> {vendor.operatingHours || "Not specified"}
                </p>
                <p>
                  <strong className="text-foreground">Service Coverage:</strong> {vendor.serviceRadiusKm} km around {vendor.city}
                  {vendor.serviceAreas.length > 0 ? ` (${vendor.serviceAreas.join(", ")})` : ""}
                </p>
              </div>
            </div>

            {/* Recent Enquiries Snapshot */}
            <div className="rounded-md border border-border bg-card p-5 sm:p-6 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-bold text-brand-ink">Recent Customer Enquiries</h2>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setActiveTab("enquiries")}
                  className="min-h-[44px]"
                >
                  Open Inbox ({enquiries.length})
                </Button>
              </div>
              {enquiries.length === 0 ? (
                <p className="text-sm text-muted-foreground py-4">
                  No customer enquiries yet. Share your public business link or keep your operating hours up to date.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {enquiries.slice(0, 3).map((enq) => (
                    <div
                      key={enq.id}
                      className="rounded-sm border border-border bg-surface-elevated p-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-foreground truncate">
                          {enq.serviceOrItemName}
                        </p>
                        <p className="text-xs text-muted-foreground truncate">
                          {enq.customerName} · {enq.locationCity} ({enq.locationPincode})
                        </p>
                      </div>
                      <Badge variant={ENQUIRY_STATUS_VARIANT[enq.status]} className="text-xs shrink-0">
                        {enq.status}
                      </Badge>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: SERVICES & LOCAL OFFERINGS                                     */}
      {/* ===================================================================== */}
      {activeTab === "services" && (
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6" aria-label="Services and offerings">
          {/* Services */}
          <div className="rounded-md border border-border bg-card p-5 sm:p-6 space-y-4">
            <div>
              <h2 className="text-lg font-bold text-brand-ink">
                Services &amp; Labor Rates ({vendor.servicesCatalog.length})
              </h2>
              <p className="text-xs text-muted-foreground">
                Add clear rates for repairs, tailoring, installations, or consultations.
              </p>
            </div>

            <form onSubmit={handleAddService} className="space-y-3 rounded-sm border border-border bg-surface-subtle p-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <Input
                  aria-label="Service title"
                  required
                  value={newSvcName}
                  onChange={(e) => setNewSvcName(e.target.value)}
                  placeholder="e.g. Blouse Stitching & Alteration"
                />
                <Input
                  aria-label="Service rate in INR"
                  type="number"
                  min={0}
                  required
                  value={newSvcPrice}
                  onChange={(e) => setNewSvcPrice(e.target.value)}
                  placeholder="Rate in ₹"
                />
                <select
                  aria-label="Service pricing basis"
                  value={newSvcType}
                  onChange={(e) => setNewSvcType(e.target.value as VendorServiceItem["priceType"])}
                  className="min-h-[44px] px-3 rounded-sm border border-border-strong bg-card text-foreground text-sm"
                >
                  <option value="fixed">Fixed rate</option>
                  <option value="starting_from">Starting from</option>
                  <option value="per_hour">Per hour</option>
                  <option value="per_day">Per day</option>
                  <option value="per_unit">Per unit</option>
                </select>
                <Input
                  aria-label="Estimated duration"
                  value={newSvcDuration}
                  onChange={(e) => setNewSvcDuration(e.target.value)}
                  placeholder="Duration (e.g. 2 hours)"
                />
              </div>
              <Button type="submit" disabled={savingOfferings} className="min-h-[44px]">
                <Plus className="w-4 h-4 mr-1.5" aria-hidden="true" />
                Add Service
              </Button>
            </form>

            {vendor.servicesCatalog.length === 0 ? (
              <EmptyState
                icon={<Briefcase className="w-6 h-6" aria-hidden="true" />}
                title="No services listed yet"
                description="Add your core services and transparent rates so local customers know what you offer."
              />
            ) : (
              <div className="space-y-2.5">
                {vendor.servicesCatalog.map((svc) => (
                  <div
                    key={svc.id}
                    className="rounded-sm border border-border bg-surface-elevated p-3.5 flex items-center justify-between gap-3"
                  >
                    <div>
                      <p className="font-semibold text-sm text-foreground">{svc.name}</p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        ₹{svc.price} ({svc.priceType.replace("_", " ")})
                        {svc.durationEstimate ? ` · ${svc.durationEstimate}` : ""}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={savingOfferings}
                      onClick={() => handleRemoveService(svc.id)}
                      className="min-h-[44px]"
                      aria-label={`Remove ${svc.name}`}
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Local Goods / Offerings */}
          <div className="rounded-md border border-border bg-card p-5 sm:p-6 space-y-4">
            <div>
              <h2 className="text-lg font-bold text-brand-ink">
                Local Goods &amp; Offerings ({vendor.productCatalog.length})
              </h2>
              <p className="text-xs text-muted-foreground">
                Showcase items available for direct shop pickup or local enquiry (no online cart checkout).
              </p>
            </div>

            <form onSubmit={handleAddProduct} className="space-y-3 rounded-sm border border-border bg-surface-subtle p-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <Input
                  aria-label="Offering title"
                  required
                  value={newProdName}
                  onChange={(e) => setNewProdName(e.target.value)}
                  placeholder="e.g. Handwoven Mekhela Chador"
                />
                <Input
                  aria-label="Offering price in INR"
                  type="number"
                  min={0}
                  required
                  value={newProdPrice}
                  onChange={(e) => setNewProdPrice(e.target.value)}
                  placeholder="Price in ₹"
                />
                <Input
                  aria-label="Offering unit"
                  value={newProdUnit}
                  onChange={(e) => setNewProdUnit(e.target.value)}
                  placeholder="Unit (piece, kg, set)"
                />
              </div>
              <Button type="submit" disabled={savingOfferings} className="min-h-[44px]">
                <Plus className="w-4 h-4 mr-1.5" aria-hidden="true" />
                Add Offering
              </Button>
            </form>

            {vendor.productCatalog.length === 0 ? (
              <EmptyState
                icon={<Store className="w-6 h-6" aria-hidden="true" />}
                title="No local items listed"
                description="List handcrafted goods, spare parts, or local produce if customers can enquire about them."
              />
            ) : (
              <div className="space-y-2.5">
                {vendor.productCatalog.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-sm border border-border bg-surface-elevated p-3.5 flex items-center justify-between gap-3"
                  >
                    <div>
                      <p className="font-semibold text-sm text-foreground">{item.name}</p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        ₹{item.price} / {item.unit}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={savingOfferings}
                      onClick={() => handleRemoveProduct(item.id)}
                      className="min-h-[44px]"
                      aria-label={`Remove ${item.name}`}
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: CUSTOMER ENQUIRIES & BOOKINGS                                  */}
      {/* ===================================================================== */}
      {activeTab === "enquiries" && (
        <section className="rounded-md border border-border bg-card p-5 sm:p-6 space-y-4" aria-label="Customer enquiries and bookings">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold text-brand-ink">
                Customer Enquiries &amp; Service Bookings ({enquiries.length})
              </h2>
              <p className="text-xs text-muted-foreground">
                Respond directly to neighborhood service requests. Customer phone numbers are disclosed only after acceptance.
              </p>
            </div>
            <Badge variant="verified" className="text-xs font-mono self-start sm:self-center">
              COMMISSION: ₹0.00
            </Badge>
          </div>

          {enquiries.length === 0 ? (
            <EmptyState
              icon={<Inbox className="w-6 h-6" aria-hidden="true" />}
              title="No customer enquiries yet"
              description="When customers submit a booking or quote request from your public business page, it will appear here."
            />
          ) : (
            <div className="space-y-4">
              {enquiries.map((enq) => {
                const isTerminal =
                  enq.status === "completed" ||
                  enq.status === "declined" ||
                  enq.status === "cancelled";
                const showPhone =
                  enq.status === "accepted" ||
                  enq.status === "scheduled" ||
                  enq.status === "completed";
                return (
                  <div
                    key={enq.id}
                    className="rounded-sm border border-border bg-surface-elevated p-4 space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-brand-ink">
                            {enq.enquiryReference}
                          </span>
                          <Badge variant={ENQUIRY_STATUS_VARIANT[enq.status]} className="text-xs">
                            {enq.status}
                          </Badge>
                          <Badge variant="outline" className="text-xs">
                            {enq.enquiryType.replace("_", " ")}
                          </Badge>
                        </div>
                        <h3 className="font-semibold text-base text-foreground">
                          {enq.serviceOrItemName}
                        </h3>
                        <p className="text-sm text-muted-foreground">{enq.message}</p>
                        <p className="text-xs text-muted-foreground">
                          Customer: <strong className="text-foreground">{enq.customerName}</strong>
                          {showPhone && enq.customerPhone ? ` · Phone: ${enq.customerPhone}` : " · Phone shared upon acceptance"}
                          {" · "}
                          {enq.locationCity} ({enq.locationPincode})
                          {enq.estimatedAmount ? ` · Est. ₹${enq.estimatedAmount}` : ""}
                        </p>
                        {enq.vendorResponseNote && (
                          <p className="text-xs text-brand-ink">
                            Your note: {enq.vendorResponseNote}
                          </p>
                        )}
                      </div>
                    </div>

                    {!isTerminal && (
                      <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-divider">
                        <Input
                          aria-label={`Response note for ${enq.enquiryReference}`}
                          value={noteByEnquiryId[enq.id] || ""}
                          onChange={(e) =>
                            setNoteByEnquiryId((prev) => ({ ...prev, [enq.id]: e.target.value }))
                          }
                          placeholder="Add a brief scheduling or quote note..."
                          className="flex-1"
                        />
                        {enq.status === "new" && (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              disabled={updatingEnquiryId === enq.id}
                              onClick={() => handleEnquiryAction(enq.id, "accept")}
                              className="min-h-[44px]"
                            >
                              <CheckCircle2 className="w-4 h-4 mr-1.5" aria-hidden="true" />
                              Accept
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="destructive"
                              disabled={updatingEnquiryId === enq.id}
                              onClick={() => handleEnquiryAction(enq.id, "decline")}
                              className="min-h-[44px]"
                            >
                              <XCircle className="w-4 h-4 mr-1.5" aria-hidden="true" />
                              Decline
                            </Button>
                          </>
                        )}
                        {enq.status === "accepted" && (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={updatingEnquiryId === enq.id}
                              onClick={() => handleEnquiryAction(enq.id, "schedule")}
                              className="min-h-[44px]"
                            >
                              <Clock className="w-4 h-4 mr-1.5" aria-hidden="true" />
                              Mark Scheduled
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              disabled={updatingEnquiryId === enq.id}
                              onClick={() => handleEnquiryAction(enq.id, "complete")}
                              className="min-h-[44px]"
                            >
                              Mark Completed
                            </Button>
                          </>
                        )}
                        {enq.status === "scheduled" && (
                          <Button
                            type="button"
                            size="sm"
                            disabled={updatingEnquiryId === enq.id}
                            onClick={() => handleEnquiryAction(enq.id, "complete")}
                            className="min-h-[44px]"
                          >
                            Mark Completed
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ===================================================================== */}
      {/* TAB 4: SECURE STOREFRONT MEDIA                                        */}
      {/* ===================================================================== */}
      {activeTab === "media" && (
        <section className="rounded-md border border-border bg-card p-5 sm:p-6 space-y-5" aria-label="Storefront media uploads">
          <div>
            <h2 className="text-lg font-bold text-brand-ink">
              Storefront &amp; Workshop Photos ({mediaAssets.length})
            </h2>
            <p className="text-xs text-muted-foreground">
              Upload genuine JPG, PNG, or WEBP photos up to 5 MB. Files are validated by binary header signature before saving.
            </p>
          </div>

          <form
            onSubmit={handleUploadMedia}
            className="rounded-sm border border-border bg-surface-subtle p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
          >
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="vendor-media-file">Select photo (JPG, PNG, or WEBP)</Label>
              <Input
                id="vendor-media-file"
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="vendor-media-kind">Photo type</Label>
              <select
                id="vendor-media-kind"
                value={mediaKind}
                onChange={(e) => setMediaKind(e.target.value as VendorMediaAsset["kind"])}
                className="w-full min-h-[44px] px-3 rounded-sm border border-border-strong bg-card text-foreground text-sm"
              >
                <option value="storefront">Storefront</option>
                <option value="workshop">Workshop</option>
                <option value="catalog">Work sample</option>
                <option value="logo">Shop sign / Logo</option>
              </select>
            </div>
            <Button type="submit" disabled={uploadingMedia} className="min-h-[44px]">
              <Upload className="w-4 h-4 mr-1.5" aria-hidden="true" />
              {uploadingMedia ? "Uploading..." : "Upload Photo"}
            </Button>
            <div className="sm:col-span-4 space-y-1">
              <Label htmlFor="vendor-media-caption">Caption (optional)</Label>
              <Input
                id="vendor-media-caption"
                value={mediaCaption}
                onChange={(e) => setMediaCaption(e.target.value)}
                placeholder="e.g. Tailoring workstation at Fancy Bazaar"
              />
            </div>
          </form>

          {mediaAssets.length === 0 ? (
            <EmptyState
              icon={<ImageIcon className="w-6 h-6" aria-hidden="true" />}
              title="No storefront photos uploaded"
              description="Upload real photos of your shop, workshop, or craft samples so customers can recognize your business."
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {mediaAssets.map((asset) => (
                <div
                  key={asset.id}
                  className="rounded-sm border border-border bg-surface-elevated overflow-hidden flex flex-col"
                >
                  <div className="relative h-44 bg-surface-subtle">
                    <Image
                      src={asset.publicUrl}
                      alt={asset.caption || `${vendor.businessName} ${asset.kind} photo`}
                      fill
                      sizes="(max-width: 640px) 100vw, 33vw"
                      className="object-cover"
                      unoptimized={asset.publicUrl.startsWith("data:")}
                    />
                  </div>
                  <div className="p-3.5 space-y-2 flex-1 flex flex-col justify-between">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <Badge variant="outline" className="text-[11px]">
                          {asset.kind}
                        </Badge>
                        <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                          {Math.max(1, Math.round(asset.byteSize / 1024))} KB
                        </span>
                      </div>
                      {asset.caption && (
                        <p className="text-xs text-foreground">{asset.caption}</p>
                      )}
                      <p
                        className="font-mono text-[11px] text-muted-foreground"
                        title={asset.sha256Digest}
                      >
                        SHA-256: {asset.sha256Digest.slice(0, 14)}…
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={deletingAssetId === asset.id}
                      onClick={() => handleDeleteMedia(asset.id)}
                      className="min-h-[44px] w-full text-destructive"
                    >
                      <Trash2 className="w-4 h-4 mr-1.5" aria-hidden="true" />
                      {deletingAssetId === asset.id ? "Removing..." : "Remove Photo"}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* ===================================================================== */}
      {/* TAB 5: SERVICE AREA & AVAILABILITY SETTINGS                           */}
      {/* ===================================================================== */}
      {activeTab === "availability" && (
        <section className="rounded-md border border-border bg-card p-5 sm:p-6 space-y-5" aria-label="Availability and service area">
          <div>
            <h2 className="text-lg font-bold text-brand-ink">Service Area &amp; Availability</h2>
            <p className="text-xs text-muted-foreground">
              Control when you accept customer enquiries and which nearby neighborhoods you cover.
            </p>
          </div>

          <form onSubmit={handleSaveAvailability} className="space-y-4 max-w-2xl">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="avail-status">Availability status</Label>
                <select
                  id="avail-status"
                  value={availability}
                  onChange={(e) => setAvailability(e.target.value as VendorAvailabilityStatus)}
                  className="w-full min-h-[44px] px-3 rounded-sm border border-border-strong bg-card text-foreground text-sm"
                >
                  <option value="open_today">Open Today</option>
                  <option value="by_appointment">By Appointment Only</option>
                  <option value="closed_today">Closed Today</option>
                  <option value="temporarily_paused">Temporarily Paused (pause new enquiries)</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="avail-radius">Service radius (km)</Label>
                <Input
                  id="avail-radius"
                  type="number"
                  min={1}
                  max={100}
                  value={serviceRadiusKm}
                  onChange={(e) => setServiceRadiusKm(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="avail-hours">Operating hours</Label>
              <Input
                id="avail-hours"
                value={operatingHours}
                onChange={(e) => setOperatingHours(e.target.value)}
                placeholder="09:00 AM - 07:00 PM (Mon-Sat)"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="avail-areas">Neighborhoods served (comma separated)</Label>
              <Input
                id="avail-areas"
                value={serviceAreasText}
                onChange={(e) => setServiceAreasText(e.target.value)}
                placeholder="Fancy Bazaar, Paltan Bazaar, Dispur, Beltola"
              />
            </div>

            <div className="flex items-center justify-between rounded-sm border border-border bg-surface-elevated p-4">
              <div>
                <p className="text-sm font-semibold text-foreground">
                  Local delivery or on-site service visits
                </p>
                <p className="text-xs text-muted-foreground">
                  Indicate whether you visit customer sites or deliver within {serviceRadiusKm || 15} km.
                </p>
              </div>
              <Switch
                aria-label="Toggle local delivery or on-site visits"
                checked={deliveryAvailable}
                onCheckedChange={setDeliveryAvailable}
              />
            </div>

            <Button type="submit" disabled={savingAvailability} className="min-h-[44px]">
              {savingAvailability ? "Saving..." : "Save Service Area & Availability"}
            </Button>
          </form>
        </section>
      )}

      {/* ===================================================================== */}
      {/* TAB 6: PRIVACY, VISIBILITY, NOTIFICATIONS & ACCOUNT SETTINGS          */}
      {/* ===================================================================== */}
      {activeTab === "settings" && (
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6" aria-label="Privacy, notifications, and account settings">
          <form
            onSubmit={handleSavePrivacyAndSettings}
            className="rounded-md border border-border bg-card p-5 sm:p-6 space-y-5"
          >
            <div>
              <h2 className="text-lg font-bold text-brand-ink">Public Visibility &amp; Privacy</h2>
              <p className="text-xs text-muted-foreground">
                Decide what appears on your public page. Turning off visibility removes your public business page immediately.
              </p>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-4 rounded-sm border border-border bg-surface-elevated p-3.5">
                <div>
                  <p className="text-sm font-semibold text-foreground">Public directory visibility</p>
                  <p className="text-xs text-muted-foreground">
                    Allow local customers to view your public business profile and send enquiries.
                  </p>
                </div>
                <Switch
                  data-testid="vendor-toggle-published"
                  aria-label="Toggle public directory visibility"
                  checked={isPublished}
                  onCheckedChange={setIsPublished}
                />
              </div>

              <div className="flex items-center justify-between gap-4 rounded-sm border border-border bg-surface-elevated p-3.5">
                <div>
                  <p className="text-sm font-semibold text-foreground">Show business phone publicly</p>
                  <p className="text-xs text-muted-foreground">
                    When off, customers contact you only through KAAMSETU enquiry requests.
                  </p>
                </div>
                <Switch
                  data-testid="vendor-toggle-show-phone"
                  aria-label="Toggle public business phone visibility"
                  checked={showPhonePublicly}
                  onCheckedChange={setShowPhonePublicly}
                />
              </div>

              <div className="flex items-center justify-between gap-4 rounded-sm border border-border bg-surface-elevated p-3.5">
                <div>
                  <p className="text-sm font-semibold text-foreground">Show full street address publicly</p>
                  <p className="text-xs text-muted-foreground">
                    When off, only your locality, city, and PIN code appear publicly.
                  </p>
                </div>
                <Switch
                  data-testid="vendor-toggle-show-address"
                  aria-label="Toggle public street address visibility"
                  checked={showAddressPublicly}
                  onCheckedChange={setShowAddressPublicly}
                />
              </div>

              <div className="flex items-center justify-between gap-4 rounded-sm border border-border bg-surface-elevated p-3.5">
                <div>
                  <p className="text-sm font-semibold text-foreground">Allow direct customer contact</p>
                  <p className="text-xs text-muted-foreground">
                    Enable direct service enquiry submissions on your business page.
                  </p>
                </div>
                <Switch
                  aria-label="Toggle direct customer contact"
                  checked={allowDirectContact}
                  onCheckedChange={setAllowDirectContact}
                />
              </div>
            </div>

            <div className="border-t border-divider pt-4 space-y-3">
              <h3 className="text-base font-bold text-brand-ink">Notification Preferences</h3>
              <div className="space-y-2 text-sm">
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={notifPrefs.newEnquiries}
                    onChange={(e) =>
                      setNotifPrefs((p) => ({ ...p, newEnquiries: e.target.checked }))
                    }
                    className="h-4 w-4 accent-primary"
                  />
                  Notify me immediately on new customer enquiries
                </label>
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={notifPrefs.bookingUpdates}
                    onChange={(e) =>
                      setNotifPrefs((p) => ({ ...p, bookingUpdates: e.target.checked }))
                    }
                    className="h-4 w-4 accent-primary"
                  />
                  Notify me on customer schedule updates or cancellations
                </label>
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={notifPrefs.verificationUpdates}
                    onChange={(e) =>
                      setNotifPrefs((p) => ({ ...p, verificationUpdates: e.target.checked }))
                    }
                    className="h-4 w-4 accent-primary"
                  />
                  Notify me on business verification status updates
                </label>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="notif-channel">Preferred alert channel</Label>
                <select
                  id="notif-channel"
                  value={notifPrefs.preferredChannel}
                  onChange={(e) =>
                    setNotifPrefs((p) => ({
                      ...p,
                      preferredChannel: e.target.value as VendorNotificationPreferences["preferredChannel"],
                    }))
                  }
                  className="w-full min-h-[44px] px-3 rounded-sm border border-border-strong bg-card text-foreground text-sm"
                >
                  <option value="in_app">In-app KAAMSETU inbox</option>
                  <option value="phone">Phone / SMS alerts</option>
                  <option value="whatsapp">WhatsApp alerts</option>
                </select>
              </div>
            </div>

            <div className="border-t border-divider pt-4 space-y-3">
              <h3 className="text-base font-bold text-brand-ink">Business Contact &amp; Registration</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="settings-phone">Business phone</Label>
                  <Input
                    id="settings-phone"
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="settings-email">Business email</Label>
                  <Input
                    id="settings-email"
                    type="email"
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="Optional"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor="settings-license">License / Udyam / Trade reference</Label>
                <Input
                  id="settings-license"
                  value={licenseRef}
                  onChange={(e) => setLicenseRef(e.target.value)}
                  placeholder="Optional"
                />
              </div>
            </div>

            <Button
              type="submit"
              data-testid="vendor-save-settings"
              disabled={savingSettings}
              className="min-h-[44px]"
            >
              {savingSettings ? "Saving Settings..." : "Save Privacy & Settings"}
            </Button>
          </form>

          {/* Account Security & Authoritative Role Summary */}
          <div className="space-y-6">
            <div className="rounded-md border border-border bg-card p-5 sm:p-6 space-y-3">
              <div className="flex items-center gap-2">
                <Lock className="w-5 h-5 text-brand-ink" aria-hidden="true" />
                <h2 className="text-lg font-bold text-brand-ink">Account &amp; Security</h2>
              </div>
              <div className="rounded-sm border border-border bg-surface-elevated p-4 space-y-1.5 text-sm">
                <p className="text-muted-foreground">
                  Account Holder: <strong className="text-foreground">{dashboard?.accountInfo.fullName}</strong>
                </p>
                <p className="text-muted-foreground">
                  Authoritative Role: <strong className="text-foreground font-mono">vendor</strong> (database-backed)
                </p>
                <p className="text-muted-foreground">
                  Registered Mobile: <strong className="text-foreground tabular-nums">{dashboard?.accountInfo.phone || "Not linked"}</strong>
                </p>
                <p className="text-muted-foreground">
                  Phone Status:{" "}
                  <strong className="text-foreground">
                    {dashboard?.accountInfo.phoneVerificationStatus === "sms_verified"
                      ? "Carrier SMS Verified"
                      : dashboard?.accountInfo.phoneVerificationStatus === "sandbox_verified"
                        ? "Sandbox Test Verified"
                        : "Not Verified"}
                  </strong>
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button asChild variant="outline" className="min-h-[44px]">
                  <Link href="/account/security">
                    <ShieldCheck className="w-4 h-4 mr-2" aria-hidden="true" />
                    Manage Password, MFA &amp; Active Sessions
                  </Link>
                </Button>
                <Button asChild variant="outline" className="min-h-[44px]">
                  <Link href="/account/privacy">
                    Privacy, Consents &amp; Data Export
                  </Link>
                </Button>
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
