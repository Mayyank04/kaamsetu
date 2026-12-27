/**
 * KAAMSETU — Pure Booking Domain Rules
 *
 * Framework-agnostic, repository-agnostic business invariants for direct worker bookings:
 * 1. Permanent constitutional invariant: platform_commission_amount === 0.00
 * 2. Canonical booking status normalization & allowed lifecycle transitions
 * 3. Authorization rules for booking status mutations
 */

import { BookingStatus } from "@/types/database.types";
import { ValidationError } from "@/lib/errors/app-error";

export const ZERO_COMMISSION_INR = 0.0 as const;

export const TERMINAL_BOOKING_STATUSES: ReadonlySet<BookingStatus> = new Set([
  "completed",
  "cancelled",
]);

/**
 * Enforces the permanent constitutional invariant that platform commission is exactly 0.00.
 */
export function assertZeroCommission(commissionAmount?: number | null): void {
  if (commissionAmount !== undefined && commissionAmount !== null && Number(commissionAmount) !== 0) {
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
      reason: "Cancelled bookings cannot be reopened. Please submit a new booking request.",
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
