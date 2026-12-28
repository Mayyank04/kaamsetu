import * as React from "react";
import Link from "next/link";
import { ShieldCheck, Lock, ArrowLeft, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { buildPublicMetadata } from "@/lib/seo/metadata";
import {
  PERSONAL_DATA_INVENTORY,
  CLIENT_STORAGE_INVENTORY,
  PRIVACY_POLICY_VERSION,
} from "@/server/domain/privacy-rules";

export const metadata = buildPublicMetadata({
  title: "Privacy Policy | KAAMSETU",
  description:
    "Personal data inventory, explicit consent withdrawal, retention schedule, cookies and local storage audit, third-party processors, and user data rights on KAAMSETU.",
  path: "/privacy",
});

export default function PrivacyPolicyPage() {
  return (
    <div className="min-h-screen bg-background py-10 sm:py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto space-y-10">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="ghost" size="sm" asChild className="min-h-[44px]">
            <Link href="/" className="inline-flex items-center gap-1.5 text-xs font-semibold">
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Back to Home</span>
            </Link>
          </Button>
          <Button variant="outline" size="sm" asChild className="min-h-[44px]">
            <Link href="/account/privacy" prefetch={false} className="text-xs font-semibold">
              Manage Privacy &amp; Data Rights
            </Link>
          </Button>
        </div>

        {/* Page Header */}
        <header className="space-y-4 border-b border-border pb-8">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-xs bg-surface-subtle border border-border text-brand-ink text-xs font-mono font-semibold">
            <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>DATA PROTECTION &amp; PRIVACY ARCHITECTURE · {PRIVACY_POLICY_VERSION}</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-brand-ink">
            Privacy Policy
          </h1>
          <p className="text-sm text-muted-foreground leading-relaxed max-w-2xl">
            Effective Date: December 2026 · Controlled Pilot Scope: Guwahati Urban (Assam) and Shillong Urban (Meghalaya).
          </p>
          <div className="p-4 rounded-sm bg-status-warning-bg border border-status-warning/30 text-xs text-foreground flex items-start gap-3">
            <AlertCircle className="w-4 h-4 text-status-warning shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <span className="font-bold text-status-warning block">
                Technical Privacy Disclosure — Pending Formal Legal Review (Not Legal Certification)
              </span>
              <p className="text-muted-foreground leading-relaxed">
                This policy accurately describes how personal data is collected, protected, retained, and deleted in the KAAMSETU application today. Formal legal review under India&apos;s Digital Personal Data Protection (DPDP) Act, 2023 and IT Rules is required from qualified legal counsel and a designated Data Protection Officer prior to commercial expansion.
              </p>
            </div>
          </div>
        </header>

        {/* Content Sections */}
        <article className="space-y-8 text-sm text-foreground leading-relaxed">
          <section className="space-y-3">
            <h2 className="text-xl font-bold text-brand-ink">
              1. Personal Data Inventory &amp; Retention Schedule
            </h2>
            <p className="text-muted-foreground">
              KAAMSETU collects only the minimum personal data needed for each feature you actively use. Below is the complete inventory of personal data handled by the platform:
            </p>
            <div className="overflow-x-auto rounded-sm border border-border bg-card">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-surface-subtle border-b border-border text-brand-ink">
                    <th scope="col" className="p-3 font-bold">Feature</th>
                    <th scope="col" className="p-3 font-bold">Data Collected</th>
                    <th scope="col" className="p-3 font-bold">Visibility</th>
                    <th scope="col" className="p-3 font-bold">Retention</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-divider">
                  {PERSONAL_DATA_INVENTORY.map((row) => (
                    <tr key={row.feature} className="align-top">
                      <th scope="row" className="p-3 font-semibold text-foreground whitespace-nowrap">
                        {row.feature}
                      </th>
                      <td className="p-3 text-muted-foreground">
                        {row.dataElements.join("; ")}
                      </td>
                      <td className="p-3 font-mono text-[11px] text-brand-ink whitespace-nowrap">
                        {row.publicVisibility.replace(/_/g, " ")}
                      </td>
                      <td className="p-3 text-muted-foreground">
                        {row.retentionPeriod}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-bold text-brand-ink">
              2. Non-Government Status &amp; Zero Aadhaar Collection
            </h2>
            <div className="p-5 rounded-md bg-forest text-ivory border border-sand/30 space-y-2">
              <div className="flex items-center gap-2 text-sand">
                <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="font-bold text-xs uppercase tracking-wider">
                  No Raw Aadhaar Storage · No Claimed UIDAI / Government Verification
                </span>
              </div>
              <p className="text-xs sm:text-sm text-ivory/90 leading-relaxed">
                KAAMSETU is an independent digital skill identity platform and is <strong>not</strong> a government agency, UIDAI Aadhaar eKYC service, or DigiLocker issuer. KAAMSETU <strong>never collects or stores raw 12-digit Aadhaar numbers</strong> on any database, log file, or browser storage. Mobile OTP verification proves access to a phone number only—never government identity or criminal background clearance.
              </p>
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-bold text-brand-ink">
              3. Public Profile Boundaries &amp; Contact Protection
            </h2>
            <ul className="list-disc pl-5 space-y-1.5 text-muted-foreground">
              <li>
                <strong className="text-foreground">Public Worker Directory:</strong> Only published worker profiles appear on{" "}
                <Link href="/find-professionals" className="text-brand-ink underline font-medium">
                  /find-professionals
                </Link>{" "}
                and{" "}
                <Link href="/explore" className="text-brand-ink underline font-medium">
                  /explore
                </Link>. Phone numbers, email addresses, internal account IDs, exact street addresses, exact PIN codes, and private booking records are stripped from public profile pages and API responses.
              </li>
              <li>
                <strong className="text-foreground">Booking Contact Disclosure:</strong> Customer and worker contact numbers are disclosed strictly to the two booking participants only after a booking is confirmed.
              </li>
              <li>
                <strong className="text-foreground">Browser Geolocation:</strong> Optional GPS checks on Find Professionals evaluate Guwahati/Shillong bounding boxes purely inside your browser. Coordinates are never transmitted to KAAMSETU servers or third-party geocoding APIs.
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-bold text-brand-ink">
              4. Third-Party Processors &amp; Zero Ad Tracking
            </h2>
            <p className="text-muted-foreground">
              KAAMSETU does not sell personal data and uses <strong>zero third-party advertising trackers, behavioral analytics scripts, or cross-site tracking pixels</strong>. Built-in Web Vitals observation logs locally in development only and sends no third-party telemetry. Operational processors used strictly when configured:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-muted-foreground">
              <li>
                <strong className="text-foreground">Supabase (PostgreSQL &amp; Private/Public Storage):</strong> Database persistence protected by Row-Level Security and file storage for user-uploaded portraits and portfolio photos.
              </li>
              <li>
                <strong className="text-foreground">Twilio (when live SMS OTP is configured):</strong> Transmits one-time verification codes to your mobile number. Sandbox testing environments do not send SMS messages.
              </li>
              <li>
                <strong className="text-foreground">Google Gemini API (when AI translation or voice extraction is configured):</strong> Processes text you explicitly submit for translation or skill extraction. Enabling Private Mode in the Translator bypasses server caches and browser history.
              </li>
              <li>
                <strong className="text-foreground">Razorpay (when live contractor billing is explicitly enabled):</strong> Processes commercial contractor subscription payments. Artisan wages always carry ₹0.00 platform commission.
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-bold text-brand-ink">
              5. Your Data Rights: Consent Withdrawal, Export &amp; Account Deletion
            </h2>
            <p className="text-muted-foreground">
              Signed-in users across all roles can exercise their data rights directly inside the{" "}
              <Link href="/account/privacy" prefetch={false} className="text-brand-ink underline font-medium">
                Privacy &amp; Data Rights Center
              </Link>{" "}
              and{" "}
              <Link href="/account/security" prefetch={false} className="text-brand-ink underline font-medium">
                Account Security
              </Link>:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-muted-foreground">
              <li>
                <strong className="text-foreground">Right to Access &amp; Portability:</strong> Download a SHA-256 checksummed JSON archive of your account, profiles, consents, bookings, and reviews at any time.
              </li>
              <li>
                <strong className="text-foreground">Right to Correction:</strong> Update your profile headline, skills, daily wage estimates, and portfolio photos directly in your dashboard.
              </li>
              <li>
                <strong className="text-foreground">Right to Withdraw Consent:</strong> Withdraw public directory listing, AI voice extraction, or optional email notification consents anytime. Withdrawing public directory consent immediately unpublishes your listing from public search and QR lookup.
              </li>
              <li>
                <strong className="text-foreground">Right to Erasure / Account Closure:</strong> Confirm your password and request permanent account deletion. Your profile is immediately unpublished, personal contact fields are scrubbed, and all sessions across every device are revoked. Anonymized GST invoices (8 years) and append-only consent/security audit digests (5 years) are retained solely for statutory tax and anti-fraud obligations.
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-bold text-brand-ink">6. Cookies, Local Storage &amp; Session Storage</h2>
            <p className="text-muted-foreground">
              Every browser cookie and storage key used by KAAMSETU is listed below. Optional history and drafts can be cleared in one click from{" "}
              <Link href="/account/privacy" prefetch={false} className="text-brand-ink underline font-medium">
                Privacy &amp; Data Rights
              </Link>.
            </p>
            <div className="overflow-x-auto rounded-sm border border-border bg-card">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-surface-subtle border-b border-border text-brand-ink">
                    <th scope="col" className="p-3 font-bold">Key / Cookie</th>
                    <th scope="col" className="p-3 font-bold">Type</th>
                    <th scope="col" className="p-3 font-bold">Category</th>
                    <th scope="col" className="p-3 font-bold">Purpose &amp; Attributes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-divider">
                  {CLIENT_STORAGE_INVENTORY.map((item) => (
                    <tr key={`${item.mechanism}-${item.name}`} className="align-top">
                      <th scope="row" className="p-3 font-mono font-semibold text-foreground">
                        {item.name}
                      </th>
                      <td className="p-3 font-mono text-[11px] text-brand-ink">
                        {item.mechanism}
                      </td>
                      <td className="p-3 text-muted-foreground">
                        {item.category.replace(/_/g, " ")}
                      </td>
                      <td className="p-3 text-muted-foreground">
                        {item.purpose} <span className="block text-[11px] font-mono mt-0.5">{item.attributes}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-bold text-brand-ink">7. Children&apos;s Privacy</h2>
            <p className="text-muted-foreground">
              KAAMSETU is strictly for individuals aged 18 years or older. We do not knowingly collect or process personal data from children under 18.
            </p>
          </section>

          <section className="space-y-3 border-t border-border pt-6">
            <h2 className="text-xl font-bold text-brand-ink">8. Privacy Contact &amp; Grievance Redressal</h2>
            <p className="text-muted-foreground">
              For privacy questions, consent records, data erasure support, or grievance redressal during the controlled pilot, contact the platform governance team at{" "}
              <code className="font-mono text-brand-ink">privacy@kaamsetu.org</code> or file a support record from your dashboard. Formal appointment of a statutory Grievance Officer / Data Protection Officer is tracked for legal counsel sign-off before general commercial launch.
            </p>
          </section>
        </article>
      </div>
    </div>
  );
}
