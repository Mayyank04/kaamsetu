/**
 * KAAMSETU — Booking Repository
 * Encapsulates atomic booking lifecycle queries and strictly enforces zero commission.
 */

import { assertServerOnly } from "@/server/guard/server-only";
import {
  AtomicCreateBookingResult,
  createBookingAtomic,
  createBookingDispute,
  EnrichedCustomerBooking,
  getCustomerBookings,
  getUserNotifications,
  getWorkerBookings,
  InsertBooking,
  listBookingDisputes,
  markUserNotificationsRead,
  rescheduleBookingAtomic,
  transitionBookingAtomic,
  updateBookingStatus as dbUpdateBookingStatus,
} from "@/lib/supabase/db/bookings";
import { DemoBookingDisputeRecord, DemoNotificationRecord } from "@/lib/demo/local-demo-store";
import { Booking, BookingStatus } from "@/types/database.types";
import { NotFoundError, ValidationError } from "@/lib/errors/app-error";

assertServerOnly("src/server/database/repositories/booking.repository");

export class BookingRepository {
  /**
   * Atomically creates a service booking with idempotency, duplicate guard, slot-conflict check,
   * and permanent platform_commission_amount = 0.00 enforcement.
   */
  public static async createAtomic(
    input: InsertBooking & { idempotency_key?: string | null }
  ): Promise<AtomicCreateBookingResult> {
    const rawInput = input as Record<string, unknown>;
    if (
      "platform_commission_amount" in rawInput &&
      rawInput.platform_commission_amount !== undefined &&
      Number(rawInput.platform_commission_amount) !== 0
    ) {
      throw new ValidationError(
        "Constitutional Invariant Violation: platform_commission_amount must be exactly 0.00"
      );
    }

    return createBookingAtomic(input);
  }

  public static async create(input: InsertBooking): Promise<Booking> {
    const { booking } = await this.createAtomic(input);
    return booking;
  }

  public static async findByCustomer(customerId: string): Promise<EnrichedCustomerBooking[]> {
    return getCustomerBookings(customerId);
  }

  public static async findByWorker(workerProfileId: string): Promise<Booking[]> {
    return getWorkerBookings(workerProfileId);
  }

  public static async transitionAtomic(params: {
    bookingId: string;
    actorUserId: string;
    actorRole: string;
    actorWorkerProfileId?: string | null;
    targetStatus: BookingStatus;
    cancellationReason?: string;
    finalCost?: number;
  }): Promise<Booking> {
    return transitionBookingAtomic(params);
  }

  public static async rescheduleAtomic(params: {
    bookingId: string;
    actorUserId: string;
    actorRole: string;
    actorWorkerProfileId?: string | null;
    newScheduledStart: string;
    newScheduledEnd?: string | null;
    reason?: string;
  }): Promise<Booking> {
    return rescheduleBookingAtomic(params);
  }

  public static async updateStatus(
    id: string,
    status: BookingStatus,
    cancellationReason?: string
  ): Promise<Booking> {
    const updated = await dbUpdateBookingStatus(id, status, cancellationReason);
    if (!updated) {
      throw new NotFoundError("Booking", id);
    }
    return updated;
  }

  public static async createDispute(params: {
    bookingId: string;
    actorUserId: string;
    actorRole: string;
    actorWorkerProfileId?: string | null;
    category: DemoBookingDisputeRecord["category"];
    reason: string;
  }): Promise<DemoBookingDisputeRecord> {
    return createBookingDispute(params);
  }

  public static async listDisputes(params: {
    bookingId: string;
    actorUserId: string;
    actorRole: string;
    actorWorkerProfileId?: string | null;
  }): Promise<DemoBookingDisputeRecord[]> {
    return listBookingDisputes(params);
  }

  public static async getNotifications(userId: string): Promise<{
    notifications: DemoNotificationRecord[];
    unreadCount: number;
  }> {
    return getUserNotifications(userId);
  }

  public static async markNotificationsRead(
    userId: string,
    options: { notificationId?: string; markAllRead?: boolean }
  ): Promise<{ updatedCount: number; unreadCount: number }> {
    return markUserNotificationsRead(userId, options);
  }
}
