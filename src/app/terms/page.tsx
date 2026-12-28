import * as React from "react";
import Link from "next/link";
import { ShieldCheck, FileText, ArrowLeft, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { buildPublicMetadata } from "@/lib/seo/metadata";

export const metadata = buildPublicMetadata({
  title: "Terms of Service | KAAMSETU",
  description:
    "Terms of service, permanent ₹0.00 commission guarantee, verification limitations, and controlled rollout rules for KAAMSETU.",
  path: "/terms",
});

export default function TermsOfServicePage() {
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
            <FileText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>OPERATIONAL POLICY &amp; USER CONTRACT</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-brand-ink">
            Terms of Service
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
                This document sets out the operational terms governing participation in the KAAMSETU controlled rollout. It reflects technical and operational architecture and requires final review by authorized legal counsel prior to general commercial availability.
              </p>
            </div>
          </div>
        </header>

        {/* Content Sections */}
        <article className="space-y-8 text-sm text-foreground leading-relaxed">
          <section className="space-y-3">
            <h2 className="text-xl font-bold text-brand-ink">1. Platform Purpose &amp; Scope</h2>
            <p className="text-muted-foreground">
              KAAMSETU is a digital skill identity and direct work discovery platform for India&apos;s vocational workforce. Craftspeople, independent contractors, customers, local vendors, and training institutes use the platform to establish clear work profiles and arrange direct trade engagements without middleman commissions.
            </p>
            <p className="text-muted-foreground">
              Commercial booking dispatch operates under a <strong className="text-foreground">Class B Controlled Rollout</strong> strictly limited to municipal boundaries of <strong className="text-foreground">Guwahati Urban</strong> (Kamrup Metropolitan District, Assam) and <strong className="text-foreground">Shillong Urban</strong> (East Khasi Hills District, Meghalaya).
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-bold text-brand-ink">2. User Eligibility</h2>
            <ul className="list-disc pl-5 space-y-1.5 text-muted-foreground">
              <li>You must be at least 18 years of age to register as a worker, contractor, vendor, or customer.</li>
              <li>You must provide a valid mobile number capable of OTP verification. One normalized phone number corresponds to one primary KAAMSETU account.</li>
              <li>Dispatch-eligible booking applies to authorized pilot zones (Guwahati Urban and Shillong Urban). Profiles created elsewhere remain valid digital skill portfolios and QR credentials.</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-bold text-brand-ink">3. Account Creation &amp; Security</h2>
            <p className="text-muted-foreground">
              Registration verifies mobile access via one-time OTP challenges. You are responsible for safeguarding your verification codes and password. Manage active sessions and multi-factor authentication in{" "}
              <Link href="/account/security" prefetch={false} className="text-brand-ink underline font-medium">
                Account Security
              </Link>.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-bold text-brand-ink">4. Worker and Customer Responsibilities</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
              <div className="p-4 rounded-sm border border-border bg-card space-y-2">
                <h3 className="font-bold text-brand-ink text-sm">For Tradespeople &amp; Workers</h3>
                <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                  Provide truthful self-declarations regarding years of experience, trade tools, and skill categories. Honor agreed schedules and reasonable workplace safety practices.
                </p>
              </div>
              <div className="p-4 rounded-sm border border-border bg-card space-y-2">
                <h3 className="font-bold text-brand-ink text-sm">For Homeowners &amp; Customers</h3>
                <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                  Provide safe, accessible work environments and settle agreed wages promptly upon completion without unfair deductions.
                </p>
              </div>
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-bold text-brand-ink">5. Bookings, Scope Changes &amp; Cancellations</h2>
            <p className="text-muted-foreground">
              Direct customer bookings establish a bilateral engagement between the customer and the independent tradesperson. Either party may cancel an unconfirmed request without penalty; any transit fee after site arrival must be agreed upfront.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-bold text-brand-ink">6. Permanent Zero-Commission Policy</h2>
            <div className="p-5 rounded-md bg-forest text-ivory border border-sand/30 space-y-2">
              <div className="flex items-center gap-2 text-sand">
                <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="font-bold text-xs uppercase tracking-wider">Constitutional Guarantee</span>
              </div>
              <p className="text-xs text-sand font-mono">
                platform_commission_amount = 0.00
              </p>
              <p className="text-xs sm:text-sm text-ivory/85 leading-relaxed">
                KAAMSETU charges <strong>0.00% commission</strong> on artisan earnings. 100% of the wage agreed between the customer and the tradesperson belongs to the worker.
              </p>
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-bold text-brand-ink">7. Verification Scope &amp; Limitations</h2>
            <p className="text-muted-foreground">
              KAAMSETU is an independent skill platform—not a government agency, UIDAI Aadhaar eKYC service, DigiLocker issuer, or background-check provider. Every badge reflects only its documented source:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-muted-foreground">
              <li><strong className="text-foreground">Self-Declared Testimony:</strong> Worker-entered trade details, tools, and voice descriptions—always clearly labeled as self-declared.</li>
              <li><strong className="text-foreground">Phone Verified:</strong> Proves one-time code access to the phone number via live SMS (or clearly labeled Sandbox Test Mode in test environments); never constitutes a government ID check or criminal background check.</li>
              <li><strong className="text-foreground">Peer Endorsement:</strong> References provided by registered craftspeople, site supervisors, or completed-booking clients.</li>
              <li><strong className="text-foreground">Institution Verified:</strong> Skill attestations recorded by authorized verifiers from participating vocational training institutes.</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-bold text-brand-ink">8. Prohibited Conduct</h2>
            <ul className="list-disc pl-5 space-y-1.5 text-muted-foreground">
              <li>Impersonating another individual or submitting forged identity credentials.</li>
              <li>Artificially manipulating endorsements, bookings, or trust scores.</li>
              <li>Harassing or discriminating against workers, customers, or platform operators.</li>
              <li>Attempting to scrape, bypass rate limits, or disrupt platform infrastructure.</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-bold text-brand-ink">9. Grievance Redressal &amp; Disputes</h2>
            <p className="text-muted-foreground">
              Users may file payment or workmanship grievances through{" "}
              <Link href="/dashboard" prefetch={false} className="text-brand-ink underline font-medium">
                /dashboard
              </Link>. KAAMSETU assists mediation via booking records while the underlying service agreement remains directly between worker and customer.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-bold text-brand-ink">10. Suspension and Termination</h2>
            <p className="text-muted-foreground">
              Accounts violating safety policies, engaging in credential forgery, or abusing platform security controls may be suspended or revoked.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-bold text-brand-ink">11. Limitation of Liability</h2>
            <p className="text-muted-foreground">
              KAAMSETU provides digital identity and discovery software. To the maximum extent permitted by applicable Indian law, KAAMSETU is not liable for indirect, incidental, or consequential damages arising from off-platform engagements or site disputes.
            </p>
          </section>

          <section className="space-y-3 border-t border-border pt-6">
            <h2 className="text-xl font-bold text-brand-ink">12. Governance Contact &amp; Amendments</h2>
            <p className="text-muted-foreground">
              Substantive updates to these terms as the rollout expands will be announced clearly on the platform. Manage your consents, personal data exports, or account closure in{" "}
              <Link href="/account/privacy" prefetch={false} className="text-brand-ink underline font-medium">
                Privacy &amp; Data Rights
              </Link>{" "}
              and review our{" "}
              <Link href="/privacy" className="text-brand-ink underline font-medium">
                Privacy Policy
              </Link>.
            </p>
          </section>
        </article>
      </div>
    </div>
  );
}
