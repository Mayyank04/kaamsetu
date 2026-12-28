import { z } from "zod";

export const createBookingRequestSchema = z.object({
  worker_profile_id: z.string().trim().min(1, "Worker profile ID is required").max(128),
  service_title: z.string().trim().min(3, "Service title must be at least 3 characters").max(160),
  description: z.string().trim().max(2000).optional().default(""),
  location_address: z.string().trim().min(5, "Address must be at least 5 characters").max(300),
  location_city: z.string().trim().min(2, "City must be specified").max(100),
  location_state: z.string().trim().max(100).optional().default("Assam"),
  location_pincode: z
    .string()
    .trim()
    .regex(/^[1-9][0-9]{5}$/, "A valid 6-digit Indian Postal PIN code is required"),
  latitude: z.number().min(-90).max(90).optional().nullable(),
  longitude: z.number().min(-180).max(180).optional().nullable(),
  scheduled_start: z.string().refine((val) => !Number.isNaN(Date.parse(val)), {
    message: "Invalid scheduled start timestamp",
  }),
  scheduled_end: z
    .string()
    .refine((val) => !Number.isNaN(Date.parse(val)), {
      message: "Invalid scheduled end timestamp",
    })
    .optional(),
  estimated_cost: z
    .number()
    .positive("Estimated cost must be positive")
    .max(5_000_000, "Estimated cost exceeds single-booking ceiling")
    .default(2000),
  platform_commission_amount: z.number().optional(),
  idempotency_key: z.string().trim().min(4).max(128).optional(),
});

export const bookingStatusTransitionSchema = z.object({
  status: z.enum([
    "pending",
    "requested",
    "accepted",
    "confirmed",
    "in_progress",
    "completed",
    "cancelled",
  ]),
  cancellation_reason: z.string().trim().max(500).optional(),
  final_cost: z.number().nonnegative().max(5_000_000).optional(),
});

export const rescheduleBookingSchema = z.object({
  scheduled_start: z.string().refine((val) => !Number.isNaN(Date.parse(val)), {
    message: "Valid scheduled start timestamp is required",
  }),
  scheduled_end: z
    .string()
    .refine((val) => !Number.isNaN(Date.parse(val)), {
      message: "Invalid scheduled end timestamp",
    })
    .optional(),
  reason: z.string().trim().max(400).optional().default(""),
});

export const BOOKING_DISPUTE_CATEGORIES = [
  "no_show",
  "work_quality",
  "pricing_mismatch",
  "safety_conduct",
  "cancellation_dispute",
  "support_help",
] as const;

export const createBookingDisputeSchema = z.object({
  category: z.enum(BOOKING_DISPUTE_CATEGORIES),
  reason: z
    .string()
    .trim()
    .min(10, "Please describe the issue in at least 10 characters")
    .max(1000, "Description must be under 1,000 characters"),
});

export const markNotificationsReadSchema = z.object({
  notificationId: z.string().trim().min(1).max(128).optional(),
  markAllRead: z.boolean().optional(),
});

export type CreateBookingRequestInput = z.infer<typeof createBookingRequestSchema>;
export type BookingStatusTransitionInput = z.infer<typeof bookingStatusTransitionSchema>;
export type RescheduleBookingInput = z.infer<typeof rescheduleBookingSchema>;
export type CreateBookingDisputeInput = z.infer<typeof createBookingDisputeSchema>;
export type MarkNotificationsReadInput = z.infer<typeof markNotificationsReadSchema>;
