import { createServerSupabaseClient } from "@/lib/supabase/server";
import { Booking, BookingStatus, Database } from "@/types/database.types";
import { isConfigured, isIsolatedDemoEnvironment } from "@/lib/env";
import {
  isDemoPersistenceAllowed,
  isNetworkOrConnectivityError,
  localDemoStore,
} from "@/lib/demo/local-demo-store";
import * as crypto from "crypto";

export type InsertBooking = Database["public"]["Tables"]["bookings"]["Insert"];

/**
 * Create a new service booking.
 * Enforced by RLS: caller must be authenticated customer.
 */
export async function createBooking(input: InsertBooking): Promise<Booking> {
  const reference =
    input.booking_reference ||
    `BK-${new Date().getFullYear()}-${crypto.randomInt(1000, 9999)}`;
  const isStrictLiveProduction =
    process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();

  const persistLocalDemoBooking = (): Booking => {
    const existingDup = localDemoStore.findDuplicateBooking(
      input.customer_id,
      input.worker_profile_id,
      input.service_title,
      input.scheduled_start
    );
    if (existingDup) {
      return existingDup;
    }

    const nowIso = new Date().toISOString();
    const record: Booking = {
      id: `bk-${crypto.randomUUID().slice(0, 12)}`,
      booking_reference: reference,
      customer_id: input.customer_id,
      worker_profile_id: input.worker_profile_id,
      service_title: input.service_title,
      description: input.description || null,
      location_address: input.location_address,
      location_city: input.location_city,
      scheduled_start: input.scheduled_start,
      scheduled_end: input.scheduled_end || null,
      estimated_cost: input.estimated_cost || 2000,
      final_cost: null,
      status: "requested",
      cancellation_reason: null,
      created_at: nowIso,
      updated_at: nowIso,
    };
    return localDemoStore.saveBooking(record);
  };

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction || !isDemoPersistenceAllowed()) {
      throw new Error("Database service is not configured. Production requires active Supabase credentials.");
    }
    return persistLocalDemoBooking();
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("bookings")
    .insert({
      ...input,
      booking_reference: reference,
      platform_commission: 0.00,
    })
    .select("*")
    .single();

  if (error) {
    if (isStrictLiveProduction || !isDemoPersistenceAllowed()) {
      console.error("[createBooking] Production database insert failed:", error.message);
      throw error;
    }
    if (
      isNetworkOrConnectivityError(error) ||
      error.code === "PGRST205" ||
      error.code === "PGRST204" ||
      error.message.includes("schema cache") ||
      error.message.includes("does not exist")
    ) {
      return persistLocalDemoBooking();
    }
    console.error("Error creating booking:", error);
    throw error;
  }

  return data;
}

/**
 * Fetch bookings created by a specific customer.
 */
export async function getCustomerBookings(customerId: string): Promise<(Booking & { worker_profile?: any })[]> {
  if (!customerId) return [];

  if (!isConfigured.supabase) {
    if (isDemoPersistenceAllowed()) {
      return localDemoStore.getCustomerBookings(customerId);
    }
    return [];
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("bookings")
    .select(`
      *,
      worker_profile:worker_profiles(id, headline, registry_id, city, user_id)
    `)
    .eq("customer_id", customerId)
    .order("created_at", { ascending: false });

  if (error) {
    if (isDemoPersistenceAllowed() && isNetworkOrConnectivityError(error)) {
      return localDemoStore.getCustomerBookings(customerId);
    }
    console.warn("Error fetching customer bookings:", error.message);
    return [];
  }

  const remoteRows = (data as unknown as (Booking & { worker_profile?: any })[]) || [];
  if (isDemoPersistenceAllowed()) {
    const localRows = localDemoStore.getCustomerBookings(customerId);
    if (localRows.length > 0 && remoteRows.length === 0) {
      return localRows;
    }
  }
  return remoteRows;
}

/**
 * Fetch bookings assigned to a worker profile.
 */
export async function getWorkerBookings(workerProfileId: string): Promise<Booking[]> {
  if (!workerProfileId) return [];
  if (!isConfigured.supabase) {
    return isDemoPersistenceAllowed() ? localDemoStore.getWorkerBookings(workerProfileId) : [];
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("bookings")
    .select("*")
    .eq("worker_profile_id", workerProfileId)
    .order("scheduled_start", { ascending: true });

  if (error) {
    if (isDemoPersistenceAllowed() && isNetworkOrConnectivityError(error)) {
      return localDemoStore.getWorkerBookings(workerProfileId);
    }
    console.warn("Error fetching worker bookings:", error.message);
    return [];
  }

  return data || [];
}

/**
 * Update the status of a booking.
 */
export async function updateBookingStatus(
  bookingId: string,
  status: BookingStatus,
  cancellationReason?: string
): Promise<Booking> {
  if (!isConfigured.supabase) {
    if (isDemoPersistenceAllowed()) {
      const updated = localDemoStore.updateBookingStatus(bookingId, status, cancellationReason);
      if (updated) return updated;
    }
    throw new Error("Booking not found.");
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("bookings")
    .update({
      status,
      cancellation_reason: cancellationReason || null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", bookingId)
    .select("*")
    .single();

  if (error) {
    if (
      isDemoPersistenceAllowed() &&
      (isNetworkOrConnectivityError(error) ||
        error.code === "PGRST205" ||
        error.message.includes("schema cache") ||
        error.message.includes("does not exist"))
    ) {
      const updated = localDemoStore.updateBookingStatus(bookingId, status, cancellationReason);
      if (updated) return updated;
    }
    console.error("Error updating booking status:", error.message);
    throw error;
  }

  return data;
}
