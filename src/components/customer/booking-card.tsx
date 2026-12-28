"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import {
  Clock,
  CheckCircle2,
  XCircle,
  Wrench,
  Award,
  MapPin,
  Calendar,
  IndianRupee,
  ExternalLink,
  AlertTriangle,
  Star,
  Phone,
  Lock,
  CalendarClock,
  AlertCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { TranslatedContent } from "@/components/translation/translated-content";
import type { DemoBookingDisputeRecord } from "@/lib/demo/local-demo-store";

export interface CustomerBookingItem {
  id: string;
  booking_reference: string;
  customer_id: string;
  worker_profile_id: string;
  service_title: string;
  description: string | null;
  location_address: string;
  location_city: string;
  location_pincode?: string | null;
  scheduled_start: string;
  scheduled_end?: string | null;
  estimated_cost: number | null;
  final_cost: number | null;
  platform_commission_amount?: number;
  payment_status?: string;
  rescheduled_at?: string | null;
  reschedule_count?: number;
  reschedule_reason?: string | null;
  dispute_status?: string;
  status: "requested" | "confirmed" | "in_progress" | "completed" | "cancelled";
  cancellation_reason?: string | null;
  created_at: string;
  worker_profile?: {
    id: string;
    full_name: string;
    headline: string;
    slug?: string;
    registry_id: string;
    city: string;
    state?: string | null;
    kaamscore?: number | null;
    avatar_url?: string | null;
  };
  contact_disclosure?: {
    status:
      | "locked_until_accepted"
      | "unlocked_active"
      | "archived_completed"
      | "locked_cancelled";
    phone: string | null;
    note: string;
  };
  pricing?: {
    estimatedCost: number;
    finalCost: number | null;
    workerNetAmount: number;
    platformCommissionAmount: 0;
    commissionLabel: string;
    paymentStatus: string;
    paymentStatusLabel: string;
  };
  review_state?: {
    eligible: boolean;
    has_review: boolean;
    review: {
      id: string;
      rating: number;
      quality_rating: number | null;
      punctuality_rating: number | null;
      comment: string | null;
      created_at: string;
    } | null;
  };
  disputes?: DemoBookingDisputeRecord[];
}

interface BookingCardProps {
  booking: CustomerBookingItem;
  onTransitionStatus: (
    bookingId: string,
    newStatus: "completed" | "cancelled",
    reason?: string
  ) => Promise<string | null>;
  onReschedule: (
    bookingId: string,
    scheduledStart: string,
    scheduledEnd: string,
    reason: string
  ) => Promise<string | null>;
  onOpenReviewModal: (booking: CustomerBookingItem) => void;
  onOpenDisputeModal: (booking: CustomerBookingItem) => void;
}

const RESCHEDULE_SLOTS = [
  { value: "09:00", label: "9:00 AM – 11:00 AM" },
  { value: "11:30", label: "11:30 AM – 1:30 PM" },
  { value: "14:00", label: "2:00 PM – 4:00 PM" },
  { value: "16:30", label: "4:30 PM – 6:30 PM" },
] as const;

export function BookingCard({
  booking,
  onTransitionStatus,
  onReschedule,
  onOpenReviewModal,
  onOpenDisputeModal,
}: BookingCardProps) {
  const [isUpdating, setIsUpdating] = React.useState(false);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [showCancelPrompt, setShowCancelPrompt] = React.useState(false);
  const [cancelReason, setCancelReason] = React.useState("");
  const [showReschedulePrompt, setShowReschedulePrompt] = React.useState(false);
  const [rescheduleDate, setRescheduleDate] = React.useState(
    new Date(Math.max(Date.now() + 86400000 * 2, Date.parse(booking.scheduled_start) || Date.now()))
      .toISOString()
      .split("T")[0]
  );
  const [rescheduleSlot, setRescheduleSlot] = React.useState<string>("11:30");
  const [rescheduleReason, setRescheduleReason] = React.useState("");

  const worker = booking.worker_profile || {
    id: booking.worker_profile_id,
    full_name: "Assigned Professional",
    headline: booking.service_title,
    slug: booking.worker_profile_id,
    registry_id: "IN-KS-PENDING",
    city: booking.location_city,
    kaamscore: null,
    avatar_url: null,
  };

  const workerSlug = worker.slug || booking.worker_profile_id;

  const pricing = booking.pricing || {
    estimatedCost: Number(booking.estimated_cost || 0),
    finalCost: booking.final_cost,
    workerNetAmount: Number(booking.final_cost ?? booking.estimated_cost ?? 0),
    platformCommissionAmount: 0 as const,
    commissionLabel: "₹0.00 (Permanent Zero Commission)",
    paymentStatus: booking.payment_status || "direct_on_completion",
    paymentStatusLabel:
      booking.status === "completed"
        ? "Settled directly with professional"
        : booking.status === "cancelled"
        ? "Cancelled — no charge"
        : "Pay professional directly on completion",
  };

  const contact = booking.contact_disclosure || {
    status:
      booking.status === "confirmed" || booking.status === "in_progress"
        ? "unlocked_active"
        : booking.status === "completed"
        ? "archived_completed"
        : booking.status === "cancelled"
        ? "locked_cancelled"
        : "locked_until_accepted",
    phone: null,
    note:
      booking.status === "requested"
        ? "Direct phone contact unlocks once the professional accepts your booking."
        : booking.status === "completed"
        ? "Contact number is archived after job completion for privacy."
        : "Contact details are not shared for cancelled bookings.",
  };

  const openDispute = (booking.disputes || []).find(
    (d) => d.status === "open" || d.status === "under_review"
  );
  const hasActiveDispute = Boolean(openDispute || booking.dispute_status === "open");

  const handleStatusAction = async (target: "completed" | "cancelled") => {
    setIsUpdating(true);
    setActionError(null);
    try {
      const errMsg = await onTransitionStatus(booking.id, target, cancelReason);
      if (errMsg) {
        setActionError(errMsg);
      } else {
        setShowCancelPrompt(false);
        setCancelReason("");
      }
    } finally {
      setIsUpdating(false);
    }
  };

  const handleRescheduleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsUpdating(true);
    setActionError(null);
    try {
      const startIso = new Date(`${rescheduleDate}T${rescheduleSlot}:00+05:30`).toISOString();
      const endIso = new Date(Date.parse(startIso) + 2 * 60 * 60 * 1000).toISOString();
      const errMsg = await onReschedule(booking.id, startIso, endIso, rescheduleReason);
      if (errMsg) {
        setActionError(errMsg);
      } else {
        setShowReschedulePrompt(false);
        setRescheduleReason("");
      }
    } finally {
      setIsUpdating(false);
    }
  };

  const steps = [
    { key: "requested", label: "Requested", icon: Clock },
    { key: "confirmed", label: "Accepted", icon: CheckCircle2 },
    { key: "in_progress", label: "Work In Progress", icon: Wrench },
    { key: "completed", label: "Completed", icon: Award },
  ];

  const currentStepIdx =
    booking.status === "requested"
      ? 0
      : booking.status === "confirmed"
      ? 1
      : booking.status === "in_progress"
      ? 2
      : booking.status === "completed"
      ? 3
      : -1;

  return (
    <article
      className="rounded-md border border-border bg-card shadow-sovereign-sm overflow-hidden space-y-5 p-5 sm:p-6"
      data-testid={`customer-booking-card-${booking.booking_reference}`}
    >
      {/* 1. Reference, Date & Status Badge */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-divider">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-mono text-sm font-bold text-brand-ink">
            {booking.booking_reference}
          </span>
          <span className="text-muted-foreground">·</span>
          <span className="text-muted-foreground font-mono">
            Requested{" "}
            {new Date(booking.created_at).toLocaleDateString("en-IN", {
              day: "numeric",
              month: "short",
              year: "numeric",
            })}
          </span>
          {(booking.reschedule_count || 0) > 0 && (
            <Badge variant="outline" className="text-[10px] font-mono">
              Rescheduled ×{booking.reschedule_count}
            </Badge>
          )}
          {hasActiveDispute && (
            <Badge variant="provisional" className="text-[10px] font-mono">
              Support Case Open
            </Badge>
          )}
        </div>

        <div>
          {booking.status === "cancelled" ? (
            <Badge variant="destructive" className="text-[11px] font-mono gap-1">
              <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
              CANCELLED
            </Badge>
          ) : booking.status === "completed" ? (
            <Badge variant="default" className="text-[11px] font-mono gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              COMPLETED
            </Badge>
          ) : booking.status === "in_progress" ? (
            <Badge variant="verified" className="text-[11px] font-mono">
              WORK IN PROGRESS
            </Badge>
          ) : booking.status === "confirmed" ? (
            <Badge variant="verified" className="text-[11px] font-mono">
              ACCEPTED BY PROFESSIONAL
            </Badge>
          ) : (
            <Badge variant="provisional" className="text-[11px] font-mono">
              AWAITING PROFESSIONAL APPROVAL
            </Badge>
          )}
        </div>
      </div>

      {/* 2. Lifecycle Stepper or Cancellation Reason */}
      {booking.status === "cancelled" ? (
        <div className="p-3 rounded-sm bg-destructive/10 border border-destructive/25 text-xs text-destructive">
          <strong>Booking Cancelled:</strong>{" "}
          {booking.cancellation_reason || "No cancellation reason was specified."}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" aria-label="Booking progress">
          {steps.map((st, idx) => {
            const isPast = currentStepIdx > idx;
            const isCurrent = currentStepIdx === idx;
            const Icon = st.icon;
            return (
              <div
                key={st.key}
                className={`p-2.5 rounded-sm border text-xs flex items-center gap-2 ${
                  isCurrent
                    ? "bg-primary text-primary-foreground border-primary font-bold"
                    : isPast
                    ? "bg-surface-subtle text-brand-ink border-border-strong font-medium"
                    : "bg-surface-elevated text-muted-foreground border-border opacity-70"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="truncate text-[11px]">{st.label}</span>
              </div>
            );
          })}
        </div>
      )}

      {/* 3. Assigned Professional & Job Details */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5 p-4 rounded-sm bg-surface-elevated border border-border">
        <div className="flex items-start gap-3.5 md:border-r border-divider md:pr-4">
          <div className="relative h-14 w-14 shrink-0 rounded-sm overflow-hidden border border-border bg-surface-subtle">
            {worker.avatar_url ? (
              <Image
                src={worker.avatar_url}
                alt={worker.full_name}
                fill
                className="object-cover"
                sizes="56px"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-primary text-primary-foreground font-bold text-sm">
                {worker.full_name.slice(0, 2).toUpperCase()}
              </div>
            )}
          </div>

          <div className="space-y-0.5 min-w-0">
            <h4 className="font-bold text-sm text-brand-ink truncate">{worker.full_name}</h4>
            <p className="text-xs text-muted-foreground line-clamp-2">{worker.headline}</p>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono text-muted-foreground pt-1">
              <span>{worker.registry_id}</span>
              {worker.kaamscore ? (
                <>
                  <span>·</span>
                  <span className="font-semibold text-brand-ink">{worker.kaamscore} pts</span>
                </>
              ) : null}
            </div>
          </div>
        </div>

        <div className="md:col-span-2 space-y-2.5">
          <h5 className="font-bold text-base text-brand-ink">{booking.service_title}</h5>
          {booking.description && (
            <TranslatedContent
              content={booking.description}
              contentType="booking_instruction"
              textClassName="text-xs text-muted-foreground leading-relaxed"
            />
          )}

          <div className="flex flex-wrap items-center gap-2 text-xs text-foreground">
            <span className="inline-flex items-center gap-1.5 bg-card px-2.5 py-1 rounded-xs border border-border font-mono">
              <Calendar className="w-3.5 h-3.5 text-brand-ink" aria-hidden="true" />
              {new Date(booking.scheduled_start).toLocaleString("en-IN", {
                day: "numeric",
                month: "short",
                year: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>

            <span className="inline-flex items-center gap-1.5 bg-card px-2.5 py-1 rounded-xs border border-border">
              <MapPin className="w-3.5 h-3.5 text-brand-ink shrink-0" aria-hidden="true" />
              <span>
                {booking.location_address}, {booking.location_city}
                {booking.location_pincode ? ` (${booking.location_pincode})` : ""}
              </span>
            </span>
          </div>

          {booking.reschedule_reason && (
            <p className="text-[11px] text-muted-foreground">
              Last reschedule note: {booking.reschedule_reason}
            </p>
          )}
        </div>
      </div>

      {/* 4. Pricing & Payment Status + Privacy-Preserving Contact Disclosure */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <div className="p-3.5 rounded-sm bg-surface-subtle border border-border space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-brand-ink">Direct Wage &amp; Payment</span>
            <span className="font-mono font-bold text-foreground tabular-nums inline-flex items-center">
              <IndianRupee className="w-3.5 h-3.5" aria-hidden="true" />
              {pricing.workerNetAmount.toLocaleString("en-IN")}
            </span>
          </div>
          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span>KAAMSETU Platform Commission</span>
            <span className="font-mono font-semibold text-status-success">₹0.00 (0%)</span>
          </div>
          <p className="text-[11px] text-muted-foreground pt-1 border-t border-divider">
            Status: <strong className="text-foreground">{pricing.paymentStatusLabel}</strong>
          </p>
        </div>

        <div
          className="p-3.5 rounded-sm bg-surface-subtle border border-border space-y-1.5"
          data-testid={`contact-disclosure-${booking.booking_reference}`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-brand-ink">Contact Privacy</span>
            {contact.status === "unlocked_active" && contact.phone ? (
              <a
                href={`tel:${contact.phone}`}
                className="inline-flex items-center gap-1.5 font-mono font-bold text-status-success underline underline-offset-4"
              >
                <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                {contact.phone}
              </a>
            ) : (
              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground">
                <Lock className="w-3 h-3" aria-hidden="true" />
                {contact.status === "archived_completed"
                  ? "Archived"
                  : contact.status === "locked_cancelled"
                  ? "Locked"
                  : "Unlocks on Acceptance"}
              </span>
            )}
          </div>
          <p className="text-[11px] text-muted-foreground leading-relaxed">{contact.note}</p>
        </div>
      </div>

      {/* Inline Review Summary if Already Reviewed */}
      {booking.review_state?.has_review && booking.review_state.review && (
        <div
          className="p-3.5 rounded-sm bg-status-success-bg/60 border border-status-success/25 text-xs space-y-1"
          data-testid={`submitted-review-${booking.booking_reference}`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-status-success inline-flex items-center gap-1.5">
              <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" aria-hidden="true" />
              Verified Customer Review Submitted ({booking.review_state.review.rating}/5)
            </span>
            <span className="font-mono text-[11px] text-muted-foreground">
              {new Date(booking.review_state.review.created_at).toLocaleDateString("en-IN")}
            </span>
          </div>
          {booking.review_state.review.comment && (
            <p className="text-foreground leading-relaxed">
              &ldquo;{booking.review_state.review.comment}&rdquo;
            </p>
          )}
        </div>
      )}

      {/* Action Error Alert */}
      {actionError && (
        <div
          role="alert"
          className="p-3 rounded-sm bg-destructive/10 border border-destructive/30 text-xs text-destructive flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Inline Reschedule Form */}
      {showReschedulePrompt && (booking.status === "requested" || booking.status === "confirmed") && (
        <form
          onSubmit={handleRescheduleSubmit}
          className="p-4 rounded-sm bg-surface-elevated border border-border-strong space-y-3"
          data-testid={`reschedule-form-${booking.booking_reference}`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-brand-ink">Reschedule Booking</span>
            <button
              type="button"
              onClick={() => setShowReschedulePrompt(false)}
              className="text-xs text-muted-foreground hover:text-brand-ink underline min-h-[36px] px-2"
            >
              Close
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label
                htmlFor={`resched-date-${booking.id}`}
                className="text-[11px] font-semibold text-brand-ink block"
              >
                New Date *
              </label>
              <Input
                id={`resched-date-${booking.id}`}
                type="date"
                min={new Date().toISOString().split("T")[0]}
                value={rescheduleDate}
                onChange={(e) => setRescheduleDate(e.target.value)}
                required
                className="h-11 text-xs"
              />
            </div>
            <div className="space-y-1">
              <label
                htmlFor={`resched-slot-${booking.id}`}
                className="text-[11px] font-semibold text-brand-ink block"
              >
                New Time Window *
              </label>
              <select
                id={`resched-slot-${booking.id}`}
                value={rescheduleSlot}
                onChange={(e) => setRescheduleSlot(e.target.value)}
                className="w-full h-11 px-2.5 rounded-sm border border-border-strong bg-card text-xs text-foreground"
              >
                {RESCHEDULE_SLOTS.map((s) => (
                  <option key={s.value} value={s.value} className="bg-card text-foreground">
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label
                htmlFor={`resched-reason-${booking.id}`}
                className="text-[11px] font-semibold text-brand-ink block"
              >
                Reason (Optional)
              </label>
              <Input
                id={`resched-reason-${booking.id}`}
                type="text"
                value={rescheduleReason}
                onChange={(e) => setRescheduleReason(e.target.value)}
                placeholder="e.g. Gate access timing"
                className="h-11 text-xs"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setShowReschedulePrompt(false)}
              className="min-h-[44px] text-xs"
            >
              Keep Current Time
            </Button>
            <Button
              type="submit"
              disabled={isUpdating}
              data-testid={`btn-confirm-reschedule-${booking.booking_reference}`}
              className="min-h-[44px] text-xs px-4 font-semibold"
            >
              {isUpdating ? "Updating..." : "Save New Schedule"}
            </Button>
          </div>
        </form>
      )}

      {/* Inline Cancel Prompt */}
      {showCancelPrompt && (booking.status === "requested" || booking.status === "confirmed") && (
        <div className="p-4 rounded-sm bg-destructive/5 border border-destructive/25 space-y-3">
          <label
            htmlFor={`cancel-reason-${booking.id}`}
            className="text-xs font-semibold text-destructive block"
          >
            Reason for Cancellation (Optional)
          </label>
          <div className="flex flex-col sm:flex-row gap-2">
            <Input
              id={`cancel-reason-${booking.id}`}
              type="text"
              placeholder="e.g. Plans changed, no longer needed"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              className="h-11 text-xs flex-1"
            />
            <div className="flex gap-2">
              <Button
                type="button"
                variant="destructive"
                disabled={isUpdating}
                onClick={() => handleStatusAction("cancelled")}
                data-testid={`btn-confirm-cancel-${booking.booking_reference}`}
                className="min-h-[44px] text-xs px-4"
              >
                {isUpdating ? "Cancelling..." : "Confirm Cancel"}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowCancelPrompt(false)}
                className="min-h-[44px] text-xs"
              >
                Keep Booking
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* 5. Role-Accurate Action Row */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-divider">
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm" className="min-h-[44px] text-xs px-3.5">
            <Link href={`/profile/${workerSlug}`}>
              <span>View Professional Profile</span>
              <ExternalLink className="w-3.5 h-3.5 ml-1.5" aria-hidden="true" />
            </Link>
          </Button>

          {booking.status !== "requested" && !hasActiveDispute && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onOpenDisputeModal(booking)}
              data-testid={`btn-open-dispute-${booking.booking_reference}`}
              className="min-h-[44px] text-xs text-muted-foreground hover:text-brand-ink"
            >
              <AlertTriangle className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
              Report Issue / Support
            </Button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(booking.status === "requested" || booking.status === "confirmed") && (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isUpdating}
                onClick={() => {
                  setShowReschedulePrompt((v) => !v);
                  setShowCancelPrompt(false);
                }}
                data-testid={`btn-reschedule-${booking.booking_reference}`}
                className="min-h-[44px] text-xs px-3.5"
              >
                <CalendarClock className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                Reschedule
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={isUpdating}
                onClick={() => {
                  setShowCancelPrompt((v) => !v);
                  setShowReschedulePrompt(false);
                }}
                data-testid={`btn-cancel-${booking.booking_reference}`}
                className="min-h-[44px] text-xs text-destructive hover:bg-destructive/10"
              >
                Cancel Booking
              </Button>
            </>
          )}

          {/* Customer completion confirmation ONLY once professional starts work on-site */}
          {booking.status === "in_progress" && (
            <Button
              type="button"
              size="sm"
              disabled={isUpdating}
              onClick={() => handleStatusAction("completed")}
              data-testid={`btn-confirm-complete-${booking.booking_reference}`}
              className="min-h-[44px] text-xs px-4 font-semibold"
            >
              <CheckCircle2 className="w-4 h-4 mr-1.5" aria-hidden="true" />
              {isUpdating ? "Confirming..." : "Confirm Job Completed"}
            </Button>
          )}

          {/* Review CTA strictly gated on completed status + not yet reviewed */}
          {booking.status === "completed" && !booking.review_state?.has_review && (
            <Button
              type="button"
              size="sm"
              onClick={() => onOpenReviewModal(booking)}
              data-testid={`btn-open-review-${booking.booking_reference}`}
              className="min-h-[44px] text-xs px-4 font-semibold"
            >
              <Star className="w-3.5 h-3.5 mr-1.5 fill-amber-400 text-amber-500" aria-hidden="true" />
              Leave Verified Review
            </Button>
          )}
        </div>
      </div>
    </article>
  );
}
