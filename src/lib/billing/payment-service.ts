/**
 * KAAMSETU Commercial Billing & Payment Service (Phase 17 Hardened)
 *
 * Implements:
 * 1. Exact integer minor-unit (paise) order & GST calculation (SAC 998313, Assam 18 intra/inter-state).
 * 2. Fail-closed live gateway guard (NEVER activates live payments without ENABLE_LIVE_PAYMENTS=true + live creds).
 * 3. Order idempotency keys & single-use gateway_payment_id duplicate-charge defense.
 * 4. Server-side amount, currency ("INR"), ownership, state-machine & HMAC-SHA256 verification.
 * 5. Webhook signature validation (RAZORPAY_WEBHOOK_SECRET priority + key rotation), replay window & event-ID idempotency.
 * 6. Full lifecycle support: created, pending, authorized, captured, failed, partially_refunded, refunded (with entitlement revocation).
 * 7. Consistent GST invoice & credit-note generation + printable HTML renderer.
 * 8. Segregated live vs test/sandbox financial reconciliation & immutable append-only financial audit logging.
 *
 * PERMANENT CONSTITUTIONAL INVARIANT:
 * platform_commission_amount = 0.00 (worker_commission_paise = 0) on artisan wages forever.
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
  assertExactPaymentAmountAndCurrency,
  CANONICAL_CURRENCY,
  computeRenewalExpiryIso,
  DEFAULT_PLATFORM_STATE_CODE,
  DEFAULT_PLATFORM_STATE_NAME,
  DEFAULT_SAC_CODE,
  formatInrFromPaise,
  isValidOrderTransition,
  MinorUnitReconciliationSummary,
  paiseToRupees,
  PaymentGatewayKind,
  reconcileOrdersWithGstLedger,
  resolveGatewayTransactionMode,
  resolveIndianGstStateCode,
  rupeesToPaise,
  SubscriptionOrderStatus,
  TransactionMode,
  validateRefundAmountPaise,
  ZERO_WORKER_COMMISSION_PAISE,
} from "@/server/domain/financial-rules";
import {
  SubscriptionOrder,
  ContractorOrganization,
  PaymentWebhookEvent,
  WorkerAssociationEvent,
  FinancialAuditEvent,
  FinancialGstLedger,
  FinancialReconciliationException,
  Json,
} from "@/types/database.types";
import { logger } from "@/lib/security/privacy-logger";
import { assertCryptographicKeyQuality } from "@/lib/crypto/key-validator";
import { AppError } from "@/lib/errors/app-error";

export interface CreateOrderParams {
  organizationId: string;
  tier: SubscriptionTier;
  cycle: BillingCycle;
  gateway?: PaymentGatewayKind;
  customerConsentAgreed: boolean;
  idempotencyKey?: string | null;
  contractorStateCode?: string | null;
  actorUserId?: string | null;
}

export interface VerifyPaymentParams {
  organizationId?: string;
  orderReference: string;
  gatewayOrderId: string;
  gatewayPaymentId: string;
  gatewaySignature?: string;
  amountPaise?: number | null;
  currency?: string | null;
  sandboxSimulateCapture?: boolean;
  sandboxSimulateFailure?: boolean;
  actorUserId?: string | null;
}

export interface PaymentVerificationResult {
  isVerified: boolean;
  alreadyCaptured?: boolean;
  order: SubscriptionOrder | null;
  organization?: ContractorOrganization;
  invoiceNumber?: string | null;
  errorMessage?: string;
  statusCode?: number;
}

export interface RefundPaymentParams {
  orderReference: string;
  organizationId?: string;
  refundAmountPaise?: number;
  reason: string;
  actorUserId?: string | null;
  actorRole?: string;
  allowSandboxOwnerRefund?: boolean;
}

export interface RefundResult {
  order: SubscriptionOrder;
  organization?: ContractorOrganization;
  creditNoteNumber: string;
  refundedDeltaPaise: number;
  totalRefundedPaise: number;
  entitlementsRevoked: boolean;
}

export interface WebhookProcessingResult {
  success: boolean;
  duplicate: boolean;
  event?: PaymentWebhookEvent;
  order?: SubscriptionOrder;
  organization?: ContractorOrganization;
  error?: string;
  statusCode?: number;
}

export interface BillingInvoiceDocument {
  documentType: "TAX_INVOICE" | "CREDIT_NOTE_ADJUSTED_INVOICE";
  documentLabel: string;
  isTestMode: boolean;
  transactionMode: TransactionMode;
  invoiceNumber: string;
  creditNoteNumber: string | null;
  orderReference: string;
  issuedAt: string;
  paymentStatus: SubscriptionOrderStatus;
  gateway: string;
  gatewayOrderId: string | null;
  gatewayPaymentId: string | null;
  supplier: {
    legalName: string;
    platformName: string;
    stateName: string;
    stateCode: string;
    gstin: string | null;
    gstinStatus: "REGISTERED" | "PENDING_OWNER_GSTIN_CONFIGURATION";
    sacCode: string;
    sacDescription: string;
  };
  buyer: {
    organizationId: string;
    companyName: string;
    operatingCity: string;
    operatingState: string;
    gstin: string | null;
    stateCode: string;
  };
  lineItem: {
    description: string;
    planTier: string;
    billingCycle: "monthly" | "annual";
    sacCode: string;
    taxableAmountPaise: number;
    taxableAmountInr: number;
  };
  taxSummary: {
    gstRatePercent: number;
    isInterstate: boolean;
    cgstPaise: number;
    sgstPaise: number;
    igstPaise: number;
    totalTaxPaise: number;
    grandTotalPaise: number;
    refundedAmountPaise: number;
    netPayableAfterRefundPaise: number;
    cgstInr: number;
    sgstInr: number;
    igstInr: number;
    totalTaxInr: number;
    grandTotalInr: number;
    refundedAmountInr: number;
    netPayableAfterRefundInr: number;
    currency: "INR";
  };
  constitutionalNotice: string;
}

export interface PaymentGatewayStatus {
  deploymentMode: "live_production" | "isolated_demo" | "local_development";
  livePaymentsAuthorized: boolean;
  liveGatewayConfigured: boolean;
  sandboxAvailable: boolean;
  activeDefaultGateway: PaymentGatewayKind;
  activeTransactionMode: TransactionMode;
  companyGstinConfigured: boolean;
  platformStateCode: string;
  platformStateName: string;
  sacCode: string;
  gstRatePercent: number;
  workerCommissionRatePercent: 0;
}

function isStrictLiveProduction(): boolean {
  return process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();
}

export function getPaymentGatewayStatus(): PaymentGatewayStatus {
  const strictLive = isStrictLiveProduction();
  const enableLivePayments = process.env.ENABLE_LIVE_PAYMENTS === "true";
  const razorpayKeyId = (process.env.RAZORPAY_KEY_ID || "").trim();
  const razorpayKeySecret = (process.env.RAZORPAY_KEY_SECRET || "").trim();
  const hasLiveRazorpay =
    enableLivePayments &&
    razorpayKeyId.startsWith("rzp_live_") &&
    razorpayKeySecret.length > 0;

  const resolved = resolveGatewayTransactionMode({
    enableLivePayments,
    razorpayKeyId,
    razorpayKeySecret,
    stripeSecretKey: process.env.STRIPE_SECRET_KEY,
    isStrictLiveProduction: strictLive,
  });

  const companyGstin = (process.env.COMPANY_GSTIN || process.env.GSTIN_NUMBER || "").trim();

  return {
    deploymentMode: strictLive
      ? "live_production"
      : isIsolatedDemoEnvironment()
      ? "isolated_demo"
      : "local_development",
    livePaymentsAuthorized: enableLivePayments,
    liveGatewayConfigured: hasLiveRazorpay,
    sandboxAvailable: !strictLive,
    activeDefaultGateway: resolved.allowed ? resolved.gateway : "razorpay",
    activeTransactionMode: resolved.allowed ? resolved.transactionMode : "live",
    companyGstinConfigured: companyGstin.length > 0,
    platformStateCode: DEFAULT_PLATFORM_STATE_CODE,
    platformStateName: DEFAULT_PLATFORM_STATE_NAME,
    sacCode: DEFAULT_SAC_CODE,
    gstRatePercent: 18,
    workerCommissionRatePercent: 0,
  };
}

/**
 * Timing-safe string comparison that guarantees equal length and never throws RangeError.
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
 * Secret key for order/payment HMAC signature verification.
 * In strict live production, requires RAZORPAY_KEY_SECRET or PAYMENT_GATEWAY_SECRET with >=32 bytes of entropy.
 */
export function getPaymentSecret(): string {
  const secret = process.env.RAZORPAY_KEY_SECRET || process.env.PAYMENT_GATEWAY_SECRET;
  if (isStrictLiveProduction()) {
    if (!secret) {
      throw new Error(
        "FATAL CONFIGURATION ERROR: RAZORPAY_KEY_SECRET or PAYMENT_GATEWAY_SECRET is required in production."
      );
    }
    assertCryptographicKeyQuality(secret, "PAYMENT_GATEWAY_SECRET");
    return secret;
  }
  return secret || process.env.AUTH_SECRET || "kaamsetu-sandbox-secret-key-32bytes-min";
}

/**
 * Secret key specifically for incoming gateway webhook signature validation.
 * Follows Razorpay's requirement of using RAZORPAY_WEBHOOK_SECRET separately from API keys.
 */
export function getWebhookSecret(): string {
  const secret =
    process.env.RAZORPAY_WEBHOOK_SECRET ||
    process.env.PAYMENT_GATEWAY_SECRET ||
    process.env.RAZORPAY_KEY_SECRET;
  if (isStrictLiveProduction()) {
    if (!secret) {
      throw new Error(
        "FATAL CONFIGURATION ERROR: RAZORPAY_WEBHOOK_SECRET is required in production."
      );
    }
    assertCryptographicKeyQuality(secret, "RAZORPAY_WEBHOOK_SECRET");
    return secret;
  }
  return secret || process.env.AUTH_SECRET || "kaamsetu-sandbox-secret-key-32bytes-min";
}

/**
 * Appends an immutable record to `public.financial_audit_events` (or isolated demo store).
 */
export async function recordFinancialAuditEvent(input: {
  organizationId?: string | null;
  actorUserId?: string | null;
  actorRole?: string;
  eventType: FinancialAuditEvent["event_type"];
  orderReference?: string | null;
  invoiceNumber?: string | null;
  gateway?: string | null;
  gatewayReference?: string | null;
  amountPaise?: number;
  isTestMode?: boolean;
  summary: string;
  details?: Record<string, unknown>;
}): Promise<FinancialAuditEvent> {
  const nowIso = new Date().toISOString();
  const safeAmountPaise = Math.max(0, Math.round(input.amountPaise ?? 0));
  const isTest = input.isTestMode ?? !isStrictLiveProduction();

  const localEvt: FinancialAuditEvent = {
    id: crypto.randomUUID(),
    organization_id: input.organizationId || null,
    actor_user_id: input.actorUserId || null,
    actor_role: input.actorRole || "system",
    event_type: input.eventType,
    order_reference: input.orderReference || null,
    invoice_number: input.invoiceNumber || null,
    gateway: input.gateway || null,
    gateway_reference: input.gatewayReference || null,
    amount_paise: safeAmountPaise,
    worker_commission_paise: ZERO_WORKER_COMMISSION_PAISE,
    currency: CANONICAL_CURRENCY,
    is_test_mode: isTest,
    summary: input.summary,
    details: (input.details || {}) as Json,
    created_at: nowIso,
  };

  if (
    isDemoPersistenceAllowed() &&
    (!isConfigured.supabase ||
      (input.organizationId && localDemoStore.findContractorOrgById(input.organizationId)))
  ) {
    return localDemoStore.appendFinancialAuditEvent(localEvt);
  }

  if (!isConfigured.supabase) {
    return localEvt;
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("financial_audit_events")
      .insert({
        organization_id: localEvt.organization_id,
        actor_user_id: localEvt.actor_user_id,
        actor_role: localEvt.actor_role,
        event_type: localEvt.event_type,
        order_reference: localEvt.order_reference,
        invoice_number: localEvt.invoice_number,
        gateway: localEvt.gateway,
        gateway_reference: localEvt.gateway_reference,
        amount_paise: localEvt.amount_paise,
        worker_commission_paise: ZERO_WORKER_COMMISSION_PAISE,
        currency: CANONICAL_CURRENCY,
        is_test_mode: localEvt.is_test_mode,
        summary: localEvt.summary,
        details: localEvt.details,
      })
      .select("*")
      .single();

    if (error || !data) throw error;
    return data;
  } catch (err) {
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return localDemoStore.appendFinancialAuditEvent(localEvt);
    }
    logger.warn("Failed writing financial_audit_events row", {
      eventType: input.eventType,
      orderReference: input.orderReference,
    });
    return localEvt;
  }
}

/**
 * Records a reconciliation exception in DB or isolated demo store.
 */
async function logReconciliationException(input: {
  orderReference?: string | null;
  invoiceNumber?: string | null;
  exceptionType: FinancialReconciliationException["exception_type"];
  amountPaise: number;
  isTestMode: boolean;
  resolutionNotes: string;
  metadata?: Record<string, unknown>;
}): Promise<FinancialReconciliationException | null> {
  const nowIso = new Date().toISOString();
  const safePaise = Math.max(0, Math.round(input.amountPaise));
  const localExc: FinancialReconciliationException = {
    id: crypto.randomUUID(),
    ledger_entry_id: null,
    invoice_number: input.invoiceNumber || null,
    order_reference: input.orderReference || null,
    exception_type: input.exceptionType,
    amount: paiseToRupees(safePaise),
    amount_paise: safePaise,
    currency: CANONICAL_CURRENCY,
    status: "open",
    is_test_mode: input.isTestMode,
    resolution_notes: input.resolutionNotes,
    resolved_by: null,
    resolved_at: null,
    metadata: (input.metadata || {}) as Json,
    created_at: nowIso,
  };

  if (isDemoPersistenceAllowed() && !isConfigured.supabase) {
    return localDemoStore.saveReconciliationException(localExc);
  }

  if (isDemoPersistenceAllowed() && input.orderReference && localDemoStore.findSubscriptionOrderByReference(input.orderReference)) {
    return localDemoStore.saveReconciliationException(localExc);
  }

  if (!isConfigured.supabase) return null;

  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("financial_reconciliation_exceptions")
      .insert({
        invoice_number: localExc.invoice_number,
        order_reference: localExc.order_reference,
        exception_type: localExc.exception_type,
        amount: localExc.amount,
        amount_paise: localExc.amount_paise,
        currency: CANONICAL_CURRENCY,
        status: "open",
        is_test_mode: localExc.is_test_mode,
        resolution_notes: localExc.resolution_notes,
        metadata: localExc.metadata,
      })
      .select("*")
      .single();
    if (error || !data) throw error;
    return data;
  } catch (err) {
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return localDemoStore.saveReconciliationException(localExc);
    }
    logger.warn("Failed recording financial reconciliation exception", {
      exceptionType: input.exceptionType,
      orderReference: input.orderReference,
    });
    return null;
  }
}

function getOrderTotalPaise(order: SubscriptionOrder): number {
  if (typeof order.total_amount_paise === "number" && order.total_amount_paise > 0) {
    return order.total_amount_paise;
  }
  return rupeesToPaise(Number(order.total_amount || 0));
}

function getOrderBasePaise(order: SubscriptionOrder): number {
  if (typeof order.base_amount_paise === "number" && order.base_amount_paise > 0) {
    return order.base_amount_paise;
  }
  return rupeesToPaise(Number(order.base_amount || 0));
}

function getOrderGstPaise(order: SubscriptionOrder): number {
  if (typeof order.gst_amount_paise === "number" && order.total_amount_paise && order.total_amount_paise > 0) {
    return order.gst_amount_paise;
  }
  return rupeesToPaise(Number(order.gst_amount || 0));
}

function isOrderTestMode(order: SubscriptionOrder): boolean {
  if (typeof order.is_test_mode === "boolean") return order.is_test_mode;
  return order.payment_gateway === "sandbox" || order.transaction_mode !== "live";
}

function generateInvoiceNumber(isTestMode: boolean): string {
  const prefix = isTestMode ? "KST-TEST-INV" : "KST-INV";
  return `${prefix}-${new Date().getFullYear()}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
}

function generateCreditNoteNumber(isTestMode: boolean): string {
  const prefix = isTestMode ? "KST-TEST-CN" : "KST-CN";
  return `${prefix}-${new Date().getFullYear()}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
}

/**
 * Persists a reconciled GST invoice linked to a captured subscription order.
 */
async function persistOrderGstInvoice(
  order: SubscriptionOrder,
  invoiceNumber: string,
  useLocal: boolean
): Promise<FinancialGstLedger | null> {
  const basePaise = getOrderBasePaise(order);
  const gstPaise = getOrderGstPaise(order);
  const totalPaise = getOrderTotalPaise(order);
  const stateCode = order.contractor_state_code || DEFAULT_PLATFORM_STATE_CODE;
  const isInterstate = stateCode !== DEFAULT_PLATFORM_STATE_CODE;
  const cgstPaise =
    typeof order.cgst_paise === "number" && order.cgst_paise + (order.sgst_paise || 0) + (order.igst_paise || 0) === gstPaise
      ? order.cgst_paise
      : isInterstate
      ? 0
      : Math.floor(gstPaise / 2);
  const sgstPaise =
    typeof order.sgst_paise === "number" && cgstPaise + order.sgst_paise + (order.igst_paise || 0) === gstPaise
      ? order.sgst_paise
      : isInterstate
      ? 0
      : gstPaise - cgstPaise;
  const igstPaise = isInterstate ? gstPaise : 0;
  const isTest = isOrderTestMode(order);
  const nowIso = new Date().toISOString();

  const localRecord: FinancialGstLedger = {
    id: crypto.randomUUID(),
    invoice_number: invoiceNumber,
    order_reference: order.order_reference,
    organization_id: order.organization_id,
    region_id: null,
    taxable_amount: paiseToRupees(basePaise),
    taxable_amount_paise: basePaise,
    gst_rate: 18,
    cgst_amount: paiseToRupees(cgstPaise),
    cgst_paise: cgstPaise,
    sgst_amount: paiseToRupees(sgstPaise),
    sgst_paise: sgstPaise,
    igst_amount: paiseToRupees(igstPaise),
    igst_paise: igstPaise,
    total_tax_amount: paiseToRupees(gstPaise),
    total_tax_paise: gstPaise,
    grand_total: paiseToRupees(totalPaise),
    grand_total_paise: totalPaise,
    state_code: stateCode,
    is_interstate: isInterstate,
    is_test_mode: isTest,
    credit_note_number: null,
    sac_code: DEFAULT_SAC_CODE,
    payment_date: nowIso,
    reconciliation_status: "reconciled",
    created_at: nowIso,
  };

  if (useLocal || !isConfigured.supabase) {
    return localDemoStore.saveGstInvoice(localRecord);
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("financial_gst_ledger")
      .upsert(
        {
          invoice_number: localRecord.invoice_number,
          order_reference: localRecord.order_reference,
          organization_id: localRecord.organization_id,
          taxable_amount: localRecord.taxable_amount,
          taxable_amount_paise: localRecord.taxable_amount_paise,
          gst_rate: 18,
          cgst_amount: localRecord.cgst_amount,
          cgst_paise: localRecord.cgst_paise,
          sgst_amount: localRecord.sgst_amount,
          sgst_paise: localRecord.sgst_paise,
          igst_amount: localRecord.igst_amount,
          igst_paise: localRecord.igst_paise,
          total_tax_amount: localRecord.total_tax_amount,
          total_tax_paise: localRecord.total_tax_paise,
          grand_total: localRecord.grand_total,
          grand_total_paise: localRecord.grand_total_paise,
          state_code: localRecord.state_code,
          is_interstate: localRecord.is_interstate,
          is_test_mode: localRecord.is_test_mode,
          sac_code: DEFAULT_SAC_CODE,
          payment_date: nowIso,
          reconciliation_status: "reconciled",
        },
        { onConflict: "invoice_number" }
      )
      .select("*")
      .single();
    if (error) throw error;
    return data;
  } catch (err) {
    if (!isStrictLiveProduction() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return localDemoStore.saveGstInvoice(localRecord);
    }
    logger.warn("Failed syncing financial_gst_ledger for captured order", {
      orderReference: order.order_reference,
      error: String(err),
    });
    return null;
  }
}

/**
 * Creates a new subscription order in `subscription_orders` (or isolated demo store).
 * Enforces:
 * - Explicit customer consent
 * - Fail-closed live gateway authorization guard
 * - Idempotency key deduplication
 * - Exact integer paise & state-aware GST computation
 */
export async function createSubscriptionOrder(params: CreateOrderParams): Promise<{
  order: SubscriptionOrder;
  breakdown: OrderBillingBreakdown;
  idempotentReplay?: boolean;
}> {
  if (!params.customerConsentAgreed) {
    throw new AppError(
      "Explicit customer consent to subscription terms is mandatory before payment creation.",
      400,
      "CONSENT_REQUIRED"
    );
  }

  if (params.tier === "starter") {
    throw new AppError(
      "Starter tier is free and does not require a paid billing order.",
      400,
      "FREE_TIER"
    );
  }

  const strictLive = isStrictLiveProduction();
  const gatewayResolution = resolveGatewayTransactionMode({
    requestedGateway: params.gateway,
    enableLivePayments: process.env.ENABLE_LIVE_PAYMENTS === "true",
    razorpayKeyId: process.env.RAZORPAY_KEY_ID,
    razorpayKeySecret: process.env.RAZORPAY_KEY_SECRET,
    stripeSecretKey: process.env.STRIPE_SECRET_KEY,
    isStrictLiveProduction: strictLive,
  });

  if (!gatewayResolution.allowed) {
    throw new AppError(
      gatewayResolution.errorMessage || "Payment gateway is not configured for live transactions.",
      gatewayResolution.statusCode || 503,
      gatewayResolution.errorCode || "LIVE_PAYMENT_GATEWAY_NOT_CONFIGURED"
    );
  }

  const idempotencyKey = params.idempotencyKey?.trim() || null;

  // Determine contractor GST state code from explicit param or organization metadata
  const localOrg = isDemoPersistenceAllowed()
    ? localDemoStore.findContractorOrgById(params.organizationId)
    : null;

  let resolvedStateCode = resolveIndianGstStateCode({
    stateCode: params.contractorStateCode,
    gstin: localOrg?.gstin,
    stateName: localOrg?.operating_state,
  });

  if (!localOrg && !params.contractorStateCode && isConfigured.supabase) {
    try {
      const admin = createAdminClient();
      const { data: orgMeta } = await admin
        .from("contractor_organizations")
        .select("gstin, operating_state")
        .eq("id", params.organizationId)
        .maybeSingle();
      if (orgMeta) {
        resolvedStateCode = resolveIndianGstStateCode({
          gstin: orgMeta.gstin,
          stateName: orgMeta.operating_state,
        });
      }
    } catch {
      // Fallback safely to Assam (18)
    }
  }

  const breakdown = calculateBillingBreakdown(params.tier, params.cycle, resolvedStateCode);
  const orderRef = `ORD-${new Date().getFullYear()}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
  const gatewayOrderId = `${gatewayResolution.transactionMode}_ord_${crypto.randomBytes(8).toString("hex")}`;

  const persistLocal = async (): Promise<{
    order: SubscriptionOrder;
    breakdown: OrderBillingBreakdown;
    idempotentReplay?: boolean;
  }> => {
    if (idempotencyKey) {
      const existing = localDemoStore.findSubscriptionOrderByIdempotencyKey(
        params.organizationId,
        idempotencyKey
      );
      if (existing) {
        return { order: existing, breakdown, idempotentReplay: true };
      }
    }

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
      base_amount_paise: breakdown.baseAmountPaise,
      gst_amount_paise: breakdown.gstAmountPaise,
      cgst_paise: breakdown.cgstPaise,
      sgst_paise: breakdown.sgstPaise,
      igst_paise: breakdown.igstPaise,
      total_amount_paise: breakdown.totalAmountPaise,
      refunded_amount_paise: 0,
      currency: CANONICAL_CURRENCY,
      payment_gateway: gatewayResolution.gateway,
      gateway_order_id: gatewayOrderId,
      gateway_payment_id: null,
      gateway_signature: null,
      status: "created",
      is_test_mode: gatewayResolution.isTestMode,
      transaction_mode: gatewayResolution.transactionMode,
      idempotency_key: idempotencyKey,
      invoice_number: null,
      credit_note_number: null,
      contractor_state_code: resolvedStateCode,
      verified_at: null,
      refunded_at: null,
      invoice_url: `/api/contractor/billing/invoice/${orderRef}`,
      metadata: {
        consentTimestamp: nowIso,
        sacCode: breakdown.sacCode,
        isInterstate: breakdown.isInterstate,
      },
      created_at: nowIso,
      updated_at: nowIso,
    };

    const saved = localDemoStore.saveSubscriptionOrder(order);
    await recordFinancialAuditEvent({
      organizationId: params.organizationId,
      actorUserId: params.actorUserId,
      actorRole: "contractor",
      eventType: "order_created",
      orderReference: saved.order_reference,
      gateway: saved.payment_gateway,
      gatewayReference: saved.gateway_order_id,
      amountPaise: breakdown.totalAmountPaise,
      isTestMode: gatewayResolution.isTestMode,
      summary: `Created ${params.tier} (${params.cycle}) order ${saved.order_reference} for ${formatInrFromPaise(breakdown.totalAmountPaise)} (${gatewayResolution.transactionMode}).`,
      details: {
        tier: params.tier,
        cycle: params.cycle,
        contractorStateCode: resolvedStateCode,
        idempotencyKey,
      },
    });
    return { order: saved, breakdown, idempotentReplay: false };
  };

  if (isDemoPersistenceAllowed() && localOrg) {
    return persistLocal();
  }

  if (!isConfigured.supabase) {
    if (strictLive || !isDemoPersistenceAllowed()) {
      throw new AppError(
        "Billing persistence database is unavailable in production.",
        503,
        "DATABASE_UNAVAILABLE"
      );
    }
    return persistLocal();
  }

  try {
    const supabase = await createServerSupabaseClient();
    if (idempotencyKey) {
      const { data: existingOrder } = await supabase
        .from("subscription_orders")
        .select("*")
        .eq("organization_id", params.organizationId)
        .eq("idempotency_key", idempotencyKey)
        .maybeSingle();
      if (existingOrder) {
        return { order: existingOrder, breakdown, idempotentReplay: true };
      }
    }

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
        base_amount_paise: breakdown.baseAmountPaise,
        gst_amount_paise: breakdown.gstAmountPaise,
        cgst_paise: breakdown.cgstPaise,
        sgst_paise: breakdown.sgstPaise,
        igst_paise: breakdown.igstPaise,
        total_amount_paise: breakdown.totalAmountPaise,
        refunded_amount_paise: 0,
        currency: CANONICAL_CURRENCY,
        payment_gateway: gatewayResolution.gateway,
        gateway_order_id: gatewayOrderId,
        status: "created",
        is_test_mode: gatewayResolution.isTestMode,
        transaction_mode: gatewayResolution.transactionMode,
        idempotency_key: idempotencyKey,
        contractor_state_code: resolvedStateCode,
        invoice_url: `/api/contractor/billing/invoice/${orderRef}`,
        metadata: {
          consentTimestamp: new Date().toISOString(),
          sacCode: breakdown.sacCode,
          isInterstate: breakdown.isInterstate,
        },
      })
      .select("*")
      .single();

    if (error || !order) throw error;

    await recordFinancialAuditEvent({
      organizationId: params.organizationId,
      actorUserId: params.actorUserId,
      actorRole: "contractor",
      eventType: "order_created",
      orderReference: order.order_reference,
      gateway: order.payment_gateway,
      gatewayReference: order.gateway_order_id,
      amountPaise: breakdown.totalAmountPaise,
      isTestMode: gatewayResolution.isTestMode,
      summary: `Created ${params.tier} (${params.cycle}) order ${order.order_reference} for ${formatInrFromPaise(breakdown.totalAmountPaise)}.`,
    });

    return { order, breakdown, idempotentReplay: false };
  } catch (err: unknown) {
    if (!strictLive && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return persistLocal();
    }
    logger.error("Failed to create subscription order in database", { error: String(err) });
    throw new AppError(
      "Could not generate subscription billing order.",
      503,
      "DATABASE_UNAVAILABLE"
    );
  }
}

/**
 * Validates cryptographic payment signature, ownership, exact amount/currency,
 * single-use gateway_payment_id, and order state machine on the server before
 * elevating organization entitlements.
 */
export async function verifyAndCapturePayment(
  params: VerifyPaymentParams
): Promise<PaymentVerificationResult> {
  const secret = getPaymentSecret();
  const strictLive = isStrictLiveProduction();

  if ((params.sandboxSimulateCapture || params.sandboxSimulateFailure) && strictLive) {
    return {
      isVerified: false,
      order: null,
      statusCode: 403,
      errorMessage: "Sandbox billing simulation is prohibited in live production.",
    };
  }

  const runLocalVerify = async (): Promise<PaymentVerificationResult> => {
    const order = localDemoStore.findSubscriptionOrderByReference(params.orderReference);
    if (!order) {
      return {
        isVerified: false,
        order: null,
        statusCode: 404,
        errorMessage: "Order reference not found in billing ledger.",
      };
    }

    const totalPaise = getOrderTotalPaise(order);
    const isTest = isOrderTestMode(order);

    if (params.organizationId && order.organization_id !== params.organizationId) {
      await recordFinancialAuditEvent({
        organizationId: order.organization_id,
        actorUserId: params.actorUserId,
        actorRole: "contractor",
        eventType: "payment_verification_rejected",
        orderReference: order.order_reference,
        amountPaise: totalPaise,
        isTestMode: isTest,
        summary: "Cross-organization payment verification attempt rejected.",
      });
      return {
        isVerified: false,
        order: null,
        statusCode: 403,
        errorMessage: "Forbidden: This billing order does not belong to your organization.",
      };
    }

    // Idempotent handling of already-captured order
    if (order.status === "captured") {
      if (
        order.gateway_payment_id === params.gatewayPaymentId &&
        order.gateway_order_id === params.gatewayOrderId
      ) {
        return {
          isVerified: true,
          alreadyCaptured: true,
          order,
          organization: localDemoStore.findContractorOrgById(order.organization_id) || undefined,
          invoiceNumber: order.invoice_number || null,
        };
      }
      return {
        isVerified: false,
        order,
        statusCode: 409,
        errorMessage: "Order has already been captured with a different gateway payment reference.",
      };
    }

    if (!isValidOrderTransition(order.status as SubscriptionOrderStatus, "captured")) {
      return {
        isVerified: false,
        order,
        statusCode: 409,
        errorMessage: `Order in '${order.status}' state cannot be captured.`,
      };
    }

    // Prevent single gateway_payment_id from being replayed across multiple orders
    const duplicatePaymentOrder = localDemoStore.findSubscriptionOrderByGatewayPaymentId(
      params.gatewayPaymentId
    );
    if (duplicatePaymentOrder && duplicatePaymentOrder.order_reference !== order.order_reference) {
      await logReconciliationException({
        orderReference: order.order_reference,
        exceptionType: "duplicate_webhook_attempt",
        amountPaise: totalPaise,
        isTestMode: isTest,
        resolutionNotes: `Gateway payment ID ${params.gatewayPaymentId} already bound to ${duplicatePaymentOrder.order_reference}.`,
      });
      return {
        isVerified: false,
        order,
        statusCode: 409,
        errorMessage: "Duplicate gateway payment reference: already bound to another billing order.",
      };
    }

    // Validate exact amount (paise) and currency ("INR")
    const amountCurrencyCheck = assertExactPaymentAmountAndCurrency({
      expectedTotalPaise: totalPaise,
      receivedTotalPaise: params.amountPaise,
      expectedCurrency: order.currency || CANONICAL_CURRENCY,
      receivedCurrency: params.currency,
    });
    if (!amountCurrencyCheck.valid) {
      await logReconciliationException({
        orderReference: order.order_reference,
        exceptionType: amountCurrencyCheck.mismatchType || "amount_mismatch",
        amountPaise: totalPaise,
        isTestMode: isTest,
        resolutionNotes: amountCurrencyCheck.reason || "Payment amount/currency verification failed.",
      });
      await recordFinancialAuditEvent({
        organizationId: order.organization_id,
        actorUserId: params.actorUserId,
        actorRole: "contractor",
        eventType: "payment_verification_rejected",
        orderReference: order.order_reference,
        gateway: order.payment_gateway,
        gatewayReference: params.gatewayPaymentId,
        amountPaise: totalPaise,
        isTestMode: isTest,
        summary: amountCurrencyCheck.reason || "Payment amount/currency mismatch rejected.",
      });
      return {
        isVerified: false,
        order,
        statusCode: 400,
        errorMessage: amountCurrencyCheck.reason || "Payment amount or currency mismatch.",
      };
    }

    if (order.gateway_order_id && order.gateway_order_id !== params.gatewayOrderId) {
      const failedOrder = localDemoStore.saveSubscriptionOrder({
        ...order,
        status: "failed",
        updated_at: new Date().toISOString(),
      });
      await recordFinancialAuditEvent({
        organizationId: order.organization_id,
        actorUserId: params.actorUserId,
        actorRole: "contractor",
        eventType: "payment_failed",
        orderReference: order.order_reference,
        gateway: order.payment_gateway,
        gatewayReference: params.gatewayOrderId,
        amountPaise: totalPaise,
        isTestMode: isTest,
        summary: "Gateway order ID mismatch; order marked failed.",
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
        metadata: {
          ...(order.metadata as Record<string, unknown>),
          failureReason: "Simulated gateway decline",
        },
        updated_at: new Date().toISOString(),
      });
      await recordFinancialAuditEvent({
        organizationId: order.organization_id,
        actorUserId: params.actorUserId,
        actorRole: "contractor",
        eventType: "payment_failed",
        orderReference: order.order_reference,
        gateway: order.payment_gateway,
        gatewayReference: params.gatewayPaymentId,
        amountPaise: totalPaise,
        isTestMode: isTest,
        summary: "Sandbox payment decline simulated; entitlements remain unchanged.",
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

    const effectiveSignature =
      params.sandboxSimulateCapture && !strictLive && order.payment_gateway === "sandbox"
        ? expectedSignature
        : (params.gatewaySignature || "").trim();

    if (!safeTimingEqual(effectiveSignature, expectedSignature)) {
      const failedOrder = localDemoStore.saveSubscriptionOrder({
        ...order,
        gateway_payment_id: params.gatewayPaymentId,
        status: "failed",
        metadata: {
          ...(order.metadata as Record<string, unknown>),
          failureReason: "Signature mismatch",
        },
        updated_at: new Date().toISOString(),
      });
      await recordFinancialAuditEvent({
        organizationId: order.organization_id,
        actorUserId: params.actorUserId,
        actorRole: "contractor",
        eventType: "payment_verification_rejected",
        orderReference: order.order_reference,
        gateway: order.payment_gateway,
        gatewayReference: params.gatewayPaymentId,
        amountPaise: totalPaise,
        isTestMode: isTest,
        summary: "Cryptographic payment signature mismatch; order rejected.",
      });
      return {
        isVerified: false,
        order: failedOrder,
        statusCode: 400,
        errorMessage:
          "Cryptographic payment signature mismatch. Transaction rejected and entitlements unchanged.",
      };
    }

    const nowIso = new Date().toISOString();
    const invoiceNumber = order.invoice_number || generateInvoiceNumber(isTest);
    const capturedOrder = localDemoStore.saveSubscriptionOrder({
      ...order,
      gateway_payment_id: params.gatewayPaymentId,
      gateway_signature: effectiveSignature,
      status: "captured",
      invoice_number: invoiceNumber,
      verified_at: nowIso,
      metadata: {
        ...(order.metadata as Record<string, unknown>),
        verifiedAt: nowIso,
        invoiceNumber,
      },
      updated_at: nowIso,
    });

    await persistOrderGstInvoice(capturedOrder, invoiceNumber, true);

    const org = localDemoStore.findContractorOrgById(order.organization_id);
    let updatedOrg: ContractorOrganization | undefined;
    let isRenewal = false;
    if (org) {
      const targetPlan = PRICING_PLANS[order.plan_tier as SubscriptionTier];
      const renewal = computeRenewalExpiryIso({
        billingCycle: order.billing_cycle as BillingCycle,
        existingExpiresAt: org.subscription_expires_at,
        existingStatus: org.subscription_status,
      });
      isRenewal = renewal.isRenewalExtension;
      updatedOrg = localDemoStore.saveContractorOrg({
        ...org,
        subscription_tier: order.plan_tier as SubscriptionTier,
        max_roster_workers: targetPlan.maxRosterWorkers,
        subscription_status: "active",
        subscription_expires_at: renewal.expiresAtIso,
        updated_at: nowIso,
      });
    }

    await recordFinancialAuditEvent({
      organizationId: order.organization_id,
      actorUserId: params.actorUserId,
      actorRole: "contractor",
      eventType: "payment_captured",
      orderReference: capturedOrder.order_reference,
      invoiceNumber,
      gateway: capturedOrder.payment_gateway,
      gatewayReference: params.gatewayPaymentId,
      amountPaise: totalPaise,
      isTestMode: isTest,
      summary: `Captured ${formatInrFromPaise(totalPaise)} for ${capturedOrder.order_reference} (Invoice ${invoiceNumber}).`,
    });

    await recordFinancialAuditEvent({
      organizationId: order.organization_id,
      actorUserId: params.actorUserId,
      actorRole: "system",
      eventType: isRenewal ? "subscription_renewed" : "subscription_activated",
      orderReference: capturedOrder.order_reference,
      invoiceNumber,
      amountPaise: totalPaise,
      isTestMode: isTest,
      summary: `${isRenewal ? "Renewed" : "Activated"} ${order.plan_tier} subscription (${order.billing_cycle}) for org ${order.organization_id}.`,
    });

    return {
      isVerified: true,
      alreadyCaptured: false,
      order: capturedOrder,
      organization: updatedOrg,
      invoiceNumber,
    };
  };

  if (
    isDemoPersistenceAllowed() &&
    localDemoStore.findSubscriptionOrderByReference(params.orderReference)
  ) {
    return runLocalVerify();
  }

  if (!isConfigured.supabase) {
    if (strictLive || !isDemoPersistenceAllowed()) {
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

    const totalPaise = getOrderTotalPaise(order);
    const isTest = isOrderTestMode(order);

    if (params.organizationId && order.organization_id !== params.organizationId) {
      return {
        isVerified: false,
        order: null,
        statusCode: 403,
        errorMessage: "Forbidden: This billing order does not belong to your organization.",
      };
    }

    if (order.status === "captured") {
      if (
        order.gateway_payment_id === params.gatewayPaymentId &&
        order.gateway_order_id === params.gatewayOrderId
      ) {
        const { data: currentOrg } = await admin
          .from("contractor_organizations")
          .select("*")
          .eq("id", order.organization_id)
          .maybeSingle();
        return {
          isVerified: true,
          alreadyCaptured: true,
          order,
          organization: currentOrg || undefined,
          invoiceNumber: order.invoice_number || null,
        };
      }
      return {
        isVerified: false,
        order,
        statusCode: 409,
        errorMessage: "Order has already been captured with a different gateway payment reference.",
      };
    }

    if (!isValidOrderTransition(order.status as SubscriptionOrderStatus, "captured")) {
      return {
        isVerified: false,
        order,
        statusCode: 409,
        errorMessage: `Order in '${order.status}' state cannot be captured.`,
      };
    }

    // Check duplicate gateway_payment_id across orders
    const { data: existingPayRow } = await admin
      .from("subscription_orders")
      .select("order_reference")
      .eq("gateway_payment_id", params.gatewayPaymentId)
      .maybeSingle();
    if (existingPayRow && existingPayRow.order_reference !== order.order_reference) {
      await logReconciliationException({
        orderReference: order.order_reference,
        exceptionType: "duplicate_webhook_attempt",
        amountPaise: totalPaise,
        isTestMode: isTest,
        resolutionNotes: `Gateway payment ID ${params.gatewayPaymentId} already bound to ${existingPayRow.order_reference}.`,
      });
      return {
        isVerified: false,
        order,
        statusCode: 409,
        errorMessage: "Duplicate gateway payment reference: already bound to another billing order.",
      };
    }

    const amountCurrencyCheck = assertExactPaymentAmountAndCurrency({
      expectedTotalPaise: totalPaise,
      receivedTotalPaise: params.amountPaise,
      expectedCurrency: order.currency || CANONICAL_CURRENCY,
      receivedCurrency: params.currency,
    });
    if (!amountCurrencyCheck.valid) {
      await logReconciliationException({
        orderReference: order.order_reference,
        exceptionType: amountCurrencyCheck.mismatchType || "amount_mismatch",
        amountPaise: totalPaise,
        isTestMode: isTest,
        resolutionNotes: amountCurrencyCheck.reason || "Payment amount/currency verification failed.",
      });
      return {
        isVerified: false,
        order,
        statusCode: 400,
        errorMessage: amountCurrencyCheck.reason || "Payment amount or currency mismatch.",
      };
    }

    const payload = `${params.gatewayOrderId}|${params.gatewayPaymentId}`;
    const expectedSignature = crypto.createHmac("sha256", secret).update(payload).digest("hex");

    const effectiveSignature =
      params.sandboxSimulateCapture && !strictLive && order.payment_gateway === "sandbox"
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

      await recordFinancialAuditEvent({
        organizationId: order.organization_id,
        actorUserId: params.actorUserId,
        actorRole: "contractor",
        eventType: params.sandboxSimulateFailure ? "payment_failed" : "payment_verification_rejected",
        orderReference: order.order_reference,
        gateway: order.payment_gateway,
        gatewayReference: params.gatewayPaymentId,
        amountPaise: totalPaise,
        isTestMode: isTest,
        summary: params.sandboxSimulateFailure
          ? "Payment declined by gateway."
          : "Payment verification signature/order mismatch.",
      });

      return {
        isVerified: false,
        order: { ...order, status: "failed" },
        statusCode: params.sandboxSimulateFailure ? 402 : 400,
        errorMessage: params.sandboxSimulateFailure
          ? "Payment declined by gateway. Your plan remains unchanged."
          : "Cryptographic payment signature mismatch. Transaction rejected.",
      };
    }

    const nowIso = new Date().toISOString();
    const invoiceNumber = order.invoice_number || generateInvoiceNumber(isTest);

    const { data: updatedOrder, error: updateOrderError } = await admin
      .from("subscription_orders")
      .update({
        gateway_payment_id: params.gatewayPaymentId,
        gateway_signature: effectiveSignature,
        status: "captured",
        invoice_number: invoiceNumber,
        verified_at: nowIso,
        updated_at: nowIso,
      })
      .eq("id", order.id)
      .select("*")
      .single();

    if (updateOrderError || !updatedOrder) throw updateOrderError;

    await persistOrderGstInvoice(updatedOrder, invoiceNumber, false);

    const { data: existingOrg } = await admin
      .from("contractor_organizations")
      .select("*")
      .eq("id", order.organization_id)
      .maybeSingle();

    const targetPlan = PRICING_PLANS[updatedOrder.plan_tier as SubscriptionTier];
    const renewal = computeRenewalExpiryIso({
      billingCycle: updatedOrder.billing_cycle as BillingCycle,
      existingExpiresAt: existingOrg?.subscription_expires_at,
      existingStatus: existingOrg?.subscription_status,
    });

    const { data: updatedOrg, error: orgError } = await admin
      .from("contractor_organizations")
      .update({
        subscription_tier: updatedOrder.plan_tier as SubscriptionTier,
        max_roster_workers: targetPlan.maxRosterWorkers,
        subscription_status: "active",
        subscription_expires_at: renewal.expiresAtIso,
        updated_at: nowIso,
      })
      .eq("id", order.organization_id)
      .select("*")
      .single();

    if (orgError) throw orgError;

    await recordFinancialAuditEvent({
      organizationId: order.organization_id,
      actorUserId: params.actorUserId,
      actorRole: "contractor",
      eventType: "payment_captured",
      orderReference: updatedOrder.order_reference,
      invoiceNumber,
      gateway: updatedOrder.payment_gateway,
      gatewayReference: params.gatewayPaymentId,
      amountPaise: totalPaise,
      isTestMode: isTest,
      summary: `Captured ${formatInrFromPaise(totalPaise)} for ${updatedOrder.order_reference} (Invoice ${invoiceNumber}).`,
    });

    return {
      isVerified: true,
      alreadyCaptured: false,
      order: updatedOrder,
      organization: updatedOrg,
      invoiceNumber,
    };
  } catch (err: unknown) {
    if (!strictLive && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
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
 * Processes a full or partial refund on a captured subscription order.
 * - Validates integer paise bounds (never exceeds captured balance).
 * - Issues a consistent GST credit note reference.
 * - Automatically revokes paid subscription entitlements on full refund (preserving free worker identities).
 */
export async function processSubscriptionRefund(params: RefundPaymentParams): Promise<RefundResult> {
  const strictLive = isStrictLiveProduction();

  const runLocalRefund = async (): Promise<RefundResult> => {
    const order = localDemoStore.findSubscriptionOrderByReference(params.orderReference);
    if (!order) {
      throw new AppError("Billing order not found.", 404, "ORDER_NOT_FOUND");
    }

    if (params.organizationId && order.organization_id !== params.organizationId) {
      throw new AppError(
        "Forbidden: This billing order does not belong to your organization.",
        403,
        "FORBIDDEN"
      );
    }

    const isTest = isOrderTestMode(order);
    if (params.allowSandboxOwnerRefund && (!isTest || strictLive)) {
      throw new AppError(
        "Self-service refunds are restricted to non-production sandbox test orders. Contact finance admin for live refunds.",
        403,
        "LIVE_REFUND_REQUIRES_ADMIN"
      );
    }

    const totalPaise = getOrderTotalPaise(order);
    const alreadyRefundedPaise = Number(order.refunded_amount_paise || 0);
    const check = validateRefundAmountPaise({
      orderStatus: order.status as SubscriptionOrderStatus,
      totalAmountPaise: totalPaise,
      alreadyRefundedPaise,
      requestedRefundPaise: params.refundAmountPaise,
    });

    if (!check.valid) {
      throw new AppError(check.error || "Invalid refund request.", 409, "INVALID_REFUND");
    }

    const nowIso = new Date().toISOString();
    const creditNoteNumber = order.credit_note_number || generateCreditNoteNumber(isTest);

    const updatedOrder = localDemoStore.saveSubscriptionOrder({
      ...order,
      status: check.targetStatus,
      refunded_amount_paise: check.newRefundedPaise,
      credit_note_number: creditNoteNumber,
      refunded_at: nowIso,
      metadata: {
        ...(order.metadata as Record<string, unknown>),
        refundReason: params.reason,
        creditNoteNumber,
        refundedAt: nowIso,
      },
      updated_at: nowIso,
    });

    const existingInv = localDemoStore.findGstInvoiceByOrderReference(order.order_reference);
    if (existingInv) {
      localDemoStore.saveGstInvoice({
        ...existingInv,
        credit_note_number: creditNoteNumber,
        reconciliation_status: "refunded",
      });
    }

    let updatedOrg: ContractorOrganization | undefined;
    if (check.revokesPaidEntitlement) {
      const org = localDemoStore.findContractorOrgById(order.organization_id);
      if (org) {
        updatedOrg = localDemoStore.saveContractorOrg({
          ...org,
          subscription_tier: "starter",
          max_roster_workers: 5,
          subscription_status: "cancelled",
          subscription_expires_at: null,
          updated_at: nowIso,
        });
      }
    }

    await logReconciliationException({
      orderReference: order.order_reference,
      invoiceNumber: order.invoice_number || null,
      exceptionType: "refund",
      amountPaise: check.refundDeltaPaise,
      isTestMode: isTest,
      resolutionNotes: `${check.targetStatus === "refunded" ? "Full" : "Partial"} refund (${creditNoteNumber}): ${params.reason}`,
      metadata: { creditNoteNumber, entitlementsRevoked: check.revokesPaidEntitlement },
    });

    await recordFinancialAuditEvent({
      organizationId: order.organization_id,
      actorUserId: params.actorUserId,
      actorRole: params.actorRole || "admin",
      eventType:
        check.targetStatus === "refunded" ? "refund_processed" : "partial_refund_processed",
      orderReference: order.order_reference,
      invoiceNumber: creditNoteNumber,
      gateway: order.payment_gateway,
      gatewayReference: order.gateway_payment_id,
      amountPaise: check.refundDeltaPaise,
      isTestMode: isTest,
      summary: `${check.targetStatus === "refunded" ? "Full" : "Partial"} refund of ${formatInrFromPaise(check.refundDeltaPaise)} issued (${creditNoteNumber}).`,
      details: { reason: params.reason, entitlementsRevoked: check.revokesPaidEntitlement },
    });

    if (check.revokesPaidEntitlement) {
      await recordFinancialAuditEvent({
        organizationId: order.organization_id,
        actorUserId: params.actorUserId,
        actorRole: "system",
        eventType: "subscription_revoked_refund",
        orderReference: order.order_reference,
        invoiceNumber: creditNoteNumber,
        amountPaise: check.newRefundedPaise,
        isTestMode: isTest,
        summary: `Reverted org ${order.organization_id} to Starter tier after full refund ${creditNoteNumber}. Worker identities remain free.`,
      });
    }

    return {
      order: updatedOrder,
      organization: updatedOrg,
      creditNoteNumber,
      refundedDeltaPaise: check.refundDeltaPaise,
      totalRefundedPaise: check.newRefundedPaise,
      entitlementsRevoked: check.revokesPaidEntitlement,
    };
  };

  if (
    isDemoPersistenceAllowed() &&
    localDemoStore.findSubscriptionOrderByReference(params.orderReference)
  ) {
    return runLocalRefund();
  }

  if (!isConfigured.supabase) {
    if (strictLive || !isDemoPersistenceAllowed()) {
      throw new AppError("Billing database unavailable in production.", 503, "DATABASE_UNAVAILABLE");
    }
    return runLocalRefund();
  }

  try {
    const admin = createAdminClient();
    const { data: order, error: orderErr } = await admin
      .from("subscription_orders")
      .select("*")
      .eq("order_reference", params.orderReference)
      .maybeSingle();

    if (orderErr) throw orderErr;
    if (!order) throw new AppError("Billing order not found.", 404, "ORDER_NOT_FOUND");

    if (params.organizationId && order.organization_id !== params.organizationId) {
      throw new AppError(
        "Forbidden: This billing order does not belong to your organization.",
        403,
        "FORBIDDEN"
      );
    }

    const isTest = isOrderTestMode(order);
    if (params.allowSandboxOwnerRefund && (!isTest || strictLive)) {
      throw new AppError(
        "Self-service refunds are restricted to non-production sandbox test orders.",
        403,
        "LIVE_REFUND_REQUIRES_ADMIN"
      );
    }

    const totalPaise = getOrderTotalPaise(order);
    const alreadyRefundedPaise = Number(order.refunded_amount_paise || 0);
    const check = validateRefundAmountPaise({
      orderStatus: order.status as SubscriptionOrderStatus,
      totalAmountPaise: totalPaise,
      alreadyRefundedPaise,
      requestedRefundPaise: params.refundAmountPaise,
    });

    if (!check.valid) {
      throw new AppError(check.error || "Invalid refund request.", 409, "INVALID_REFUND");
    }

    const nowIso = new Date().toISOString();
    const creditNoteNumber = order.credit_note_number || generateCreditNoteNumber(isTest);

    const { data: updatedOrder, error: updErr } = await admin
      .from("subscription_orders")
      .update({
        status: check.targetStatus,
        refunded_amount_paise: check.newRefundedPaise,
        credit_note_number: creditNoteNumber,
        refunded_at: nowIso,
        updated_at: nowIso,
      })
      .eq("id", order.id)
      .select("*")
      .single();

    if (updErr || !updatedOrder) throw updErr;

    await admin
      .from("financial_gst_ledger")
      .update({
        reconciliation_status: "refunded",
        credit_note_number: creditNoteNumber,
      })
      .eq("order_reference", order.order_reference);

    let updatedOrg: ContractorOrganization | undefined;
    if (check.revokesPaidEntitlement) {
      const { data: downgraded } = await admin
        .from("contractor_organizations")
        .update({
          subscription_tier: "starter",
          max_roster_workers: 5,
          subscription_status: "cancelled",
          subscription_expires_at: null,
          updated_at: nowIso,
        })
        .eq("id", order.organization_id)
        .select("*")
        .single();
      updatedOrg = downgraded || undefined;
    }

    await recordFinancialAuditEvent({
      organizationId: order.organization_id,
      actorUserId: params.actorUserId,
      actorRole: params.actorRole || "admin",
      eventType:
        check.targetStatus === "refunded" ? "refund_processed" : "partial_refund_processed",
      orderReference: order.order_reference,
      invoiceNumber: creditNoteNumber,
      amountPaise: check.refundDeltaPaise,
      isTestMode: isTest,
      summary: `${check.targetStatus === "refunded" ? "Full" : "Partial"} refund of ${formatInrFromPaise(check.refundDeltaPaise)} issued (${creditNoteNumber}).`,
    });

    return {
      order: updatedOrder,
      organization: updatedOrg,
      creditNoteNumber,
      refundedDeltaPaise: check.refundDeltaPaise,
      totalRefundedPaise: check.newRefundedPaise,
      entitlementsRevoked: check.revokesPaidEntitlement,
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (!strictLive && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return runLocalRefund();
    }
    throw new AppError("Could not process refund right now.", 503, "DATABASE_UNAVAILABLE");
  }
}

/**
 * Validates cryptographic webhook signature (X-Razorpay-Signature).
 * Prioritizes RAZORPAY_WEBHOOK_SECRET and supports zero-downtime key rotation.
 */
export function verifyWebhookSignature(
  rawBody: string,
  signatureHeader: string | undefined | null,
  secretOverride?: string
): { isValid: boolean; error?: string } {
  if (!signatureHeader || typeof signatureHeader !== "string") {
    return { isValid: false, error: "Missing webhook signature header." };
  }
  const secret = secretOverride || getWebhookSecret();
  const expectedSignature = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");

  let isValid = safeTimingEqual(signatureHeader.trim(), expectedSignature);

  if (!isValid && !secretOverride) {
    const rotationCandidates = [
      process.env.RAZORPAY_WEBHOOK_SECRET_PREVIOUS,
      process.env.PAYMENT_GATEWAY_SECRET_PREVIOUS,
      process.env.PAYMENT_GATEWAY_SECRET,
      process.env.RAZORPAY_KEY_SECRET,
    ].filter((k): k is string => Boolean(k && k !== secret));

    for (const candidate of rotationCandidates) {
      const altExpected = crypto.createHmac("sha256", candidate).update(rawBody).digest("hex");
      if (safeTimingEqual(signatureHeader.trim(), altExpected)) {
        isValid = true;
        break;
      }
    }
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
): { isValid: boolean; error?: string; eventTimestampIso?: string } {
  if (!timestampHeader) {
    if (isStrictLiveProduction()) {
      return {
        isValid: false,
        error: "Missing required webhook timestamp header in production.",
      };
    }
    return { isValid: true };
  }
  const tsNum =
    typeof timestampHeader === "number"
      ? timestampHeader
      : parseInt(String(timestampHeader), 10);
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
  return { isValid: true, eventTimestampIso: new Date(tsMs).toISOString() };
}

/**
 * Processes incoming payment gateway webhook events with durable + sandbox event-ID idempotency,
 * server-side amount/currency validation, and complete lifecycle transitions.
 */
export async function processPaymentWebhookEvent(params: {
  eventId: string;
  eventType: string;
  payload: Record<string, any>;
  gateway?: string;
  signatureVerified?: boolean;
  eventTimestampIso?: string;
}): Promise<WebhookProcessingResult> {
  const gateway = params.gateway || "razorpay";
  const strictLive = isStrictLiveProduction();
  const orderRef: string | undefined =
    params.payload?.order_reference || params.payload?.notes?.order_reference;
  const payloadAmountPaise =
    typeof params.payload?.amount === "number" ? Math.round(params.payload.amount) : undefined;
  const payloadCurrency =
    typeof params.payload?.currency === "string" ? params.payload.currency : undefined;

  const useLocal =
    !isConfigured.supabase ||
    (isDemoPersistenceAllowed() &&
      Boolean(orderRef && localDemoStore.findSubscriptionOrderByReference(orderRef)));

  if (useLocal) {
    if (strictLive || !isDemoPersistenceAllowed()) {
      return {
        success: false,
        duplicate: false,
        statusCode: 503,
        error: "Webhook persistence database is unavailable in production.",
      };
    }

    // Durable local/sandbox event-ID idempotency (prevents webhook replay in sandbox too!)
    const existing = localDemoStore.findWebhookEvent(gateway, params.eventId);
    if (existing && existing.status === "processed") {
      await recordFinancialAuditEvent({
        orderReference: orderRef || null,
        actorRole: "webhook",
        eventType: "webhook_duplicate_ignored",
        gateway,
        gatewayReference: params.eventId,
        isTestMode: true,
        summary: `Ignored duplicate webhook event ${params.eventId} (${params.eventType}).`,
      });
      return { success: true, duplicate: true, event: existing };
    }

    const nowIso = new Date().toISOString();
    const evtRecord = localDemoStore.saveWebhookEvent({
      id: existing?.id || `wh-evt-${crypto.randomUUID().slice(0, 12)}`,
      event_id: params.eventId,
      event_type: params.eventType,
      payment_gateway: gateway,
      payload: (params.payload || {}) as Json,
      status: "received",
      error_message: null,
      gateway_signature_verified: Boolean(params.signatureVerified ?? true),
      is_test_mode: true,
      order_reference: orderRef || null,
      event_timestamp: params.eventTimestampIso || nowIso,
      received_at: nowIso,
      processed_at: nowIso,
    });

    let updatedOrder: SubscriptionOrder | undefined;
    let updatedOrg: ContractorOrganization | undefined;

    try {
      const targetOrder = orderRef
        ? localDemoStore.findSubscriptionOrderByReference(orderRef)
        : null;

      if (targetOrder && (payloadAmountPaise !== undefined || payloadCurrency !== undefined)) {
        const expectedTotalPaise = getOrderTotalPaise(targetOrder);
        // For partial refund webhooks, allow amount <= total; for capture/pending/auth require exact match
        const isRefundEvent =
          params.eventType === "refund.processed" || params.eventType === "refund.created";
        if (!isRefundEvent) {
          const check = assertExactPaymentAmountAndCurrency({
            expectedTotalPaise,
            receivedTotalPaise: payloadAmountPaise,
            expectedCurrency: targetOrder.currency || CANONICAL_CURRENCY,
            receivedCurrency: payloadCurrency,
          });
          if (!check.valid) {
            await logReconciliationException({
              orderReference: targetOrder.order_reference,
              exceptionType: check.mismatchType || "amount_mismatch",
              amountPaise: payloadAmountPaise ?? expectedTotalPaise,
              isTestMode: true,
              resolutionNotes: `Webhook ${params.eventId} rejected: ${check.reason}`,
            });
            localDemoStore.saveWebhookEvent({
              ...evtRecord,
              status: "failed",
              error_message: check.reason || "Amount or currency mismatch",
              processed_at: new Date().toISOString(),
            });
            return {
              success: false,
              duplicate: false,
              statusCode: 400,
              error: check.reason || "Webhook amount or currency mismatch.",
            };
          }
        }
      }

      if (
        (params.eventType === "payment.captured" || params.eventType === "order.paid") &&
        orderRef
      ) {
        const gatewayOrderId =
          params.payload?.order_id || targetOrder?.gateway_order_id || params.payload?.id;
        const gatewayPaymentId = params.payload?.payment_id || params.payload?.id;
        const verifyRes = await verifyAndCapturePayment({
          orderReference: orderRef,
          gatewayOrderId,
          gatewayPaymentId,
          amountPaise: payloadAmountPaise,
          currency: payloadCurrency,
          gatewaySignature:
            params.payload?.signature ||
            crypto
              .createHmac("sha256", getPaymentSecret())
              .update(`${gatewayOrderId}|${gatewayPaymentId}`)
              .digest("hex"),
        });
        if (!verifyRes.isVerified) {
          localDemoStore.saveWebhookEvent({
            ...evtRecord,
            status: "failed",
            error_message: verifyRes.errorMessage || "Capture verification failed",
            processed_at: new Date().toISOString(),
          });
          return {
            success: false,
            duplicate: false,
            statusCode: verifyRes.statusCode || 400,
            error: verifyRes.errorMessage,
          };
        }
        updatedOrder = verifyRes.order || undefined;
        updatedOrg = verifyRes.organization;
      } else if (
        (params.eventType === "payment.pending" || params.eventType === "payment.authorized") &&
        targetOrder
      ) {
        const nextStatus: SubscriptionOrderStatus =
          params.eventType === "payment.authorized" ? "authorized" : "pending";
        if (isValidOrderTransition(targetOrder.status as SubscriptionOrderStatus, nextStatus)) {
          updatedOrder = localDemoStore.saveSubscriptionOrder({
            ...targetOrder,
            status: nextStatus,
            updated_at: new Date().toISOString(),
          });
          await recordFinancialAuditEvent({
            organizationId: targetOrder.organization_id,
            actorRole: "webhook",
            eventType:
              nextStatus === "authorized" ? "payment_authorized" : "payment_pending",
            orderReference: targetOrder.order_reference,
            gateway,
            gatewayReference: params.eventId,
            amountPaise: getOrderTotalPaise(targetOrder),
            isTestMode: true,
            summary: `Order ${targetOrder.order_reference} transitioned to ${nextStatus} via webhook.`,
          });
        }
      } else if (params.eventType === "payment.failed" && targetOrder) {
        if (isValidOrderTransition(targetOrder.status as SubscriptionOrderStatus, "failed")) {
          updatedOrder = localDemoStore.saveSubscriptionOrder({
            ...targetOrder,
            status: "failed",
            updated_at: new Date().toISOString(),
          });
          await recordFinancialAuditEvent({
            organizationId: targetOrder.organization_id,
            actorRole: "webhook",
            eventType: "payment_failed",
            orderReference: targetOrder.order_reference,
            gateway,
            gatewayReference: params.eventId,
            amountPaise: getOrderTotalPaise(targetOrder),
            isTestMode: true,
            summary: `Order ${targetOrder.order_reference} marked failed via gateway webhook.`,
          });
        }
      } else if (
        (params.eventType === "refund.processed" || params.eventType === "refund.created") &&
        targetOrder
      ) {
        const refundRes = await processSubscriptionRefund({
          orderReference: targetOrder.order_reference,
          refundAmountPaise: payloadAmountPaise,
          reason: `Gateway webhook ${params.eventType} (${params.eventId})`,
          actorRole: "webhook",
        });
        updatedOrder = refundRes.order;
        updatedOrg = refundRes.organization;
      }

      const processedEvt = localDemoStore.saveWebhookEvent({
        ...evtRecord,
        status: "processed",
        processed_at: new Date().toISOString(),
      });

      return {
        success: true,
        duplicate: false,
        event: processedEvt,
        order: updatedOrder,
        organization: updatedOrg,
      };
    } catch (err: any) {
      localDemoStore.saveWebhookEvent({
        ...evtRecord,
        status: "failed",
        error_message: String(err?.message || err),
        processed_at: new Date().toISOString(),
      });
      return {
        success: false,
        duplicate: false,
        statusCode: err instanceof AppError ? err.statusCode : 500,
        error: String(err?.message || err),
      };
    }
  }

  // Supabase PostgreSQL path
  const admin = createAdminClient();
  const { data: existingEvent } = await admin
    .from("payment_webhook_events")
    .select("*")
    .eq("payment_gateway", gateway)
    .eq("event_id", params.eventId)
    .maybeSingle();

  if (existingEvent && existingEvent.status === "processed") {
    return { success: true, duplicate: true, event: existingEvent };
  }

  const { data: eventRecord, error: insertError } = await admin
    .from("payment_webhook_events")
    .upsert(
      {
        event_id: params.eventId,
        event_type: params.eventType,
        payment_gateway: gateway,
        payload: (params.payload || {}) as Json,
        status: "received",
        gateway_signature_verified: Boolean(params.signatureVerified ?? true),
        is_test_mode: !strictLive,
        order_reference: orderRef || null,
        event_timestamp: params.eventTimestampIso || new Date().toISOString(),
      },
      { onConflict: "event_id" }
    )
    .select("*")
    .single();

  if (insertError || !eventRecord) {
    return { success: false, duplicate: false, error: String(insertError) };
  }

  let updatedOrder: SubscriptionOrder | undefined;
  let updatedOrg: ContractorOrganization | undefined;

  try {
    if (
      (params.eventType === "payment.captured" || params.eventType === "order.paid") &&
      orderRef
    ) {
      const gatewayOrderId = params.payload?.order_id || params.payload?.id;
      const gatewayPaymentId = params.payload?.payment_id || params.payload?.id;
      const verifyRes = await verifyAndCapturePayment({
        orderReference: orderRef,
        gatewayOrderId,
        gatewayPaymentId,
        amountPaise: payloadAmountPaise,
        currency: payloadCurrency,
        gatewaySignature:
          params.payload?.signature ||
          crypto
            .createHmac("sha256", getPaymentSecret())
            .update(`${gatewayOrderId}|${gatewayPaymentId}`)
            .digest("hex"),
      });
      if (!verifyRes.isVerified) {
        await admin
          .from("payment_webhook_events")
          .update({
            status: "failed",
            error_message: verifyRes.errorMessage || "Capture verification failed",
            processed_at: new Date().toISOString(),
          })
          .eq("id", eventRecord.id);
        return {
          success: false,
          duplicate: false,
          statusCode: verifyRes.statusCode || 400,
          error: verifyRes.errorMessage,
        };
      }
      updatedOrder = verifyRes.order || undefined;
      updatedOrg = verifyRes.organization;
    } else if (
      (params.eventType === "payment.pending" || params.eventType === "payment.authorized") &&
      orderRef
    ) {
      const nextStatus = params.eventType === "payment.authorized" ? "authorized" : "pending";
      const { data } = await admin
        .from("subscription_orders")
        .update({ status: nextStatus, updated_at: new Date().toISOString() })
        .eq("order_reference", orderRef)
        .select("*")
        .single();
      updatedOrder = data || undefined;
    } else if (params.eventType === "payment.failed" && orderRef) {
      const { data: failedOrder } = await admin
        .from("subscription_orders")
        .update({ status: "failed", updated_at: new Date().toISOString() })
        .eq("order_reference", orderRef)
        .select("*")
        .single();
      updatedOrder = failedOrder || undefined;
    } else if (
      (params.eventType === "refund.processed" || params.eventType === "refund.created") &&
      orderRef
    ) {
      const refundRes = await processSubscriptionRefund({
        orderReference: orderRef,
        refundAmountPaise: payloadAmountPaise,
        reason: `Gateway webhook ${params.eventType} (${params.eventId})`,
        actorRole: "webhook",
      });
      updatedOrder = refundRes.order;
      updatedOrg = refundRes.organization;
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
      .update({
        status: "failed",
        error_message: String(err?.message || err),
        processed_at: new Date().toISOString(),
      })
      .eq("id", eventRecord.id);
    return {
      success: false,
      duplicate: false,
      statusCode: err instanceof AppError ? err.statusCode : 500,
      error: String(err?.message || err),
    };
  }
}

/**
 * Generates a consistent GST invoice / credit-note document for a captured or refunded order.
 * Blocks unpaid/failed orders with 409 and enforces organization ownership (unless admin).
 */
export async function buildOrderInvoiceDocument(params: {
  orderReference: string;
  requesterOrganizationId?: string | null;
  isAdmin?: boolean;
}): Promise<BillingInvoiceDocument> {
  let order: SubscriptionOrder | null = null;
  let org: ContractorOrganization | null = null;

  if (isDemoPersistenceAllowed()) {
    order = localDemoStore.findSubscriptionOrderByReference(params.orderReference);
    if (order) {
      org = localDemoStore.findContractorOrgById(order.organization_id);
    }
  }

  if (!order && isConfigured.supabase) {
    const admin = createAdminClient();
    const { data: dbOrder } = await admin
      .from("subscription_orders")
      .select("*")
      .eq("order_reference", params.orderReference)
      .maybeSingle();
    order = dbOrder || null;

    if (order) {
      const { data: dbOrg } = await admin
        .from("contractor_organizations")
        .select("*")
        .eq("id", order.organization_id)
        .maybeSingle();
      org = dbOrg || null;
    }
  }

  if (!order) {
    throw new AppError("Billing order not found.", 404, "ORDER_NOT_FOUND");
  }

  if (!params.isAdmin && params.requesterOrganizationId !== order.organization_id) {
    throw new AppError(
      "Forbidden: You do not have permission to access this organization's invoice.",
      403,
      "FORBIDDEN"
    );
  }

  if (
    order.status !== "captured" &&
    order.status !== "partially_refunded" &&
    order.status !== "refunded"
  ) {
    throw new AppError(
      `Invoice is only issued after verified payment capture (current order status: '${order.status}').`,
      409,
      "INVOICE_NOT_AVAILABLE_FOR_UNPAID_ORDER"
    );
  }

  const isTest = isOrderTestMode(order);
  const transactionMode: TransactionMode =
    order.transaction_mode || (isTest ? "sandbox" : "live");
  const basePaise = getOrderBasePaise(order);
  const gstPaise = getOrderGstPaise(order);
  const totalPaise = getOrderTotalPaise(order);
  const refundedPaise =
    typeof order.refunded_amount_paise === "number"
      ? order.refunded_amount_paise
      : order.status === "refunded"
      ? totalPaise
      : 0;

  const buyerStateCode = resolveIndianGstStateCode({
    stateCode: order.contractor_state_code,
    gstin: org?.gstin,
    stateName: org?.operating_state,
  });
  const isInterstate = buyerStateCode !== DEFAULT_PLATFORM_STATE_CODE;

  const cgstPaise =
    typeof order.cgst_paise === "number" &&
    order.cgst_paise + (order.sgst_paise || 0) + (order.igst_paise || 0) === gstPaise
      ? order.cgst_paise
      : isInterstate
      ? 0
      : Math.floor(gstPaise / 2);
  const sgstPaise =
    typeof order.sgst_paise === "number" &&
    cgstPaise + order.sgst_paise + (order.igst_paise || 0) === gstPaise
      ? order.sgst_paise
      : isInterstate
      ? 0
      : gstPaise - cgstPaise;
  const igstPaise = isInterstate ? gstPaise : 0;

  const invoiceNumber =
    order.invoice_number ||
    `KST-${isTest ? "TEST-" : ""}INV-${order.order_reference.replace(/^ORD-/, "")}`;

  const supplierGstin =
    (process.env.COMPANY_GSTIN || process.env.GSTIN_NUMBER || "").trim() || null;

  const isRefundAdjusted = order.status === "refunded" || order.status === "partially_refunded";
  const planName = PRICING_PLANS[order.plan_tier as SubscriptionTier]?.name || order.plan_tier;

  return {
    documentType: isRefundAdjusted ? "CREDIT_NOTE_ADJUSTED_INVOICE" : "TAX_INVOICE",
    documentLabel: isTest
      ? isRefundAdjusted
        ? "PROVISIONAL TEST INVOICE / CREDIT NOTE (SANDBOX — NOT FOR INPUT TAX CREDIT)"
        : "PROVISIONAL TEST INVOICE (SANDBOX — NOT FOR INPUT TAX CREDIT)"
      : isRefundAdjusted
      ? "TAX INVOICE (ADJUSTED WITH CREDIT NOTE)"
      : "TAX INVOICE",
    isTestMode: isTest,
    transactionMode,
    invoiceNumber,
    creditNoteNumber: order.credit_note_number || null,
    orderReference: order.order_reference,
    issuedAt: order.verified_at || order.updated_at || order.created_at,
    paymentStatus: order.status as SubscriptionOrderStatus,
    gateway: order.payment_gateway,
    gatewayOrderId: order.gateway_order_id,
    gatewayPaymentId: order.gateway_payment_id,
    supplier: {
      legalName: "KAAMSETU Workforce Infrastructure (Assam Pilot Operations)",
      platformName: "KAAMSETU",
      stateName: DEFAULT_PLATFORM_STATE_NAME,
      stateCode: DEFAULT_PLATFORM_STATE_CODE,
      gstin: supplierGstin,
      gstinStatus: supplierGstin ? "REGISTERED" : "PENDING_OWNER_GSTIN_CONFIGURATION",
      sacCode: DEFAULT_SAC_CODE,
      sacDescription: "Enterprise workforce management software subscription (SAC 998313)",
    },
    buyer: {
      organizationId: order.organization_id,
      companyName: org?.company_name || "Registered Contractor Organization",
      operatingCity: org?.operating_city || "Guwahati",
      operatingState: org?.operating_state || "Assam",
      gstin: org?.gstin || null,
      stateCode: buyerStateCode,
    },
    lineItem: {
      description: `${planName} — ${order.billing_cycle === "annual" ? "Annual (365 days)" : "Monthly (30 days)"} SaaS Subscription`,
      planTier: order.plan_tier,
      billingCycle: order.billing_cycle,
      sacCode: DEFAULT_SAC_CODE,
      taxableAmountPaise: basePaise,
      taxableAmountInr: paiseToRupees(basePaise),
    },
    taxSummary: {
      gstRatePercent: 18,
      isInterstate,
      cgstPaise,
      sgstPaise,
      igstPaise,
      totalTaxPaise: gstPaise,
      grandTotalPaise: totalPaise,
      refundedAmountPaise: refundedPaise,
      netPayableAfterRefundPaise: Math.max(0, totalPaise - refundedPaise),
      cgstInr: paiseToRupees(cgstPaise),
      sgstInr: paiseToRupees(sgstPaise),
      igstInr: paiseToRupees(igstPaise),
      totalTaxInr: paiseToRupees(gstPaise),
      grandTotalInr: paiseToRupees(totalPaise),
      refundedAmountInr: paiseToRupees(refundedPaise),
      netPayableAfterRefundInr: paiseToRupees(Math.max(0, totalPaise - refundedPaise)),
      currency: CANONICAL_CURRENCY,
    },
    constitutionalNotice:
      "Constitutional Fair Labor Notice: KAAMSETU charges ₹0.00 (0.00%) commission on worker wages. This invoice covers contractor enterprise software tools only.",
  };
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Renders a self-contained, printable DESIGN.md v3.0 HTML tax invoice / credit note.
 * Zero inline scripts; safe under strict CSP.
 */
export function renderInvoiceHtml(doc: BillingInvoiceDocument): string {
  const esc = escapeHtml;
  const taxRows = doc.taxSummary.isInterstate
    ? `<tr>
        <td>IGST @ 18% (Inter-state Supply: State ${esc(doc.supplier.stateCode)} &rarr; ${esc(doc.buyer.stateCode)})</td>
        <td class="num">${esc(formatInrFromPaise(doc.taxSummary.igstPaise))}</td>
      </tr>`
    : `<tr>
        <td>CGST @ 9% (Intra-state Supply: Assam State ${esc(doc.supplier.stateCode)})</td>
        <td class="num">${esc(formatInrFromPaise(doc.taxSummary.cgstPaise))}</td>
      </tr>
      <tr>
        <td>SGST @ 9% (Intra-state Supply: Assam State ${esc(doc.supplier.stateCode)})</td>
        <td class="num">${esc(formatInrFromPaise(doc.taxSummary.sgstPaise))}</td>
      </tr>`;

  const refundRow =
    doc.taxSummary.refundedAmountPaise > 0
      ? `<tr class="refund-row">
          <td>Refund / Credit Note${doc.creditNoteNumber ? ` (${esc(doc.creditNoteNumber)})` : ""}</td>
          <td class="num">-${esc(formatInrFromPaise(doc.taxSummary.refundedAmountPaise))}</td>
        </tr>
        <tr class="total-row">
          <td>Net Settled After Refund (INR)</td>
          <td class="num">${esc(formatInrFromPaise(doc.taxSummary.netPayableAfterRefundPaise))}</td>
        </tr>`
      : "";

  const testBanner = doc.isTestMode
    ? `<div class="banner-test" role="status">
        <strong>TEST / SANDBOX TRANSACTION (${esc(doc.transactionMode.toUpperCase())})</strong> — Issued in isolated non-production test mode. No real money moved; not valid for GST input tax credit.
      </div>`
    : "";

  const gstinNote = doc.supplier.gstin
    ? esc(doc.supplier.gstin)
    : "Pending owner GSTIN registration configuration (Provisional)";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(doc.invoiceNumber)} — KAAMSETU Invoice</title>
  <style>
    :root { --forest: #153E35; --ivory: #F7F5F0; --sand: #E8C999; --charcoal: #171D1A; --muted: #4A5450; --border: #D2DCD8; }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 24px 16px; background: var(--ivory); color: var(--charcoal); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; line-height: 1.5; }
    .sheet { max-width: 780px; margin: 0 auto; background: #FFFFFF; border: 1px solid var(--border); border-radius: 6px; overflow: hidden; }
    .header { background: var(--forest); color: var(--ivory); padding: 24px 28px; display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; }
    .brand { font-size: 20px; font-weight: 800; letter-spacing: 0.04em; margin: 0; }
    .subtitle { font-size: 12px; color: var(--sand); margin: 4px 0 0; }
    .doc-meta { text-align: right; font-size: 13px; }
    .doc-meta strong { display: block; font-size: 15px; font-variant-numeric: tabular-nums; }
    .banner-test { background: #FEF3C7; color: #78350F; border-bottom: 1px solid #F59E0B; padding: 12px 28px; font-size: 13px; }
    .body { padding: 28px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 20px; margin-bottom: 24px; }
    .box { border: 1px solid var(--border); border-radius: 4px; padding: 14px 16px; background: #FCFBF7; }
    .box h2 { margin: 0 0 8px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--forest); }
    .box p { margin: 3px 0; font-size: 13px; }
    table { width: 100%; border-collapse: collapse; margin: 16px 0 20px; font-size: 14px; }
    th, td { padding: 10px 12px; border-bottom: 1px solid var(--border); text-align: left; }
    th { background: #ECF3F0; color: var(--forest); font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; }
    td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    tr.total-row td { font-weight: 700; border-top: 2px solid var(--forest); background: #FCFBF7; }
    tr.refund-row td { color: #991B1B; }
    .notice { border-left: 3px solid var(--forest); background: #ECF3F0; padding: 12px 16px; font-size: 13px; border-radius: 2px; }
    .meta-footer { margin-top: 18px; font-size: 12px; color: var(--muted); display: flex; justify-content: space-between; flex-wrap: wrap; gap: 8px; }
    @media print { body { background: #FFFFFF; padding: 0; } .sheet { border: none; } }
  </style>
</head>
<body>
  <main class="sheet">
    <header class="header">
      <div>
        <p class="brand">KAAMSETU</p>
        <p class="subtitle">${esc(doc.documentLabel)}</p>
      </div>
      <div class="doc-meta">
        <strong>${esc(doc.invoiceNumber)}</strong>
        <div>Order: ${esc(doc.orderReference)}</div>
        <div>Issued: ${esc(new Date(doc.issuedAt).toISOString().slice(0, 10))}</div>
        <div>Status: ${esc(doc.paymentStatus.toUpperCase())}</div>
      </div>
    </header>
    ${testBanner}
    <section class="body">
      <div class="grid">
        <div class="box">
          <h2>Supplier Details</h2>
          <p><strong>${esc(doc.supplier.legalName)}</strong></p>
          <p>Place of Supply: ${esc(doc.supplier.stateName)} (State Code ${esc(doc.supplier.stateCode)})</p>
          <p>GSTIN: ${gstinNote}</p>
          <p>SAC Code: ${esc(doc.supplier.sacCode)}</p>
        </div>
        <div class="box">
          <h2>Billed To (Contractor Organization)</h2>
          <p><strong>${esc(doc.buyer.companyName)}</strong></p>
          <p>${esc(doc.buyer.operatingCity)}, ${esc(doc.buyer.operatingState)} (State Code ${esc(doc.buyer.stateCode)})</p>
          <p>Buyer GSTIN: ${esc(doc.buyer.gstin || "Unregistered / Not Provided")}</p>
          <p>Payment Ref: ${esc(doc.gatewayPaymentId || "N/A")}</p>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th>Description</th>
            <th class="num">Amount (INR)</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>${esc(doc.lineItem.description)} (SAC ${esc(doc.lineItem.sacCode)})</td>
            <td class="num">${esc(formatInrFromPaise(doc.lineItem.taxableAmountPaise))}</td>
          </tr>
          ${taxRows}
          <tr class="total-row">
            <td>Grand Total (Inclusive of 18% GST)</td>
            <td class="num">${esc(formatInrFromPaise(doc.taxSummary.grandTotalPaise))}</td>
          </tr>
          ${refundRow}
        </tbody>
      </table>

      <div class="notice">
        ${esc(doc.constitutionalNotice)}
      </div>

      <div class="meta-footer">
        <span>Gateway: ${esc(doc.gateway)} (${esc(doc.transactionMode)})</span>
        <span>Gateway Order: ${esc(doc.gatewayOrderId || "N/A")}</span>
      </div>
    </section>
  </main>
</body>
</html>`;
}

/**
 * Generates an exact minor-unit reconciliation report separating LIVE vs TEST/SANDBOX transactions,
 * paired with open/resolved exceptions and recent immutable audit events.
 */
export async function getFinancialReconciliationReport(params: {
  organizationId?: string | null;
  persistFindings?: boolean;
  actorUserId?: string | null;
  actorRole?: string;
}): Promise<{
  summary: MinorUnitReconciliationSummary;
  gatewayStatus: PaymentGatewayStatus;
  ordersCount: number;
  gstInvoicesCount: number;
  openExceptions: FinancialReconciliationException[];
  recentAuditEvents: FinancialAuditEvent[];
}> {
  let orders: SubscriptionOrder[] = [];
  let gstInvoices: FinancialGstLedger[] = [];
  let openExceptions: FinancialReconciliationException[] = [];
  let recentAuditEvents: FinancialAuditEvent[] = [];

  const useLocal =
    !isConfigured.supabase ||
    (isDemoPersistenceAllowed() &&
      (!params.organizationId || Boolean(localDemoStore.findContractorOrgById(params.organizationId))));

  if (useLocal && isDemoPersistenceAllowed()) {
    orders = params.organizationId
      ? localDemoStore.listOrganizationSubscriptionOrders(params.organizationId)
      : localDemoStore.listAllSubscriptionOrders();
    gstInvoices = params.organizationId
      ? localDemoStore.listOrganizationGstInvoices(params.organizationId)
      : localDemoStore.listAllGstInvoices();
    openExceptions = localDemoStore
      .listReconciliationExceptions()
      .filter((e) =>
        params.organizationId
          ? orders.some((o) => o.order_reference === e.order_reference)
          : true
      )
      .slice(0, 50);
    recentAuditEvents = localDemoStore
      .listFinancialAuditEvents(params.organizationId)
      .slice(0, 50);
  } else if (isConfigured.supabase) {
    const admin = createAdminClient();
    const orderQuery = params.organizationId
      ? admin
          .from("subscription_orders")
          .select("*")
          .eq("organization_id", params.organizationId)
          .order("created_at", { ascending: false })
      : admin
          .from("subscription_orders")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(500);
    const invQuery = params.organizationId
      ? admin
          .from("financial_gst_ledger")
          .select("*")
          .eq("organization_id", params.organizationId)
          .order("created_at", { ascending: false })
      : admin
          .from("financial_gst_ledger")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(500);
    const auditQuery = params.organizationId
      ? admin
          .from("financial_audit_events")
          .select("*")
          .eq("organization_id", params.organizationId)
          .order("created_at", { ascending: false })
          .limit(50)
      : admin
          .from("financial_audit_events")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(50);

    const [ordersRes, invRes, excRes, auditRes] = await Promise.all([
      orderQuery,
      invQuery,
      admin
        .from("financial_reconciliation_exceptions")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100),
      auditQuery,
    ]);

    orders = ordersRes.data || [];
    gstInvoices = invRes.data || [];
    openExceptions = (excRes.data || []).filter((e) =>
      params.organizationId
        ? orders.some((o) => o.order_reference === e.order_reference)
        : true
    );
    recentAuditEvents = auditRes.data || [];
  }

  const summary = reconcileOrdersWithGstLedger({
    orders: orders.map((o) => ({
      order_reference: o.order_reference,
      status: o.status as SubscriptionOrderStatus,
      currency: o.currency,
      base_amount: Number(o.base_amount),
      gst_amount: Number(o.gst_amount),
      total_amount: Number(o.total_amount),
      base_amount_paise: o.base_amount_paise,
      gst_amount_paise: o.gst_amount_paise,
      cgst_paise: o.cgst_paise,
      sgst_paise: o.sgst_paise,
      igst_paise: o.igst_paise,
      total_amount_paise: o.total_amount_paise,
      refunded_amount_paise: o.refunded_amount_paise,
      gateway_payment_id: o.gateway_payment_id,
      invoice_number: o.invoice_number,
      is_test_mode: o.is_test_mode,
      payment_gateway: o.payment_gateway,
    })),
    gstInvoices: gstInvoices.map((i) => ({
      invoice_number: i.invoice_number,
      order_reference: i.order_reference,
      grand_total: Number(i.grand_total),
      grand_total_paise: i.grand_total_paise,
      is_test_mode: i.is_test_mode,
    })),
  });

  if (params.persistFindings) {
    for (const finding of summary.findings) {
      const alreadyLogged = openExceptions.some(
        (e) =>
          e.status === "open" &&
          e.order_reference === finding.orderReference &&
          e.exception_type === finding.exceptionType
      );
      if (!alreadyLogged) {
        const created = await logReconciliationException({
          orderReference: finding.orderReference,
          invoiceNumber: finding.invoiceNumber,
          exceptionType: finding.exceptionType,
          amountPaise: finding.amountPaise,
          isTestMode: finding.isTestMode,
          resolutionNotes: finding.reason,
        });
        if (created) openExceptions.unshift(created);
      }
    }

    await recordFinancialAuditEvent({
      organizationId: params.organizationId || null,
      actorUserId: params.actorUserId,
      actorRole: params.actorRole || "admin",
      eventType: "reconciliation_run",
      amountPaise: summary.live.grossCapturedPaise + summary.test.grossCapturedPaise,
      isTestMode: summary.live.orderCount === 0,
      summary: `Reconciliation completed: ${orders.length} orders, ${summary.findings.length} discrepancies, ₹0.00 worker commission verified.`,
      details: {
        liveOrders: summary.live.orderCount,
        testOrders: summary.test.orderCount,
        findingsCount: summary.findings.length,
      },
    });
  }

  return {
    summary,
    gatewayStatus: getPaymentGatewayStatus(),
    ordersCount: orders.length,
    gstInvoicesCount: gstInvoices.length,
    openExceptions,
    recentAuditEvents,
  };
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
    if (
      !isStrictLiveProduction() &&
      isDemoPersistenceAllowed() &&
      isNetworkOrConnectivityError(err)
    ) {
      return saveLocal();
    }
    throw err;
  }
}

/**
 * Cancels active contractor subscription cleanly and logs immutable audit trail.
 * PRESERVATION INVARIANT: Workers' digital skill cards remain permanently free and active.
 */
export async function cancelContractorSubscription(
  organizationId: string,
  actorUserId?: string | null
): Promise<ContractorOrganization> {
  const cancelLocal = async (): Promise<ContractorOrganization> => {
    const org = localDemoStore.findContractorOrgById(organizationId);
    if (!org) throw new AppError("Contractor organization not found.", 404, "NOT_FOUND");
    const updated = localDemoStore.saveContractorOrg({
      ...org,
      subscription_tier: "starter",
      max_roster_workers: 5,
      subscription_status: "cancelled",
      subscription_expires_at: null,
      updated_at: new Date().toISOString(),
    });
    await recordFinancialAuditEvent({
      organizationId,
      actorUserId,
      actorRole: "contractor",
      eventType: "subscription_cancelled",
      amountPaise: 0,
      isTestMode: !isStrictLiveProduction(),
      summary: `Subscription cancelled for org ${organizationId}; reverted to free Starter plan.`,
    });
    return updated;
  };

  if (isDemoPersistenceAllowed() && localDemoStore.findContractorOrgById(organizationId)) {
    return cancelLocal();
  }

  if (!isConfigured.supabase) {
    if (isStrictLiveProduction() || !isDemoPersistenceAllowed()) {
      throw new AppError(
        "Subscription cancellation database unavailable in production.",
        503,
        "DATABASE_UNAVAILABLE"
      );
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
    await recordFinancialAuditEvent({
      organizationId,
      actorUserId,
      actorRole: "contractor",
      eventType: "subscription_cancelled",
      amountPaise: 0,
      isTestMode: !isStrictLiveProduction(),
      summary: `Subscription cancelled for org ${organizationId}; reverted to free Starter plan.`,
    });
    return data;
  } catch (err: unknown) {
    if (
      !isStrictLiveProduction() &&
      isDemoPersistenceAllowed() &&
      isNetworkOrConnectivityError(err)
    ) {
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
      throw new AppError(
        "Billing history requires persistent database in production.",
        503,
        "DATABASE_UNAVAILABLE"
      );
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
    if (
      !isStrictLiveProduction() &&
      isDemoPersistenceAllowed() &&
      isNetworkOrConnectivityError(err)
    ) {
      return localDemoStore.listOrganizationSubscriptionOrders(organizationId);
    }
    throw new AppError("Could not load billing history.", 503, "DATABASE_UNAVAILABLE");
  }
}
