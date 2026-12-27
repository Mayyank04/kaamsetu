import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { VendorService } from "@/server/services/vendor.service";
import { INDIAN_BUSINESS_CATEGORIES } from "@/lib/taxonomy/business-categories";
import { PublicVendorEnquiryForm } from "@/components/vendor/public-vendor-enquiry-form";
import { Badge } from "@/components/ui/badge";
import { ArrowLeft, Clock, MapPin, Phone, ShieldCheck } from "lucide-react";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const vendor = await VendorService.getPublicVendorBySlug(slug);
  if (!vendor) {
    return { title: "Business Profile Not Found | KAAMSETU" };
  }
  return {
    title: `${vendor.businessName} — ${vendor.city} | KAAMSETU`,
    description:
      vendor.businessDescription ||
      `${vendor.businessName} in ${vendor.city}, ${vendor.state}. Connect directly with ₹0.00 commission on KAAMSETU.`,
  };
}

export default async function PublicVendorProfilePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const vendor = await VendorService.getPublicVendorBySlug(slug);
  if (!vendor) {
    notFound();
  }

  const category = INDIAN_BUSINESS_CATEGORIES.find((c) => c.code === vendor.primaryCategory);
  const subcategory = category?.subcategories.find((s) => s.code === vendor.subcategory);

  return (
    <main className="min-h-screen bg-background">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 pb-24 sm:pb-12 space-y-6">
        <Link
          href="/find-professionals"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-ink hover:underline min-h-[44px]"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          Back to Local Directory
        </Link>

        {/* Business Header */}
        <header className="rounded-md border border-border bg-card p-6 space-y-3 shadow-sovereign-xs">
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant={
                vendor.verificationStatus === "institution_verified" ||
                vendor.verificationStatus === "physically_inspected"
                  ? "verified"
                  : "provisional"
              }
              className="text-xs font-mono"
            >
              {vendor.verificationLabel}
            </Badge>
            <Badge variant="outline" className="text-xs font-mono">
              {vendor.stallType.replace("_", " ")}
            </Badge>
            <Badge variant="outline" className="text-xs font-mono">
              {vendor.availability.replace("_", " ")}
            </Badge>
          </div>

          <h1 className="text-2xl sm:text-3xl font-bold text-brand-ink tracking-tight">
            {vendor.businessName}
          </h1>

          <p className="text-sm text-muted-foreground">
            {category?.name || vendor.primaryCategory}
            {subcategory ? ` · ${subcategory.name}` : ""}
            {vendor.ownerName ? ` · Proprietor: ${vendor.ownerName}` : ""}
            {vendor.yearsInBusiness > 0 ? ` · ${vendor.yearsInBusiness} years stated` : ""}
          </p>

          <div className="flex flex-wrap gap-4 pt-2 text-xs text-muted-foreground border-t border-divider">
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="w-4 h-4 text-brand-ink" aria-hidden="true" />
              {vendor.publicAddress
                ? `${vendor.publicAddress}, ${vendor.city}, ${vendor.state} (${vendor.pincode})`
                : `${vendor.locality ? `${vendor.locality}, ` : ""}${vendor.city}, ${vendor.state} (${vendor.pincode})`}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-brand-ink" aria-hidden="true" />
              {vendor.operatingHours}
            </span>
            {vendor.publicPhone && (
              <span className="inline-flex items-center gap-1.5 font-mono text-foreground">
                <Phone className="w-4 h-4 text-brand-ink" aria-hidden="true" />
                {vendor.publicPhone}
              </span>
            )}
          </div>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          {/* Left 2 Columns: Description, Services, Offerings, Storefront Photos */}
          <div className="lg:col-span-2 space-y-6">
            {vendor.businessDescription && (
              <section className="rounded-md border border-border bg-card p-5 sm:p-6 space-y-2">
                <h2 className="text-lg font-bold text-brand-ink">About This Business</h2>
                <p className="text-sm text-foreground leading-relaxed whitespace-pre-line">
                  {vendor.businessDescription}
                </p>
                {vendor.serviceAreas.length > 0 && (
                  <p className="text-xs text-muted-foreground pt-2">
                    Neighborhoods served ({vendor.serviceRadiusKm} km radius):{" "}
                    <span className="text-foreground font-medium">
                      {vendor.serviceAreas.join(", ")}
                    </span>
                  </p>
                )}
              </section>
            )}

            {vendor.servicesCatalog.length > 0 && (
              <section className="rounded-md border border-border bg-card p-5 sm:p-6 space-y-3">
                <h2 className="text-lg font-bold text-brand-ink">Services &amp; Rates</h2>
                <div className="divide-y divide-divider">
                  {vendor.servicesCatalog.map((svc) => (
                    <div key={svc.id} className="py-3 flex items-center justify-between gap-4">
                      <div>
                        <p className="font-semibold text-sm text-foreground">{svc.name}</p>
                        {svc.durationEstimate && (
                          <p className="text-xs text-muted-foreground">
                            Estimated time: {svc.durationEstimate}
                          </p>
                        )}
                      </div>
                      <Badge variant="outline" className="text-xs font-mono shrink-0">
                        ₹{svc.price} ({svc.priceType.replace("_", " ")})
                      </Badge>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {vendor.productCatalog.length > 0 && (
              <section className="rounded-md border border-border bg-card p-5 sm:p-6 space-y-3">
                <h2 className="text-lg font-bold text-brand-ink">Local Offerings</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {vendor.productCatalog.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-sm border border-border bg-surface-elevated p-3.5 flex items-center justify-between gap-2"
                    >
                      <span className="font-medium text-sm text-foreground">{item.name}</span>
                      <Badge variant="outline" className="text-xs font-mono shrink-0">
                        ₹{item.price} / {item.unit}
                      </Badge>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {vendor.mediaAssets.length > 0 && (
              <section className="rounded-md border border-border bg-card p-5 sm:p-6 space-y-3">
                <h2 className="text-lg font-bold text-brand-ink">Storefront &amp; Workshop Photos</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {vendor.mediaAssets.map((m) => (
                    <div
                      key={m.id}
                      className="rounded-sm border border-border bg-surface-elevated overflow-hidden"
                    >
                      <div className="relative h-48">
                        <Image
                          src={m.publicUrl}
                          alt={m.caption || `${vendor.businessName} photo`}
                          fill
                          sizes="(max-width: 640px) 100vw, 50vw"
                          className="object-cover"
                          unoptimized={m.publicUrl.startsWith("data:")}
                        />
                      </div>
                      {m.caption && (
                        <p className="p-2.5 text-xs text-muted-foreground">{m.caption}</p>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}

            <div className="rounded-md border border-border bg-surface-elevated p-4 flex items-start gap-3 text-xs text-muted-foreground">
              <ShieldCheck className="w-4 h-4 text-brand-ink shrink-0 mt-0.5" aria-hidden="true" />
              <p>
                Direct local business discovery with permanent ₹0.00 platform commission. Verification status above reflects authoritative KAAMSETU records and never labels self-declared information as audited.
              </p>
            </div>
          </div>

          {/* Right Column: Direct Customer Enquiry Form */}
          <div className="lg:sticky lg:top-24">
            <PublicVendorEnquiryForm vendor={vendor} />
          </div>
        </div>
      </div>
    </main>
  );
}
