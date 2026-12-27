import { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ShieldCheck, Volume2, Lock } from "lucide-react";
import { UniversalTranslatorWorkspace } from "@/components/translation/universal-translator-workspace";

export const metadata: Metadata = {
  title: "Universal Translator | KAAMSETU",
  description:
    "Translate work descriptions across Indian languages with native script output, Roman pronunciation guides, English meaning, voice input, and audio playback.",
};

export default function TranslatePage() {
  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <main className="flex-1 container mx-auto px-4 py-6 sm:py-10 max-w-6xl space-y-6">
        {/* Breadcrumb Navigation */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <div className="flex items-center gap-2">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 min-h-[44px] text-brand-ink hover:underline font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xs px-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Back to Home</span>
            </Link>
            <span aria-hidden="true">/</span>
            <span className="text-foreground font-semibold">Universal Translator</span>
          </div>

          <div className="hidden sm:flex items-center gap-3 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-brand-ink" aria-hidden="true" />
              <span>Zero commission on artisan wages</span>
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1.5">
              <Volume2 className="w-3.5 h-3.5 text-brand-ink" aria-hidden="true" />
              <span>Voice input and audio readback</span>
            </span>
          </div>
        </div>

        {/* Translation Flagship Workspace */}
        <UniversalTranslatorWorkspace
          initialText="মই গুৱাহাটীত এটা সৰু দৰ্জীৰ দোকান চলাওঁ।"
          initialSourceLang="as"
          initialTargetLang="hi"
        />

        {/* Practical Language & Privacy Notes (asymmetric 2-column split, no generic 3-card grid) */}
        <section
          aria-label="Language coverage and privacy notes"
          className="grid grid-cols-1 md:grid-cols-12 gap-4 pt-2"
        >
          <div className="md:col-span-7 p-4 sm:p-5 rounded-md bg-card border border-border space-y-2">
            <h2 className="text-sm font-bold text-brand-ink">
              Script rendering and voice support
            </h2>
            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
              Fonts for Latin, Devanagari (Hindi, Marathi, Nepali, Bodo), Eastern Nagari (Assamese, Bengali), Tamil, and Telugu are bundled locally on KAAMSETU. Other regional scripts use your device fonts, and Urdu or Kashmiri switch automatically to right-to-left layout.
            </p>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Browser voice input depends on your device and browser (Chrome, Edge, or Safari). Manual typing is always available, and server WAV audio playback can read text aloud when your browser lacks a regional voice.
            </p>
          </div>

          <div className="md:col-span-5 p-4 sm:p-5 rounded-md bg-surface-elevated border border-border space-y-2">
            <div className="flex items-center gap-2 text-brand-ink font-bold text-sm">
              <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
              <h2>Private mode and safety</h2>
            </div>
            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
              Turn on Private mode before translating personal messages, phone numbers, or wage details. Private requests skip server translation caches and are never saved to this device&apos;s browser history.
            </p>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Phone numbers, PIN codes, and rupee amounts are protected during translation so contact details stay accurate.
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}
