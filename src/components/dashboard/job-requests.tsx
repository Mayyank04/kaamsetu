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
  Wrench,
  Lock,
  Bell,
  CheckCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { DashboardBooking } from "@/types/dashboard";
import type { DemoNotificationRecord } from "@/lib/demo/local-demo-store";

interface JobRequestsProps {
  bookings: DashboardBooking[];
  onUpdateStatus: (
    bookingId: string,
    status: "confirmed" | "in_progress" | "completed" | "cancelled",
    cancellationReason?: string
  ) => Promise<void>;
}

export function JobRequests({ bookings, onUpdateStatus }: JobRequestsProps) {
  const [filter, setFilter] = React.useState<
    "all" | "requested" | "confirmed" | "in_progress" | "completed"
  >("all");
  const [updatingId, setUpdatingId] = React.useState<string | null>(null);
  const [declineId, setDeclineId] = React.useState<string | null>(null);
  const [declineReason, setDeclineReason] = React.useState("");
  const [notifications, setNotifications] = React.useState<DemoNotificationRecord[]>([]);
  const [unreadCount, setUnreadCount] = React.useState(0);

  React.useEffect(() => {
    let active = true;
    fetch("/api/notifications", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!active || !json?.success) return;
        setNotifications(Array.isArray(json.data) ? json.data : []);
        setUnreadCount(Number(json.meta?.unreadCount ?? 0));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [bookings]);

  const handleMarkAllRead = async () => {
    const res = await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ markAllRead: true }),
    });
    if (res.ok) {
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadCount(0);
    }
  };

  const filteredBookings = bookings.filter((b) => {
    if (filter === "all") return true;
    return b.status === filter;
  });

  const handleAction = async (
    bookingId: string,
    status: "confirmed" | "in_progress" | "completed" | "cancelled",
    reason?: string
  ) => {
    setUpdatingId(bookingId);
    try {
      await onUpdateStatus(bookingId, status, reason);
      if (status === "cancelled") {
        setDeclineId(null);
        setDeclineReason("");
      }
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
            ACCEPTED
          </Badge>
        );
      case "in_progress":
        return (
          <Badge variant="verified" className="text-[10px] font-mono">
            WORK IN PROGRESS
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
            CANCELLED / DECLINED
          </Badge>
        );
      default:
        return null;
    }
  };

  return (
    <div className="rounded-md bg-card border border-border shadow-sovereign-sm p-5 sm:p-7 space-y-6">
      {/* Unread Booking Notifications Strip */}
      {unreadCount > 0 && (
        <div
          className="p-3.5 rounded-sm bg-surface-elevated border border-border-strong flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
          data-testid="worker-notifications-banner"
        >
          <div className="space-y-0.5 min-w-0">
            <div className="flex items-center gap-2 text-xs font-bold text-brand-ink">
              <Bell className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{unreadCount} unread booking update{unreadCount === 1 ? "" : "s"}</span>
            </div>
            {notifications[0] && (
              <p className="text-xs text-muted-foreground truncate">
                {notifications[0].title} — {notifications[0].body}
              </p>
            )}
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleMarkAllRead}
            className="min-h-[40px] text-xs gap-1.5 shrink-0 self-start sm:self-center"
          >
            <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
            Mark read
          </Button>
        </div>
      )}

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
            Accept, start on-site, complete, or decline incoming requests. Completed bookings update your earnings ledger with ₹0.00 commission.
          </p>
        </div>

        {/* Filter Controls */}
        <div
          role="group"
          aria-label="Filter bookings by status"
          className="flex flex-wrap items-center gap-1 bg-surface-subtle p-1 rounded-sm border border-border self-start sm:self-auto"
        >
          {(["all", "requested", "confirmed", "in_progress", "completed"] as const).map(
            (tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`px-3 py-2 rounded-xs font-semibold transition-colors capitalize text-xs min-h-[40px] ${
                  filter === tab
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:text-brand-ink"
                }`}
              >
                {tab === "in_progress" ? "In Progress" : tab}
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
            const contactUnlocked = b.status === "confirmed" || b.status === "in_progress";
            return (
              <div
                key={b.id}
                className="p-5 rounded-md border border-border bg-surface-elevated space-y-3"
                data-testid={`worker-booking-card-${b.bookingReference}`}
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
                    {(b.rescheduleCount || 0) > 0 && (
                      <Badge variant="outline" className="text-[10px] font-mono">
                        Rescheduled ×{b.rescheduleCount}
                      </Badge>
                    )}
                    {b.disputeStatus === "open" && (
                      <Badge variant="provisional" className="text-[10px] font-mono">
                        Support Open
                      </Badge>
                    )}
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
                    {new Date(b.scheduledStart).toLocaleString("en-IN", {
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
                      {amount.toLocaleString("en-IN")} (₹0.00 fee)
                    </span>
                  )}

                  {contactUnlocked && b.clientPhone ? (
                    <a
                      href={`tel:${b.clientPhone}`}
                      className="inline-flex items-center gap-1.5 bg-status-success-bg text-status-success px-2.5 py-1 rounded-xs border border-status-success/25 font-medium"
                    >
                      <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                      {b.clientPhone}
                    </a>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 bg-surface-subtle px-2.5 py-1 rounded-xs border border-border text-[11px]">
                      <Lock className="w-3 h-3" aria-hidden="true" />
                      {b.status === "requested"
                        ? "Phone unlocks after acceptance"
                        : "Contact privacy archived"}
                    </span>
                  )}
                </div>

                {/* Inline Decline Reason Input */}
                {declineId === b.id && b.status === "requested" && (
                  <div className="p-3 rounded-sm bg-destructive/5 border border-destructive/25 flex flex-col sm:flex-row gap-2">
                    <Input
                      type="text"
                      placeholder="Optional reason for declining (e.g. schedule full)..."
                      value={declineReason}
                      onChange={(e) => setDeclineReason(e.target.value)}
                      className="h-11 text-xs flex-1"
                    />
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        disabled={updatingId === b.id}
                        onClick={() => handleAction(b.id, "cancelled", declineReason)}
                        className="min-h-[44px] text-xs px-4"
                      >
                        Confirm Decline
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setDeclineId(null)}
                        className="min-h-[44px] text-xs"
                      >
                        Back
                      </Button>
                    </div>
                  </div>
                )}

                <div className="pt-2 flex flex-wrap items-center gap-2 justify-end">
                  {b.status === "requested" && declineId !== b.id && (
                    <>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={updatingId === b.id}
                        onClick={() => setDeclineId(b.id)}
                        data-testid={`btn-worker-decline-${b.bookingReference}`}
                        className="text-destructive border-destructive/30 hover:bg-destructive/10 min-h-[44px] text-xs"
                      >
                        <XCircle className="w-4 h-4 mr-1.5" aria-hidden="true" />
                        Decline
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={updatingId === b.id}
                        onClick={() => handleAction(b.id, "confirmed")}
                        data-testid={`btn-worker-accept-${b.bookingReference}`}
                        className="min-h-[44px] text-xs px-4"
                      >
                        <CheckCircle2 className="w-4 h-4 mr-1.5" aria-hidden="true" />
                        Accept Booking
                      </Button>
                    </>
                  )}

                  {b.status === "confirmed" && (
                    <>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={updatingId === b.id}
                        onClick={() => handleAction(b.id, "in_progress")}
                        data-testid={`btn-worker-start-${b.bookingReference}`}
                        className="min-h-[44px] text-xs px-4"
                      >
                        <Wrench className="w-4 h-4 mr-1.5" aria-hidden="true" />
                        Start Work On-Site
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={updatingId === b.id}
                        onClick={() => handleAction(b.id, "completed")}
                        data-testid={`btn-worker-complete-${b.bookingReference}`}
                        className="min-h-[44px] text-xs px-4"
                      >
                        <CheckCircle2 className="w-4 h-4 mr-1.5" aria-hidden="true" />
                        Mark Job Completed
                      </Button>
                    </>
                  )}

                  {b.status === "in_progress" && (
                    <Button
                      type="button"
                      size="sm"
                      disabled={updatingId === b.id}
                      onClick={() => handleAction(b.id, "completed")}
                      data-testid={`btn-worker-complete-${b.bookingReference}`}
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
