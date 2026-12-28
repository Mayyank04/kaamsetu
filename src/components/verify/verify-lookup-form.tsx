"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { QrCode, Search, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";

interface SampleCardRef {
  registryId: string;
  label: string;
  trade: string;
}

const SAMPLE_DEMO_CARDS: SampleCardRef[] = [
  { registryId: "IN-RJ-2026-4029-KS", label: "Rameshwar Sharma", trade: "Master Electrician" },
  { registryId: "IN-AS-2026-1102-KS", label: "Bipul Kalita", trade: "Bamboo & Cane Carpenter" },
];

function extractRegistryId(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return "";
  try {
    if (/^https?:\/\//i.test(trimmed)) {
      const url = new URL(trimmed);
      const match = url.pathname.match(/\/verify\/([^/]+)/i);
      if (match?.[1]) return decodeURIComponent(match[1]);
    }
  } catch {
    // Fall back to direct string parsing
  }
  const slashMatch = trimmed.match(/\/verify\/([^/?#]+)/i);
  if (slashMatch?.[1]) return decodeURIComponent(slashMatch[1]);
  return trimmed;
}

export function VerifyLookupForm({ showDemoSamples = false }: { showDemoSamples?: boolean }) {
  const router = useRouter();
  const [input, setInput] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = extractRegistryId(input);
    if (!cleaned || cleaned.length < 4) {
      setError("Enter a valid Registry ID (for example, IN-RJ-2026-4029-KS) or paste a verification URL.");
      return;
    }
    setError(null);
    router.push(`/verify/${encodeURIComponent(cleaned)}`);
  };

  return (
    <div className="rounded-md border border-border bg-card p-6 sm:p-8 shadow-sovereign-sm space-y-6">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="verify-registry-id">Registry ID or QR Verification Link</Label>
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <QrCode
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                id="verify-registry-id"
                type="text"
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="e.g. IN-RJ-2026-4029-KS"
                aria-invalid={error ? "true" : undefined}
                aria-describedby={error ? "verify-id-error" : "verify-id-help"}
                className="pl-10 font-mono"
              />
            </div>
            <Button type="submit" className="min-h-[44px] px-6 font-semibold shrink-0">
              <Search className="mr-2 h-4 w-4" aria-hidden="true" />
              Check Credential
            </Button>
          </div>
          {error ? (
            <p id="verify-id-error" role="alert" className="text-xs text-destructive font-medium">
              {error}
            </p>
          ) : (
            <p id="verify-id-help" className="text-xs text-muted-foreground">
              You can type the Registry ID printed on the skill card or paste the full QR link.
            </p>
          )}
        </div>
      </form>

      {showDemoSamples && (
        <div className="pt-4 border-t border-divider space-y-2.5">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-muted-foreground">
              Try an illustrative demo card:
            </span>
            <Badge variant="sand">Demo Mode</Badge>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {SAMPLE_DEMO_CARDS.map((card) => (
              <button
                key={card.registryId}
                type="button"
                onClick={() => router.push(`/verify/${encodeURIComponent(card.registryId)}`)}
                className="min-h-[44px] flex items-center justify-between gap-2 rounded-sm border border-border bg-surface-elevated px-3.5 py-2.5 text-left hover:bg-surface-subtle transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="min-w-0">
                  <div className="font-mono text-xs font-bold text-brand-ink truncate">
                    {card.registryId}
                  </div>
                  <div className="text-xs text-muted-foreground truncate">
                    {card.label} · {card.trade}
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-brand-ink shrink-0" aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
