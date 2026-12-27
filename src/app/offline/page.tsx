"use client";

import Link from "next/link";
import { WifiOff, RotateCcw, Home, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function OfflinePage() {
  return (
    <div className="min-h-[75vh] flex items-center justify-center px-4 py-12 bg-background">
      <div className="max-w-md w-full bg-card border border-border rounded-md p-6 sm:p-8 text-center shadow-sovereign-sm space-y-6">
        <div className="w-14 h-14 mx-auto rounded-sm bg-surface-subtle border border-border flex items-center justify-center text-brand-ink">
          <WifiOff className="w-7 h-7" aria-hidden="true" />
        </div>

        <div className="space-y-2">
          <h1 className="text-2xl font-bold tracking-tight text-brand-ink">
            You appear to be offline
          </h1>
          <p className="text-sm text-muted-foreground leading-relaxed">
            KAAMSETU cannot reach the network right now. Any onboarding draft saved on this device remains stored locally until your connection returns.
          </p>
        </div>

        <div className="bg-surface-elevated border border-border rounded-sm p-4 text-left space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-bold text-brand-ink">
            <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Your drafts stay on this device</span>
          </div>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Once mobile data or Wi-Fi reconnects, reload this page to resume onboarding, profile edits, or directory search.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <Button
            type="button"
            onClick={() => window.location.reload()}
            className="min-h-[44px] text-sm font-semibold"
          >
            <RotateCcw className="mr-2 w-4 h-4" aria-hidden="true" />
            Retry Connection
          </Button>

          <Button variant="outline" asChild className="min-h-[44px] text-sm">
            <Link href="/">
              <Home className="mr-2 w-4 h-4" aria-hidden="true" />
              Return Home
            </Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
