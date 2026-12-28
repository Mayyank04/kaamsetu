"use client";

import * as React from "react";
import Link from "next/link";
import {
  X,
  CalendarCheck,
  AlertCircle,
  CheckCircle2,
  MapPin,
  Lock,
  IndianRupee,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  clearPendingMutationKey,
  generateIdempotencyKey,
  getOrCreatePendingMutationKey,
  isTransientNetworkFailure,
} from "@/lib/network/resilient-mutation";
import { useModalFocusTrap } from "@/lib/a11y/use-modal-focus";

interface BookingRequestDialogProps {
  isOpen: boolean;
  onClose: () => void;
  workerProfileId: string;
  workerName: string;
  prefilledService?: string;
  offeredServices?: string[];
  dailyRateEstimate?: number | null;
}

const TIME_SLOTS = [
  { value: "09:00", label: "Morning (9:00 AM – 11:00 AM)" },
  { value: "11:30", label: "Late Morning (11:30 AM – 1:30 PM)" },
  { value: "14:00", label: "Afternoon (2:00 PM – 4:00 PM)" },
  { value: "16:30", label: "Evening (4:30 PM – 6:30 PM)" },
] as const;

export function BookingRequestDialog({
  isOpen,
  onClose,
  workerProfileId,
  workerName,
  prefilledService,
  offeredServices = [],
  dailyRateEstimate,
}: BookingRequestDialogProps) {
  const [serviceTitle, setServiceTitle] = React.useState(
    prefilledService || offeredServices[0] || "Home or Site Craft Work"
  );
  const [description, setDescription] = React.useState("");
  const [locationAddress, setLocationAddress] = React.useState("");
  const [locationCity, setLocationCity] = React.useState("Guwahati");
  const [locationState, setLocationState] = React.useState("Assam");
  const [locationPincode, setLocationPincode] = React.useState("781001");
  const [scheduledDate, setScheduledDate] = React.useState(
    new Date(Date.now() + 86400000 * 2).toISOString().split("T")[0]
  );
  const [timeSlot, setTimeSlot] = React.useState<string>("09:00");
  const [estimatedCost, setEstimatedCost] = React.useState(
    String(dailyRateEstimate && dailyRateEstimate > 0 ? dailyRateEstimate : 1500)
  );

  // Stable idempotency key per distinct booking attempt prevents duplicates on retries/double-clicks/offline drops
  const idempotencyKeyRef = React.useRef<string>(generateIdempotencyKey("bk-idem"));
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [errorCode, setErrorCode] = React.useState<string | null>(null);
  const [isTransientError, setIsTransientError] = React.useState(false);
  const [requiresAuth, setRequiresAuth] = React.useState(false);
  const [successReference, setSuccessReference] = React.useState<string | null>(null);
  const [wasIdempotentReplay, setWasIdempotentReplay] = React.useState(false);
  const dialogRef = useModalFocusTrap<HTMLDivElement>(isOpen, onClose);

  React.useEffect(() => {
    if (prefilledService) {
      setServiceTitle(prefilledService);
    }
  }, [prefilledService]);

  React.useEffect(() => {
    if (isOpen) {
      // Fresh fallback ref whenever dialog opens; handleSubmit resolves any pending offline key by payload fingerprint
      idempotencyKeyRef.current = generateIdempotencyKey("bk-idem");
      setError(null);
      setErrorCode(null);
      setIsTransientError(false);
      setRequiresAuth(false);
      setSuccessReference(null);
      setWasIdempotentReplay(false);
    }
  }, [isOpen, workerProfileId]);

  if (!isOpen) return null;

  const parsedEstimate = Math.max(0, parseInt(estimatedCost, 10) || 0);

  const buildScheduledTimestamps = () => {
    const startIso = new Date(`${scheduledDate}T${timeSlot}:00+05:30`).toISOString();
    const endIso = new Date(Date.parse(startIso) + 2 * 60 * 60 * 1000).toISOString();
    return { startIso, endIso };
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setError(null);
    setErrorCode(null);
    setIsTransientError(false);
    setRequiresAuth(false);

    if (!/^[1-9][0-9]{5}$/.test(locationPincode.trim())) {
      setError(
        "Please enter a valid 6-digit Indian PIN code (Guwahati: 781001–781039, Shillong: 793001–793022)."
      );
      return;
    }

    if (parsedEstimate <= 0) {
      setError("Please enter a valid estimated wage amount in INR.");
      return;
    }

    const { startIso, endIso } = buildScheduledTimestamps();
    const fingerprint = JSON.stringify([
      workerProfileId,
      serviceTitle.trim(),
      locationPincode.trim(),
      scheduledDate,
      timeSlot,
      parsedEstimate,
    ]);
    const activeIdempotencyKey = getOrCreatePendingMutationKey("bk-idem", fingerprint);
    idempotencyKeyRef.current = activeIdempotencyKey;

    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setIsTransientError(true);
      setError(
        "You are currently offline. Your request key is preserved — click Send Booking Request once reconnected to submit without creating a duplicate."
      );
      return;
    }

    setIsSubmitting(true);

    try {
      const res = await fetch("/api/bookings", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": activeIdempotencyKey,
        },
        body: JSON.stringify({
          worker_profile_id: workerProfileId,
          service_title: serviceTitle.trim(),
          description: description.trim(),
          location_address: locationAddress.trim(),
          location_city: locationCity.trim(),
          location_state: locationState.trim(),
          location_pincode: locationPincode.trim(),
          scheduled_start: startIso,
          scheduled_end: endIso,
          estimated_cost: parsedEstimate,
          platform_commission_amount: 0,
          idempotency_key: activeIdempotencyKey,
        }),
      });

      const json = await res.json().catch(() => ({}));

      if (res.status === 401) {
        setRequiresAuth(true);
        throw new Error(
          "Please sign in to send a booking request so you can track approval, rescheduling, and reviews."
        );
      }

      if (res.status === 409 && json.code === "DUPLICATE_BOOKING" && json.bookingReference) {
        clearPendingMutationKey("bk-idem", fingerprint);
        setSuccessReference(json.bookingReference);
        setWasIdempotentReplay(true);
        return;
      }

      if (!res.ok || !json.success) {
        setErrorCode(json.code || null);
        if (isTransientNetworkFailure(null, res.status)) {
          setIsTransientError(true);
        } else {
          // Clear persisted key on terminal validation/conflict errors so a modified payload gets a clean key
          clearPendingMutationKey("bk-idem", fingerprint);
          if (json.code === "IDEMPOTENCY_CONFLICT" || json.code === "WORKER_SLOT_CONFLICT") {
            idempotencyKeyRef.current = generateIdempotencyKey("bk-idem");
          }
        }
        throw new Error(
          json.error?.message ||
            (typeof json.error === "string" ? json.error : null) ||
            json.message ||
            "Could not send booking request."
        );
      }

      clearPendingMutationKey("bk-idem", fingerprint);
      setSuccessReference(json.data?.booking_reference || "BK-CONFIRMED");
      setWasIdempotentReplay(Boolean(json.meta?.idempotentReplay));
    } catch (err: unknown) {
      const transient = isTransientNetworkFailure(err);
      if (transient) {
        setIsTransientError(true);
        setError(
          "Connection dropped before confirmation. Your request details are preserved — retry once online and no duplicate booking will be created."
        );
      } else {
        const msg = err instanceof Error ? err.message : "Could not send booking request.";
        setError(msg);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const uniqueServices = Array.from(
    new Set([
      ...(prefilledService ? [prefilledService] : []),
      ...offeredServices.filter(Boolean).slice(0, 5),
    ])
  );

  return (
    <div
      ref={dialogRef}
      className="fixed inset-0 z-50 bg-forest-950/75 flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="booking-dialog-title"
    >
      <div className="bg-card w-full max-w-xl rounded-md border border-border shadow-sovereign-lg p-5 sm:p-6 space-y-4 my-auto max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <div className="flex items-center justify-between pb-3 border-b border-divider">
          <div className="flex items-center gap-2 min-w-0">
            <CalendarCheck className="w-5 h-5 text-brand-ink shrink-0" aria-hidden="true" />
            <h3
              id="booking-dialog-title"
              className="text-lg font-bold text-brand-ink truncate"
            >
              Request Work from {workerName}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close booking dialog"
            className="text-muted-foreground hover:text-brand-ink min-h-[44px] min-w-[44px] flex items-center justify-center rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Pilot Boundary & Privacy Assurance */}
        <div className="p-3 rounded-sm bg-surface-elevated border border-border text-xs text-foreground space-y-1.5">
          <div className="flex items-start gap-2">
            <MapPin className="w-4 h-4 text-brand-ink shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Direct dispatch is active in <strong>Guwahati Urban (PIN 781001–781039)</strong> and{" "}
              <strong>Shillong Urban (PIN 793001–793022)</strong>.
            </span>
          </div>
          <div className="flex items-start gap-2 text-muted-foreground">
            <Lock className="w-3.5 h-3.5 text-brand-ink shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Direct phone numbers stay private until the professional accepts your booking.
            </span>
          </div>
        </div>

        {successReference ? (
          <div className="text-center py-6 space-y-4" data-testid="booking-success-panel">
            <div className="w-14 h-14 rounded-full bg-status-success-bg text-status-success flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-8 h-8" aria-hidden="true" />
            </div>
            <div className="space-y-1.5">
              <h4 className="text-xl font-bold text-brand-ink">
                {wasIdempotentReplay ? "Booking Request Already Recorded" : "Service Request Sent"}
              </h4>
              <p className="text-sm text-muted-foreground max-w-md mx-auto">
                Reference ID:{" "}
                <strong className="font-mono text-brand-ink">{successReference}</strong>.{" "}
                {workerName} has been notified and will review your preferred date and location.
              </p>
              <p className="text-xs font-mono text-status-success">
                Direct wage ₹{parsedEstimate.toLocaleString("en-IN")} · KAAMSETU Commission ₹0.00
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <Button asChild className="min-h-[44px] px-5 text-sm font-semibold">
                <Link href="/customer/bookings" onClick={onClose}>
                  Track in My Bookings
                </Link>
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
                className="min-h-[44px] px-5 text-sm"
              >
                Close
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div
                role="alert"
                className="p-3 rounded-sm bg-destructive/10 border border-destructive/30 text-xs text-destructive space-y-2"
                data-testid="booking-error-alert"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{error}</span>
                </div>
                {requiresAuth && (
                  <div>
                    <Link
                      href={`/login?redirect=${encodeURIComponent(
                        typeof window !== "undefined" ? window.location.pathname : "/find-professionals"
                      )}`}
                      className="inline-block font-bold text-brand-ink underline underline-offset-4"
                    >
                      Sign In or Create a Customer Account →
                    </Link>
                  </div>
                )}
                {(errorCode === "DATABASE_UNAVAILABLE" || isTransientError) && (
                  <p className="text-[11px] text-muted-foreground flex items-center gap-1.5">
                    <RefreshCw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    Safe retry enabled: clicking Send Booking Request again reuses the same idempotency key so no duplicate booking is created.
                  </p>
                )}
              </div>
            )}

            {/* Quick Service Selection Chips */}
            {uniqueServices.length > 0 && (
              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-brand-ink block">
                  Select a Service (or type custom work below)
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {uniqueServices.map((svc) => {
                    const active = serviceTitle === svc;
                    return (
                      <button
                        key={svc}
                        type="button"
                        onClick={() => {
                          setServiceTitle(svc);
                          idempotencyKeyRef.current = generateIdempotencyKey("bk-idem");
                        }}
                        className={`min-h-[38px] px-3 py-1.5 rounded-sm border text-xs font-medium transition-colors ${
                          active
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-surface-subtle text-foreground border-border hover:border-border-strong"
                        }`}
                      >
                        {svc}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="bk-service" className="text-xs font-semibold text-brand-ink block">
                  Work Needed *
                </label>
                <Input
                  id="bk-service"
                  value={serviceTitle}
                  onChange={(e) => setServiceTitle(e.target.value)}
                  required
                  minLength={3}
                  className="text-sm h-11"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="bk-budget" className="text-xs font-semibold text-brand-ink block">
                  Estimated Direct Wage (₹) *
                </label>
                <Input
                  id="bk-budget"
                  type="number"
                  min={100}
                  max={5000000}
                  value={estimatedCost}
                  onChange={(e) => setEstimatedCost(e.target.value)}
                  required
                  className="text-sm h-11 font-mono tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="bk-date" className="text-xs font-semibold text-brand-ink block">
                  Preferred Date *
                </label>
                <Input
                  id="bk-date"
                  type="date"
                  min={new Date().toISOString().split("T")[0]}
                  value={scheduledDate}
                  onChange={(e) => {
                    setScheduledDate(e.target.value);
                    idempotencyKeyRef.current = generateIdempotencyKey("bk-idem");
                  }}
                  required
                  className="text-sm h-11"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="bk-slot" className="text-xs font-semibold text-brand-ink block">
                  Preferred Time Window *
                </label>
                <select
                  id="bk-slot"
                  value={timeSlot}
                  onChange={(e) => {
                    setTimeSlot(e.target.value);
                    idempotencyKeyRef.current = generateIdempotencyKey("bk-idem");
                  }}
                  className="w-full h-11 px-3 rounded-sm border border-border-strong bg-card text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  {TIME_SLOTS.map((slot) => (
                    <option key={slot.value} value={slot.value} className="bg-card text-foreground">
                      {slot.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="bk-city" className="text-xs font-semibold text-brand-ink block">
                  Active Pilot City *
                </label>
                <select
                  id="bk-city"
                  value={locationCity}
                  onChange={(e) => {
                    const c = e.target.value;
                    setLocationCity(c);
                    if (c === "Guwahati") {
                      setLocationState("Assam");
                      setLocationPincode("781001");
                    } else if (c === "Shillong") {
                      setLocationState("Meghalaya");
                      setLocationPincode("793001");
                    }
                  }}
                  className="w-full h-11 px-3 rounded-sm border border-border-strong bg-card text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  <option value="Guwahati" className="bg-card text-foreground">
                    Guwahati (Assam)
                  </option>
                  <option value="Shillong" className="bg-card text-foreground">
                    Shillong (Meghalaya)
                  </option>
                </select>
              </div>

              <div className="space-y-1">
                <label htmlFor="bk-pin" className="text-xs font-semibold text-brand-ink block">
                  6-Digit PIN Code *
                </label>
                <Input
                  id="bk-pin"
                  maxLength={6}
                  value={locationPincode}
                  onChange={(e) => setLocationPincode(e.target.value.replace(/[^0-9]/g, ""))}
                  placeholder="781001"
                  required
                  className="text-sm h-11 font-mono"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="bk-addr" className="text-xs font-semibold text-brand-ink block">
                House / Street Address &amp; Landmark *
              </label>
              <Input
                id="bk-addr"
                placeholder="e.g. House 14, GS Road, Paltan Bazaar"
                value={locationAddress}
                onChange={(e) => setLocationAddress(e.target.value)}
                required
                minLength={5}
                className="text-sm h-11"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="bk-desc" className="text-xs font-semibold text-brand-ink block">
                Job Details &amp; Tools / Site Notes (Optional)
              </label>
              <Textarea
                id="bk-desc"
                placeholder="Describe what needs repair, installation, material readiness, or gate access..."
                value={description}
                onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setDescription(e.target.value)}
                className="text-sm min-h-[76px] resize-none"
              />
            </div>

            {/* Transparent Zero-Commission Pricing Breakdown */}
            <div className="rounded-sm bg-surface-subtle border border-border p-3 text-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Estimated direct worker wage</span>
                <span className="font-mono font-bold text-foreground tabular-nums inline-flex items-center">
                  <IndianRupee className="w-3 h-3 mr-0.5" aria-hidden="true" />
                  {parsedEstimate.toLocaleString("en-IN")}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">KAAMSETU platform commission</span>
                <span className="font-mono font-bold text-status-success tabular-nums">
                  ₹0.00 (0%)
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground pt-1 border-t border-divider">
                Payment status: Pay directly to {workerName} upon satisfactory completion.
              </p>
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
                disabled={
                  isSubmitting ||
                  serviceTitle.trim().length < 3 ||
                  locationAddress.trim().length < 5 ||
                  locationPincode.length !== 6 ||
                  parsedEstimate <= 0
                }
                data-testid="btn-submit-booking"
                className="min-h-[44px] px-5 text-sm font-semibold"
              >
                {isSubmitting ? "Sending Request..." : "Send Booking Request"}
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
