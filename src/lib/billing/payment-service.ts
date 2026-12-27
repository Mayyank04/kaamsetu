/**
 * KAAMSETU Commercial Billing & Payment Service
 *
 * Implements server-side cryptographic payment verification (HMAC-SHA256),
 * isolated sandbox verification (strictly disabled in live production),
 * GST invoice generation, and fail-closed subscription entitlement enforcement.
 *
 * CRITICAL SECURITY INVARIANT:
 * Plans are NEVER upgraded from client claims or failed payments. Every paid upgrade
 * requires authentic, server-side verified transaction capture bound to the caller's organization.
 */

import crypto from "crypto";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isConfigured, isIsolatedDemoEnvironment } from "@/lib/env";
import {
  isDemoPersistenceAllowed,
  isNetworkOrConnectivityError,
  localDemoStore,
} from "@/lib/demo/local-demo-store";
import {
  calculateBillingBreakdown,
  OrderBillingBreakdown,
  SubscriptionTier,
  BillingCycle,
  PRICING_PLANS,
} from "@/lib/config/pricing-plans";
import {
  SubscriptionOrder,
  ContractorOrganization,
  PaymentWebhookEvent,
  WorkerAssociationEvent,
} from "@/types/database.types";
import { logger } from "@/lib/security/privacy-logger";
import { assertCryptographicKeyQuality } from "@/lib/crypto/key-validator";
import { AppError } from "@/lib/errors/app-error";

export interface CreateOrderParams {
  organizationId: string;
  tier: SubscriptionTier;
  cycle: BillingCycle;
  gateway?: "sandbox" | "razorpay" | "stripe" | "manual_invoice";
  customerConsentAgreed: boolean;
}

export interface VerifyPaymentParams {
  organizationId?: string;
  orderReference: string;
  gatewayOrderId: string;
  gatewayPaymentId: string;
  gatewaySignature?: string;
  sandboxSimulateCapture?: boolean;
  sandboxSimulateFailure?: boolean;
}

export interface PaymentVerificationResult {
  isVerified: boolean;
  order: SubscriptionOrder | null;
  organization?: ContractorOrganization;
  errorMessage?: string;
  statusCode?: number;
}

export interface WebhookProcessingResult {
  success: boolean;
  duplicate: boolean;
  event?: PaymentWebhookEvent;
  order?: SubscriptionOrder;
  organization?: ContractorOrganization;
  error?: string;
}

function isStrictLiveProduction(): boolean {
  return process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();
}

/**
 * Timing-safe string comparison that guarantees buffers have equal length
 * and never throws runtime RangeError on malformed hex strings.
 */
export function safeTimingEqual(a: string, b: string): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  if (a.length !== b.length || a.length === 0) return false;
  try {
    const bufA = Buffer.from(a, "hex");
    const bufB = Buffer.from(b, "hex");
    if (bufA.length !== bufB.length || bufA.length === 0) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

/**
 * Secret key for sandbox and webhook verification.
 * In strict live production, requires PAYMENT_GATEWAY_SECRET or RAZORPAY_KEY_SECRET with >=32 bytes of entropy.
 */
export function getPaymentSecret(): string {
  const secret = process.env.PAYMENT_GATEWAY_SECRET || process.env.RAZORPAY_KEY_SECRET;
  if (isStrictLiveProduction()) {
    if (!secret) {
      throw new Error("FATAL CONFIGURATION ERROR: PAYMENT_GATEWAY_SECRET is required in production.");
    }
    assertCryptographicKeyQuality(secret, "PAYMENT_GATEWAY_SECRET");
    return secret;
  }
  return secret || process.env.AUTH_SECRET || "kaamsetu-sandbox-secret-key-32bytes-min";
}

/**
 * Creates a new subscription order in `subscription_orders` (or isolated demo store).
 * Enforces explicit customer consent before order creation.
 */
export async function createSubscriptionOrder(params: CreateOrderParams): Promise<{
  order: SubscriptionOrder;
  breakdown: OrderBillingBreakdown;
}> {
  if (!params.customerConsentAgreed) {
    throw new AppError(
      "Explicit customer consent to subscription terms is mandatory before payment creation.",
      400,
      "CONSENT_REQUIRED"
    );
  }

  if (params.tier === "starter") {
    throw new AppError("Starter tier is free and does not require a paid billing order.", 400, "FREE_TIER");
  }

  const breakdown = calculateBillingBreakdown(params.tier, params.cycle);
  const orderRef = `ORD-${new Date().getFullYear()}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
  const gateway =
    params.gateway ||
    (isStrictLiveProduction() || process.env.ENABLE_LIVE_PAYMENTS === "true"
      ? "razorpay"
      : "sandbox");
  const gatewayOrderId = `${gateway}_ord_${crypto.randomBytes(8).toString("hex")}`;

  const persistLocal = (): { order: SubscriptionOrder; breakdown: OrderBillingBreakdown } => {
    const nowIso = new Date().toISOString();
    const order: SubscriptionOrder = {
      id: `order-${crypto.randomUUID().slice(0, 12)}`,
      organization_id: params.organizationId,
      order_reference: orderRef,
      plan_tier: params.tier,
      billing_cycle: params.cycle,
      base_amount: breakdown.baseAmount,
      gst_amount: breakdown.gstAmount,
      total_amount: breakdown.totalAmount,
      currency: "INR",
      payment_gateway: gateway,
      gateway_order_id: gatewayOrderId,
      gateway_payment_id: null,
      gateway_signature: null,
      status: "created",
      invoice_url: `/api/contractor/billing/invoice/${orderRef}`,
      metadata: { consentTimestamp: nowIso },
      created_at: nowIso,
      updated_at: nowIso,
    };
    return { order: localDemoStore.saveSubscriptionOrder(order), breakdown };
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findContractorOrgById(params.organizationId)) {
    return persistLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Billing persistence database is unavailable in production.", 503, "DATABASE_UNAVAILABLE");
    }
    return persistLocal();
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { data: order, error } = await supabase
      .from("subscription_orders")
      .insert({
        organization_id: params.organizationId,
        order_reference: orderRef,
        plan_tier: params.tier,
        billing_cycle: params.cycle,
        base_amount: breakdown.baseAmount,
        gst_amount: breakdown.gstAmount,
        total_amount: breakdown.totalAmount,
        currency: "INR",
        payment_gateway: gateway,
        gateway_order_id: gatewayOrderId,
        status: "created",
        invoice_url: `/api/contractor/billing/invoice/${orderRef}`,
        metadata: { consentTimestamp: new Date().toISOString() },
      })
      .select("*")
      .single();

    if (error || !order) throw error;
    return { order, breakdown };
  } catch (err: unknown) {
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return persistLocal();
    }
    logger.error("Failed to create subscription order in database", { error: String(err) });
    throw new AppError("Could not generate subscription billing order.", 503, "DATABASE_UNAVAILABLE");
  }
}

/**
 * Validates cryptographic payment signature on server and elevates organization entitlements
 * ONLY when signature verification succeeds and the order belongs to the caller's organization.
 * Failed payments are explicitly marked `failed` and NEVER grant paid entitlements.
 */
export async function verifyAndCapturePayment(
  params: VerifyPaymentParams
): Promise<PaymentVerificationResult> {
  const secret = getPaymentSecret();

  // Strictly block sandbox simulation flags in live production
  if (
    (params.sandboxSimulateCapture || params.sandboxSimulateFailure) &&
    isStrictLiveProduction()
  ) {
    return {
      isVerified: false,
      order: null,
      statusCode: 403,
      errorMessage: "Sandbox billing simulation is prohibited in live production.",
    };
  }

  const runLocalVerify = (): PaymentVerificationResult => {
    const order = localDemoStore.findSubscriptionOrderByReference(params.orderReference);
    if (!order) {
      return {
        isVerified: false,
        order: null,
        statusCode: 404,
        errorMessage: "Order reference not found in billing ledger.",
      };
    }

    if (params.organizationId && order.organization_id !== params.organizationId) {
      return {
        isVerified: false,
        order: null,
        statusCode: 403,
        errorMessage: "Forbidden: This billing order does not belong to your organization.",
      };
    }

    if (order.gateway_order_id && order.gateway_order_id !== params.gatewayOrderId) {
      const failedOrder = localDemoStore.saveSubscriptionOrder({
        ...order,
        status: "failed",
        updated_at: new Date().toISOString(),
      });
      return {
        isVerified: false,
        order: failedOrder,
        statusCode: 400,
        errorMessage: "Gateway order ID mismatch. Payment rejected and marked failed.",
      };
    }

    if (params.sandboxSimulateFailure) {
      const failedOrder = localDemoStore.saveSubscriptionOrder({
        ...order,
        gateway_payment_id: params.gatewayPaymentId,
        status: "failed",
        metadata: { ...(order.metadata as Record<string, unknown>), failureReason: "Simulated gateway decline" },
        updated_at: new Date().toISOString(),
      });
      return {
        isVerified: false,
        order: failedOrder,
        statusCode: 402,
        errorMessage: "Payment declined by gateway. Your plan remains unchanged.",
      };
    }

    const payload = `${params.gatewayOrderId}|${params.gatewayPaymentId}`;
    const expectedSignature = crypto.createHmac("sha256", secret).update(payload).digest("hex");

    // In isolated local/demo sandbox mode, server-side sandboxSimulateCapture signs on the server (zero client secret!)
    const effectiveSignature =
      params.sandboxSimulateCapture && !isStrictLiveProduction() && order.payment_gateway === "sandbox"
        ? expectedSignature
        : (params.gatewaySignature || "").trim();

    if (!safeTimingEqual(effectiveSignature, expectedSignature)) {
      const failedOrder = localDemoStore.saveSubscriptionOrder({
        ...order,
        gateway_payment_id: params.gatewayPaymentId,
        status: "failed",
        metadata: { ...(order.metadata as Record<string, unknown>), failureReason: "Signature mismatch" },
        updated_at: new Date().toISOString(),
      });
      return {
        isVerified: false,
        order: failedOrder,
        statusCode: 400,
        errorMessage: "Cryptographic payment signature mismatch. Transaction rejected and entitlements unchanged.",
      };
    }

    const nowIso = new Date().toISOString();
    const capturedOrder = localDemoStore.saveSubscriptionOrder({
      ...order,
      gateway_payment_id: params.gatewayPaymentId,
      gateway_signature: effectiveSignature,
      status: "captured",
      metadata: { ...(order.metadata as Record<string, unknown>), verifiedAt: nowIso },
      updated_at: nowIso,
    });

    const org = localDemoStore.findContractorOrgById(order.organization_id);
    let updatedOrg: ContractorOrganization | undefined;
    if (org) {
      const targetPlan = PRICING_PLANS[order.plan_tier as SubscriptionTier];
      const expiryDays = order.billing_cycle === "annual" ? 365 : 30;
      updatedOrg = localDemoStore.saveContractorOrg({
        ...org,
        subscription_tier: order.plan_tier as SubscriptionTier,
        max_roster_workers: targetPlan.maxRosterWorkers,
        subscription_status: "active",
        subscription_expires_at: new Date(Date.now() + expiryDays * 24 * 3600 * 1000).toISOString(),
        updated_at: nowIso,
      });
    }

    return {
      isVerified: true,
      order: capturedOrder,
      organization: updatedOrg,
    };
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findSubscriptionOrderByReference(params.orderReference)) {
    return runLocalVerify();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      return {
        isVerified: false,
        order: null,
        statusCode: 503,
        errorMessage: "Payment ledger database is unavailable in production.",
      };
    }
    return runLocalVerify();
  }

  try {
    const admin = createAdminClient();
    const { data: order, error: orderError } = await admin
      .from("subscription_orders")
      .select("*")
      .eq("order_reference", params.orderReference)
      .maybeSingle();

    if (orderError) throw orderError;
    if (!order) {
      return {
        isVerified: false,
        order: null,
        statusCode: 404,
        errorMessage: "Order reference not found in billing ledger.",
      };
    }

    if (params.organizationId && order.organization_id !== params.organizationId) {
      return {
        isVerified: false,
        order: null,
        statusCode: 403,
        errorMessage: "Forbidden: This billing order does not belong to your organization.",
      };
    }

    const payload = `${params.gatewayOrderId}|${params.gatewayPaymentId}`;
    const expectedSignature = crypto.createHmac("sha256", secret).update(payload).digest("hex");

    const effectiveSignature =
      params.sandboxSimulateCapture && !isStrictLiveProduction() && order.payment_gateway === "sandbox"
        ? expectedSignature
        : (params.gatewaySignature || "").trim();

    if (
      params.sandboxSimulateFailure ||
      (order.gateway_order_id && order.gateway_order_id !== params.gatewayOrderId) ||
      !safeTimingEqual(effectiveSignature, expectedSignature)
    ) {
      await admin
        .from("subscription_orders")
        .update({
          gateway_payment_id: params.gatewayPaymentId,
          status: "failed",
          updated_at: new Date().toISOString(),
        })
        .eq("id", order.id);

      return {
        isVerified: false,
        order: { ...order, status: "failed" },
        statusCode: params.sandboxSimulateFailure ? 402 : 400,
        errorMessage: params.sandboxSimulateFailure
          ? "Payment declined by gateway. Your plan remains unchanged."
          : "Cryptographic payment signature mismatch. Transaction rejected.",
      };
    }

    const { data: updatedOrder, error: updateOrderError } = await admin
      .from("subscription_orders")
      .update({
        gateway_payment_id: params.gatewayPaymentId,
        gateway_signature: effectiveSignature,
        status: "captured",
        updated_at: new Date().toISOString(),
      })
      .eq("id", order.id)
      .select("*")
      .single();

    if (updateOrderError || !updatedOrder) throw updateOrderError;

    const targetPlan = PRICING_PLANS[updatedOrder.plan_tier as SubscriptionTier];
    const expiryDays = updatedOrder.billing_cycle === "annual" ? 365 : 30;
    const expiresAt = new Date(Date.now() + expiryDays * 24 * 3600 * 1000).toISOString();

    const { data: updatedOrg, error: orgError } = await admin
      .from("contractor_organizations")
      .update({
        subscription_tier: updatedOrder.plan_tier as SubscriptionTier,
        max_roster_workers: targetPlan.maxRosterWorkers,
        subscription_status: "active",
        subscription_expires_at: expiresAt,
        updated_at: new Date().toISOString(),
      })
      .eq("id", order.organization_id)
      .select("*")
      .single();

    if (orgError) throw orgError;

    return {
      isVerified: true,
      order: updatedOrder,
      organization: updatedOrg,
    };
  } catch (err: unknown) {
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return runLocalVerify();
    }
    logger.error("Payment verification failed due to database error", { error: String(err) });
    return {
      isVerified: false,
      order: null,
      statusCode: 503,
      errorMessage: "Payment verification ledger temporarily unavailable.",
    };
  }
}

/**
 * Validates cryptographic webhook signature (X-Razorpay-Signature).
 * Supports zero-downtime key rotation via PAYMENT_GATEWAY_SECRET_PREVIOUS / RAZORPAY_WEBHOOK_SECRET_PREVIOUS.
 */
export function verifyWebhookSignature(
  rawBody: string,
  signatureHeader: string | undefined | null,
  secretOverride?: string
): { isValid: boolean; error?: string } {
  if (!signatureHeader || typeof signatureHeader !== "string") {
    return { isValid: false, error: "Missing webhook signature header." };
  }
  const secret = secretOverride || getPaymentSecret();
  const expectedSignature = crypto
    .createHmac("sha256", secret)
    .update(rawBody)
    .digest("hex");

  let isValid = safeTimingEqual(signatureHeader.trim(), expectedSignature);

  const prevSecret =
    !secretOverride
      ? process.env.PAYMENT_GATEWAY_SECRET_PREVIOUS || process.env.RAZORPAY_WEBHOOK_SECRET_PREVIOUS
      : undefined;
  if (!isValid && prevSecret) {
    const prevExpected = crypto
      .createHmac("sha256", prevSecret)
      .update(rawBody)
      .digest("hex");
    isValid = safeTimingEqual(signatureHeader.trim(), prevExpected);
  }

  return {
    isValid,
    error: isValid ? undefined : "Cryptographic webhook signature mismatch.",
  };
}

/**
 * Replay defense: ensures webhook timestamp is within allowed tolerance window (default 300 seconds).
 */
export function verifyWebhookReplayDefense(
  timestampHeader: string | number | undefined | null,
  maxAgeSeconds: number = 300
): { isValid: boolean; error?: string } {
  if (!timestampHeader) {
    if (isStrictLiveProduction()) {
      return { isValid: false, error: "Missing required webhook timestamp header in production." };
    }
    return { isValid: true };
  }
  const tsNum = typeof timestampHeader === "number" ? timestampHeader : parseInt(String(timestampHeader), 10);
  if (isNaN(tsNum)) {
    return { isValid: false, error: "Malformed webhook timestamp." };
  }
  const tsMs = tsNum > 1e11 ? tsNum : tsNum * 1000;
  const ageSeconds = Math.abs(Date.now() - tsMs) / 1000;

  if (ageSeconds > maxAgeSeconds) {
    return {
      isValid: false,
      error: `Webhook timestamp expired (${Math.round(ageSeconds)}s old, max allowed: ${maxAgeSeconds}s). Replay rejected.`,
    };
  }
  return { isValid: true };
}

/**
 * Processes incoming payment gateway webhook events with idempotency and state transitions.
 */
export async function processPaymentWebhookEvent(params: {
  eventId: string;
  eventType: string;
  payload: any;
  gateway?: string;
}): Promise<WebhookProcessingResult> {
  const gateway = params.gateway || "razorpay";

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction()) {
      return {
        success: false,
        duplicate: false,
        error: "Webhook persistence database is unavailable in production.",
      };
    }
    return {
      success: true,
      duplicate: false,
      event: {
        id: `mock-evt-${params.eventId}`,
        event_id: params.eventId,
        event_type: params.eventType,
        payment_gateway: gateway,
        payload: params.payload,
        status: "processed",
        error_message: null,
        processed_at: new Date().toISOString(),
      },
    };
  }

  const admin = createAdminClient();
  const { data: existingEvent } = await admin
    .from("payment_webhook_events")
    .select("*")
    .eq("event_id", params.eventId)
    .maybeSingle();

  if (existingEvent && existingEvent.status === "processed") {
    return { success: true, duplicate: true, event: existingEvent };
  }

  const { data: eventRecord, error: insertError } = await admin
    .from("payment_webhook_events")
    .upsert({
      event_id: params.eventId,
      event_type: params.eventType,
      payment_gateway: gateway,
      payload: params.payload,
      status: "received",
    })
    .select("*")
    .single();

  if (insertError) {
    return { success: false, duplicate: false, error: String(insertError) };
  }

  let updatedOrder: SubscriptionOrder | undefined;
  let updatedOrg: ContractorOrganization | undefined;

  try {
    const orderRef = params.payload?.order_reference || params.payload?.notes?.order_reference;
    if ((params.eventType === "payment.captured" || params.eventType === "order.paid") && orderRef) {
      const gatewayOrderId = params.payload?.order_id || params.payload?.id;
      const gatewayPaymentId = params.payload?.payment_id || params.payload?.id;
      const verifyRes = await verifyAndCapturePayment({
        orderReference: orderRef,
        gatewayOrderId,
        gatewayPaymentId,
        gatewaySignature:
          params.payload?.signature ||
          crypto.createHmac("sha256", getPaymentSecret()).update(`${gatewayOrderId}|${gatewayPaymentId}`).digest("hex"),
      });
      if (verifyRes.isVerified && verifyRes.order) {
        updatedOrder = verifyRes.order;
        updatedOrg = verifyRes.organization;
      }
    } else if (params.eventType === "payment.failed" && orderRef) {
      const { data: failedOrder } = await admin
        .from("subscription_orders")
        .update({ status: "failed", updated_at: new Date().toISOString() })
        .eq("order_reference", orderRef)
        .select("*")
        .single();
      updatedOrder = failedOrder || undefined;
    } else if (params.eventType === "refund.processed" && orderRef) {
      const { data: refundedOrder } = await admin
        .from("subscription_orders")
        .update({ status: "refunded", updated_at: new Date().toISOString() })
        .eq("order_reference", orderRef)
        .select("*")
        .single();
      updatedOrder = refundedOrder || undefined;
    }

    await admin
      .from("payment_webhook_events")
      .update({ status: "processed", processed_at: new Date().toISOString() })
      .eq("id", eventRecord.id);

    return {
      success: true,
      duplicate: false,
      event: { ...eventRecord, status: "processed" },
      order: updatedOrder,
      organization: updatedOrg,
    };
  } catch (err: any) {
    await admin
      .from("payment_webhook_events")
      .update({ status: "failed", error_message: String(err.message || err), processed_at: new Date().toISOString() })
      .eq("id", eventRecord.id);
    return { success: false, duplicate: false, error: String(err.message || err) };
  }
}

/**
 * Records a worker association event in the tamper-evident audit log.
 */
export async function recordWorkerAssociationEvent(params: {
  workerId: string;
  organizationId: string;
  action: "joined" | "hidden" | "made_public" | "withdrawn" | "revoked";
  actorUserId: string;
  reason?: string;
}): Promise<WorkerAssociationEvent> {
  const saveLocal = () =>
    localDemoStore.saveWorkerAssociationEvent({
      id: `assoc-evt-${crypto.randomUUID().slice(0, 12)}`,
      worker_id: params.workerId,
      organization_id: params.organizationId,
      action: params.action,
      actor_user_id: params.actorUserId,
      reason: params.reason || null,
      created_at: new Date().toISOString(),
    });

  if (!isConfigured.supabase) {
    return saveLocal();
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("worker_association_events")
      .insert({
        worker_id: params.workerId,
        organization_id: params.organizationId,
        action: params.action,
        actor_user_id: params.actorUserId,
        reason: params.reason || null,
      })
      .select("*")
      .single();
    if (error || !data) throw error;
    return data;
  } catch (err) {
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return saveLocal();
    }
    throw err;
  }
}

/**
 * Cancels active contractor subscription cleanly.
 * PRESERVATION INVARIANT: Workers' digital skill cards remain permanently free and active.
 */
export async function cancelContractorSubscription(
  organizationId: string
): Promise<ContractorOrganization> {
  const cancelLocal = (): ContractorOrganization => {
    const org = localDemoStore.findContractorOrgById(organizationId);
    if (!org) throw new AppError("Contractor organization not found.", 404, "NOT_FOUND");
    return localDemoStore.saveContractorOrg({
      ...org,
      subscription_tier: "starter",
      max_roster_workers: 5,
      subscription_status: "cancelled",
      subscription_expires_at: null,
      updated_at: new Date().toISOString(),
    });
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findContractorOrgById(organizationId)) {
    return cancelLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Subscription cancellation database unavailable in production.", 503, "DATABASE_UNAVAILABLE");
    }
    return cancelLocal();
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("contractor_organizations")
      .update({
        subscription_tier: "starter",
        max_roster_workers: 5,
        subscription_status: "cancelled",
        subscription_expires_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", organizationId)
      .select("*")
      .single();
    if (error || !data) throw error;
    return data;
  } catch (err: unknown) {
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return cancelLocal();
    }
    throw new AppError("Could not cancel subscription right now.", 503, "DATABASE_UNAVAILABLE");
  }
}

/**
 * Retrieves real organization billing orders (zero hardcoded fake invoices).
 */
export async function getOrganizationBillingHistory(
  organizationId: string
): Promise<SubscriptionOrder[]> {
  if (isDemoPersistenceAllowed() && localDemoStore.findContractorOrgById(organizationId)) {
    return localDemoStore.listOrganizationSubscriptionOrders(organizationId);
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError("Billing history requires persistent database in production.", 503, "DATABASE_UNAVAILABLE");
    }
    return localDemoStore.listOrganizationSubscriptionOrders(organizationId);
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("subscription_orders")
      .select("*")
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: false });
    if (error) throw error;
    return data || [];
  } catch (err: unknown) {
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return localDemoStore.listOrganizationSubscriptionOrders(organizationId);
    }
    throw new AppError("Could not load billing history.", 503, "DATABASE_UNAVAILABLE");
  }
}
