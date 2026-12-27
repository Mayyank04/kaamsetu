/**
 * KAAMSETU — Vendor Domain Service
 *
 * Orchestrates authoritative vendor business profiles, privacy/visibility controls,
 * service-area & availability settings, secure storefront media, customer enquiries,
 * notifications, and public privacy-filtered discovery views.
 */

import * as crypto from "crypto";
import { assertServerOnly } from "@/server/guard/server-only";
import { VendorRepository } from "@/server/database/repositories/vendor.repository";
import {
  CreateVendorEnquiryInput,
  TransitionVendorEnquiryInput,
  VendorProfileUpsertInput,
  VendorSettingsPatchInput,
} from "@/schemas/vendor.schema";
import {
  buildPublicVendorView,
  computeVendorActivityMetrics,
  evaluateVendorEnquiryTransition,
  resolveVendorVerificationSummary,
} from "@/server/domain/vendor-rules";
import {
  PublicVendorProfileView,
  VendorDashboardData,
  VendorEnquiry,
  VendorMediaAsset,
  VendorProfile,
} from "@/types/vendor";
import {
  AppError,
  AuthorizationError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors/app-error";
import { GeographicAuthorizationService } from "@/lib/geo/geographic-authorization-service";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isConfigured, isIsolatedDemoEnvironment } from "@/lib/env";
import {
  isDemoPersistenceAllowed,
  isNetworkOrConnectivityError,
  localDemoStore,
} from "@/lib/demo/local-demo-store";
import type { AuthenticatedUser } from "@/lib/auth/server";

assertServerOnly("src/server/services/vendor.service");

const ALLOWED_IMAGE_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_VENDOR_MEDIA_BYTES = 5 * 1024 * 1024; // 5 MB

function isValidImageMagicBytes(buffer: Buffer, mimeType: string): boolean {
  if (buffer.length < 8) return false;
  if (mimeType === "image/jpeg") {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === "image/png") {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  if (mimeType === "image/webp") {
    if (buffer.length < 12) return false;
    return (
      buffer[0] === 0x52 &&
      buffer[1] === 0x49 &&
      buffer[2] === 0x46 &&
      buffer[3] === 0x46 &&
      buffer[8] === 0x57 &&
      buffer[9] === 0x45 &&
      buffer[10] === 0x42 &&
      buffer[11] === 0x50
    );
  }
  return false;
}

async function emitNotificationSafe(params: {
  userId: string;
  title: string;
  body: string;
  actionUrl: string;
  type: "booking_requested" | "booking_accepted" | "booking_completed" | "booking_declined" | "booking_cancelled" | "system_notice";
}): Promise<void> {
  if (isDemoPersistenceAllowed() && localDemoStore.findAccountById(params.userId)) {
    localDemoStore.createNotification({
      user_id: params.userId,
      type: params.type,
      title: params.title,
      body: params.body,
      action_url: params.actionUrl,
    });
    return;
  }
  if (!isConfigured.supabase) return;
  try {
    const admin = createAdminClient();
    await (admin as any).from("user_notifications").insert({
      user_id: params.userId,
      type: params.type,
      title: params.title,
      body: params.body,
      action_url: params.actionUrl,
      is_read: false,
    });
  } catch {
    // Non-blocking notification insert
  }
}

export class VendorService {
  public static async getProfileForUser(userId: string) {
    if (!userId) {
      throw new ValidationError("Authenticated user ID is required.");
    }
    return VendorRepository.findByUserId(userId);
  }

  public static async saveProfileForUser(userId: string, input: VendorProfileUpsertInput) {
    if (!userId) {
      throw new ValidationError("Authenticated user ID is required.");
    }
    return VendorRepository.upsertByUserId(userId, input);
  }

  public static async patchSettingsForUser(
    userId: string,
    patch: VendorSettingsPatchInput
  ): Promise<VendorProfile> {
    if (!userId) {
      throw new ValidationError("Authenticated user ID is required.");
    }
    return VendorRepository.patchSettingsByUserId(userId, patch);
  }

  public static async getDashboardSnapshot(user: AuthenticatedUser): Promise<VendorDashboardData> {
    const { vendor } = await VendorRepository.findByUserId(user.id);
    const [enquiries, mediaAssets] = vendor
      ? await Promise.all([
          VendorRepository.listEnquiriesForVendor(vendor.id),
          VendorRepository.listMediaAssets(vendor.id),
        ])
      : [[], []];

    const metrics = computeVendorActivityMetrics(vendor, enquiries, mediaAssets);
    const verificationSummary = resolveVendorVerificationSummary(
      vendor,
      user.phoneVerificationStatus
    );

    return {
      vendor: vendor ? { ...vendor, mediaAssets } : null,
      enquiries,
      mediaAssets,
      metrics,
      verificationSummary,
      accountInfo: {
        userId: user.id,
        fullName: user.fullName,
        phone: user.phone,
        email: user.email || vendor?.email || null,
        isPhoneVerified: Boolean(user.isPhoneVerified),
        phoneVerificationStatus: user.phoneVerificationStatus || "not_verified",
      },
    };
  }

  public static async getPublicVendorBySlug(
    slug: string
  ): Promise<PublicVendorProfileView | null> {
    if (!slug || !slug.trim()) return null;
    const vendor = await VendorRepository.findBySlug(slug);
    if (!vendor) return null;
    if (!vendor.isPublished || vendor.isDraft) return null;

    const mediaAssets = await VendorRepository.listMediaAssets(vendor.id);
    let phoneStatus: string | null = null;
    if (isDemoPersistenceAllowed()) {
      const acc = localDemoStore.findAccountById(vendor.userId);
      phoneStatus = acc?.phone_verification_status || null;
    }

    return buildPublicVendorView(vendor, mediaAssets, phoneStatus);
  }

  public static async uploadMediaForVendor(params: {
    user: AuthenticatedUser;
    file: File;
    kind: VendorMediaAsset["kind"];
    caption?: string | null;
  }): Promise<VendorMediaAsset> {
    const { vendor } = await VendorRepository.findByUserId(params.user.id);
    if (!vendor) {
      throw new NotFoundError("Vendor profile — save your business profile before uploading photos");
    }

    if (!ALLOWED_IMAGE_MIMES.has(params.file.type)) {
      throw new ValidationError(
        "Unsupported file format. Upload JPG, PNG, or WEBP images only."
      );
    }

    if (params.file.size <= 0 || params.file.size > MAX_VENDOR_MEDIA_BYTES) {
      throw new ValidationError("Image size must be between 1 byte and 5 MB.");
    }

    const buffer = Buffer.from(await params.file.arrayBuffer());
    if (!isValidImageMagicBytes(buffer, params.file.type)) {
      throw new ValidationError(
        "File content header does not match declared image type. Upload rejected."
      );
    }

    const sha256Digest = crypto.createHash("sha256").update(buffer).digest("hex");
    const safeExt =
      params.file.type === "image/png"
        ? "png"
        : params.file.type === "image/webp"
          ? "webp"
          : "jpg";
    const cleanBase = params.file.name.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 32) || "photo";
    const storagePath = `${params.user.id}/vendors/${vendor.id}/${params.kind}/${Date.now()}-${cleanBase}.${safeExt}`;
    const bucket = "portfolio-images";

    const isStrictLive =
      process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();

    let publicUrl: string | null = null;

    if (isConfigured.supabase && !params.user.isDemo) {
      try {
        const supabase = await createServerSupabaseClient();
        const { error: uploadErr } = await supabase.storage
          .from(bucket)
          .upload(storagePath, buffer, {
            contentType: params.file.type,
            upsert: false,
          });
        if (!uploadErr) {
          const { data } = supabase.storage.from(bucket).getPublicUrl(storagePath);
          publicUrl = data.publicUrl;
        } else if (isStrictLive) {
          throw new AppError("Media storage upload failed.", 503, "STORAGE_UPLOAD_FAILED");
        }
      } catch (err) {
        if (err instanceof AppError) throw err;
        if (isStrictLive || !isDemoPersistenceAllowed() || !isNetworkOrConnectivityError(err)) {
          throw new AppError("Media storage unavailable.", 503, "STORAGE_UNAVAILABLE");
        }
      }
    }

    if (!publicUrl) {
      if (isStrictLive) {
        throw new AppError("Media storage unavailable in production.", 503, "STORAGE_UNAVAILABLE");
      }
      publicUrl = `data:${params.file.type};base64,${buffer.toString("base64")}`;
    }

    return VendorRepository.createMediaAsset({
      vendorId: vendor.id,
      userId: params.user.id,
      kind: params.kind,
      storageBucket: bucket,
      storagePath,
      publicUrl,
      mimeType: params.file.type as VendorMediaAsset["mimeType"],
      byteSize: buffer.length,
      sha256Digest,
      caption: params.caption?.trim() || null,
    });
  }

  public static async deleteMediaForVendor(
    user: AuthenticatedUser,
    assetId: string
  ): Promise<void> {
    const { vendor } = await VendorRepository.findByUserId(user.id);
    if (!vendor) {
      throw new NotFoundError("Vendor profile");
    }
    const deleted = await VendorRepository.deleteMediaAsset(assetId, user.id, vendor.id);
    if (!deleted) {
      throw new NotFoundError("Media asset not found or inaccessible");
    }
  }

  public static async submitCustomerEnquiry(params: {
    customer: AuthenticatedUser;
    input: CreateVendorEnquiryInput;
  }): Promise<{ enquiry: VendorEnquiry; idempotentReplay: boolean }> {
    const vendor = await VendorRepository.findById(params.input.vendorId);
    if (!vendor || !vendor.isPublished || vendor.isDraft) {
      throw new NotFoundError("Published business profile");
    }

    if (vendor.userId === params.customer.id) {
      throw new ValidationError("You cannot submit a customer enquiry to your own business.");
    }

    if (vendor.availability === "temporarily_paused") {
      throw new AppError(
        "This business is currently paused and not accepting new enquiries.",
        409,
        "VENDOR_PAUSED"
      );
    }

    // Controlled Rollout Geography Check (CLASS_B_CONTROLLED_ROLLOUT: Guwahati & Shillong)
    const geo = GeographicAuthorizationService.validateLocation({
      city: params.input.locationCity,
      state: params.input.locationState || vendor.state || "Assam",
      pincode: params.input.locationPincode,
    });
    if (!geo.allowed) {
      throw new AppError(
        `Local business booking enquiries are currently active in Guwahati Urban (PIN 781001-781039) and Shillong Urban (PIN 793001-793022) under CLASS_B_CONTROLLED_ROLLOUT. ${geo.reason || ""}`.trim(),
        403,
        "OUTSIDE_ROLLOUT_SCOPE"
      );
    }

    const result = await VendorRepository.createEnquiry({
      vendor,
      customerUserId: params.customer.id,
      customerName: params.customer.fullName,
      customerPhone: params.customer.phone,
      enquiryType: params.input.enquiryType,
      serviceOrItemName: params.input.serviceOrItemName,
      message: params.input.message,
      requestedDate: params.input.requestedDate ?? null,
      locationAddress: params.input.locationAddress ?? null,
      locationCity: params.input.locationCity,
      locationPincode: params.input.locationPincode,
      estimatedAmount: params.input.estimatedAmount ?? null,
      idempotencyKey: params.input.idempotencyKey ?? null,
    });

    if (!result.idempotentReplay && vendor.notificationPreferences?.newEnquiries !== false) {
      await emitNotificationSafe({
        userId: vendor.userId,
        type: "booking_requested",
        title: `New enquiry: ${result.enquiry.serviceOrItemName}`,
        body: `${params.customer.fullName} sent a ${params.input.enquiryType.replace("_", " ")} request (${result.enquiry.enquiryReference}).`,
        actionUrl: "/vendor/dashboard",
      });
    }

    return result;
  }

  public static async listEnquiriesForActor(user: AuthenticatedUser): Promise<VendorEnquiry[]> {
    if (user.role === "vendor") {
      const { vendor } = await VendorRepository.findByUserId(user.id);
      if (!vendor) return [];
      const rows = await VendorRepository.listEnquiriesForVendor(vendor.id);
      return rows;
    }
    if (user.role === "customer" || user.role === "contractor" || user.role === "worker") {
      return VendorRepository.listEnquiriesForCustomer(user.id);
    }
    throw new AuthorizationError("You do not have permission to view vendor enquiries.");
  }

  public static async transitionEnquiryForActor(params: {
    user: AuthenticatedUser;
    enquiryId: string;
    input: TransitionVendorEnquiryInput;
  }): Promise<VendorEnquiry> {
    const existing = await VendorRepository.findEnquiryById(params.enquiryId);
    if (!existing) {
      throw new NotFoundError("Vendor enquiry");
    }

    const vendor = await VendorRepository.findById(existing.vendorId);
    const isVendorOwner = Boolean(vendor && vendor.userId === params.user.id);
    const isCustomerOwner = existing.customerUserId === params.user.id;
    const actorRole: "vendor" | "customer" | "admin" =
      params.user.role === "admin"
        ? "admin"
        : params.user.role === "vendor"
          ? "vendor"
          : "customer";

    const decision = evaluateVendorEnquiryTransition({
      currentStatus: existing.status,
      action: params.input.action,
      actorRole,
      isVendorOwner,
      isCustomerOwner,
    });

    if (!decision.allowed || !decision.nextStatus) {
      throw new AppError(
        decision.reason || "Enquiry status transition denied.",
        decision.statusCode,
        decision.code || "TRANSITION_DENIED"
      );
    }

    const updated = await VendorRepository.transitionEnquiryAtomic({
      enquiryId: existing.id,
      actorUserId: params.user.id,
      actorRole,
      nextStatus: decision.nextStatus,
      responseNote: params.input.responseNote ?? null,
    });

    // Notify counterparty cleanly
    if (actorRole === "vendor" || actorRole === "admin") {
      const notifType =
        updated.status === "accepted" || updated.status === "scheduled"
          ? "booking_accepted"
          : updated.status === "completed"
            ? "booking_completed"
            : "booking_declined";
      await emitNotificationSafe({
        userId: updated.customerUserId,
        type: notifType,
        title: `${vendor?.businessName || "Business"} marked enquiry ${updated.status}`,
        body: updated.vendorResponseNote
          ? `${updated.serviceOrItemName}: ${updated.vendorResponseNote}`
          : `Your enquiry (${updated.enquiryReference}) is now ${updated.status}.`,
        actionUrl: "/bookings",
      });
    } else if (vendor && vendor.notificationPreferences?.bookingUpdates !== false) {
      await emitNotificationSafe({
        userId: vendor.userId,
        type: "booking_cancelled",
        title: `Customer cancelled enquiry ${updated.enquiryReference}`,
        body: `${updated.customerName} cancelled their enquiry for ${updated.serviceOrItemName}.`,
        actionUrl: "/vendor/dashboard",
      });
    }

    return updated;
  }
}
