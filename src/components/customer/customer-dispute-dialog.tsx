"use client";

import * as React from "react";
import { X, AlertTriangle, CheckCircle2, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { DemoBookingDisputeRecord } from "@/lib/demo/local-demo-store";
import { useModalFocusTrap } from "@/lib/a11y/use-modal-focus";

interface CustomerDisputeDialogProps {
  isOpen: boolean;
  onClose: () => void;
  bookingId: string;
  bookingReference: string;
  serviceTitle: string;
  onDisputeCreated: (dispute: DemoBookingDisputeRecord) => void;
}

const DISPUTE_CATEGORIES: Array<{
  value: DemoBookingDisputeRecord["category"];
  label: string;
}> = [
  { value: "support_help", label: "General Support / Coordination Help" },
  { value: "no_show", label: "Professional / Customer Did Not Arrive" },
  { value: "work_quality", label: "Work Quality or Incomplete Task" },
  { value: "pricing_mismatch", label: "Agreed Wage or Pricing Mismatch" },
  { value: "cancellation_dispute", label: "Last-Minute Cancellation Concern" },
  { value: "safety_conduct", label: "Safety or Conduct Concern" },
];

export function CustomerDisputeDialog({
  isOpen,
  onClose,
  bookingId,
  bookingReference,
  serviceTitle,
  onDisputeCreated,
}: CustomerDisputeDialogProps) {
  const [category, setCategory] =
    React.useState<DemoBookingDisputeRecord["category"]>("support_help");
  const [reason, setReason] = React.useState("");
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [submitted, setSubmitted] = React.useState(false);
  const dialogRef = useModalFocusTrap<HTMLDivElement>(isOpen, onClose);

  React.useEffect(() => {
    if (isOpen) {
      setCategory("support_help");
      setReason("");
      setError(null);
      setSubmitted(false);
    }
  }, [isOpen, bookingId]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reason.trim().length < 10 || isSubmitting) return;
    setIsSubmitting(true);
    setError(null);

    try {
      const res = await fetch(`/api/bookings/${encodeURIComponent(bookingId)}/disputes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category,
          reason: reason.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        throw new Error(
          json.message ||
            (typeof json.error === "string" ? json.error : json.error?.message) ||
            "Could not submit support request."
        );
      }

      setSubmitted(true);
      onDisputeCreated(json.data as DemoBookingDisputeRecord);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not submit support request.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      ref={dialogRef}
      className="fixed inset-0 z-50 bg-forest-950/75 flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dispute-dialog-title"
    >
      <div className="bg-card w-full max-w-lg rounded-md border border-border shadow-sovereign-lg p-5 sm:p-6 space-y-4 my-auto max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <div className="flex items-center justify-between pb-3 border-b border-divider">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-5 h-5 text-status-warning shrink-0" aria-hidden="true" />
            <h3 id="dispute-dialog-title" className="text-lg font-bold text-brand-ink truncate">
              Booking Support &amp; Dispute
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close support dialog"
            className="text-muted-foreground hover:text-brand-ink min-h-[44px] min-w-[44px] flex items-center justify-center rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {submitted ? (
          <div className="text-center py-6 space-y-3" data-testid="dispute-success-panel">
            <div className="w-12 h-12 rounded-full bg-status-success-bg text-status-success flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-6 h-6" aria-hidden="true" />
            </div>
            <h4 className="text-lg font-bold text-brand-ink">Support Case Logged</h4>
            <p className="text-xs text-muted-foreground max-w-sm mx-auto leading-relaxed">
              Your case for booking <strong className="font-mono text-brand-ink">{bookingReference}</strong> has been recorded and the counterparty has been notified.
            </p>
            <Button type="button" onClick={onClose} className="min-h-[44px] px-6 text-sm">
              Done
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div
                role="alert"
                className="p-3 rounded-sm bg-destructive/10 border border-destructive/30 text-xs text-destructive flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <div className="p-3 rounded-sm bg-surface-elevated border border-border text-xs text-foreground">
              Booking <strong className="font-mono text-brand-ink">{bookingReference}</strong> — {serviceTitle}
            </div>

            <div className="space-y-1">
              <label htmlFor="dispute-category" className="text-xs font-semibold text-brand-ink block">
                Issue Category *
              </label>
              <select
                id="dispute-category"
                value={category}
                onChange={(e) =>
                  setCategory(e.target.value as DemoBookingDisputeRecord["category"])
                }
                className="w-full h-11 px-3 rounded-sm border border-border-strong bg-card text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              >
                {DISPUTE_CATEGORIES.map((opt) => (
                  <option key={opt.value} value={opt.value} className="bg-card text-foreground">
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="dispute-reason" className="text-xs font-semibold text-brand-ink block">
                Describe What Happened * (at least 10 characters)
              </label>
              <Textarea
                id="dispute-reason"
                value={reason}
                onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setReason(e.target.value)}
                placeholder="Share clear details about the schedule, work status, or support needed..."
                required
                minLength={10}
                maxLength={1000}
                className="text-sm min-h-[100px] resize-none"
              />
            </div>

            <div className="flex justify-end gap-2.5 pt-2 border-t border-divider">
              <Button type="button" variant="outline" onClick={onClose} className="min-h-[44px] text-sm">
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isSubmitting || reason.trim().length < 10}
                data-testid="btn-submit-dispute"
                className="min-h-[44px] px-5 text-sm font-semibold"
              >
                {isSubmitting ? "Submitting..." : "Submit Support Request"}
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
