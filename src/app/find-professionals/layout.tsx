import type { Metadata } from "next";
import { serializeSafeJsonLd } from "@/lib/security/sanitize";

export const metadata: Metadata = {
  title: "Find Verified Professionals & Artisans | KAAMSETU",
  description:
    "Search electricians, plumbers, carpenters, masons, and technicians across India with phone-verified identities, verified KAAMSCORE, and zero platform commission.",
  keywords: [
    "Find Electrician India",
    "Find Plumber India",
    "Verified Artisans",
    "Local Technicians",
    "Guwahati Electrician",
    "Shillong Carpenter",
    "KAAMSETU Professionals",
  ],
  alternates: {
    canonical: "/find-professionals",
  },
  openGraph: {
    title: "Find Verified Professionals & Artisans | KAAMSETU",
    description:
      "Search electricians, plumbers, carpenters, masons, and technicians across India with phone-verified identities and zero platform commission.",
    url: "https://kaamsetu-neon.vercel.app/find-professionals",
    siteName: "KAAMSETU",
    type: "website",
  },
};

const jsonLd = {
  "@context": "https://schema.org",
  "@type": "CollectionPage",
  "name": "Find Verified Professionals & Artisans",
  "description":
    "Directory of verified skilled informal craftspersons, technicians, and artisans across India.",
  "url": "https://kaamsetu-neon.vercel.app/find-professionals",
  "provider": {
    "@type": "Organization",
    "name": "KAAMSETU",
    "url": "https://kaamsetu-neon.vercel.app",
  },
};

export default function FindProfessionalsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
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
