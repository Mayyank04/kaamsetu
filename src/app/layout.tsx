import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import localFont from "next/font/local";
import { InstitutionalHeader } from "@/components/layout/institutional-header";
import { InstitutionalFooter } from "@/components/layout/institutional-footer";
import { MobileBottomNav } from "@/components/layout/mobile-bottom-nav";
import { PlatformRuntimeBridge } from "@/components/pwa/platform-runtime-bridge";
import { ThemeProvider } from "@/components/theme/theme-provider";
import { Toaster } from "@/components/ui/sonner";
import { AuthProvider } from "@/lib/auth/use-auth";
import { I18nProvider } from "@/lib/i18n/i18n-context";
import { PwaRegister } from "@/components/pwa/pwa-register";
import { WebVitalsReporter } from "@/components/monitoring/web-vitals-reporter";
import { serializeSafeJsonLd } from "@/lib/security/sanitize";
import { getCanonicalAppUrl, SITE_CONFIG } from "@/lib/config/site";
import "./globals.css";

// Self-hosted typography: Plus_Jakarta_Sans and Indic Noto fonts (Noto_Sans_Devanagari, Noto_Sans_Bengali, Noto_Sans_Tamil, Noto_Sans_Telugu)
// Preloaded locally via next/font/local to eliminate all external Google Fonts runtime & CI build network dependencies.

const plusJakarta = localFont({
  src: [
    { path: "../fonts/plus-jakarta-sans-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "../fonts/plus-jakarta-sans-latin-500-normal.woff2", weight: "500", style: "normal" },
    { path: "../fonts/plus-jakarta-sans-latin-600-normal.woff2", weight: "600", style: "normal" },
    { path: "../fonts/plus-jakarta-sans-latin-700-normal.woff2", weight: "700", style: "normal" },
    { path: "../fonts/plus-jakarta-sans-latin-800-normal.woff2", weight: "800", style: "normal" },
  ],
  variable: "--font-jakarta",
  display: "swap",
  preload: true,
});

// Regional Indic fonts remain locally self-hosted with swap fallback and load on demand
// (preload: false prevents ~640 KB of unused script font preloads blocking Slow 3G LCP).
const notoDevanagari = localFont({
  src: [
    { path: "../fonts/noto-sans-devanagari-devanagari-400-normal.woff2", weight: "400", style: "normal" },
    { path: "../fonts/noto-sans-devanagari-devanagari-500-normal.woff2", weight: "500", style: "normal" },
    { path: "../fonts/noto-sans-devanagari-devanagari-600-normal.woff2", weight: "600", style: "normal" },
    { path: "../fonts/noto-sans-devanagari-devanagari-700-normal.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-devanagari",
  display: "swap",
  preload: false,
});

const notoBengali = localFont({
  src: [
    { path: "../fonts/noto-sans-bengali-bengali-400-normal.woff2", weight: "400", style: "normal" },
    { path: "../fonts/noto-sans-bengali-bengali-500-normal.woff2", weight: "500", style: "normal" },
    { path: "../fonts/noto-sans-bengali-bengali-600-normal.woff2", weight: "600", style: "normal" },
    { path: "../fonts/noto-sans-bengali-bengali-700-normal.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-bengali",
  display: "swap",
  preload: false,
});

const notoTamil = localFont({
  src: [
    { path: "../fonts/noto-sans-tamil-tamil-400-normal.woff2", weight: "400", style: "normal" },
    { path: "../fonts/noto-sans-tamil-tamil-500-normal.woff2", weight: "500", style: "normal" },
    { path: "../fonts/noto-sans-tamil-tamil-600-normal.woff2", weight: "600", style: "normal" },
    { path: "../fonts/noto-sans-tamil-tamil-700-normal.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-tamil",
  display: "swap",
  preload: false,
});

const notoTelugu = localFont({
  src: [
    { path: "../fonts/noto-sans-telugu-telugu-400-normal.woff2", weight: "400", style: "normal" },
    { path: "../fonts/noto-sans-telugu-telugu-500-normal.woff2", weight: "500", style: "normal" },
    { path: "../fonts/noto-sans-telugu-telugu-600-normal.woff2", weight: "600", style: "normal" },
    { path: "../fonts/noto-sans-telugu-telugu-700-normal.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-telugu",
  display: "swap",
  preload: false,
});

const canonicalUrl = getCanonicalAppUrl();

export const metadata: Metadata = {
  metadataBase: new URL(canonicalUrl),
  title: "KAAMSETU | India's Skill Identity & Workforce Platform",
  description:
    "Every skill deserves to be seen, even without a degree. Digital skill profiles, multilingual voice translation across 39 Indian languages, and direct work discovery with zero platform commission.",
  keywords: [
    "KAAMSETU",
    "Digital Skill Identity",
    "Vocational Workforce India",
    "KAAMSCORE",
    "Multilingual Translator",
    "Artisan Recognition",
    "Find Professionals Guwahati",
    "Find Professionals Shillong",
  ],
  authors: [{ name: "KAAMSETU Platform" }],
  alternates: {
    canonical: "/",
  },
  openGraph: {
    title: "KAAMSETU | India's Skill Identity & Workforce Platform",
    description:
      "Every skill deserves to be seen, even without a degree. Record your craft in 39 languages, share a scannable QR skill card, and connect directly with customers at 0% commission.",
    url: canonicalUrl,
    siteName: SITE_CONFIG.name,
    locale: "en_IN",
    type: "website",
    images: [
      {
        url: `${canonicalUrl}/opengraph-image`,
        width: 1200,
        height: 630,
        alt: `${SITE_CONFIG.name} — ${SITE_CONFIG.mission}`,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "KAAMSETU | India's Skill Identity & Workforce Platform",
    description:
      "Digital skill profiles in 39 Indian languages, QR credential verification, and direct customer discovery with ₹0.00 commission.",
    images: [`${canonicalUrl}/opengraph-image`],
  },
  icons: {
    icon: [
      { url: "/favicon.ico" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: "/icons/icon-192.png",
  },
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "KAAMSETU",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#153E35" },
    { media: "(prefers-color-scheme: dark)", color: "#0D1714" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

function buildRootJsonLd() {
  const origin = getCanonicalAppUrl();
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${origin}/#organization`,
        name: SITE_CONFIG.name,
        alternateName: SITE_CONFIG.localizedName,
        url: origin,
        logo: `${origin}/icons/icon-512.svg`,
        description:
          "Digital skill identity and workforce discovery platform for skilled craftspeople and artisans across India with permanent zero commission on worker wages.",
      },
      {
        "@type": "WebSite",
        "@id": `${origin}/#website`,
        url: origin,
        name: SITE_CONFIG.name,
        description: SITE_CONFIG.mission,
        publisher: {
          "@id": `${origin}/#organization`,
        },
        potentialAction: {
          "@type": "SearchAction",
          target: {
            "@type": "EntryPoint",
            urlTemplate: `${origin}/find-professionals?search={search_term_string}`,
          },
          "query-input": "required name=search_term_string",
        },
      },
    ],
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const requestHeaders = await headers();
  const nonce = requestHeaders.get("x-nonce") ?? undefined;
  const rootJsonLd = buildRootJsonLd();

  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${plusJakarta.variable} ${notoDevanagari.variable} ${notoBengali.variable} ${notoTamil.variable} ${notoTelugu.variable}`}
    >
      <body className="min-h-screen flex flex-col bg-background text-foreground font-sans antialiased">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:inline-flex focus:min-h-[44px] focus:items-center focus:rounded-sm focus:bg-forest focus:px-4 focus:text-sm focus:font-semibold focus:text-ivory focus:ring-2 focus:ring-sand focus:outline-none"
        >
          Skip to main content
        </a>
        <script
          type="application/ld+json"
          nonce={nonce}
          dangerouslySetInnerHTML={{ __html: serializeSafeJsonLd(rootJsonLd) }}
        />
        <ThemeProvider nonce={nonce}>
          <I18nProvider>
            <AuthProvider>
              <InstitutionalHeader />
              <main id="main-content" className="flex-1 pb-20 md:pb-0">
                {children}
              </main>
              <InstitutionalFooter />
              <MobileBottomNav />
              <Toaster />
              <PwaRegister />
              <PlatformRuntimeBridge />
              <WebVitalsReporter />
            </AuthProvider>
          </I18nProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
