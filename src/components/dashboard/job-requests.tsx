"use client";

import * as React from "react";
import {
  Briefcase,
  MapPin,
  Calendar,
  CheckCircle2,
  XCircle,
  Phone,
  IndianRupee,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DashboardBooking } from "@/types/dashboard";

interface JobRequestsProps {
  bookings: DashboardBooking[];
  onUpdateStatus: (
    bookingId: string,
    status: "confirmed" | "completed" | "cancelled"
  ) => Promise<void>;
}

export function JobRequests({ bookings, onUpdateStatus }: JobRequestsProps) {
  const [filter, setFilter] = React.useState<
    "all" | "requested" | "confirmed" | "completed"
  >("all");
  const [updatingId, setUpdatingId] = React.useState<string | null>(null);

  const filteredBookings = bookings.filter((b) => {
    if (filter === "all") return true;
    return b.status === filter;
  });

  const handleAction = async (
    bookingId: string,
    status: "confirmed" | "completed" | "cancelled"
  ) => {
    setUpdatingId(bookingId);
    try {
      await onUpdateStatus(bookingId, status);
    } finally {
      setUpdatingId(null);
    }
  };

  const getStatusBadge = (status: DashboardBooking["status"]) => {
    switch (status) {
      case "requested":
        return (
          <Badge variant="provisional" className="text-[10px] font-mono">
            PENDING APPROVAL
          </Badge>
        );
      case "confirmed":
        return (
          <Badge variant="verified" className="text-[10px] font-mono">
            CONFIRMED
          </Badge>
        );
      case "completed":
        return (
          <Badge variant="default" className="text-[10px] font-mono">
            COMPLETED
          </Badge>
        );
      case "cancelled":
        return (
          <Badge variant="outline" className="text-[10px] font-mono">
            DECLINED
          </Badge>
        );
      default:
        return null;
    }
  };

  return (
    <div className="rounded-md bg-card border border-border shadow-sovereign-sm p-5 sm:p-7 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-divider">
        <div>
          <div className="flex items-center gap-2">
            <Briefcase className="w-5 h-5 text-brand-ink" aria-hidden="true" />
            <h2 className="font-serif text-xl sm:text-2xl font-bold text-brand-ink">
              Client Service Bookings
            </h2>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Accept, complete, or decline incoming requests. Completed bookings update your earnings ledger with ₹0.00 commission.
          </p>
        </div>

        {/* Filter Controls */}
        <div
          role="group"
          aria-label="Filter bookings by status"
          className="flex flex-wrap items-center gap-1 bg-surface-subtle p-1 rounded-sm border border-border self-start sm:self-auto"
        >
          {(["all", "requested", "confirmed", "completed"] as const).map(
            (tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`px-3 py-2 rounded-xs font-semibold transition-colors capitalize text-xs min-h-[38px] ${
                  filter === tab
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:text-brand-ink"
                }`}
              >
                {tab === "all" ? "All" : tab}
              </button>
            )
          )}
        </div>
      </div>

      {/* Bookings List */}
      {filteredBookings.length === 0 ? (
        <div className="p-8 text-center rounded-md bg-surface-elevated border border-border text-xs text-muted-foreground">
          {bookings.length === 0
            ? "No client bookings recorded yet. When customers request your service, bookings will appear here."
            : `No bookings matching the "${filter}" filter.`}
        </div>
      ) : (
        <div className="space-y-4">
          {filteredBookings.map((b) => {
            const amount = b.finalCost ?? b.estimatedCost;
            return (
              <div
                key={b.id}
                className="p-5 rounded-md border border-border bg-surface-elevated space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-divider pb-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-brand-ink">
                      {b.bookingReference}
                    </span>
                    <span className="text-muted-foreground text-xs">·</span>
                    <span className="font-semibold text-xs text-foreground">
                      {b.clientName}
                    </span>
                  </div>
                  <div>{getStatusBadge(b.status)}</div>
                </div>

                <div className="space-y-1">
                  <h4 className="font-serif font-bold text-base text-brand-ink">
                    {b.serviceTitle}
                  </h4>
                  {b.description && (
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      {b.description}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5 text-xs text-muted-foreground pt-1">
                  <span className="inline-flex items-center gap-1.5 bg-surface-subtle px-2.5 py-1 rounded-xs border border-border font-mono">
                    <Calendar className="w-3.5 h-3.5 text-brand-ink" aria-hidden="true" />
                    {new Date(b.scheduledStart).toLocaleDateString("en-IN", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>

                  <span className="inline-flex items-center gap-1.5 bg-surface-subtle px-2.5 py-1 rounded-xs border border-border">
                    <MapPin className="w-3.5 h-3.5 text-brand-ink" aria-hidden="true" />
                    {b.locationAddress}, {b.locationCity}
                  </span>

                  {amount !== null && amount !== undefined && amount > 0 && (
                    <span className="inline-flex items-center gap-1 bg-surface-subtle px-2.5 py-1 rounded-xs border border-border font-bold text-brand-ink tabular-nums">
                      <IndianRupee className="w-3.5 h-3.5" aria-hidden="true" />
                      {amount.toLocaleString("en-IN")} (₹0 fee)
                    </span>
                  )}

                  {b.clientPhone && b.status === "confirmed" && (
                    <a
                      href={`tel:${b.clientPhone}`}
                      className="inline-flex items-center gap-1.5 bg-status-success-bg text-status-success px-2.5 py-1 rounded-xs border border-status-success/25 font-medium"
                    >
                      <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                      {b.clientPhone}
                    </a>
                  )}
                </div>

                <div className="pt-2 flex flex-wrap items-center gap-2 justify-end">
                  {b.status === "requested" && (
                    <>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={updatingId === b.id}
                        onClick={() => handleAction(b.id, "cancelled")}
                        className="text-destructive border-destructive/30 hover:bg-destructive/10 min-h-[44px] text-xs"
                      >
                        <XCircle className="w-4 h-4 mr-1.5" aria-hidden="true" />
                        Decline
                      </Button>
                      <Button
                        size="sm"
                        disabled={updatingId === b.id}
                        onClick={() => handleAction(b.id, "confirmed")}
                        className="min-h-[44px] text-xs px-4"
                      >
                        <CheckCircle2 className="w-4 h-4 mr-1.5" aria-hidden="true" />
                        Accept Booking
                      </Button>
                    </>
                  )}

                  {b.status === "confirmed" && (
                    <Button
                      size="sm"
                      disabled={updatingId === b.id}
                      onClick={() => handleAction(b.id, "completed")}
                      className="min-h-[44px] text-xs px-4"
                    >
                      <CheckCircle2 className="w-4 h-4 mr-1.5" aria-hidden="true" />
                      Mark Job Completed
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
