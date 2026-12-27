"use client";

import * as React from "react";
import { Star, Quote, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { DashboardReview } from "@/types/dashboard";

interface ReviewsViewProps {
  reviews: DashboardReview[];
}

export function ReviewsView({ reviews }: ReviewsViewProps) {
  const averageRating =
    reviews.length > 0
      ? (
          reviews.reduce((acc, curr) => acc + curr.rating, 0) / reviews.length
        ).toFixed(1)
      : null;

  return (
    <div className="rounded-md bg-card border border-border shadow-sovereign-sm p-5 sm:p-7 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-divider">
        <div>
          <div className="flex items-center gap-2">
            <Star
              className="w-5 h-5 text-status-warning fill-current"
              aria-hidden="true"
            />
            <h2 className="font-serif text-xl sm:text-2xl font-bold text-brand-ink">
              Client &amp; Contractor Reviews
            </h2>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Post-completion feedback linked strictly to real finished bookings.
          </p>
        </div>

        <div className="flex items-center gap-2 bg-surface-subtle px-3.5 py-2 rounded-sm border border-border self-start sm:self-auto">
          {averageRating ? (
            <>
              <span className="font-mono font-bold text-xs text-brand-ink tabular-nums">
                {averageRating} / 5.0
              </span>
              <span className="text-[11px] text-muted-foreground font-mono">
                ({reviews.length} review{reviews.length === 1 ? "" : "s"})
              </span>
            </>
          ) : (
            <span className="text-[11px] text-muted-foreground font-mono">
              No reviews yet
            </span>
          )}
        </div>
      </div>

      {reviews.length === 0 ? (
        <div className="p-6 rounded-md bg-surface-elevated border border-border text-center text-xs text-muted-foreground leading-relaxed">
          No client or contractor reviews submitted yet. KAAMSETU never displays fabricated ratings or placeholder testimonials.
        </div>
      ) : (
        <div className="space-y-4">
          {reviews.map((rev) => (
            <div
              key={rev.id}
              className="p-4 sm:p-5 rounded-md border border-border bg-surface-elevated space-y-3"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-divider pb-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-xs sm:text-sm text-brand-ink">
                    {rev.customerName}
                  </span>
                  {rev.contractorSigned && (
                    <Badge variant="sand" className="text-[10px] font-mono gap-1">
                      <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                      CONTRACTOR SEAL
                    </Badge>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <div className="flex items-center text-status-warning">
                    {Array.from({ length: rev.rating }).map((_, i) => (
                      <Star
                        key={i}
                        className="w-3.5 h-3.5 fill-current"
                        aria-hidden="true"
                      />
                    ))}
                  </div>
                  <span className="font-mono text-xs font-bold text-brand-ink tabular-nums">
                    {rev.rating}.0
                  </span>
                </div>
              </div>

              <p className="text-xs text-foreground leading-relaxed italic flex items-start gap-2">
                <Quote
                  className="w-3.5 h-3.5 text-brand-ink shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <span>{rev.comment}</span>
              </p>

              <div className="flex flex-wrap items-center gap-4 text-[11px] text-muted-foreground font-mono pt-1">
                {rev.qualityRating ? (
                  <span>Technical Quality: {rev.qualityRating}/5</span>
                ) : null}
                {rev.punctualityRating ? (
                  <span>Punctuality: {rev.punctualityRating}/5</span>
                ) : null}
                <span>
                  {new Date(rev.createdAt).toLocaleDateString("en-IN", {
                    month: "short",
                    year: "numeric",
                  })}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
