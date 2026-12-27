import type { Metadata } from "next";
import { getCanonicalAppUrl, SITE_CONFIG } from "@/lib/config/site";

export interface PublicMetadataOptions {
  title: string;
  description: string;
  path: string;
  keywords?: string[];
  noIndex?: boolean;
  type?: "website" | "profile" | "article";
}

/**
 * Generates consistent canonical URLs, Open Graph tags, and Twitter cards
 * anchored to the resolved canonical application origin.
 */
export function buildPublicMetadata({
  title,
  description,
  path,
  keywords,
  noIndex = false,
  type = "website",
}: PublicMetadataOptions): Metadata {
  const baseUrl = getCanonicalAppUrl();
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const fullUrl = `${baseUrl}${normalizedPath === "/" ? "" : normalizedPath}`;

  return {
    title,
    description,
    ...(keywords ? { keywords } : {}),
    alternates: {
      canonical: normalizedPath,
    },
    openGraph: {
      title,
      description,
      url: fullUrl,
      siteName: SITE_CONFIG.name,
      locale: "en_IN",
      type,
      images: [
        {
          url: `${baseUrl}/opengraph-image`,
          width: 1200,
          height: 630,
          alt: `${SITE_CONFIG.name} — ${SITE_CONFIG.mission}`,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [`${baseUrl}/opengraph-image`],
    },
    ...(noIndex
      ? {
          robots: {
            index: false,
            follow: false,
            nocache: true,
          },
        }
      : {}),
  };
}
