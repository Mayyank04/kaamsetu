import type { Metadata } from "next";
import { buildPublicMetadata } from "@/lib/seo/metadata";

export const metadata: Metadata = buildPublicMetadata({
  title: "Explore Professions & Craft Categories | KAAMSETU",
  description:
    "Browse 27+ recognized craft, repair, construction, and workshop trades across India with daily rate ranges and direct worker discovery.",
  path: "/explore-professions",
  keywords: [
    "Explore Professions India",
    "Skilled Trades Directory",
    "Carpentry",
    "Electrical",
    "Plumbing",
    "Tailoring",
    "KAAMSETU Professions",
  ],
});

export default function ExploreProfessionsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
