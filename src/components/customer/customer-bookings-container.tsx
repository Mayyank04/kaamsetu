"use client";

import * as React from "react";
import Link from "next/link";
import {
  BookingCard,
  CustomerBookingItem,
} from "@/components/customer/booking-card";
import { CustomerReviewDialog } from "@/components/customer/customer-review-dialog";
import { CustomerDisputeDialog } from "@/components/customer/customer-dispute-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Briefcase,
  Search,
  Bell,
  CheckCheck,
  RefreshCw,
} from "lucide-react";
import type {
  DemoBookingDisputeRecord,
  DemoNotificationRecord,
} from "@/lib/demo/local-demo-store";

interface CustomerBookingsContainerProps {
  initialBookings: CustomerBookingItem[];
  initialNotifications?: DemoNotificationRecord[];
  initialUnreadCount?: number;
  initialError?: string | null;
}

export function CustomerBookingsContainer({
  initialBookings,
  initialNotifications = [],
  initialUnreadCount = 0,
  initialError = null,
}: CustomerBookingsContainerProps) {
  const [bookings, setBookings] =
    React.useState<CustomerBookingItem[]>(initialBookings);
  const [notifications, setNotifications] =
    React.useState<DemoNotificationRecord[]>(initialNotifications);
  const [unreadCount, setUnreadCount] =
    React.useState<number>(initialUnreadCount);
  const [showNotifications, setShowNotifications] = React.useState(
    initialUnreadCount > 0
  );
  const [isRefreshing, setIsRefreshing] = React.useState(false);
  const [loadError, setLoadError] = React.useState<string | null>(initialError);

  const [filter, setFilter] = React.useState<
    "all" | "active" | "completed" | "cancelled"
  >("all");
  const [reviewBooking, setReviewBooking] =
    React.useState<CustomerBookingItem | null>(null);
  const [disputeBooking, setDisputeBooking] =
    React.useState<CustomerBookingItem | null>(null);

  const refreshData = React.useCallback(async () => {
    setIsRefreshing(true);
    setLoadError(null);
    try {
      const [bkRes, notifRes] = await Promise.all([
        fetch("/api/customer/bookings", { cache: "no-store" }),
        fetch("/api/notifications", { cache: "no-store" }),
      ]);

      const bkJson = await bkRes.json().catch(() => ({}));
      if (!bkRes.ok || !bkJson.success) {
        throw new Error(
          bkJson.message ||
            (typeof bkJson.error === "string" ? bkJson.error : bkJson.error?.message) ||
            "Could not refresh your bookings right now."
        );
      }
      setBookings(Array.isArray(bkJson.data) ? bkJson.data : []);

      if (notifRes.ok) {
        const notifJson = await notifRes.json().catch(() => ({}));
        if (notifJson.success && Array.isArray(notifJson.data)) {
          setNotifications(notifJson.data);
          setUnreadCount(Number(notifJson.meta?.unreadCount ?? 0));
        }
      }
    } catch (err: unknown) {
      setLoadError(
        err instanceof Error
          ? err.message
          : "Could not refresh booking history. Please try again."
      );
    } finally {
      setIsRefreshing(false);
    }
  }, []);

  const handleTransitionStatus = async (
    bookingId: string,
    newStatus: "completed" | "cancelled",
    reason?: string
  ): Promise<string | null> => {
    try {
      const res = await fetch(`/api/bookings/${encodeURIComponent(bookingId)}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: newStatus,
          cancellation_reason: reason?.trim() || undefined,
        }),
      });

      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        return (
          json.message ||
          (typeof json.error === "string" ? json.error : json.error?.message) ||
          "Could not update booking status."
        );
      }

      await refreshData();
      return null;
    } catch (err: unknown) {
      return err instanceof Error ? err.message : "Network error updating booking.";
    }
  };

  const handleReschedule = async (
    bookingId: string,
    scheduledStart: string,
    scheduledEnd: string,
    reason: string
  ): Promise<string | null> => {
    try {
      const res = await fetch(`/api/bookings/${encodeURIComponent(bookingId)}/reschedule`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scheduled_start: scheduledStart,
          scheduled_end: scheduledEnd,
          reason,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        return (
          json.message ||
          (typeof json.error === "string" ? json.error : json.error?.message) ||
          "Could not reschedule booking."
        );
      }

      await refreshData();
      return null;
    } catch (err: unknown) {
      return err instanceof Error ? err.message : "Network error rescheduling booking.";
    }
  };

  const handleMarkNotificationsRead = async (options: {
    notificationId?: string;
    markAllRead?: boolean;
  }) => {
    try {
      const res = await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(options),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success) {
        setNotifications((prev) =>
          prev.map((n) =>
            options.markAllRead || n.id === options.notificationId
              ? { ...n, is_read: true, read_at: new Date().toISOString() }
              : n
          )
        );
        setUnreadCount(Number(json.data?.unreadCount ?? 0));
      }
    } catch {
      // Non-fatal UI error
    }
  };

  const handleDisputeCreated = (dispute: DemoBookingDisputeRecord) => {
    setBookings((prev) =>
      prev.map((b) =>
        b.id === dispute.booking_id
          ? {
              ...b,
              dispute_status: "open",
              disputes: [dispute, ...(b.disputes || [])],
              pricing: b.pricing
                ? {
                    ...b.pricing,
                    paymentStatus: "disputed",
                    paymentStatusLabel: "Under dispute review",
                  }
                : b.pricing,
            }
          : b
      )
    );
  };

  const filteredBookings = bookings.filter((b) => {
    if (filter === "all") return true;
    if (filter === "active")
      return (
        b.status === "requested" ||
        b.status === "confirmed" ||
        b.status === "in_progress"
      );
    if (filter === "completed") return b.status === "completed";
    if (filter === "cancelled") return b.status === "cancelled";
    return true;
  });

  const activeCount = bookings.filter(
    (b) =>
      b.status === "requested" ||
      b.status === "confirmed" ||
      b.status === "in_progress"
  ).length;
  const completedCount = bookings.filter((b) => b.status === "completed").length;
  const cancelledCount = bookings.filter((b) => b.status === "cancelled").length;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-6">
      {/* 1. Customer Bookings Header & Real Metrics */}
      <section className="rounded-md bg-card border border-border shadow-sovereign-sm p-5 sm:p-7 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-divider">
          <div className="space-y-1">
            <span className="text-[11px] font-mono uppercase tracking-wider text-brand-ink font-semibold block">
              Customer Service Lifecycle · ₹0.00 Platform Commission
            </span>
            <h1 className="text-2xl sm:text-3xl font-bold text-brand-ink tracking-tight">
              My Service Bookings
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground">
              Track approval, manage schedules, confirm completed work, and leave verified reviews.
            </p>
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0 self-start sm:self-center">
            <Button
              type="button"
              variant="outline"
              onClick={() => setShowNotifications((v) => !v)}
              data-testid="btn-toggle-notifications"
              className="min-h-[44px] px-3.5 text-xs font-semibold gap-2"
            >
              <Bell className="w-4 h-4 text-brand-ink" aria-hidden="true" />
              <span>Updates</span>
              {unreadCount > 0 && (
                <Badge
                  variant="sand"
                  className="text-[10px] font-mono px-1.5 py-0"
                  data-testid="unread-notifications-badge"
                >
                  {unreadCount}
                </Badge>
              )}
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={refreshData}
              disabled={isRefreshing}
              aria-label="Refresh bookings"
              className="min-h-[44px] min-w-[44px] px-3 text-xs"
            >
              <RefreshCw
                className={`w-4 h-4 ${isRefreshing ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
            </Button>

            <Button asChild className="min-h-[44px] px-4 text-xs font-semibold">
              <Link href="/find-professionals">
                <Search className="w-4 h-4 mr-1.5" aria-hidden="true" />
                Find Professionals
              </Link>
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="p-3.5 rounded-sm bg-surface-elevated border border-border space-y-0.5">
            <span className="text-[11px] font-mono uppercase text-muted-foreground block">
              Active Requests
            </span>
            <div className="text-2xl font-bold text-brand-ink tabular-nums">
              {activeCount}
            </div>
          </div>

          <div className="p-3.5 rounded-sm bg-surface-elevated border border-border space-y-0.5">
            <span className="text-[11px] font-mono uppercase text-muted-foreground block">
              Completed Jobs
            </span>
            <div className="text-2xl font-bold text-brand-ink tabular-nums">
              {completedCount}
            </div>
          </div>

          <div className="p-3.5 rounded-sm bg-surface-elevated border border-border space-y-0.5">
            <span className="text-[11px] font-mono uppercase text-muted-foreground block">
              Unread Updates
            </span>
            <div className="text-2xl font-bold text-brand-ink tabular-nums">
              {unreadCount}
            </div>
          </div>

          <div className="p-3.5 rounded-sm bg-surface-elevated border border-border space-y-0.5">
            <span className="text-[11px] font-mono uppercase text-muted-foreground block">
              Platform Fee
            </span>
            <div className="text-2xl font-bold text-status-success font-mono tabular-nums">
              ₹0.00
            </div>
          </div>
        </div>
      </section>

      {/* 2. Collapsible Notifications Inbox */}
      {showNotifications && (
        <section
          className="rounded-md bg-card border border-border shadow-sovereign-sm p-5 space-y-4"
          aria-label="Booking notifications"
          data-testid="customer-notifications-panel"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-divider">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-brand-ink" aria-hidden="true" />
              <h2 className="text-sm font-bold text-brand-ink">
                Booking Notifications ({unreadCount} unread)
              </h2>
            </div>
            {unreadCount > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => handleMarkNotificationsRead({ markAllRead: true })}
                data-testid="btn-mark-all-read"
                className="min-h-[40px] text-xs gap-1.5"
              >
                <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
                Mark all read
              </Button>
            )}
          </div>

          {notifications.length === 0 ? (
            <p className="text-xs text-muted-foreground py-2">
              No notifications yet. Updates appear here when a professional accepts, reschedules, starts, or completes your booking.
            </p>
          ) : (
            <ul className="divide-y divide-divider">
              {notifications.slice(0, 10).map((n) => (
                <li
                  key={n.id}
                  className={`py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                    n.is_read ? "opacity-75" : ""
                  }`}
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2">
                      {!n.is_read && (
                        <span
                          className="w-2 h-2 rounded-full bg-primary shrink-0"
                          aria-label="Unread notification"
                        />
                      )}
                      <span className="text-xs font-semibold text-foreground">
                        {n.title}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">{n.body}</p>
                    <span className="text-[10px] font-mono text-muted-foreground block">
                      {new Date(n.created_at).toLocaleString("en-IN", {
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </div>

                  {!n.is_read && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        handleMarkNotificationsRead({ notificationId: n.id })
                      }
                      className="min-h-[40px] text-xs text-brand-ink self-start sm:self-center shrink-0"
                    >
                      Mark read
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* 3. Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Filter bookings by status"
          className="flex flex-wrap items-center gap-1 bg-surface-subtle p-1 rounded-sm border border-border"
        >
          {(
            [
              { id: "all", label: `All (${bookings.length})` },
              { id: "active", label: `Active (${activeCount})` },
              { id: "completed", label: `Completed (${completedCount})` },
              { id: "cancelled", label: `Cancelled (${cancelledCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              aria-pressed={filter === tab.id}
              className={`min-h-[40px] px-3.5 py-1.5 rounded-xs text-xs font-semibold transition-colors ${
                filter === tab.id
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-brand-ink"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <span className="text-xs text-muted-foreground font-mono tabular-nums">
          Showing {filteredBookings.length} booking{filteredBookings.length === 1 ? "" : "s"}
        </span>
      </div>

      {/* 4. Error, Empty, or Booking List */}
      {loadError ? (
        <ErrorState
          title="Could not load your bookings"
          description={loadError}
          onRetry={refreshData}
          retryLabel="Retry Loading Bookings"
        />
      ) : filteredBookings.length === 0 ? (
        <EmptyState
          icon={<Briefcase className="w-6 h-6" aria-hidden="true" />}
          title={
            bookings.length === 0
              ? "You have no service bookings yet"
              : `No ${filter} bookings found`
          }
          description={
            bookings.length === 0
              ? "Browse local craftspeople and service technicians in Guwahati and Shillong. Workers receive 100% of wages with ₹0.00 commission."
              : "Switch tabs above to view your other service bookings."
          }
          action={
            <Button asChild className="min-h-[44px] px-5 text-xs font-semibold">
              <Link href="/find-professionals">Find Professionals</Link>
            </Button>
          }
        />
      ) : (
        <div className="space-y-5">
          {filteredBookings.map((booking) => (
            <BookingCard
              key={booking.id}
              booking={booking}
              onTransitionStatus={handleTransitionStatus}
              onReschedule={handleReschedule}
              onOpenReviewModal={(b) => setReviewBooking(b)}
              onOpenDisputeModal={(b) => setDisputeBooking(b)}
            />
          ))}
        </div>
      )}

      {/* Verified Review Modal */}
      {reviewBooking && (
        <CustomerReviewDialog
          isOpen={Boolean(reviewBooking)}
          onClose={() => setReviewBooking(null)}
          bookingId={reviewBooking.id}
          workerProfileId={reviewBooking.worker_profile_id}
          workerName={
            reviewBooking.worker_profile?.full_name || "Assigned Professional"
          }
          onReviewSubmitted={(savedReview) => {
            setBookings((prev) =>
              prev.map((b) =>
                b.id === reviewBooking.id
                  ? {
                      ...b,
                      review_state: {
                        eligible: false,
                        has_review: true,
                        review: savedReview,
                      },
                    }
                  : b
              )
            );
          }}
        />
      )}

      {/* Support & Dispute Modal */}
      {disputeBooking && (
        <CustomerDisputeDialog
          isOpen={Boolean(disputeBooking)}
          onClose={() => setDisputeBooking(null)}
          bookingId={disputeBooking.id}
          bookingReference={disputeBooking.booking_reference}
          serviceTitle={disputeBooking.service_title}
          onDisputeCreated={handleDisputeCreated}
        />
      )}
    </div>
  );
}
