import type { Metadata } from "next";
import { buildPublicMetadata } from "@/lib/seo/metadata";

export const metadata: Metadata = buildPublicMetadata({
  title: "Explore Trades & Artisans | KAAMSETU",
  description:
    "Explore recognized craft and repair trades across India. Filter by skill category, state, district, spoken language, and verification status.",
  path: "/explore",
  keywords: [
    "Explore Trades India",
    "Vocational Skills Directory",
    "Artisans Directory",
    "Electricians",
    "Carpenters",
    "Plumbers",
    "KAAMSETU Explore",
  ],
});

export default function ExploreLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
