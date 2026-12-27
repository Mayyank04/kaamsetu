"use client";

import * as React from "react";
import {
  INDIAN_BUSINESS_CATEGORIES,
  BusinessCategory,
} from "@/lib/taxonomy/business-categories";
import {
  VendorAvailabilityStatus,
  VendorProductItem,
  VendorProfile,
  VendorServiceItem,
  VendorStallType,
} from "@/types/vendor";
import { useTranslation } from "@/lib/i18n/i18n-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Plus, Trash2, Save, RotateCcw } from "lucide-react";
import { toast } from "sonner";

interface DynamicVendorFormProps {
  initialData?: VendorProfile | null;
  onSuccess?: (vendorId: string) => void;
}

const LOCAL_STORAGE_DRAFT_KEY = "kaamsetu_vendor_draft_v15";

const STALL_TYPE_OPTIONS: Array<{ value: VendorStallType; label: string }> = [
  { value: "fixed_stall", label: "Fixed Stall / Counter" },
  { value: "retail_shop", label: "Neighborhood Shop" },
  { value: "home_workshop", label: "Home Workshop / Studio" },
  { value: "street_kiosk", label: "Local Kiosk" },
  { value: "mobile_cart", label: "Mobile Cart / Field Unit" },
];

export function DynamicVendorForm({ initialData, onSuccess }: DynamicVendorFormProps) {
  const { locale } = useTranslation();

  const [businessName, setBusinessName] = React.useState(initialData?.businessName || "");
  const [ownerName, setOwnerName] = React.useState(initialData?.ownerName || "");
  const [businessDescription, setBusinessDescription] = React.useState(
    initialData?.businessDescription || ""
  );
  const [businessPhone, setBusinessPhone] = React.useState(initialData?.businessPhone || "");
  const [email, setEmail] = React.useState(initialData?.email || "");
  const [licenseNumber, setLicenseNumber] = React.useState(initialData?.licenseNumber || "");
  const [contactPreference, setContactPreference] = React.useState<
    "phone" | "whatsapp" | "in_person" | "message"
  >(initialData?.contactPreference || "phone");

  const [selectedCategoryCode, setSelectedCategoryCode] = React.useState<string>(
    initialData?.primaryCategory || "home_repair"
  );
  const [selectedSubcategoryCode, setSelectedSubcategoryCode] = React.useState<string>(
    initialData?.subcategory || "electrician"
  );

  const [stallType, setStallType] = React.useState<VendorStallType>(
    initialData?.stallType || "fixed_stall"
  );
  const [availability, setAvailability] = React.useState<VendorAvailabilityStatus>(
    initialData?.availability || "open_today"
  );
  const [operatingHours, setOperatingHours] = React.useState(
    initialData?.operatingHours || "09:00 AM - 07:00 PM (Mon-Sat)"
  );
  const [serviceRadiusKm, setServiceRadiusKm] = React.useState(
    String(initialData?.serviceRadiusKm ?? 15)
  );
  const [serviceAreasText, setServiceAreasText] = React.useState(
    (initialData?.serviceAreas || []).join(", ")
  );
  const [yearsInBusiness, setYearsInBusiness] = React.useState(
    String(initialData?.yearsInBusiness ?? 1)
  );
  const [deliveryAvailable, setDeliveryAvailable] = React.useState<boolean>(
    Boolean(initialData?.deliveryAvailable)
  );

  const [state, setState] = React.useState(initialData?.state || "Assam");
  const [district, setDistrict] = React.useState(initialData?.district || "Kamrup Metropolitan");
  const [city, setCity] = React.useState(initialData?.city || "Guwahati");
  const [locality, setLocality] = React.useState(initialData?.locality || "");
  const [businessAddress, setBusinessAddress] = React.useState(
    initialData?.businessAddress || ""
  );
  const [pincode, setPincode] = React.useState(initialData?.pincode || "781001");

  const [servicesCatalog, setServicesCatalog] = React.useState<VendorServiceItem[]>(
    initialData?.servicesCatalog || []
  );
  const [newServiceName, setNewServiceName] = React.useState("");
  const [newServicePrice, setNewServicePrice] = React.useState("");
  const [newServicePriceType, setNewServicePriceType] = React.useState<
    VendorServiceItem["priceType"]
  >("fixed");
  const [newServiceDuration, setNewServiceDuration] = React.useState("1-2 hours");

  const [productCatalog, setProductCatalog] = React.useState<VendorProductItem[]>(
    initialData?.productCatalog || []
  );
  const [newProductName, setNewProductName] = React.useState("");
  const [newProductPrice, setNewProductPrice] = React.useState("");
  const [newProductUnit, setNewProductUnit] = React.useState("piece");

  const [hasSavedDraft, setHasSavedDraft] = React.useState(false);
  const [savedDraftTimestamp, setSavedDraftTimestamp] = React.useState<string | null>(null);
  const [serverDraftPayload, setServerDraftPayload] = React.useState<Record<string, unknown> | null>(
    null
  );
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [isSavingDraft, setIsSavingDraft] = React.useState(false);

  const activeCategory: BusinessCategory | undefined = INDIAN_BUSINESS_CATEGORIES.find(
    (c) => c.code === selectedCategoryCode
  );

  React.useEffect(() => {
    if (initialData) return;
    try {
      const local = localStorage.getItem(LOCAL_STORAGE_DRAFT_KEY);
      if (local) {
        const parsed = JSON.parse(local);
        if (parsed && parsed.businessName) {
          setHasSavedDraft(true);
          setSavedDraftTimestamp(parsed._savedAt || "Saved locally");
        }
      }
    } catch {
      // ignore storage errors
    }

    fetch("/api/vendor/draft")
      .then((r) => r.json())
      .then((res) => {
        if (res.draft?.draft_payload) {
          setHasSavedDraft(true);
          setServerDraftPayload(res.draft.draft_payload);
          setSavedDraftTimestamp(
            new Date(res.draft.updated_at).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            })
          );
        }
      })
      .catch(() => {});
  }, [initialData]);

  const applyDraftObject = (d: Record<string, unknown>) => {
    if (typeof d.businessName === "string") setBusinessName(d.businessName);
    if (typeof d.ownerName === "string") setOwnerName(d.ownerName);
    if (typeof d.businessDescription === "string") setBusinessDescription(d.businessDescription);
    if (typeof d.businessPhone === "string") setBusinessPhone(d.businessPhone);
    if (typeof d.email === "string") setEmail(d.email);
    if (typeof d.primaryCategory === "string") setSelectedCategoryCode(d.primaryCategory);
    if (typeof d.subcategory === "string") setSelectedSubcategoryCode(d.subcategory);
    if (typeof d.stallType === "string") setStallType(d.stallType as VendorStallType);
    if (typeof d.operatingHours === "string") setOperatingHours(d.operatingHours);
    if (typeof d.state === "string") setState(d.state);
    if (typeof d.district === "string") setDistrict(d.district);
    if (typeof d.city === "string") setCity(d.city);
    if (typeof d.locality === "string") setLocality(d.locality);
    if (typeof d.businessAddress === "string") setBusinessAddress(d.businessAddress);
    if (typeof d.pincode === "string") setPincode(d.pincode);
    if (Array.isArray(d.servicesCatalog)) setServicesCatalog(d.servicesCatalog as VendorServiceItem[]);
    if (Array.isArray(d.productCatalog)) setProductCatalog(d.productCatalog as VendorProductItem[]);
  };

  const handleRestoreDraft = () => {
    if (serverDraftPayload) {
      applyDraftObject(serverDraftPayload);
      setHasSavedDraft(false);
      toast.success("Saved business draft restored.");
      return;
    }
    try {
      const local = localStorage.getItem(LOCAL_STORAGE_DRAFT_KEY);
      if (local) {
        applyDraftObject(JSON.parse(local));
        setHasSavedDraft(false);
        toast.success("Saved business draft restored.");
      }
    } catch {
      toast.error("Could not restore draft.");
    }
  };

  const handleDiscardDraft = () => {
    localStorage.removeItem(LOCAL_STORAGE_DRAFT_KEY);
    fetch("/api/vendor/draft", { method: "DELETE" }).catch(() => {});
    setHasSavedDraft(false);
    setServerDraftPayload(null);
    toast.info("Draft discarded.");
  };

  const buildPayload = (isDraft: boolean) => ({
    businessName: businessName.trim() || (isDraft ? "Draft Business" : ""),
    displayName: businessName.trim() || "Local Business",
    ownerName: ownerName.trim() || businessName.trim(),
    primaryCategory: selectedCategoryCode,
    subcategory: selectedSubcategoryCode,
    businessDescription: businessDescription.trim(),
    preferredLanguage: locale || "en",
    businessPhone: businessPhone.trim(),
    email: email.trim() || null,
    licenseNumber: licenseNumber.trim() || null,
    contactPreference,
    businessAddress:
      businessAddress.trim() || [locality.trim(), city.trim(), state.trim()].filter(Boolean).join(", "),
    state: state.trim(),
    district: district.trim(),
    city: city.trim(),
    locality: locality.trim(),
    pincode: pincode.trim(),
    stallType,
    availability,
    operatingHours: operatingHours.trim(),
    serviceRadiusKm: Math.max(1, Math.min(100, Number(serviceRadiusKm) || 15)),
    serviceAreas: serviceAreasText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    yearsInBusiness: Math.max(0, Math.min(80, Number(yearsInBusiness) || 1)),
    deliveryAvailable,
    servicesCatalog,
    productCatalog,
    isDraft,
  });

  const handleSaveDraft = async () => {
    setIsSavingDraft(true);
    try {
      const payload = buildPayload(true);
      localStorage.setItem(
        LOCAL_STORAGE_DRAFT_KEY,
        JSON.stringify({ ...payload, _savedAt: new Date().toISOString() })
      );
      const res = await fetch("/api/vendor/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ draftStep: 1, draftPayload: payload }),
      });
      if (!res.ok) throw new Error("Draft save failed");
      toast.success("Business draft saved.");
    } catch {
      toast.info("Draft saved in this browser.");
    } finally {
      setIsSavingDraft(false);
    }
  };

  const handleAddService = () => {
    const priceNum = Number(newServicePrice);
    if (!newServiceName.trim() || Number.isNaN(priceNum) || priceNum < 0) {
      toast.error("Enter a service name and valid rate.");
      return;
    }
    setServicesCatalog((prev) => [
      ...prev,
      {
        id: `svc-${Date.now()}`,
        name: newServiceName.trim(),
        price: priceNum,
        priceType: newServicePriceType,
        durationEstimate: newServiceDuration.trim() || undefined,
      },
    ]);
    setNewServiceName("");
    setNewServicePrice("");
  };

  const handleAddProduct = () => {
    const priceNum = Number(newProductPrice);
    if (!newProductName.trim() || Number.isNaN(priceNum) || priceNum < 0) {
      toast.error("Enter an offering name and valid price.");
      return;
    }
    setProductCatalog((prev) => [
      ...prev,
      {
        id: `item-${Date.now()}`,
        name: newProductName.trim(),
        price: priceNum,
        unit: newProductUnit.trim() || "piece",
        inStock: true,
      },
    ]);
    setNewProductName("");
    setNewProductPrice("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (businessName.trim().length < 2) {
      toast.error("Business or workshop name must be at least 2 characters.");
      return;
    }
    if (!/^[1-9][0-9]{5}$/.test(pincode.trim())) {
      toast.error("Enter a valid 6-digit Indian PIN code.");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch("/api/vendor/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildPayload(false)),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error?.message || json.error || "Could not save business profile.");
      }
      localStorage.removeItem(LOCAL_STORAGE_DRAFT_KEY);
      toast.success("Business profile saved.");
      onSuccess?.(json.vendorId);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to save business profile.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {hasSavedDraft && (
        <div
          role="status"
          className="rounded-md border border-border bg-surface-elevated p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-brand-ink">Saved draft available</p>
            <p className="text-xs text-muted-foreground">
              Resume your unfinished business details ({savedDraftTimestamp}).
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button type="button" size="sm" onClick={handleRestoreDraft} className="min-h-[44px]">
              <RotateCcw className="w-4 h-4 mr-1.5" aria-hidden="true" />
              Restore Draft
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleDiscardDraft}
              className="min-h-[44px]"
            >
              Discard
            </Button>
          </div>
        </div>
      )}

      {/* 1. Business Category & Subcategory */}
      <section className="rounded-md border border-border bg-card p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="text-lg font-bold text-brand-ink">1. Business Category &amp; Trade</h2>
          <p className="text-xs text-muted-foreground">
            Choose the primary sector and specialty that matches your local shop or service.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="vendor-category">Primary category</Label>
            <select
              id="vendor-category"
              value={selectedCategoryCode}
              onChange={(e) => {
                const nextCat = e.target.value;
                setSelectedCategoryCode(nextCat);
                const found = INDIAN_BUSINESS_CATEGORIES.find((c) => c.code === nextCat);
                if (found?.subcategories[0]) {
                  setSelectedSubcategoryCode(found.subcategories[0].code);
                }
              }}
              className="w-full min-h-[44px] px-3 rounded-sm border border-border-strong bg-card text-foreground text-sm"
            >
              {INDIAN_BUSINESS_CATEGORIES.map((cat) => (
                <option key={cat.code} value={cat.code}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="vendor-subcategory">Specialty / Subcategory</Label>
            <select
              id="vendor-subcategory"
              value={selectedSubcategoryCode}
              onChange={(e) => setSelectedSubcategoryCode(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-sm border border-border-strong bg-card text-foreground text-sm"
            >
              {(activeCategory?.subcategories || []).map((sub) => (
                <option key={sub.code} value={sub.code}>
                  {sub.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* 2. Business Identity & Contact */}
      <section className="rounded-md border border-border bg-card p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="text-lg font-bold text-brand-ink">2. Business Profile &amp; Contact</h2>
          <p className="text-xs text-muted-foreground">
            Clear details help nearby customers verify what you do and how to reach you.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="vendor-business-name">Business or shop name *</Label>
            <Input
              id="vendor-business-name"
              required
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              placeholder="e.g. Brahmaputra Tailoring & Alterations"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="vendor-owner-name">Owner / Proprietor name *</Label>
            <Input
              id="vendor-owner-name"
              required
              value={ownerName}
              onChange={(e) => setOwnerName(e.target.value)}
              placeholder="Full name"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="vendor-phone">Business mobile number</Label>
            <Input
              id="vendor-phone"
              value={businessPhone}
              onChange={(e) => setBusinessPhone(e.target.value)}
              placeholder="+91 98640 00000"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="vendor-contact-pref">Preferred customer contact</Label>
            <select
              id="vendor-contact-pref"
              value={contactPreference}
              onChange={(e) =>
                setContactPreference(
                  e.target.value as "phone" | "whatsapp" | "in_person" | "message"
                )
              }
              className="w-full min-h-[44px] px-3 rounded-sm border border-border-strong bg-card text-foreground text-sm"
            >
              <option value="phone">Direct phone call</option>
              <option value="whatsapp">WhatsApp message</option>
              <option value="in_person">Visit shop in person</option>
              <option value="message">KAAMSETU enquiry inbox</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="vendor-email">Business email (optional)</Label>
            <Input
              id="vendor-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="owner@example.com"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="vendor-license">Trade license / Udyam / FSSAI ref (optional)</Label>
            <Input
              id="vendor-license"
              value={licenseNumber}
              onChange={(e) => setLicenseNumber(e.target.value)}
              placeholder="Optional registration code"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="vendor-description">About your work &amp; services</Label>
          <Textarea
            id="vendor-description"
            rows={3}
            value={businessDescription}
            onChange={(e) => setBusinessDescription(e.target.value)}
            placeholder="Describe your trade, specialties, typical turnaround time, and workshop location."
          />
        </div>
      </section>

      {/* 3. Location, Operating Hours & Service Area */}
      <section className="rounded-md border border-border bg-card p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="text-lg font-bold text-brand-ink">3. Location, Hours &amp; Service Area</h2>
          <p className="text-xs text-muted-foreground">
            Controlled active dispatch operates in Guwahati Urban (781001–781039) and Shillong Urban (793001–793022).
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="vendor-city">City *</Label>
            <Input id="vendor-city" required value={city} onChange={(e) => setCity(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="vendor-district">District *</Label>
            <Input
              id="vendor-district"
              required
              value={district}
              onChange={(e) => setDistrict(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="vendor-state">State *</Label>
            <Input id="vendor-state" required value={state} onChange={(e) => setState(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="vendor-locality">Locality / Market area *</Label>
            <Input
              id="vendor-locality"
              required
              value={locality}
              onChange={(e) => setLocality(e.target.value)}
              placeholder="e.g. Dispur, Fancy Bazaar, Police Bazar"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="vendor-pincode">6-digit PIN code *</Label>
            <Input
              id="vendor-pincode"
              required
              maxLength={6}
              value={pincode}
              onChange={(e) => setPincode(e.target.value.replace(/\D/g, ""))}
              placeholder="781001"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="vendor-years">Years in business</Label>
            <Input
              id="vendor-years"
              type="number"
              min={0}
              max={80}
              value={yearsInBusiness}
              onChange={(e) => setYearsInBusiness(e.target.value)}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="vendor-address">Shop / Workshop street address</Label>
            <Input
              id="vendor-address"
              value={businessAddress}
              onChange={(e) => setBusinessAddress(e.target.value)}
              placeholder="House / shop number, street, landmark"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="vendor-hours">Operating hours</Label>
            <Input
              id="vendor-hours"
              value={operatingHours}
              onChange={(e) => setOperatingHours(e.target.value)}
              placeholder="09:00 AM - 07:00 PM (Mon-Sat)"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="vendor-stall-type">Setup type</Label>
            <select
              id="vendor-stall-type"
              value={stallType}
              onChange={(e) => setStallType(e.target.value as VendorStallType)}
              className="w-full min-h-[44px] px-3 rounded-sm border border-border-strong bg-card text-foreground text-sm"
            >
              {STALL_TYPE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="vendor-availability">Current availability</Label>
            <select
              id="vendor-availability"
              value={availability}
              onChange={(e) => setAvailability(e.target.value as VendorAvailabilityStatus)}
              className="w-full min-h-[44px] px-3 rounded-sm border border-border-strong bg-card text-foreground text-sm"
            >
              <option value="open_today">Open today</option>
              <option value="by_appointment">By appointment</option>
              <option value="closed_today">Closed today</option>
              <option value="temporarily_paused">Temporarily paused</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="vendor-radius">Service radius (km)</Label>
            <Input
              id="vendor-radius"
              type="number"
              min={1}
              max={100}
              value={serviceRadiusKm}
              onChange={(e) => setServiceRadiusKm(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="vendor-areas">Neighborhoods / Service areas (comma separated)</Label>
            <Input
              id="vendor-areas"
              value={serviceAreasText}
              onChange={(e) => setServiceAreasText(e.target.value)}
              placeholder="Dispur, Beltola, Six Mile, Ganeshguri"
            />
          </div>
        </div>

        <label className="flex items-center gap-2.5 text-sm text-foreground cursor-pointer pt-1">
          <input
            type="checkbox"
            checked={deliveryAvailable}
            onChange={(e) => setDeliveryAvailable(e.target.checked)}
            className="h-4 w-4 accent-primary"
          />
          On-site visits or local doorstep delivery available within service radius
        </label>
      </section>

      {/* 4. Services & Local Offerings */}
      <section className="rounded-md border border-border bg-card p-5 sm:p-6 space-y-5">
        <div>
          <h2 className="text-lg font-bold text-brand-ink">4. Services &amp; Local Offerings</h2>
          <p className="text-xs text-muted-foreground">
            List transparent service rates or local goods customers can enquire about (0% platform commission).
          </p>
        </div>

        <div className="space-y-3">
          <p className="text-xs font-semibold text-foreground uppercase tracking-wider">
            Services ({servicesCatalog.length})
          </p>
          {servicesCatalog.length > 0 && (
            <div className="space-y-2">
              {servicesCatalog.map((svc) => (
                <div
                  key={svc.id}
                  className="rounded-sm border border-border bg-surface-elevated p-3 flex items-center justify-between gap-3 text-sm"
                >
                  <div>
                    <span className="font-semibold text-foreground">{svc.name}</span>
                    <span className="text-xs text-muted-foreground ml-2 tabular-nums">
                      ₹{svc.price} ({svc.priceType.replace("_", " ")})
                      {svc.durationEstimate ? ` · ${svc.durationEstimate}` : ""}
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setServicesCatalog((prev) => prev.filter((item) => item.id !== svc.id))
                    }
                    className="min-h-[44px]"
                    aria-label={`Remove service ${svc.name}`}
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </Button>
                </div>
              ))}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
            <Input
              aria-label="New service name"
              value={newServiceName}
              onChange={(e) => setNewServiceName(e.target.value)}
              placeholder="Service name"
            />
            <Input
              aria-label="New service rate in INR"
              type="number"
              min={0}
              value={newServicePrice}
              onChange={(e) => setNewServicePrice(e.target.value)}
              placeholder="Rate (₹)"
            />
            <select
              aria-label="Service rate unit"
              value={newServicePriceType}
              onChange={(e) =>
                setNewServicePriceType(e.target.value as VendorServiceItem["priceType"])
              }
              className="min-h-[44px] px-3 rounded-sm border border-border-strong bg-card text-foreground text-sm"
            >
              <option value="fixed">Fixed rate</option>
              <option value="starting_from">Starting from</option>
              <option value="per_hour">Per hour</option>
              <option value="per_day">Per day</option>
              <option value="per_unit">Per unit</option>
            </select>
            <Button type="button" variant="outline" onClick={handleAddService} className="min-h-[44px]">
              <Plus className="w-4 h-4 mr-1.5" aria-hidden="true" />
              Add Service
            </Button>
          </div>
          <div className="sm:w-1/2">
            <Input
              aria-label="Estimated duration for new service"
              value={newServiceDuration}
              onChange={(e) => setNewServiceDuration(e.target.value)}
              placeholder="Typical turnaround (e.g. 2 hours, Same day)"
            />
          </div>
        </div>

        <div className="border-t border-divider pt-4 space-y-3">
          <p className="text-xs font-semibold text-foreground uppercase tracking-wider">
            Local Goods / Stock Items ({productCatalog.length})
          </p>
          {productCatalog.length > 0 && (
            <div className="space-y-2">
              {productCatalog.map((item) => (
                <div
                  key={item.id}
                  className="rounded-sm border border-border bg-surface-elevated p-3 flex items-center justify-between gap-3 text-sm"
                >
                  <div>
                    <span className="font-semibold text-foreground">{item.name}</span>
                    <Badge variant="outline" className="ml-2 text-xs font-mono">
                      ₹{item.price} / {item.unit}
                    </Badge>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setProductCatalog((prev) => prev.filter((p) => p.id !== item.id))
                    }
                    className="min-h-[44px]"
                    aria-label={`Remove offering ${item.name}`}
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </Button>
                </div>
              ))}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
            <Input
              aria-label="New offering name"
              value={newProductName}
              onChange={(e) => setNewProductName(e.target.value)}
              placeholder="Item / produce name"
            />
            <Input
              aria-label="New offering price in INR"
              type="number"
              min={0}
              value={newProductPrice}
              onChange={(e) => setNewProductPrice(e.target.value)}
              placeholder="Price (₹)"
            />
            <Input
              aria-label="New offering unit"
              value={newProductUnit}
              onChange={(e) => setNewProductUnit(e.target.value)}
              placeholder="Unit (piece, kg, meter)"
            />
            <Button type="button" variant="outline" onClick={handleAddProduct} className="min-h-[44px]">
              <Plus className="w-4 h-4 mr-1.5" aria-hidden="true" />
              Add Offering
            </Button>
          </div>
        </div>
      </section>

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
        <Button
          type="button"
          variant="outline"
          disabled={isSavingDraft}
          onClick={handleSaveDraft}
          className="min-h-[44px]"
        >
          <Save className="w-4 h-4 mr-2" aria-hidden="true" />
          {isSavingDraft ? "Saving Draft..." : "Save Draft for Later"}
        </Button>

        <Button type="submit" disabled={isSubmitting} className="min-h-[44px] px-6">
          {isSubmitting ? "Saving Business Profile..." : "Save Business Profile"}
        </Button>
      </div>
    </form>
  );
}
