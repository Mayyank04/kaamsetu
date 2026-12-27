import type { MetadataRoute } from "next";
import { MARKETPLACE_CATEGORIES } from "@/lib/constants/marketplace-categories";
import { getCanonicalAppUrl } from "@/lib/config/site";

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = getCanonicalAppUrl();
  const lastModified = new Date("2026-12-27T00:00:00.000Z");

  const coreRoutes: MetadataRoute.Sitemap = [
    { url: `${baseUrl}/`, lastModified, changeFrequency: "daily", priority: 1.0 },
    { url: `${baseUrl}/find-professionals`, lastModified, changeFrequency: "daily", priority: 0.95 },
    { url: `${baseUrl}/explore`, lastModified, changeFrequency: "daily", priority: 0.9 },
    { url: `${baseUrl}/explore-professions`, lastModified, changeFrequency: "weekly", priority: 0.85 },
    { url: `${baseUrl}/verify`, lastModified, changeFrequency: "weekly", priority: 0.85 },
    { url: `${baseUrl}/translate`, lastModified, changeFrequency: "weekly", priority: 0.85 },
    { url: `${baseUrl}/onboarding`, lastModified, changeFrequency: "weekly", priority: 0.8 },
    { url: `${baseUrl}/how-it-works`, lastModified, changeFrequency: "monthly", priority: 0.8 },
    { url: `${baseUrl}/about`, lastModified, changeFrequency: "monthly", priority: 0.75 },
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
