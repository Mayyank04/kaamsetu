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
  scheduled_end: z.string().optional(),
  estimated_cost: z
    .number()
    .positive("Estimated cost must be positive")
    .max(5_000_000, "Estimated cost exceeds single-booking ceiling")
    .default(2000),
  platform_commission_amount: z.number().optional(),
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
});

export type CreateBookingRequestInput = z.infer<typeof createBookingRequestSchema>;
export type BookingStatusTransitionInput = z.infer<typeof bookingStatusTransitionSchema>;
