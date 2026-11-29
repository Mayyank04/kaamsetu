import type { MetadataRoute } from "next";

function getBaseUrl(): string {
  if (process.env.NEXT_PUBLIC_APP_URL) {
    return process.env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  }
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  }
  return "https://kaamsetu-neon.vercel.app";
}

export default function robots(): MetadataRoute.Robots {
  const baseUrl = getBaseUrl();

  return {
    rules: [
      {
        userAgent: "*",
        allow: [
          "/",
          "/find-professionals",
          "/explore",
          "/explore-professions",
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
          "/login",
          "/register",
          "/auth/",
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
          "/login",
          "/register",
          "/auth/",
        ],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
