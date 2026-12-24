import type { MetadataRoute } from "next";
import { MARKETPLACE_CATEGORIES } from "@/lib/constants/marketplace-categories";

function getBaseUrl(): string {
  if (process.env.NEXT_PUBLIC_APP_URL) {
    return process.env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  }
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  }
  return "https://kaamsetu-neon.vercel.app";
}

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = getBaseUrl();
  const lastModified = new Date("2026-11-29T00:00:00.000Z");

  const coreRoutes: MetadataRoute.Sitemap = [
    { url: `${baseUrl}/`, lastModified, changeFrequency: "daily", priority: 1.0 },
    { url: `${baseUrl}/find-work`, lastModified, changeFrequency: "daily", priority: 0.95 },
    { url: `${baseUrl}/find-professionals`, lastModified, changeFrequency: "daily", priority: 0.95 },
    { url: `${baseUrl}/explore`, lastModified, changeFrequency: "daily", priority: 0.9 },
    { url: `${baseUrl}/explore-professions`, lastModified, changeFrequency: "weekly", priority: 0.85 },
    { url: `${baseUrl}/translate`, lastModified, changeFrequency: "weekly", priority: 0.85 },
    { url: `${baseUrl}/onboarding`, lastModified, changeFrequency: "weekly", priority: 0.8 },
    { url: `${baseUrl}/how-it-works`, lastModified, changeFrequency: "monthly", priority: 0.8 },
    { url: `${baseUrl}/about`, lastModified, changeFrequency: "monthly", priority: 0.7 },
    { url: `${baseUrl}/privacy`, lastModified, changeFrequency: "monthly", priority: 0.4 },
    { url: `${baseUrl}/terms`, lastModified, changeFrequency: "monthly", priority: 0.4 },
  ];

  // Dynamic category landing pages for SEO discovery
  const categoryRoutes: MetadataRoute.Sitemap = MARKETPLACE_CATEGORIES.map((category) => ({
    url: `${baseUrl}/find-professionals?category=${category.slug}`,
    lastModified,
    changeFrequency: "weekly",
    priority: 0.8,
  }));

  return [...coreRoutes, ...categoryRoutes];
}
