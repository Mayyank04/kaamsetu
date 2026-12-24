import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { InstitutionalHeader } from "@/components/layout/institutional-header";
import { InstitutionalFooter } from "@/components/layout/institutional-footer";
import { MobileBottomNav } from "@/components/layout/mobile-bottom-nav";
import { PlatformRuntimeBridge } from "@/components/pwa/platform-runtime-bridge";
import { Toaster } from "@/components/ui/sonner";
import { AuthProvider } from "@/lib/auth/use-auth";
import { I18nProvider } from "@/lib/i18n/i18n-context";
import { PwaRegister } from "@/components/pwa/pwa-register";
import { WebVitalsReporter } from "@/components/monitoring/web-vitals-reporter";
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
});

const notoDevanagari = localFont({
  src: [
    { path: "../fonts/noto-sans-devanagari-devanagari-400-normal.woff2", weight: "400", style: "normal" },
    { path: "../fonts/noto-sans-devanagari-devanagari-500-normal.woff2", weight: "500", style: "normal" },
    { path: "../fonts/noto-sans-devanagari-devanagari-600-normal.woff2", weight: "600", style: "normal" },
    { path: "../fonts/noto-sans-devanagari-devanagari-700-normal.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-devanagari",
  display: "swap",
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
});

const SITE_URL = (
  process.env.NEXT_PUBLIC_APP_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : "https://www.kaamsetu.cv")
).replace(/\/$/, "");

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "KAAMSETU | India's Skill Identity & Workforce Platform",
  description:
    "Your skills deserve more opportunities. Find work, connect with local professionals, and build a digital identity for your skills across India.",
  keywords: [
    "KAAMSETU",
    "Digital Skill Identity",
    "Vocational Workforce India",
    "KAAMSCORE",
    "Multilingual Translator",
    "Artisan Recognition",
  ],
  authors: [{ name: "KAAMSETU Platform" }],
  icons: {
    icon: "/favicon.ico",
    apple: "/icons/icon-512.svg",
  },
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "KAAMSETU",
  },
};

export const viewport: Viewport = {
  themeColor: "#153E35",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

const rootJsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      "name": "KAAMSETU",
      "alternateName": "कामसेतु",
      "url": SITE_URL,
      "logo": `${SITE_URL}/icons/icon-512.svg`,
      "description":
        "Digital skill identity and work discovery platform for skilled craftspersons and artisans across India.",
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      "url": SITE_URL,
      "name": "KAAMSETU",
      "description": "Every skill deserves to be seen, even without a degree.",
      "publisher": {
        "@id": `${SITE_URL}/#organization`,
      },
      "potentialAction": {
        "@type": "SearchAction",
        "target": {
          "@type": "EntryPoint",
          "urlTemplate": `${SITE_URL}/find-professionals?search={search_term_string}`,
        },
        "query-input": "required name=search_term_string",
      },
    },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${plusJakarta.variable} ${notoDevanagari.variable} ${notoBengali.variable} ${notoTamil.variable} ${notoTelugu.variable}`}
    >
      <body className="min-h-screen flex flex-col bg-background text-foreground font-sans antialiased">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[100] focus:px-4 focus:py-2.5 focus:rounded-sm focus:bg-forest focus:text-ivory focus:font-semibold focus:text-sm focus:shadow-sovereign-md"
        >
          Skip to main content
        </a>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(rootJsonLd) }}
        />
        <I18nProvider>
          <AuthProvider>
            <InstitutionalHeader />
            <main id="main-content" tabIndex={-1} className="flex-1 pb-20 md:pb-0 focus:outline-none">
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
      </body>
    </html>
  );
}
