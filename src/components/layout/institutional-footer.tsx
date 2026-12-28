import * as React from "react";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";

const FOOTER_LINK_CLASS =
  "inline-flex items-center min-h-[32px] hover:text-sand transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sand rounded-xs";

export function InstitutionalFooter() {
  return (
    <footer className="border-t border-border bg-forest dark:bg-forest-900 text-ivory pb-20 md:pb-0">
      {/* Top Banner: Authority & Dignity */}
      <div className="border-b border-forest-500/30 bg-forest-700/60 dark:bg-forest-800/70 py-4">
        <div className="container mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 px-4 sm:px-6 lg:px-8 text-xs text-center sm:text-left">
          <div className="flex items-center justify-center sm:justify-start gap-2 text-sand-300">
            <ShieldCheck className="h-4 w-4 text-sand shrink-0" aria-hidden="true" />
            <span className="font-semibold tracking-wide">
              Digital Skill Infrastructure for India&apos;s Vocational Workforce
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-center sm:justify-end gap-x-3 gap-y-1 text-ivory/80 text-xs">
            <span>Sovereign Identity Protocol</span>
            <span aria-hidden="true">•</span>
            <span>Permanent 0% Platform Commission</span>
            <span aria-hidden="true">•</span>
            <span>Direct Customer Discovery</span>
          </div>
        </div>
      </div>

      {/* Main Footer Links */}
      <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
          {/* Brand Col */}
          <div className="space-y-4 sm:col-span-2 lg:col-span-1">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-xs bg-sand text-forest font-black text-xs">
                KS
              </div>
              <span className="text-lg font-bold tracking-tight text-ivory">
                KAAMSETU
              </span>
            </div>
            <p className="text-xs text-ivory/80 leading-relaxed">
              Equipping India&apos;s skilled craftspeople, trades workers, and independent contractors with verifiable digital credentials, recognized experience, and direct opportunities.
            </p>
            <div className="pt-2 text-xs font-mono text-sand-300">
              Guwahati &amp; Shillong Pilot Network
            </div>
          </div>

          {/* Identity Infrastructure */}
          <div className="space-y-3 text-xs">
            <h2 className="text-xs font-bold uppercase tracking-widest text-sand-300">
              Identity Protocol
            </h2>
            <ul className="space-y-1.5 text-ivory/85">
              <li>
                <Link href="/verify" className={FOOTER_LINK_CLASS}>
                  Verify a Skill Card
                </Link>
              </li>
              <li>
                <Link href="/how-it-works" className={FOOTER_LINK_CLASS}>
                  How Verification Works
                </Link>
              </li>
              <li>
                <Link href="/onboarding" className={FOOTER_LINK_CLASS}>
                  Create Your Skill Profile
                </Link>
              </li>
              <li>
                <Link href="/find-professionals" className={FOOTER_LINK_CLASS}>
                  Find Professionals
                </Link>
              </li>
              <li>
                <Link href="/translate" className={FOOTER_LINK_CLASS}>
                  39-Language Translator
                </Link>
              </li>
            </ul>
          </div>

          {/* For Employers & Contractors */}
          <div className="space-y-3 text-xs">
            <h2 className="text-xs font-bold uppercase tracking-widest text-sand-300">
              Contractors &amp; Partners
            </h2>
            <ul className="space-y-1.5 text-ivory/85">
              <li>
                <Link href="/explore-professions" className={FOOTER_LINK_CLASS}>
                  Browse Craft Professions
                </Link>
              </li>
              <li>
                <Link href="/contractor/dashboard" prefetch={false} className={FOOTER_LINK_CLASS}>
                  Contractor Workspace
                </Link>
              </li>
              <li>
                <Link href="/institution/dashboard" prefetch={false} className={FOOTER_LINK_CLASS}>
                  Training Institute Registry
                </Link>
              </li>
              <li>
                <Link href="/vendor/dashboard" prefetch={false} className={FOOTER_LINK_CLASS}>
                  Local Vendor Hub
                </Link>
              </li>
            </ul>
          </div>

          {/* Civic Governance */}
          <div className="space-y-3 text-xs">
            <h2 className="text-xs font-bold uppercase tracking-widest text-sand-300">
              Governance &amp; Legal
            </h2>
            <ul className="space-y-1.5 text-ivory/85">
              <li>
                <Link href="/" className={FOOTER_LINK_CLASS}>
                  Home
                </Link>
              </li>
              <li>
                <Link href="/explore-professions" className={FOOTER_LINK_CLASS}>
                  Explore Professions
                </Link>
              </li>
              <li>
                <Link href="/how-it-works" className={FOOTER_LINK_CLASS}>
                  How It Works
                </Link>
              </li>
              <li>
                <Link href="/about" className={FOOTER_LINK_CLASS}>
                  About KAAMSETU
                </Link>
              </li>
              <li>
                <Link href="/terms" className={FOOTER_LINK_CLASS}>
                  Terms of Service
                </Link>
              </li>
              <li>
                <Link href="/privacy" className={FOOTER_LINK_CLASS}>
                  Privacy Policy
                </Link>
              </li>
              <li>
                <Link href="/account/privacy" prefetch={false} className={FOOTER_LINK_CLASS}>
                  Privacy &amp; Data Rights
                </Link>
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom Strip */}
        <div className="mt-12 pt-6 border-t border-forest-500/25 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-ivory/75 text-center sm:text-left">
          <div>
            © {new Date().getFullYear()} KAAMSETU Sovereign Trust Infrastructure. Built for India&apos;s Skilled Workforce.
          </div>
          <div className="flex items-center justify-center sm:justify-end gap-3 flex-wrap">
            <span>Class B Rollout: Guwahati &amp; Shillong</span>
            <span aria-hidden="true">•</span>
            <span>0% Commission on Worker Wages</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
