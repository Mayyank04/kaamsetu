/**
 * KAAMSETU — Pure Booking Domain Rules
 *
 * Framework-agnostic, repository-agnostic business invariants for direct worker bookings:
 * 1. Permanent constitutional invariant: platform_commission_amount === 0.00
 * 2. Canonical booking status normalization & role-based lifecycle transitions
 * 3. Privacy-preserving contact disclosure policy
 * 4. Pricing & direct-settlement payment summary
 * 5. Concurrent time-slot overlap evaluation
 */

import { BookingStatus } from "@/types/database.types";
import { ValidationError } from "@/lib/errors/app-error";

export const ZERO_COMMISSION_INR = 0.0 as const;
export const DEFAULT_BOOKING_DURATION_MS = 2 * 60 * 60 * 1000; // 2 hours

export const TERMINAL_BOOKING_STATUSES: ReadonlySet<BookingStatus> = new Set([
  "completed",
  "cancelled",
]);

export type BookingPaymentStatus =
  | "direct_on_completion"
  | "pending_settlement"
  | "settled_direct"
  | "disputed"
  | "waived_cancelled";

export type ContactDisclosureStatus =
  | "locked_until_accepted"
  | "unlocked_active"
  | "archived_completed"
  | "locked_cancelled";

export interface ContactDisclosureResult {
  status: ContactDisclosureStatus;
  phone: string | null;
  note: string;
}

export interface BookingPricingSummary {
  estimatedCost: number;
  finalCost: number | null;
  workerNetAmount: number;
  platformCommissionAmount: 0;
  commissionLabel: string;
  paymentStatus: BookingPaymentStatus;
  paymentStatusLabel: string;
}

/**
 * Enforces the permanent constitutional invariant that platform commission is exactly 0.00.
 */
export function assertZeroCommission(commissionAmount?: number | null): void {
  if (
    commissionAmount !== undefined &&
    commissionAmount !== null &&
    Number(commissionAmount) !== 0
  ) {
    throw new ValidationError(
      "Constitutional Invariant Violation: platform_commission_amount must be exactly 0.00",
      {
        code: "ZERO_COMMISSION_INVARIANT_VIOLATION",
        expected: ZERO_COMMISSION_INR,
        received: commissionAmount,
      }
    );
  }
}

/**
 * Maps API synonym statuses ("pending", "accepted") to canonical database BookingStatus values.
 */
export function normalizeBookingStatus(inputStatus: string): BookingStatus {
  if (inputStatus === "pending") return "requested";
  if (inputStatus === "accepted") return "confirmed";
  return inputStatus as BookingStatus;
}

/**
 * Evaluates whether a booking transition is valid from its current state.
 */
export function validateBookingTransition(
  currentStatus: BookingStatus,
  targetStatus: BookingStatus
): { allowed: boolean; reason?: string } {
  if (currentStatus === "completed") {
    return {
      allowed: false,
      reason: "Completed bookings cannot be modified or reopened.",
    };
  }
  if (currentStatus === "cancelled") {
    return {
      allowed: false,
      reason:
        "Cancelled bookings cannot be reopened. Please submit a new booking request.",
    };
  }

  const allowedTransitions: Record<BookingStatus, BookingStatus[]> = {
    requested: ["confirmed", "cancelled"],
    confirmed: ["in_progress", "completed", "cancelled"],
    in_progress: ["completed", "cancelled"],
    completed: [],
    cancelled: [],
  };

  if (!allowedTransitions[currentStatus]?.includes(targetStatus)) {
    return {
      allowed: false,
      reason: `Cannot transition booking directly from '${currentStatus}' to '${targetStatus}'.`,
    };
  }

  return { allowed: true };
}

/**
 * Enforces role-based lifecycle transition permissions on top of the state machine.
 */
export function validateRoleBookingTransition(params: {
  currentStatus: BookingStatus;
  targetStatus: BookingStatus;
  isCustomer: boolean;
  isAssignedWorker: boolean;
  isAdmin: boolean;
}): { allowed: boolean; statusCode: number; code?: string; reason?: string } {
  const { currentStatus, targetStatus, isCustomer, isAssignedWorker, isAdmin } =
    params;

  if (!isCustomer && !isAssignedWorker && !isAdmin) {
    return {
      allowed: false,
      statusCode: 403,
      code: "FORBIDDEN",
      reason: "Forbidden: You are not an authorized participant for this booking.",
    };
  }

  const stateCheck = validateBookingTransition(currentStatus, targetStatus);
  if (!stateCheck.allowed) {
    return {
      allowed: false,
      statusCode: 400,
      code: "INVALID_STATE_TRANSITION",
      reason: stateCheck.reason,
    };
  }

  if (targetStatus === "confirmed" && !isAssignedWorker && !isAdmin) {
    return {
      allowed: false,
      statusCode: 403,
      code: "FORBIDDEN_ROLE_TRANSITION",
      reason: "Only the assigned worker can accept this booking.",
    };
  }

  if (targetStatus === "in_progress" && !isAssignedWorker && !isAdmin) {
    return {
      allowed: false,
      statusCode: 403,
      code: "FORBIDDEN_ROLE_TRANSITION",
      reason: "Only the assigned worker can mark work in progress.",
    };
  }

  if (
    targetStatus === "completed" &&
    currentStatus === "confirmed" &&
    isCustomer &&
    !isAssignedWorker &&
    !isAdmin
  ) {
    return {
      allowed: false,
      statusCode: 403,
      code: "FORBIDDEN_ROLE_TRANSITION",
      reason:
        "Completion can be confirmed by the customer once the assigned professional starts work on-site.",
    };
  }

  return { allowed: true, statusCode: 200 };
}

/**
 * Evaluates whether two scheduled service time ranges overlap.
 */
export function doBookingSlotsOverlap(
  startA: string,
  endA: string | null | undefined,
  startB: string,
  endB: string | null | undefined
): boolean {
  const a0 = Date.parse(startA);
  const b0 = Date.parse(startB);
  if (Number.isNaN(a0) || Number.isNaN(b0)) return false;
  const a1 = endA && !Number.isNaN(Date.parse(endA)) ? Date.parse(endA) : a0 + DEFAULT_BOOKING_DURATION_MS;
  const b1 = endB && !Number.isNaN(Date.parse(endB)) ? Date.parse(endB) : b0 + DEFAULT_BOOKING_DURATION_MS;
  return a0 < b1 && a1 > b0;
}

/**
 * Privacy-preserving contact disclosure:
 * Direct counterparty phone number is disclosed ONLY during active accepted work
 * (`confirmed` or `in_progress`). Pending, completed, and cancelled bookings keep phone hidden.
 */
export function resolveBookingContactDisclosure(params: {
  status: BookingStatus;
  counterpartyPhone?: string | null;
}): ContactDisclosureResult {
  const { status, counterpartyPhone } = params;
  const cleanPhone = counterpartyPhone?.trim() || null;

  if (status === "confirmed" || status === "in_progress") {
    return {
      status: "unlocked_active",
      phone: cleanPhone,
      note: cleanPhone
        ? "Direct phone coordination unlocked for active accepted booking."
        : "Direct coordination unlocked (contact number unavailable on profile).",
    };
  }

  if (status === "completed") {
    return {
      status: "archived_completed",
      phone: null,
      note: "Contact number is archived after job completion for privacy. Use Support if follow-up is needed.",
    };
  }

  if (status === "cancelled") {
    return {
      status: "locked_cancelled",
      phone: null,
      note: "Contact details are not shared for cancelled bookings.",
    };
  }

  return {
    status: "locked_until_accepted",
    phone: null,
    note: "Direct phone contact unlocks once the professional accepts your booking.",
  };
}

/**
 * Builds truthful pricing and direct-settlement payment metadata with permanent ₹0.00 commission.
 */
export function resolveBookingPaymentSummary(params: {
  estimatedCost?: number | null;
  finalCost?: number | null;
  status: BookingStatus;
  paymentStatus?: string | null;
  disputeStatus?: string | null;
}): BookingPricingSummary {
  const estimated = Number(params.estimatedCost ?? 0);
  const finalAmount =
    params.finalCost !== null && params.finalCost !== undefined
      ? Number(params.finalCost)
      : null;
  const workerNet = finalAmount ?? estimated;

  let resolvedStatus: BookingPaymentStatus = "direct_on_completion";
  if (params.disputeStatus === "open" || params.disputeStatus === "under_review") {
    resolvedStatus = "disputed";
  } else if (params.status === "cancelled") {
    resolvedStatus = "waived_cancelled";
  } else if (params.status === "completed") {
    resolvedStatus =
      params.paymentStatus === "pending_settlement"
        ? "pending_settlement"
        : "settled_direct";
  } else if (
    params.paymentStatus === "pending_settlement" ||
    params.paymentStatus === "settled_direct" ||
    params.paymentStatus === "disputed" ||
    params.paymentStatus === "waived_cancelled"
  ) {
    resolvedStatus = params.paymentStatus;
  }

  const labelMap: Record<BookingPaymentStatus, string> = {
    direct_on_completion: "Pay professional directly on completion",
    pending_settlement: "Direct settlement pending",
    settled_direct: "Settled directly with professional",
    disputed: "Under dispute review",
    waived_cancelled: "Cancelled — no charge",
  };

  return {
    estimatedCost: estimated,
    finalCost: finalAmount,
    workerNetAmount: workerNet,
    platformCommissionAmount: ZERO_COMMISSION_INR,
    commissionLabel: "₹0.00 (Permanent Zero Commission)",
    paymentStatus: resolvedStatus,
    paymentStatusLabel: labelMap[resolvedStatus],
  };
}
