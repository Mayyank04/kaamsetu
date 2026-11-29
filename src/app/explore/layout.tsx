import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Explore Trades & Verified Artisans | KAAMSETU",
  description:
    "Explore recognized craft and repair trades across India. Filter by skill category, state, district, and verified credentials.",
  keywords: [
    "Explore Trades India",
    "Vocational Skills Directory",
    "Artisans Directory",
    "Electricians",
    "Carpenters",
    "Plumbers",
    "KAAMSETU Explore",
  ],
  alternates: {
    canonical: "/explore",
  },
  openGraph: {
    title: "Explore Trades & Verified Artisans | KAAMSETU",
    description:
      "Explore recognized craft and repair trades across India with direct artisan contact and zero platform commission.",
    url: "https://kaamsetu-neon.vercel.app/explore",
    siteName: "KAAMSETU",
  },
};

export default function ExploreLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
