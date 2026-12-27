import type { Metadata } from "next";
import { serializeSafeJsonLd } from "@/lib/security/sanitize";
import { getCanonicalAppUrl, SITE_CONFIG } from "@/lib/config/site";
import { buildPublicMetadata } from "@/lib/seo/metadata";

export const metadata: Metadata = buildPublicMetadata({
  title: "Find Professionals & Skilled Artisans | KAAMSETU",
  description:
    "Search electricians, plumbers, carpenters, masons, tailors, and repair technicians across India with phone-verified identities and ₹0.00 platform commission.",
  path: "/find-professionals",
  keywords: [
    "Find Electrician India",
    "Find Plumber India",
    "Skilled Artisans",
    "Local Technicians",
    "Guwahati Electrician",
    "Shillong Carpenter",
    "KAAMSETU Professionals",
  ],
});

export default function FindProfessionalsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const origin = getCanonicalAppUrl();
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: "Find Professionals & Skilled Artisans",
    description:
      "Searchable directory of skilled craftspeople, repair technicians, and independent professionals on KAAMSETU.",
    url: `${origin}/find-professionals`,
    provider: {
      "@type": "Organization",
      name: SITE_CONFIG.name,
      url: origin,
    },
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeSafeJsonLd(jsonLd) }}
      />
      {children}
    </>
  );
}
