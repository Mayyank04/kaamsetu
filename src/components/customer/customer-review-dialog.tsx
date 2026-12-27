"use client";

import * as React from "react";
import { Star, X, CheckCircle2, AlertCircle, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useModalFocusTrap } from "@/lib/a11y/use-modal-focus";

interface CustomerReviewDialogProps {
  isOpen: boolean;
  onClose: () => void;
  bookingId: string;
  workerProfileId: string;
  workerName: string;
  onReviewSubmitted: (review: {
    id: string;
    rating: number;
    quality_rating: number | null;
    punctuality_rating: number | null;
    comment: string | null;
    created_at: string;
  }) => void;
}

export function CustomerReviewDialog({
  isOpen,
  onClose,
  bookingId,
  workerProfileId,
  workerName,
  onReviewSubmitted,
}: CustomerReviewDialogProps) {
  const [rating, setRating] = React.useState(5);
  const [qualityRating, setQualityRating] = React.useState(5);
  const [punctualityRating, setPunctualityRating] = React.useState(5);
  const [comment, setComment] = React.useState("");
  const dialogRef = useModalFocusTrap<HTMLDivElement>(isOpen, onClose);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState(false);

  React.useEffect(() => {
    if (isOpen) {
      setRating(5);
      setQualityRating(5);
      setPunctualityRating(5);
      setComment("");
      setError(null);
      setSuccess(false);
    }
  }, [isOpen, bookingId]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (comment.trim().length < 5 || isSubmitting) return;

    setIsSubmitting(true);
    setError(null);

    try {
      const res = await fetch("/api/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          booking_id: bookingId,
          worker_profile_id: workerProfileId,
          rating,
          quality_rating: qualityRating,
          punctuality_rating: punctualityRating,
          comment: comment.trim(),
        }),
      });

      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        throw new Error(
          json.message ||
            (typeof json.error === "string" ? json.error : json.error?.message) ||
            "Could not submit review."
        );
      }

      setSuccess(true);
      onReviewSubmitted(json.data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Error submitting review.");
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
      aria-labelledby="review-dialog-title"
    >
      <div className="bg-card w-full max-w-lg rounded-md border border-border shadow-sovereign-lg p-5 sm:p-6 space-y-4 my-auto max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <div className="flex items-center justify-between pb-3 border-b border-divider">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="w-5 h-5 text-brand-ink shrink-0" aria-hidden="true" />
            <h3 id="review-dialog-title" className="text-lg font-bold text-brand-ink truncate">
              Leave a Verified Customer Review
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close review dialog"
            className="text-muted-foreground hover:text-brand-ink min-h-[44px] min-w-[44px] flex items-center justify-center rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {success ? (
          <div className="text-center py-6 space-y-3" data-testid="review-success-panel">
            <div className="w-12 h-12 rounded-full bg-status-success-bg text-status-success flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-6 h-6" aria-hidden="true" />
            </div>
            <h4 className="text-lg font-bold text-brand-ink">Verified Review Published</h4>
            <p className="text-xs text-muted-foreground max-w-sm mx-auto leading-relaxed">
              Thank you for sharing honest feedback on {workerName}&apos;s completed work. Your verified review is now linked to their profile.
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
              Reviewing completed booking with <strong className="text-brand-ink">{workerName}</strong>. Only customers with a completed booking can submit a verified review.
            </div>

            {/* Overall Rating */}
            <div className="space-y-1.5 text-center py-1">
              <span className="text-xs font-bold text-brand-ink uppercase tracking-wider block">
                Overall Workmanship Rating
              </span>
              <div className="flex items-center justify-center gap-1.5">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    aria-label={`Rate ${star} out of 5 stars`}
                    onClick={() => setRating(star)}
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-sm hover:bg-surface-subtle transition-colors"
                  >
                    <Star
                      className={`w-6 h-6 ${
                        star <= rating
                          ? "fill-amber-400 text-amber-500"
                          : "text-muted-foreground/40"
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                ))}
              </div>
              <span className="font-mono text-xs font-bold text-brand-ink">
                {rating} / 5 Stars
              </span>
            </div>

            {/* Sub-ratings */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="space-y-1">
                <span className="font-semibold text-foreground block">Work Quality (1–5)</span>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((s) => (
                    <button
                      key={s}
                      type="button"
                      aria-label={`Quality rating ${s} of 5`}
                      onClick={() => setQualityRating(s)}
                      className="min-h-[40px] min-w-[36px] flex items-center justify-center rounded-xs hover:bg-surface-subtle"
                    >
                      <Star
                        className={`w-4 h-4 ${
                          s <= qualityRating
                            ? "fill-amber-400 text-amber-500"
                            : "text-muted-foreground/40"
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <span className="font-semibold text-foreground block">
                  Punctuality &amp; Safety (1–5)
                </span>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((s) => (
                    <button
                      key={s}
                      type="button"
                      aria-label={`Punctuality rating ${s} of 5`}
                      onClick={() => setPunctualityRating(s)}
                      className="min-h-[40px] min-w-[36px] flex items-center justify-center rounded-xs hover:bg-surface-subtle"
                    >
                      <Star
                        className={`w-4 h-4 ${
                          s <= punctualityRating
                            ? "fill-amber-400 text-amber-500"
                            : "text-muted-foreground/40"
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Comment */}
            <div className="space-y-1">
              <label htmlFor="review-comment" className="text-xs font-semibold text-brand-ink block">
                Feedback &amp; Job Notes * (at least 5 characters)
              </label>
              <Textarea
                id="review-comment"
                placeholder="Describe workmanship quality, safety, punctuality, and clarity of communication..."
                value={comment}
                onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setComment(e.target.value)}
                required
                minLength={5}
                maxLength={1500}
                className="text-sm min-h-[88px] resize-none"
              />
            </div>

            <div className="flex justify-end gap-2.5 pt-2 border-t border-divider">
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
                className="min-h-[44px] text-sm"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isSubmitting || comment.trim().length < 5}
                data-testid="btn-submit-review"
                className="min-h-[44px] px-5 text-sm font-semibold"
              >
                {isSubmitting ? "Publishing Review..." : "Submit Verified Review"}
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
