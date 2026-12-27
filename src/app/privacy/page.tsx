import * as React from "react";
import Link from "next/link";
import { ShieldCheck, Lock, ArrowLeft, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { buildPublicMetadata } from "@/lib/seo/metadata";

export const metadata = buildPublicMetadata({
  title: "Privacy Policy | KAAMSETU",
  description:
    "Privacy policy, zero raw Aadhaar storage, cryptographic safeguards, voice attestation privacy, and user rights for the KAAMSETU digital skill identity platform.",
  path: "/privacy",
});

export default function PrivacyPolicyPage() {
  return (
    <div className="min-h-screen bg-background py-10 sm:py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto space-y-10">
        <div>
          <Button variant="ghost" size="sm" asChild className="min-h-[44px]">
            <Link href="/" className="inline-flex items-center gap-1.5 text-xs font-semibold">
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Back to Home</span>
            </Link>
          </Button>
        </div>

        {/* Page Header */}
        <header className="space-y-4 border-b border-border pb-8">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-xs bg-surface-subtle border border-border text-brand-ink text-xs font-mono font-semibold">
            <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>DATA PROTECTION &amp; PRIVACY ARCHITECTURE</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-brand-ink">
            Privacy Policy
          </h1>
          <p className="text-sm text-muted-foreground leading-relaxed max-w-2xl">
            Effective Date: November 2026 · Controlled Pilot Scope: Guwahati Urban (Assam) and Shillong Urban (Meghalaya).
          </p>
          <div className="p-4 rounded-sm bg-status-warning-bg border border-status-warning/30 text-xs text-foreground flex items-start gap-3">
            <AlertCircle className="w-4 h-4 text-status-warning shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <span className="font-bold text-status-warning block">
                Draft Operational Document — Subject to Formal Legal Review
              </span>
              <p className="text-muted-foreground leading-relaxed">
                This document describes how data is technically processed, hashed, and protected in the KAAMSETU application. Formal alignment with the Digital Personal Data Protection (DPDP) Act, 2023 requires final review and ratification by the designated Data Protection Officer.
              </p>
            </div>
          </div>
        </header>

        {/* Content Sections */}
        <article className="space-y-8 text-sm text-foreground leading-relaxed">
          <section className="space-y-3">
            <h2 className="text-xl font-bold text-brand-ink">1. Information We Collect</h2>
            <p className="text-muted-foreground">
              KAAMSETU collects only the minimum information necessary to establish authentic trade profiles and facilitate direct bookings:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-muted-foreground">
              <li>
                <strong className="text-foreground">Identity &amp; Contact Details:</strong> Full name, mobile phone number (for OTP verification), and an optional email address for account recovery. Phone numbers are hashed with server-side HMAC-SHA256 secrets for rate limiting and privacy-preserving indexing.
              </li>
              <li>
                <strong className="text-foreground">Skill &amp; Trade Profile:</strong> Primary trade classification (NCO-aligned), secondary skills, tools handled, stated years of trade experience, and daily wage expectations.
              </li>
              <li>
                <strong className="text-foreground">Voice Recordings &amp; Transcripts:</strong> Audio or text submitted during onboarding, processed for draft trade extraction and editable by the worker prior to publishing.
              </li>
              <li>
                <strong className="text-foreground">Geographic Information:</strong> City, state, district, and postal PIN code used to verify eligibility within authorized Class B pilot boundaries (Guwahati Urban and Shillong Urban).
              </li>
              <li>
                <strong className="text-foreground">Booking &amp; Payout Metadata:</strong> Job request dates, agreed milestone amounts, completion status, and payout references.
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-bold text-brand-ink">
              2. Cryptographic Security &amp; Zero Raw Aadhaar Storage
            </h2>
            <div className="p-5 rounded-md bg-forest text-ivory border border-sand/30 space-y-2">
              <div className="flex items-center gap-2 text-sand">
                <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="font-bold text-xs uppercase tracking-wider">Aadhaar Privacy Guarantee</span>
              </div>
              <p className="text-xs sm:text-sm text-ivory/85 leading-relaxed">
                KAAMSETU <strong>never stores raw 12-digit Aadhaar numbers</strong> on any database, log file, or server instance. Identity linking uses masked references or one-way SHA-256 cryptographic hashing, and all rate-limiting and session tokens use HMAC-SHA256 signatures.
              </p>
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-bold text-brand-ink">3. Purpose and Lawful Basis for Processing</h2>
            <ul className="list-disc pl-5 space-y-1.5 text-muted-foreground">
              <li>To create and authenticate user accounts via OTP and password credentials.</li>
              <li>To generate scannable QR skill cards that workers can present to customers and contractors.</li>
              <li>To help customers find nearby tradespeople within authorized service areas.</li>
              <li>To maintain tamper-evident audit logs of peer endorsements and completed job records.</li>
              <li>To enforce platform safety, prevent abuse, and support dispute resolution.</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-bold text-brand-ink">4. Data Sharing &amp; Ecosystem Interfaces</h2>
            <p className="text-muted-foreground">
              KAAMSETU does not sell, rent, or monetize personal data. Information is shared strictly within user-initiated workflows:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-muted-foreground">
              <li>
                <strong className="text-foreground">Public Worker Directory:</strong> Only worker-published profile details (name, trade, city, verification status, daily rate estimate) appear on{" "}
                <Link href="/find-professionals" className="text-brand-ink underline font-medium">
                  /find-professionals
                </Link>{" "}
                and{" "}
                <Link href="/explore" className="text-brand-ink underline font-medium">
                  /explore
                </Link>.
              </li>
              <li>
                <strong className="text-foreground">Infrastructure Providers:</strong> PostgreSQL with Row-Level Security (Supabase) and configured SMS providers strictly for authentication and account security.
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-bold text-brand-ink">5. Data Retention &amp; Account Deletion</h2>
            <p className="text-muted-foreground">
              Account profiles and vocational records are retained while the account remains active. Workers may manage sessions, privacy visibility, or request account suspension/deletion anytime via{" "}
              <Link href="/account/security" prefetch={false} className="text-brand-ink underline font-medium">
                Account Security
              </Link>{" "}
              or{" "}
              <Link href="/dashboard" prefetch={false} className="text-brand-ink underline font-medium">
                Dashboard
              </Link>. Anonymized audit records of completed financial settlements are retained only as required for dispute and tax compliance.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-bold text-brand-ink">
              6. User Rights Under Indian Data Protection Standards
            </h2>
            <ul className="list-disc pl-5 space-y-1.5 text-muted-foreground">
              <li><strong className="text-foreground">Right to Access:</strong> Export a portable summary of your vocational profile and credentials.</li>
              <li><strong className="text-foreground">Right to Correction:</strong> Edit self-declared skills, daily wage estimates, and portfolio details anytime.</li>
              <li><strong className="text-foreground">Right to Withdraw Consent:</strong> Switch your profile to private mode to remove it from public search and verification lookup.</li>
              <li><strong className="text-foreground">Right to Grievance Redressal:</strong> Submit inquiries or disputes through your account dashboard.</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-bold text-brand-ink">7. Children&apos;s Data</h2>
            <p className="text-muted-foreground">
              KAAMSETU is intended strictly for individuals 18 years of age or older. We do not knowingly collect or process data from minors.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-bold text-brand-ink">8. Cookies and Local Storage</h2>
            <p className="text-muted-foreground">
              We use HttpOnly, SameSite session cookies for authentication and localStorage for theme preference, language choice, and onboarding draft resilience. We do not use third-party advertising trackers.
            </p>
          </section>

          <section className="space-y-3 border-t border-border pt-6">
            <h2 className="text-xl font-bold text-brand-ink">9. Privacy Contact &amp; Grievance Officer</h2>
            <p className="text-muted-foreground">
              For privacy inquiries, data export requests, or grievance redressal during the controlled rollout, contact the platform governance team at{" "}
              <code className="font-mono text-brand-ink">privacy@kaamsetu.org</code>.
            </p>
          </section>
        </article>
      </div>
    </div>
  );
}
