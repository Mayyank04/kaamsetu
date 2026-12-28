import type { MetadataRoute } from "next";
import { getCanonicalAppUrl } from "@/lib/config/site";

export default function robots(): MetadataRoute.Robots {
  const baseUrl = getCanonicalAppUrl();

  return {
    rules: [
      {
        userAgent: "*",
        allow: [
          "/",
          "/find-professionals",
          "/explore",
          "/explore-professions",
          "/verify",
          "/translate",
          "/how-it-works",
          "/about",
          "/onboarding",
          "/privacy",
          "/terms",
          "/llms.txt",
        ],
        disallow: [
          "/api/",
          "/dashboard",
          "/vendor/",
          "/contractor/",
          "/institution/",
          "/customer/",
          "/bookings",
          "/account/",
          "/admin/",
          "/login",
          "/signup",
          "/offline",
          "/auth/",
          "/design-system",
        ],
      },
      {
        userAgent: [
          "GPTBot",
          "OAI-SearchBot",
          "PerplexityBot",
          "Claude-SearchBot",
          "Google-Extended",
          "anthropic-ai",
        ],
        allow: [
          "/",
          "/find-professionals",
          "/explore",
          "/explore-professions",
          "/verify",
          "/translate",
          "/how-it-works",
          "/about",
          "/llms.txt",
        ],
        disallow: [
          "/api/",
          "/dashboard",
          "/vendor/",
          "/contractor/",
          "/institution/",
          "/customer/",
          "/bookings",
          "/account/",
          "/admin/",
          "/login",
          "/signup",
          "/offline",
          "/auth/",
          "/design-system",
        ],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
