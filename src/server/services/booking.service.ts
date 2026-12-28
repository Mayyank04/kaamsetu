/**
 * KAAMSETU — Booking Service
 * Orchestrates direct artisan service requests, atomic lifecycle transitions,
 * rescheduling, disputes, notifications, and permanent zero-commission enforcement.
 */

import { assertServerOnly } from "@/server/guard/server-only";
import { BookingRepository } from "@/server/database/repositories/booking.repository";
import { Booking, BookingStatus } from "@/types/database.types";
import {
  AtomicCreateBookingResult,
  EnrichedCustomerBooking,
  InsertBooking,
} from "@/lib/supabase/db/bookings";
import { DemoBookingDisputeRecord, DemoNotificationRecord } from "@/lib/demo/local-demo-store";
import { ValidationError } from "@/lib/errors/app-error";
import { assertZeroCommission, normalizeBookingStatus } from "@/server/domain/booking-rules";

assertServerOnly("src/server/services/booking.service");

export class BookingService {
  /**
   * Atomically creates a direct service booking with idempotency, duplicate guard,
   * slot-conflict protection, and strict zero-commission enforcement.
   */
  public static async requestBookingAtomic(
    customerId: string,
    input: Omit<InsertBooking, "customer_id"> & { idempotency_key?: string | null }
  ): Promise<AtomicCreateBookingResult> {
    if (!customerId) {
      throw new ValidationError("Customer ID is required", { field: "customerId" });
    }
    if (!input.worker_profile_id) {
      throw new ValidationError("Worker profile ID is required", { field: "worker_profile_id" });
    }
    if (!input.service_title) {
      throw new ValidationError("Service title is required", { field: "service_title" });
    }
    assertZeroCommission(input.platform_commission_amount);

    return BookingRepository.createAtomic({
      ...input,
      customer_id: customerId,
    });
  }

  public static async requestBooking(
    customerId: string,
    input: Omit<InsertBooking, "customer_id">
  ): Promise<Booking> {
    const { booking } = await this.requestBookingAtomic(customerId, input);
    return booking;
  }

  public static async getCustomerBookings(customerId: string): Promise<EnrichedCustomerBooking[]> {
    if (!customerId) {
      throw new ValidationError("Customer ID is required", { field: "customerId" });
    }
    return BookingRepository.findByCustomer(customerId);
  }

  public static async getWorkerBookings(workerProfileId: string): Promise<Booking[]> {
    if (!workerProfileId) {
      throw new ValidationError("Worker profile ID is required", { field: "workerProfileId" });
    }
    return BookingRepository.findByWorker(workerProfileId);
  }

  public static async transitionStatus(
    bookingId: string,
    newStatus: BookingStatus | string,
    options: {
      userId: string;
      actorRole?: string;
      actorWorkerProfileId?: string | null;
      cancellationReason?: string;
      finalCost?: number;
    }
  ): Promise<Booking> {
    if (!bookingId) {
      throw new ValidationError("Booking ID is required", { field: "bookingId" });
    }
    const normalized = normalizeBookingStatus(newStatus);
    return BookingRepository.transitionAtomic({
      bookingId,
      actorUserId: options.userId,
      actorRole: options.actorRole || "customer",
      actorWorkerProfileId: options.actorWorkerProfileId,
      targetStatus: normalized,
      cancellationReason: options.cancellationReason,
      finalCost: options.finalCost,
    });
  }

  public static async rescheduleBooking(params: {
    bookingId: string;
    actorUserId: string;
    actorRole: string;
    actorWorkerProfileId?: string | null;
    newScheduledStart: string;
    newScheduledEnd?: string | null;
    reason?: string;
  }): Promise<Booking> {
    if (!params.bookingId) {
      throw new ValidationError("Booking ID is required", { field: "bookingId" });
    }
    return BookingRepository.rescheduleAtomic(params);
  }

  public static async openDispute(params: {
    bookingId: string;
    actorUserId: string;
    actorRole: string;
    actorWorkerProfileId?: string | null;
    category: DemoBookingDisputeRecord["category"];
    reason: string;
  }): Promise<DemoBookingDisputeRecord> {
    return BookingRepository.createDispute(params);
  }

  public static async listDisputes(params: {
    bookingId: string;
    actorUserId: string;
    actorRole: string;
    actorWorkerProfileId?: string | null;
  }): Promise<DemoBookingDisputeRecord[]> {
    return BookingRepository.listDisputes(params);
  }

  public static async getNotifications(userId: string): Promise<{
    notifications: DemoNotificationRecord[];
    unreadCount: number;
  }> {
    return BookingRepository.getNotifications(userId);
  }

  public static async markNotificationsRead(
    userId: string,
    options: { notificationId?: string; markAllRead?: boolean }
  ): Promise<{ updatedCount: number; unreadCount: number }> {
    return BookingRepository.markNotificationsRead(userId, options);
  }
}
