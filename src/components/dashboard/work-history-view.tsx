"use client";

import * as React from "react";
import {
  FileText,
  CheckCircle2,
  Calendar,
  Clock,
  Copy,
  Check,
  Hash,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { DashboardWorkRecord } from "@/types/dashboard";

interface WorkHistoryViewProps {
  workRecords: DashboardWorkRecord[];
}

export function WorkHistoryView({ workRecords }: WorkHistoryViewProps) {
  const [copiedHash, setCopiedHash] = React.useState<string | null>(null);

  const handleCopy = (hash: string) => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(hash);
      setCopiedHash(hash);
      setTimeout(() => setCopiedHash(null), 2000);
    }
  };

  return (
    <div className="rounded-md bg-card border border-border shadow-sovereign-sm p-5 sm:p-7 space-y-6">
      <div className="pb-4 border-b border-divider">
        <div className="flex items-center gap-2">
          <FileText className="w-5 h-5 text-brand-ink" aria-hidden="true" />
          <h2 className="font-serif text-xl sm:text-2xl font-bold text-brand-ink">
            Work History &amp; Completed Jobs
          </h2>
        </div>
        <p className="text-xs text-muted-foreground mt-0.5">
          Recorded job completions and contractor-signed work logs tied to your skill identity.
        </p>
      </div>

      {workRecords.length === 0 ? (
        <div className="p-6 rounded-md bg-surface-elevated border border-border text-center text-xs text-muted-foreground leading-relaxed">
          No completed work records logged yet. Completed bookings and contractor project sign-offs will automatically appear here.
        </div>
      ) : (
        <div className="space-y-4">
          {workRecords.map((rec) => (
            <div
              key={rec.id}
              className="p-4 sm:p-5 rounded-md border border-border bg-surface-elevated space-y-3"
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
                <div>
                  <h3 className="font-serif font-bold text-base text-brand-ink">
                    {rec.projectTitle}
                  </h3>
                  <p className="text-xs font-medium text-foreground mt-0.5">
                    Client / Contractor: {rec.contractorOrClient}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 self-start">
                  {rec.verifiedByContractor ? (
                    <Badge variant="verified" className="text-[10px] font-mono gap-1">
                      <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                      CONTRACTOR SIGNED
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="text-[10px] font-mono">
                      COMPLETED BOOKING
                    </Badge>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 text-xs text-muted-foreground font-mono">
                <span className="inline-flex items-center gap-1.5 bg-surface-subtle px-2.5 py-1 rounded-xs border border-border">
                  <Calendar className="w-3 h-3 text-brand-ink" aria-hidden="true" />
                  {rec.startDate} to {rec.endDate || "Present"}
                </span>

                {rec.hoursLogged ? (
                  <span className="inline-flex items-center gap-1.5 bg-surface-subtle px-2.5 py-1 rounded-xs border border-border">
                    <Clock className="w-3 h-3 text-brand-ink" aria-hidden="true" />
                    {rec.hoursLogged} Hours Logged
                  </span>
                ) : null}

                <span className="inline-flex items-center gap-1.5 bg-surface-subtle px-2.5 py-1 rounded-xs border border-border">
                  {rec.location}
                </span>
              </div>

              {rec.verificationHash && (
                <div className="p-2.5 rounded-sm bg-surface-subtle border border-border flex items-center justify-between gap-2 text-xs font-mono">
                  <div className="flex items-center gap-1.5 text-muted-foreground truncate">
                    <Hash className="w-3.5 h-3.5 shrink-0 text-brand-ink" aria-hidden="true" />
                    <span className="text-[10px] uppercase shrink-0">
                      Ledger Hash:
                    </span>
                    <span className="text-xs truncate text-brand-ink font-semibold">
                      {rec.verificationHash}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleCopy(rec.verificationHash!)}
                    className="text-brand-ink hover:opacity-80 shrink-0 p-1.5 rounded-xs min-w-[36px] min-h-[36px] flex items-center justify-center"
                    aria-label="Copy verification hash"
                  >
                    {copiedHash === rec.verificationHash ? (
                      <Check className="w-3.5 h-3.5 text-status-success" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
