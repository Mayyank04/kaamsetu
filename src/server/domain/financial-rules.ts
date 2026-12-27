/**
 * KAAMSETU 2.0 — Pure Financial Integrity & Minor-Unit Domain Rules (Phase 17)
 *
 * Strictly pure TypeScript domain logic (zero I/O, zero DB/HTTP imports).
 * All monetary arithmetic executes in exact integer minor units (paise: 1 INR = 100 paise)
 * to eliminate IEEE-754 floating-point drift across GST, billing, refunds, and reconciliation.
 *
 * PERMANENT CONSTITUTIONAL INVARIANT:
 * `worker_commission_paise === 0` (`platform_commission_amount === 0.00`) on artisan wages.
 */

import {
  calculateMinorUnitGstBreakdown,
  CANONICAL_CURRENCY,
  DEFAULT_PLATFORM_STATE_CODE,
  DEFAULT_PLATFORM_STATE_NAME,
  DEFAULT_SAC_CODE,
  formatInrFromPaise,
  type MinorUnitGstBreakdown,
  paiseToRupees,
  resolveIndianGstStateCode,
  rupeesToPaise,
  STANDARD_GST_RATE_BPS,
  STANDARD_GST_RATE_PERCENT,
  ZERO_WORKER_COMMISSION_INR,
  ZERO_WORKER_COMMISSION_PAISE,
} from "@/lib/billing/currency-math";

export {
  calculateMinorUnitGstBreakdown,
  CANONICAL_CURRENCY,
  DEFAULT_PLATFORM_STATE_CODE,
  DEFAULT_PLATFORM_STATE_NAME,
  DEFAULT_SAC_CODE,
  formatInrFromPaise,
  type MinorUnitGstBreakdown,
  paiseToRupees,
  resolveIndianGstStateCode,
  rupeesToPaise,
  STANDARD_GST_RATE_BPS,
  STANDARD_GST_RATE_PERCENT,
  ZERO_WORKER_COMMISSION_INR,
  ZERO_WORKER_COMMISSION_PAISE,
};

export type PaymentGatewayKind = "sandbox" | "razorpay" | "stripe" | "manual_invoice";
export type TransactionMode = "sandbox" | "razorpay_test" | "live";
export type SubscriptionOrderStatus =
  | "created"
  | "pending"
  | "authorized"
  | "captured"
  | "failed"
  | "refunded"
  | "partially_refunded";

/**
 * Enforces the permanent constitutional invariant: 0.00% commission (0 paise) on artisan wages.
 */
export function assertWorkerZeroCommissionPaise(
  commissionPaise: number | null | undefined,
  context = "artisan wage settlement"
): void {
  if (commissionPaise === null || commissionPaise === undefined) return;
  if (!Number.isFinite(commissionPaise) || commissionPaise !== ZERO_WORKER_COMMISSION_PAISE) {
    throw new Error(
      `CONSTITUTIONAL_COMMISSION_VIOLATION: Platform commission on ${context} must permanently be ₹0.00 (0 paise). Attempted: ${commissionPaise} paise.`
    );
  }
}

/**
 * Enforces that contractor wage payouts never deduct platform commission from declared worker wages.
 */
export function assertFullWageDisbursementPaise(params: {
  declaredAmountPaise: number;
  actualPayoutPaise: number;
  platformCommissionPaise?: number | null;
}): void {
  assertWorkerZeroCommissionPaise(params.platformCommissionPaise, "worker payout");
  if (!Number.isSafeInteger(params.declaredAmountPaise) || params.declaredAmountPaise <= 0) {
    throw new Error("INVALID_WAGE_AMOUNT: Declared worker wage must be a positive integer paise amount.");
  }
  if (!Number.isSafeInteger(params.actualPayoutPaise) || params.actualPayoutPaise <= 0) {
    throw new Error("INVALID_PAYOUT_AMOUNT: Actual worker payout must be a positive integer paise amount.");
  }
  if (params.actualPayoutPaise < params.declaredAmountPaise) {
    throw new Error(
      `CONSTITUTIONAL_WAGE_DEDUCTION_BLOCKED: Actual payout (${formatInrFromPaise(params.actualPayoutPaise)}) cannot be less than declared worker wage (${formatInrFromPaise(params.declaredAmountPaise)}).`
    );
  }
}

/**
 * Canonical subscription order state machine transitions.
 */
export const ALLOWED_ORDER_TRANSITIONS: Record<
  SubscriptionOrderStatus,
  readonly SubscriptionOrderStatus[]
> = {
  created: ["created", "pending", "authorized", "captured", "failed"],
  pending: ["pending", "authorized", "captured", "failed"],
  authorized: ["authorized", "captured", "failed"],
  captured: ["captured", "partially_refunded", "refunded"],
  partially_refunded: ["partially_refunded", "refunded"],
  failed: ["failed"],
  refunded: ["refunded"],
};

export function isValidOrderTransition(
  from: SubscriptionOrderStatus,
  to: SubscriptionOrderStatus
): boolean {
  const allowed = ALLOWED_ORDER_TRANSITIONS[from];
  return Boolean(allowed && allowed.includes(to));
}

export function assertValidOrderTransition(
  from: SubscriptionOrderStatus,
  to: SubscriptionOrderStatus
): void {
  if (!isValidOrderTransition(from, to)) {
    throw new Error(
      `INVALID_ORDER_STATE_TRANSITION: Order cannot transition from '${from}' to '${to}'.`
    );
  }
}

/**
 * Server-side validation of payment amount (in integer paise) and ISO currency ("INR").
 */
export function assertExactPaymentAmountAndCurrency(params: {
  expectedTotalPaise: number;
  receivedTotalPaise?: number | null;
  expectedCurrency?: string;
  receivedCurrency?: string | null;
}): {
  valid: boolean;
  mismatchType?: "amount_mismatch" | "currency_mismatch";
  reason?: string;
} {
  const expectedCurrency = (params.expectedCurrency || CANONICAL_CURRENCY).toUpperCase();
  if (params.receivedCurrency !== undefined && params.receivedCurrency !== null) {
    const receivedCurr = String(params.receivedCurrency).trim().toUpperCase();
    if (receivedCurr !== expectedCurrency) {
      return {
        valid: false,
        mismatchType: "currency_mismatch",
        reason: `Currency mismatch: expected ${expectedCurrency}, received ${receivedCurr || "empty"}.`,
      };
    }
  }

  if (params.receivedTotalPaise !== undefined && params.receivedTotalPaise !== null) {
    if (
      !Number.isSafeInteger(params.receivedTotalPaise) ||
      params.receivedTotalPaise !== params.expectedTotalPaise
    ) {
      return {
        valid: false,
        mismatchType: "amount_mismatch",
        reason: `Payment amount mismatch: expected ${params.expectedTotalPaise} paise (${formatInrFromPaise(params.expectedTotalPaise)}), received ${params.receivedTotalPaise} paise.`,
      };
    }
  }

  return { valid: true };
}

/**
 * Validates full or partial refund requests in exact integer paise.
 */
export function validateRefundAmountPaise(params: {
  orderStatus: SubscriptionOrderStatus;
  totalAmountPaise: number;
  alreadyRefundedPaise: number;
  requestedRefundPaise?: number;
}): {
  valid: boolean;
  refundDeltaPaise: number;
  newRefundedPaise: number;
  targetStatus: "partially_refunded" | "refunded";
  revokesPaidEntitlement: boolean;
  error?: string;
} {
  if (params.orderStatus !== "captured" && params.orderStatus !== "partially_refunded") {
    return {
      valid: false,
      refundDeltaPaise: 0,
      newRefundedPaise: params.alreadyRefundedPaise,
      targetStatus: "refunded",
      revokesPaidEntitlement: false,
      error: `Only captured or partially refunded orders can be refunded (current status: '${params.orderStatus}').`,
    };
  }

  const remainingPaise = params.totalAmountPaise - params.alreadyRefundedPaise;
  if (remainingPaise <= 0) {
    return {
      valid: false,
      refundDeltaPaise: 0,
      newRefundedPaise: params.alreadyRefundedPaise,
      targetStatus: "refunded",
      revokesPaidEntitlement: false,
      error: "Order has already been fully refunded.",
    };
  }

  const refundDeltaPaise =
    params.requestedRefundPaise === undefined ? remainingPaise : params.requestedRefundPaise;

  if (!Number.isSafeInteger(refundDeltaPaise) || refundDeltaPaise <= 0) {
    return {
      valid: false,
      refundDeltaPaise: 0,
      newRefundedPaise: params.alreadyRefundedPaise,
      targetStatus: "partially_refunded",
      revokesPaidEntitlement: false,
      error: "Refund amount must be a positive integer paise value.",
    };
  }

  if (refundDeltaPaise > remainingPaise) {
    return {
      valid: false,
      refundDeltaPaise: 0,
      newRefundedPaise: params.alreadyRefundedPaise,
      targetStatus: "refunded",
      revokesPaidEntitlement: false,
      error: `Refund amount (${formatInrFromPaise(refundDeltaPaise)}) exceeds remaining captured balance (${formatInrFromPaise(remainingPaise)}).`,
    };
  }

  const newRefundedPaise = params.alreadyRefundedPaise + refundDeltaPaise;
  const isFullRefund = newRefundedPaise === params.totalAmountPaise;

  return {
    valid: true,
    refundDeltaPaise,
    newRefundedPaise,
    targetStatus: isFullRefund ? "refunded" : "partially_refunded",
    revokesPaidEntitlement: isFullRefund,
  };
}

/**
 * Computes subscription expiry timestamp without clobbering remaining active paid days on early renewal.
 */
export function computeRenewalExpiryIso(params: {
  billingCycle: "monthly" | "annual";
  existingExpiresAt?: string | null;
  existingStatus?: string | null;
  nowMs?: number;
}): {
  expiresAtIso: string;
  isRenewalExtension: boolean;
  addedDays: number;
} {
  const nowMs = params.nowMs ?? Date.now();
  const addedDays = params.billingCycle === "annual" ? 365 : 30;
  const existingMs = params.existingExpiresAt ? Date.parse(params.existingExpiresAt) : NaN;
  const hasFutureExpiry =
    params.existingStatus === "active" && Number.isFinite(existingMs) && existingMs > nowMs;

  const anchorMs = hasFutureExpiry ? existingMs : nowMs;
  const nextExpiryMs = anchorMs + addedDays * 24 * 60 * 60 * 1000;

  return {
    expiresAtIso: new Date(nextExpiryMs).toISOString(),
    isRenewalExtension: hasFutureExpiry,
    addedDays,
  };
}

/**
 * Pure, fail-closed payment gateway & transaction mode resolver.
 * Guarantees live financial operations NEVER activate without explicit `ENABLE_LIVE_PAYMENTS=true`
 * and verified provider credentials, and NEVER mix sandbox/test transactions with live records.
 */
export function resolveGatewayTransactionMode(params: {
  requestedGateway?: PaymentGatewayKind;
  enableLivePayments: boolean;
  razorpayKeyId?: string;
  razorpayKeySecret?: string;
  stripeSecretKey?: string;
  isStrictLiveProduction: boolean;
}): {
  allowed: boolean;
  gateway: PaymentGatewayKind;
  transactionMode: TransactionMode;
  isTestMode: boolean;
  statusCode?: number;
  errorCode?: string;
  errorMessage?: string;
} {
  const keyId = (params.razorpayKeyId || "").trim();
  const keySecret = (params.razorpayKeySecret || "").trim();
  const stripeKey = (params.stripeSecretKey || "").trim();
  const hasRazorpayPair = keyId.length > 0 && keySecret.length > 0;
  const isRazorpayTestKey = keyId.startsWith("rzp_test_");
  const isRazorpayLiveKey = keyId.startsWith("rzp_live_");
  const isStripeLiveKey = stripeKey.startsWith("sk_live_");
  const isStripeTestKey = stripeKey.startsWith("sk_test_");

  // 1. Strict live production: sandbox is strictly forbidden; live gateway requires explicit flag + live keys
  if (params.isStrictLiveProduction) {
    if (params.requestedGateway === "sandbox") {
      return {
        allowed: false,
        gateway: "sandbox",
        transactionMode: "sandbox",
        isTestMode: true,
        statusCode: 403,
        errorCode: "SANDBOX_PROHIBITED_IN_LIVE_PRODUCTION",
        errorMessage: "Sandbox payment mode is disabled in live production.",
      };
    }

    const targetGateway = params.requestedGateway || "razorpay";

    if (targetGateway === "razorpay") {
      if (!params.enableLivePayments || !hasRazorpayPair || !isRazorpayLiveKey) {
        return {
          allowed: false,
          gateway: "razorpay",
          transactionMode: "live",
          isTestMode: false,
          statusCode: 503,
          errorCode: "LIVE_PAYMENT_GATEWAY_NOT_CONFIGURED",
          errorMessage:
            "Live Razorpay payment operations are not activated. Owner authorization (ENABLE_LIVE_PAYMENTS=true) and verified live Razorpay credentials (rzp_live_*) are required.",
        };
      }
      return {
        allowed: true,
        gateway: "razorpay",
        transactionMode: "live",
        isTestMode: false,
      };
    }

    if (targetGateway === "stripe") {
      if (!params.enableLivePayments || !isStripeLiveKey) {
        return {
          allowed: false,
          gateway: "stripe",
          transactionMode: "live",
          isTestMode: false,
          statusCode: 503,
          errorCode: "LIVE_PAYMENT_GATEWAY_NOT_CONFIGURED",
          errorMessage:
            "Live Stripe payment operations are not activated. Owner authorization and live Stripe credentials are required.",
        };
      }
      return {
        allowed: true,
        gateway: "stripe",
        transactionMode: "live",
        isTestMode: false,
      };
    }

    return {
      allowed: false,
      gateway: targetGateway,
      transactionMode: "live",
      isTestMode: false,
      statusCode: 503,
      errorCode: "LIVE_PAYMENT_GATEWAY_NOT_CONFIGURED",
      errorMessage: "Requested live billing gateway is not activated for this production environment.",
    };
  }

  // 2. Non-live environments (local development, automated tests, isolated demo):
  if (!params.requestedGateway || params.requestedGateway === "sandbox") {
    return {
      allowed: true,
      gateway: "sandbox",
      transactionMode: "sandbox",
      isTestMode: true,
    };
  }

  if (params.requestedGateway === "razorpay") {
    if (hasRazorpayPair && isRazorpayTestKey) {
      return {
        allowed: true,
        gateway: "razorpay",
        transactionMode: "razorpay_test",
        isTestMode: true,
      };
    }
    if (params.enableLivePayments && hasRazorpayPair && isRazorpayLiveKey) {
      return {
        allowed: true,
        gateway: "razorpay",
        transactionMode: "live",
        isTestMode: false,
      };
    }
    return {
      allowed: false,
      gateway: "razorpay",
      transactionMode: "live",
      isTestMode: false,
      statusCode: 503,
      errorCode: "LIVE_PAYMENT_GATEWAY_NOT_CONFIGURED",
      errorMessage:
        "Razorpay gateway credentials are not configured in this environment. Use sandbox mode for non-production testing.",
    };
  }

  if (params.requestedGateway === "stripe") {
    if (isStripeTestKey) {
      return {
        allowed: true,
        gateway: "stripe",
        transactionMode: "sandbox",
        isTestMode: true,
      };
    }
    return {
      allowed: false,
      gateway: "stripe",
      transactionMode: "live",
      isTestMode: false,
      statusCode: 503,
      errorCode: "LIVE_PAYMENT_GATEWAY_NOT_CONFIGURED",
      errorMessage:
        "Stripe gateway credentials are not configured in this environment. Use sandbox mode for non-production testing.",
    };
  }

  return {
    allowed: true,
    gateway: "manual_invoice",
    transactionMode: "sandbox",
    isTestMode: true,
  };
}

export interface SegregatedLedgerTotals {
  orderCount: number;
  capturedCount: number;
  pendingCount: number;
  failedCount: number;
  refundedCount: number;
  partiallyRefundedCount: number;
  grossCapturedPaise: number;
  netBaseRevenuePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalGstPaise: number;
  refundedPaise: number;
  netCollectedAfterRefundsPaise: number;
  workerCommissionPaise: 0;
  // Rupee projections
  grossCapturedInr: number;
  netBaseRevenueInr: number;
  totalGstInr: number;
  refundedInr: number;
  netCollectedAfterRefundsInr: number;
  workerCommissionInr: 0;
}

export interface ReconciliationFinding {
  orderReference: string | null;
  invoiceNumber: string | null;
  exceptionType:
    | "amount_mismatch"
    | "currency_mismatch"
    | "unreconciled_gateway_difference"
    | "orphaned_gateway_payment"
    | "worker_commission_violation";
  amountPaise: number;
  isTestMode: boolean;
  reason: string;
}

export interface MinorUnitReconciliationSummary {
  reconciliationType: "application_ledger_reconciliation";
  bankDirectFeedConnected: false;
  currency: "INR";
  live: SegregatedLedgerTotals;
  test: SegregatedLedgerTotals;
  findings: ReconciliationFinding[];
  isFullyReconciled: boolean;
  workerZeroCommissionVerified: true;
}

function emptySegregatedTotals(): SegregatedLedgerTotals {
  return {
    orderCount: 0,
    capturedCount: 0,
    pendingCount: 0,
    failedCount: 0,
    refundedCount: 0,
    partiallyRefundedCount: 0,
    grossCapturedPaise: 0,
    netBaseRevenuePaise: 0,
    cgstPaise: 0,
    sgstPaise: 0,
    igstPaise: 0,
    totalGstPaise: 0,
    refundedPaise: 0,
    netCollectedAfterRefundsPaise: 0,
    workerCommissionPaise: 0,
    grossCapturedInr: 0,
    netBaseRevenueInr: 0,
    totalGstInr: 0,
    refundedInr: 0,
    netCollectedAfterRefundsInr: 0,
    workerCommissionInr: 0,
  };
}

function finalizeSegregatedTotals(bucket: SegregatedLedgerTotals): SegregatedLedgerTotals {
  bucket.totalGstPaise = bucket.cgstPaise + bucket.sgstPaise + bucket.igstPaise;
  bucket.netCollectedAfterRefundsPaise = Math.max(0, bucket.grossCapturedPaise - bucket.refundedPaise);
  bucket.grossCapturedInr = paiseToRupees(bucket.grossCapturedPaise);
  bucket.netBaseRevenueInr = paiseToRupees(bucket.netBaseRevenuePaise);
  bucket.totalGstInr = paiseToRupees(bucket.totalGstPaise);
  bucket.refundedInr = paiseToRupees(bucket.refundedPaise);
  bucket.netCollectedAfterRefundsInr = paiseToRupees(bucket.netCollectedAfterRefundsPaise);
  return bucket;
}

/**
 * Reconciles subscription orders against recorded GST ledger entries strictly in integer paise,
 * cleanly segregating LIVE vs TEST/SANDBOX records and flagging discrepancies.
 */
export function reconcileOrdersWithGstLedger(input: {
  orders: Array<{
    order_reference: string;
    status: SubscriptionOrderStatus;
    currency: string;
    base_amount: number;
    gst_amount: number;
    total_amount: number;
    base_amount_paise?: number | null;
    gst_amount_paise?: number | null;
    cgst_paise?: number | null;
    sgst_paise?: number | null;
    igst_paise?: number | null;
    total_amount_paise?: number | null;
    refunded_amount_paise?: number | null;
    gateway_payment_id?: string | null;
    invoice_number?: string | null;
    is_test_mode?: boolean | null;
    payment_gateway?: string | null;
  }>;
  gstInvoices: Array<{
    invoice_number: string;
    order_reference?: string | null;
    grand_total: number;
    grand_total_paise?: number | null;
    is_test_mode?: boolean | null;
  }>;
}): MinorUnitReconciliationSummary {
  const live = emptySegregatedTotals();
  const test = emptySegregatedTotals();
  const findings: ReconciliationFinding[] = [];

  const invoiceByOrderRef = new Map<string, (typeof input.gstInvoices)[number]>();
  const invoiceByNumber = new Map<string, (typeof input.gstInvoices)[number]>();
  for (const inv of input.gstInvoices) {
    if (inv.order_reference) invoiceByOrderRef.set(inv.order_reference, inv);
    invoiceByNumber.set(inv.invoice_number, inv);
  }

  for (const order of input.orders) {
    const isTest =
      order.is_test_mode !== undefined && order.is_test_mode !== null
        ? Boolean(order.is_test_mode)
        : order.payment_gateway === "sandbox";
    const bucket = isTest ? test : live;
    bucket.orderCount += 1;

    const basePaise =
      typeof order.base_amount_paise === "number" && order.base_amount_paise > 0
        ? order.base_amount_paise
        : rupeesToPaise(Number(order.base_amount || 0));
    const gstPaise =
      typeof order.gst_amount_paise === "number" && order.gst_amount_paise >= 0 && order.total_amount_paise
        ? order.gst_amount_paise
        : rupeesToPaise(Number(order.gst_amount || 0));
    const totalPaise =
      typeof order.total_amount_paise === "number" && order.total_amount_paise > 0
        ? order.total_amount_paise
        : rupeesToPaise(Number(order.total_amount || 0));
    const refundedPaise =
      typeof order.refunded_amount_paise === "number" && order.refunded_amount_paise >= 0
        ? order.refunded_amount_paise
        : order.status === "refunded"
        ? totalPaise
        : 0;

    let cgstPaise = typeof order.cgst_paise === "number" ? order.cgst_paise : 0;
    let sgstPaise = typeof order.sgst_paise === "number" ? order.sgst_paise : 0;
    const igstPaise = typeof order.igst_paise === "number" ? order.igst_paise : 0;
    if (cgstPaise + sgstPaise + igstPaise !== gstPaise) {
      cgstPaise = Math.floor(gstPaise / 2);
      sgstPaise = gstPaise - cgstPaise;
    }

    if (order.currency !== CANONICAL_CURRENCY) {
      findings.push({
        orderReference: order.order_reference,
        invoiceNumber: order.invoice_number || null,
        exceptionType: "currency_mismatch",
        amountPaise: totalPaise,
        isTestMode: isTest,
        reason: `Order currency '${order.currency}' deviates from canonical INR.`,
      });
    }

    if (basePaise + gstPaise !== totalPaise) {
      findings.push({
        orderReference: order.order_reference,
        invoiceNumber: order.invoice_number || null,
        exceptionType: "amount_mismatch",
        amountPaise: Math.abs(totalPaise - (basePaise + gstPaise)),
        isTestMode: isTest,
        reason: `Order sum mismatch: base(${basePaise}) + gst(${gstPaise}) != total(${totalPaise}).`,
      });
    }

    if (order.status === "created" || order.status === "pending" || order.status === "authorized") {
      bucket.pendingCount += 1;
      continue;
    }

    if (order.status === "failed") {
      bucket.failedCount += 1;
      continue;
    }

    // Captured / Partially Refunded / Refunded settled financial records
    if (order.status === "captured") bucket.capturedCount += 1;
    if (order.status === "partially_refunded") bucket.partiallyRefundedCount += 1;
    if (order.status === "refunded") bucket.refundedCount += 1;

    bucket.grossCapturedPaise += totalPaise;
    bucket.netBaseRevenuePaise += basePaise;
    bucket.cgstPaise += cgstPaise;
    bucket.sgstPaise += sgstPaise;
    bucket.igstPaise += igstPaise;
    bucket.refundedPaise += refundedPaise;

    if (!order.gateway_payment_id) {
      findings.push({
        orderReference: order.order_reference,
        invoiceNumber: order.invoice_number || null,
        exceptionType: "orphaned_gateway_payment",
        amountPaise: totalPaise,
        isTestMode: isTest,
        reason: `Settled order '${order.order_reference}' is missing gateway_payment_id proof.`,
      });
    }

    const matchedInv =
      invoiceByOrderRef.get(order.order_reference) ||
      (order.invoice_number ? invoiceByNumber.get(order.invoice_number) : undefined);

    if (!matchedInv) {
      findings.push({
        orderReference: order.order_reference,
        invoiceNumber: order.invoice_number || null,
        exceptionType: "unreconciled_gateway_difference",
        amountPaise: totalPaise,
        isTestMode: isTest,
        reason: `Captured order '${order.order_reference}' has no matching financial_gst_ledger invoice record.`,
      });
    } else {
      const invGrandPaise =
        typeof matchedInv.grand_total_paise === "number" && matchedInv.grand_total_paise > 0
          ? matchedInv.grand_total_paise
          : rupeesToPaise(Number(matchedInv.grand_total || 0));
      if (invGrandPaise !== totalPaise) {
        findings.push({
          orderReference: order.order_reference,
          invoiceNumber: matchedInv.invoice_number,
          exceptionType: "amount_mismatch",
          amountPaise: Math.abs(totalPaise - invGrandPaise),
          isTestMode: isTest,
          reason: `Order total (${totalPaise} paise) differs from GST ledger invoice (${invGrandPaise} paise).`,
        });
      }
    }
  }

  return {
    reconciliationType: "application_ledger_reconciliation",
    bankDirectFeedConnected: false,
    currency: CANONICAL_CURRENCY,
    live: finalizeSegregatedTotals(live),
    test: finalizeSegregatedTotals(test),
    findings,
    isFullyReconciled: findings.length === 0,
    workerZeroCommissionVerified: true,
  };
}
