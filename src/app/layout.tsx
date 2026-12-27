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

export const metadata: Metadata = {
  title: "KAAMSETU | India's Skill Identity & Workforce Platform",
  description:
    "Every skill deserves to be seen, even without a degree. Digital skill profiles, multilingual voice translation, and direct work discovery across India.",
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
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#153E35" },
    { media: "(prefers-color-scheme: dark)", color: "#0D1714" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

const rootJsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": "https://kaamsetu-neon.vercel.app/#organization",
      "name": "KAAMSETU",
      "alternateName": "कामसेतु",
      "url": "https://kaamsetu-neon.vercel.app",
      "logo": "https://kaamsetu-neon.vercel.app/icons/icon-512.svg",
      "description":
        "Sovereign skill identity and workforce platform for skilled craftspersons and artisans across India.",
    },
    {
      "@type": "WebSite",
      "@id": "https://kaamsetu-neon.vercel.app/#website",
      "url": "https://kaamsetu-neon.vercel.app",
      "name": "KAAMSETU",
      "description": "Every skill deserves to be seen, even without a degree.",
      "publisher": {
        "@id": "https://kaamsetu-neon.vercel.app/#organization",
      },
      "potentialAction": {
        "@type": "SearchAction",
        "target": {
          "@type": "EntryPoint",
          "urlTemplate":
            "https://kaamsetu-neon.vercel.app/find-professionals?search={search_term_string}",
        },
        "query-input": "required name=search_term_string",
      },
    },
  ],
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const requestHeaders = await headers();
  const nonce = requestHeaders.get("x-nonce") ?? undefined;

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
