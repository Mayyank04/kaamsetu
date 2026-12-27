import * as React from "react";
import Link from "next/link";
import { ShieldCheck, AlertTriangle, CheckCircle2, Lock, ArrowRight } from "lucide-react";
import { VerifyLookupForm } from "@/components/verify/verify-lookup-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { buildPublicMetadata } from "@/lib/seo/metadata";
import { isDemoPersistenceAllowed } from "@/lib/demo/local-demo-store";

export const metadata = buildPublicMetadata({
  title: "Verify a Digital Skill Card | KAAMSETU",
  description:
    "Public credential verification lookup for KAAMSETU skill cards. Enter a Registry ID or scan a worker QR code to inspect active, sandbox, expired, or revoked status.",
  path: "/verify",
  keywords: [
    "Verify Skill Card",
    "KAAMSETU Registry Lookup",
    "QR Credential Verification",
    "Worker Identity Check India",
  ],
});

const STATUS_GUIDE = [
  {
    icon: CheckCircle2,
    badge: <Badge variant="verified">Verified Active</Badge>,
    title: "Signed & Active Skill Card",
    description:
      "Cryptographic signature is valid on the registry and the worker has enabled public sharing. Review individual badges for phone, peer, or institute status.",
  },
  {
    icon: AlertTriangle,
    badge: <Badge variant="provisional">Demo / Sandbox</Badge>,
    title: "Test Mode Record",
    description:
      "Issued in an isolated test or demonstration environment. Does not represent live carrier phone verification or government credentials.",
  },
  {
    icon: Lock,
    badge: <Badge variant="outline">Private Mode</Badge>,
    title: "Worker Privacy Enabled",
    description:
      "The craftsperson paused public sharing from their dashboard. Workers retain full control over when their record is publicly visible.",
  },
  {
    icon: ShieldCheck,
    badge: <Badge variant="destructive">Revoked / Tampered</Badge>,
    title: "Do Not Rely On This Card",
    description:
      "Displayed whenever a credential was revoked, suspended, expired, or fails digital signature verification.",
  },
];

export default function VerifyEntryPage() {
  return (
    <div className="space-y-14 sm:space-y-16 pb-20">
      <section className="border-b border-border bg-card pt-12 pb-14 sm:pt-16 sm:pb-16">
        <div className="container mx-auto px-4 sm:px-6 lg:px-8 max-w-3xl space-y-4">
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-brand-ink leading-tight">
            Verify a KAAMSETU Digital Skill Card
          </h1>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            Check the authenticity and live status of a worker&apos;s skill card using their Registry ID or QR code link—no account or sign-in required.
          </p>
        </div>
      </section>

      <section className="container mx-auto px-4 sm:px-6 lg:px-8 max-w-3xl space-y-10">
        <VerifyLookupForm showDemoSamples={isDemoPersistenceAllowed()} />

        <div className="space-y-4">
          <h2 className="text-xl font-bold tracking-tight text-brand-ink">
            How to read verification statuses
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {STATUS_GUIDE.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="rounded-md border border-border bg-card p-5 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    {item.badge}
                    <Icon className="h-4 w-4 text-brand-ink shrink-0" aria-hidden="true" />
                  </div>
                  <h3 className="font-bold text-sm text-brand-ink">{item.title}</h3>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {item.description}
                  </p>
                </div>
              );
            })}
          </div>
        </div>

        <div className="rounded-md border border-border bg-surface-elevated p-5 sm:p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="font-bold text-sm text-brand-ink">
              Looking for a skilled professional instead?
            </div>
            <p className="text-xs text-muted-foreground">
              Search electricians, plumbers, carpenters, tailors, and mechanics directly by trade and locality.
            </p>
          </div>
          <Button variant="outline" asChild className="shrink-0">
            <Link href="/find-professionals">
              Find Professionals
              <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </section>
    </div>
  );
}
