/**
 * KAAMSETU 2.0 — Phase 17 Automated Test Suite
 * Payments, Billing & Financial Integrity
 */

import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import {
  assertExactPaymentAmountAndCurrency,
  assertFullWageDisbursementPaise,
  assertValidOrderTransition,
  assertWorkerZeroCommissionPaise,
  calculateMinorUnitGstBreakdown,
  computeRenewalExpiryIso,
  formatInrFromPaise,
  paiseToRupees,
  reconcileOrdersWithGstLedger,
  resolveGatewayTransactionMode,
  resolveIndianGstStateCode,
  rupeesToPaise,
  validateRefundAmountPaise,
} from "../src/server/domain/financial-rules";
import { calculateBillingBreakdown } from "../src/lib/config/pricing-plans";
import {
  buildOrderInvoiceDocument,
  cancelContractorSubscription,
  createSubscriptionOrder,
  getFinancialReconciliationReport,
  getPaymentSecret,
  processPaymentWebhookEvent,
  processSubscriptionRefund,
  renderInvoiceHtml,
  verifyAndCapturePayment,
  verifyWebhookReplayDefense,
  verifyWebhookSignature,
} from "../src/lib/billing/payment-service";
import { localDemoStore } from "../src/lib/demo/local-demo-store";
import { reconcileFinancialTransactions } from "../src/lib/billing/financial-audit-service";
import { calculateGstInvoice } from "../src/lib/billing/financial-reconciliation-service";

function seedContractorOrg(id: string, companyName: string, state = "Assam", gstin: string | null = null) {
  const nowIso = new Date().toISOString();
  return localDemoStore.saveContractorOrg({
    id,
    owner_id: `owner-${id}`,
    company_name: companyName,
    gstin,
    business_type: "proprietorship",
    operating_city: state === "Meghalaya" ? "Shillong" : "Guwahati",
    operating_state: state,
    subscription_tier: "starter",
    max_roster_workers: 5,
    subscription_status: "active",
    subscription_expires_at: null,
    created_at: nowIso,
    updated_at: nowIso,
  });
}

test("1. Exact integer minor-unit (paise) currency & GST math eliminates float drift", () => {
  // Classic IEEE-754 float traps
  assert.equal(rupeesToPaise(19.99), 1999);
  assert.equal(rupeesToPaise(0.1) + rupeesToPaise(0.2), 30);
  assert.equal(paiseToRupees(30), 0.3);
  assert.equal(formatInrFromPaise(117882), "₹1,178.82");

  // Pro Monthly Assam intra-state (18 -> 18): ₹999 base + ₹179.82 GST (₹89.91 CGST + ₹89.91 SGST) = ₹1,178.82
  const intra = calculateBillingBreakdown("pro", "monthly", "18");
  assert.equal(intra.baseAmountPaise, 99900);
  assert.equal(intra.gstAmountPaise, 17982);
  assert.equal(intra.cgstPaise, 8991);
  assert.equal(intra.sgstPaise, 8991);
  assert.equal(intra.igstPaise, 0);
  assert.equal(intra.totalAmountPaise, 117882);
  assert.equal(intra.totalAmount, 1178.82);
  assert.equal(intra.isInterstate, false);

  // Business Annual Meghalaya inter-state (17 -> 18): ₹29,990 base + 18% IGST = ₹35,388.20
  const inter = calculateBillingBreakdown("business", "annual", "17");
  assert.equal(inter.baseAmountPaise, 2999000);
  assert.equal(inter.gstAmountPaise, 539820);
  assert.equal(inter.cgstPaise, 0);
  assert.equal(inter.sgstPaise, 0);
  assert.equal(inter.igstPaise, 539820);
  assert.equal(inter.totalAmountPaise, 3538820);
  assert.equal(inter.discountAmountPaise, 599800);
  assert.equal(inter.isInterstate, true);

  // Odd-paise GST splits cleanly without losing 1 paise (base 105 paise -> 18% = 19 paise -> CGST 9 + SGST 10 = 19)
  const odd = calculateMinorUnitGstBreakdown({ baseAmountPaise: 105, contractorStateCode: "18" });
  assert.equal(odd.gstAmountPaise, 19);
  assert.equal(odd.cgstPaise + odd.sgstPaise, odd.gstAmountPaise);
  assert.equal(odd.totalAmountPaise, 124);

  // State code resolution from GSTIN or state name
  assert.equal(resolveIndianGstStateCode({ gstin: "17ABCDE1234F1Z5" }), "17");
  assert.equal(resolveIndianGstStateCode({ stateName: "Meghalaya" }), "17");
  assert.equal(resolveIndianGstStateCode({ stateName: "Assam" }), "18");

  // Backward-compatible calculateGstInvoice & reconcileFinancialTransactions use exact paise
  const gstInv = calculateGstInvoice({
    organizationId: "org-math",
    taxableAmount: 999,
    contractorStateCode: "18",
    isTestMode: true,
  });
  assert.equal(gstInv.grandTotalPaise, 117882);
  assert.equal(gstInv.cgstPaise + gstInv.sgstPaise, 17982);

  const recTx = reconcileFinancialTransactions([
    { id: "t1", type: "subscription", baseAmount: 999, cgst: 89.91, sgst: 89.91, igst: 0, status: "paid" },
    { id: "t2", type: "one_time_fee", baseAmount: 500, cgst: 45, sgst: 45, igst: 0, status: "paid" },
  ]);
  assert.equal(recTx.grossCollectionsPaise, 176882);
  assert.equal(recTx.activeRecurringMrrPaise, 99900);
  assert.equal(recTx.annualRecurringRevenuePaise, 1198800); // Strictly MRR * 12 (excludes one-time fee)
  assert.equal(recTx.workerCommissionPaise, 0);
});

test("2. Permanent zero-commission & full artisan wage disbursement invariants fail closed", () => {
  assert.doesNotThrow(() => assertWorkerZeroCommissionPaise(0));
  assert.throws(() => assertWorkerZeroCommissionPaise(1), /CONSTITUTIONAL_COMMISSION_VIOLATION/);
  assert.throws(() => assertWorkerZeroCommissionPaise(-50), /CONSTITUTIONAL_COMMISSION_VIOLATION/);

  assert.doesNotThrow(() =>
    assertFullWageDisbursementPaise({
      declaredAmountPaise: 150000,
      actualPayoutPaise: 150000,
      platformCommissionPaise: 0,
    })
  );

  // Any wage deduction or non-zero commission is blocked
  assert.throws(
    () =>
      assertFullWageDisbursementPaise({
        declaredAmountPaise: 150000,
        actualPayoutPaise: 145000,
        platformCommissionPaise: 0,
      }),
    /CONSTITUTIONAL_WAGE_DEDUCTION_BLOCKED/
  );
  assert.throws(
    () =>
      assertFullWageDisbursementPaise({
        declaredAmountPaise: 150000,
        actualPayoutPaise: 150000,
        platformCommissionPaise: 100,
      }),
    /CONSTITUTIONAL_COMMISSION_VIOLATION/
  );
});

test("3. Fail-closed live gateway authorization prevents unapproved live billing & fake Razorpay orders", () => {
  // Strict live production without ENABLE_LIVE_PAYMENTS=true -> 503 fail closed
  const prodDisabled = resolveGatewayTransactionMode({
    requestedGateway: "razorpay",
    enableLivePayments: false,
    razorpayKeyId: "rzp_live_123456",
    razorpayKeySecret: "secret_live_123456",
    isStrictLiveProduction: true,
  });
  assert.equal(prodDisabled.allowed, false);
  assert.equal(prodDisabled.statusCode, 503);
  assert.equal(prodDisabled.errorCode, "LIVE_PAYMENT_GATEWAY_NOT_CONFIGURED");

  // Strict live production with rzp_test_* key -> 503 fail closed (test keys prohibited in live prod)
  const prodTestKey = resolveGatewayTransactionMode({
    requestedGateway: "razorpay",
    enableLivePayments: true,
    razorpayKeyId: "rzp_test_123456",
    razorpayKeySecret: "secret_test_123456",
    isStrictLiveProduction: true,
  });
  assert.equal(prodTestKey.allowed, false);
  assert.equal(prodTestKey.statusCode, 503);

  // Strict live production requesting sandbox -> 403 prohibited
  const prodSandbox = resolveGatewayTransactionMode({
    requestedGateway: "sandbox",
    enableLivePayments: false,
    isStrictLiveProduction: true,
  });
  assert.equal(prodSandbox.allowed, false);
  assert.equal(prodSandbox.statusCode, 403);

  // Strict live production WITH explicit flag + rzp_live_* credentials -> allowed & tagged live
  const prodAuthorized = resolveGatewayTransactionMode({
    requestedGateway: "razorpay",
    enableLivePayments: true,
    razorpayKeyId: "rzp_live_authorized",
    razorpayKeySecret: "secret_live_authorized",
    isStrictLiveProduction: true,
  });
  assert.equal(prodAuthorized.allowed, true);
  assert.equal(prodAuthorized.transactionMode, "live");
  assert.equal(prodAuthorized.isTestMode, false);

  // Dev/Demo with rzp_test_* key -> tagged razorpay_test, isTestMode=true
  const devRazorpayTest = resolveGatewayTransactionMode({
    requestedGateway: "razorpay",
    enableLivePayments: false,
    razorpayKeyId: "rzp_test_sandbox",
    razorpayKeySecret: "secret_test_sandbox",
    isStrictLiveProduction: false,
  });
  assert.equal(devRazorpayTest.allowed, true);
  assert.equal(devRazorpayTest.transactionMode, "razorpay_test");
  assert.equal(devRazorpayTest.isTestMode, true);

  // Dev/Demo requesting razorpay WITHOUT credentials -> fails closed 503 (never synthesizes fake live order)
  const devMissingCreds = resolveGatewayTransactionMode({
    requestedGateway: "razorpay",
    enableLivePayments: false,
    isStrictLiveProduction: false,
  });
  assert.equal(devMissingCreds.allowed, false);
  assert.equal(devMissingCreds.statusCode, 503);
});

test("4. Order idempotency, server-side amount/currency/ownership/signature verification & duplicate-charge defense", async () => {
  const orgA = seedContractorOrg("org-p17-alpha", "Guwahati Solar Works", "Assam");
  const orgB = seedContractorOrg("org-p17-beta", "Shillong Stone Craft", "Meghalaya", "17ABCDE1234F1Z5");

  // Explicit consent required
  await assert.rejects(
    () =>
      createSubscriptionOrder({
        organizationId: orgA.id,
        tier: "pro",
        cycle: "monthly",
        customerConsentAgreed: false,
      }),
    /consent/i
  );

  // Idempotent order creation returns exact same order on repeat key
  const idemKey = `idem-p17-${crypto.randomBytes(4).toString("hex")}`;
  const first = await createSubscriptionOrder({
    organizationId: orgA.id,
    tier: "pro",
    cycle: "monthly",
    idempotencyKey: idemKey,
    customerConsentAgreed: true,
  });
  const second = await createSubscriptionOrder({
    organizationId: orgA.id,
    tier: "pro",
    cycle: "monthly",
    idempotencyKey: idemKey,
    customerConsentAgreed: true,
  });
  assert.equal(first.idempotentReplay, false);
  assert.equal(second.idempotentReplay, true);
  assert.equal(second.order.order_reference, first.order.order_reference);
  assert.equal(first.order.total_amount_paise, 117882);
  assert.equal(first.order.is_test_mode, true);
  assert.equal(first.order.transaction_mode, "sandbox");

  // Unpaid order MUST NOT produce a tax invoice (409)
  await assert.rejects(
    () =>
      buildOrderInvoiceDocument({
        orderReference: first.order.order_reference,
        requesterOrganizationId: orgA.id,
      }),
    (err: any) => err?.statusCode === 409
  );

  // Cross-organization verify attempt blocked (403)
  const crossOrg = await verifyAndCapturePayment({
    organizationId: orgB.id,
    orderReference: first.order.order_reference,
    gatewayOrderId: first.order.gateway_order_id!,
    gatewayPaymentId: "pay_cross_org_hijack",
    sandboxSimulateCapture: true,
  });
  assert.equal(crossOrg.isVerified, false);
  assert.equal(crossOrg.statusCode, 403);

  // Tampered amount (1 paise short) rejected (400) & entitlements stay Starter
  const tamperedAmount = await verifyAndCapturePayment({
    organizationId: orgA.id,
    orderReference: first.order.order_reference,
    gatewayOrderId: first.order.gateway_order_id!,
    gatewayPaymentId: "pay_tampered_amount",
    amountPaise: 117881,
    currency: "INR",
    sandboxSimulateCapture: true,
  });
  assert.equal(tamperedAmount.isVerified, false);
  assert.equal(tamperedAmount.statusCode, 400);
  assert.equal(localDemoStore.findContractorOrgById(orgA.id)?.subscription_tier, "starter");

  // Non-INR currency rejected (400)
  const badCurrency = await verifyAndCapturePayment({
    organizationId: orgA.id,
    orderReference: first.order.order_reference,
    gatewayOrderId: first.order.gateway_order_id!,
    gatewayPaymentId: "pay_usd_attempt",
    amountPaise: 117882,
    currency: "USD",
    sandboxSimulateCapture: true,
  });
  assert.equal(badCurrency.isVerified, false);
  assert.equal(badCurrency.statusCode, 400);

  // Valid verified capture activates Pro entitlements, writes GST ledger & issues invoice
  const uniquePayId = `pay_p17_ok_${crypto.randomBytes(4).toString("hex")}`;
  const captured = await verifyAndCapturePayment({
    organizationId: orgA.id,
    orderReference: first.order.order_reference,
    gatewayOrderId: first.order.gateway_order_id!,
    gatewayPaymentId: uniquePayId,
    amountPaise: 117882,
    currency: "INR",
    sandboxSimulateCapture: true,
  });
  assert.equal(captured.isVerified, true);
  assert.equal(captured.alreadyCaptured, false);
  assert.equal(captured.order?.status, "captured");
  assert.ok(captured.invoiceNumber?.startsWith("KST-TEST-INV-"));
  assert.equal(captured.organization?.subscription_tier, "pro");
  assert.equal(captured.organization?.max_roster_workers, 25);

  const firstExpiry = captured.organization?.subscription_expires_at;

  // Idempotent re-verify of same order with same payment ID does NOT double-extend expiry
  const idempotentCapture = await verifyAndCapturePayment({
    organizationId: orgA.id,
    orderReference: first.order.order_reference,
    gatewayOrderId: first.order.gateway_order_id!,
    gatewayPaymentId: uniquePayId,
    amountPaise: 117882,
    currency: "INR",
    sandboxSimulateCapture: true,
  });
  assert.equal(idempotentCapture.isVerified, true);
  assert.equal(idempotentCapture.alreadyCaptured, true);
  assert.equal(idempotentCapture.organization?.subscription_expires_at, firstExpiry);

  // Replaying same gatewayPaymentId on a second order MUST FAIL (409 duplicate charge defense)
  const orgBOrder = await createSubscriptionOrder({
    organizationId: orgB.id,
    tier: "pro",
    cycle: "monthly",
    customerConsentAgreed: true,
  });
  // Org B is in Meghalaya (17) -> IGST 18%
  assert.equal(orgBOrder.order.igst_paise, 17982);
  assert.equal(orgBOrder.order.cgst_paise, 0);

  const replayPay = await verifyAndCapturePayment({
    organizationId: orgB.id,
    orderReference: orgBOrder.order.order_reference,
    gatewayOrderId: orgBOrder.order.gateway_order_id!,
    gatewayPaymentId: uniquePayId,
    amountPaise: 117882,
    currency: "INR",
    sandboxSimulateCapture: true,
  });
  assert.equal(replayPay.isVerified, false);
  assert.equal(replayPay.statusCode, 409);

  // Forged signature marks order failed & never upgrades org B
  const forged = await verifyAndCapturePayment({
    organizationId: orgB.id,
    orderReference: orgBOrder.order.order_reference,
    gatewayOrderId: orgBOrder.order.gateway_order_id!,
    gatewayPaymentId: `pay_forged_${crypto.randomBytes(4).toString("hex")}`,
    gatewaySignature: "deadbeef".repeat(8),
  });
  assert.equal(forged.isVerified, false);
  assert.equal(forged.order?.status, "failed");
  assert.equal(localDemoStore.findContractorOrgById(orgB.id)?.subscription_tier, "starter");
});

test("5. Early renewal extends existing expiry rather than discarding remaining paid days", () => {
  const nowMs = Date.UTC(2026, 11, 27, 12, 0, 0);
  const existingExpiresAt = new Date(nowMs + 15 * 24 * 3600 * 1000).toISOString(); // 15 days left
  const renewal = computeRenewalExpiryIso({
    billingCycle: "monthly",
    existingExpiresAt,
    existingStatus: "active",
    nowMs,
  });
  assert.equal(renewal.isRenewalExtension, true);
  assert.equal(renewal.addedDays, 30);
  const remainingDaysAfter = Math.round(
    (Date.parse(renewal.expiresAtIso) - nowMs) / (24 * 3600 * 1000)
  );
  assert.equal(remainingDaysAfter, 45);
});

test("6. Webhook signature rotation, replay defense, event-ID idempotency & full lifecycle transitions", async () => {
  const orgW = seedContractorOrg("org-p17-webhook", "Kamrup Electrical EPC", "Assam");
  const { order } = await createSubscriptionOrder({
    organizationId: orgW.id,
    tier: "business",
    cycle: "monthly",
    customerConsentAgreed: true,
  });

  // Signature validation + zero-downtime key rotation
  const rawBody = JSON.stringify({ id: "evt_sig_test", event: "payment.captured" });
  const prevSecret = "old-webhook-secret-key-rotation-32bytes-min";
  process.env.RAZORPAY_WEBHOOK_SECRET_PREVIOUS = prevSecret;
  const sigFromPrev = crypto.createHmac("sha256", prevSecret).update(rawBody).digest("hex");
  assert.equal(verifyWebhookSignature(rawBody, sigFromPrev).isValid, true);
  assert.equal(verifyWebhookSignature(rawBody, "0".repeat(64)).isValid, false);
  delete process.env.RAZORPAY_WEBHOOK_SECRET_PREVIOUS;

  // Replay window defense rejects >300s old timestamp
  const staleTs = Math.floor(Date.now() / 1000) - 600;
  assert.equal(verifyWebhookReplayDefense(staleTs, 300).isValid, false);
  assert.equal(verifyWebhookReplayDefense(Math.floor(Date.now() / 1000), 300).isValid, true);

  // Pending -> Authorized -> Captured -> Duplicate Ignored -> Refunded (revokes entitlement!)
  const pendingRes = await processPaymentWebhookEvent({
    eventId: `evt_pend_${order.order_reference}`,
    eventType: "payment.pending",
    gateway: "razorpay",
    payload: { order_reference: order.order_reference, amount: order.total_amount_paise, currency: "INR" },
  });
  assert.equal(pendingRes.success, true);
  assert.equal(pendingRes.order?.status, "pending");

  const authRes = await processPaymentWebhookEvent({
    eventId: `evt_auth_${order.order_reference}`,
    eventType: "payment.authorized",
    gateway: "razorpay",
    payload: { order_reference: order.order_reference, amount: order.total_amount_paise, currency: "INR" },
  });
  assert.equal(authRes.success, true);
  assert.equal(authRes.order?.status, "authorized");
  // Authorized does NOT unlock Business tier yet
  assert.equal(localDemoStore.findContractorOrgById(orgW.id)?.subscription_tier, "starter");

  // Tampered webhook amount rejected (400)
  const badAmtWh = await processPaymentWebhookEvent({
    eventId: `evt_badamt_${order.order_reference}`,
    eventType: "payment.captured",
    gateway: "razorpay",
    payload: {
      order_reference: order.order_reference,
      order_id: order.gateway_order_id,
      payment_id: `pay_wh_bad_${crypto.randomBytes(3).toString("hex")}`,
      amount: 100, // tampered!
      currency: "INR",
    },
  });
  assert.equal(badAmtWh.success, false);
  assert.equal(badAmtWh.statusCode, 400);

  // Legitimate capture webhook activates Business tier (100 workers)
  const payId = `pay_wh_ok_${crypto.randomBytes(4).toString("hex")}`;
  const sig = crypto
    .createHmac("sha256", getPaymentSecret())
    .update(`${order.gateway_order_id}|${payId}`)
    .digest("hex");
  const capEvtId = `evt_cap_${order.order_reference}`;
  const capRes = await processPaymentWebhookEvent({
    eventId: capEvtId,
    eventType: "payment.captured",
    gateway: "razorpay",
    payload: {
      order_reference: order.order_reference,
      order_id: order.gateway_order_id,
      payment_id: payId,
      signature: sig,
      amount: order.total_amount_paise,
      currency: "INR",
    },
  });
  assert.equal(capRes.success, true);
  assert.equal(capRes.duplicate, false);
  assert.equal(capRes.order?.status, "captured");
  assert.equal(capRes.organization?.subscription_tier, "business");
  assert.equal(capRes.organization?.max_roster_workers, 100);

  // Replaying same webhook eventId is idempotently ignored in sandbox mode too!
  const dupRes = await processPaymentWebhookEvent({
    eventId: capEvtId,
    eventType: "payment.captured",
    gateway: "razorpay",
    payload: { order_reference: order.order_reference },
  });
  assert.equal(dupRes.success, true);
  assert.equal(dupRes.duplicate, true);

  // Webhook refund.processed revokes paid entitlements back to Starter
  const refRes = await processPaymentWebhookEvent({
    eventId: `evt_ref_${order.order_reference}`,
    eventType: "refund.processed",
    gateway: "razorpay",
    payload: {
      order_reference: order.order_reference,
      amount: order.total_amount_paise,
      currency: "INR",
    },
  });
  assert.equal(refRes.success, true);
  assert.equal(refRes.order?.status, "refunded");
  assert.equal(refRes.organization?.subscription_tier, "starter");
  assert.equal(refRes.organization?.max_roster_workers, 5);
});

test("7. Partial & full refunds, credit notes, GST invoices (JSON & HTML), and cross-org invoice isolation", async () => {
  const orgR = seedContractorOrg("org-p17-refund", "Dispur Steel & Wiring", "Assam");
  const orgOther = seedContractorOrg("org-p17-other", "Other Org", "Assam");

  const { order } = await createSubscriptionOrder({
    organizationId: orgR.id,
    tier: "pro",
    cycle: "monthly",
    customerConsentAgreed: true,
  });

  await verifyAndCapturePayment({
    organizationId: orgR.id,
    orderReference: order.order_reference,
    gatewayOrderId: order.gateway_order_id!,
    gatewayPaymentId: `pay_ref_flow_${crypto.randomBytes(4).toString("hex")}`,
    amountPaise: 117882,
    currency: "INR",
    sandboxSimulateCapture: true,
  });

  // Cross-org invoice read blocked (403)
  await assert.rejects(
    () =>
      buildOrderInvoiceDocument({
        orderReference: order.order_reference,
        requesterOrganizationId: orgOther.id,
      }),
    (err: any) => err?.statusCode === 403
  );

  // Invoice JSON & printable HTML render exact paise totals + explicit SANDBOX watermark + ₹0.00 worker notice
  const doc = await buildOrderInvoiceDocument({
    orderReference: order.order_reference,
    requesterOrganizationId: orgR.id,
  });
  assert.equal(doc.isTestMode, true);
  assert.equal(doc.taxSummary.grandTotalPaise, 117882);
  assert.equal(doc.taxSummary.cgstPaise, 8991);
  assert.equal(doc.taxSummary.sgstPaise, 8991);
  assert.equal(doc.supplier.sacCode, "998313");
  assert.match(doc.documentLabel, /SANDBOX/i);

  const html = renderInvoiceHtml(doc);
  assert.match(html, /TEST \/ SANDBOX TRANSACTION/);
  assert.match(html, /₹1,178\.82/);
  assert.match(html, /₹0\.00 \(0\.00%\) commission on worker wages/);

  // Partial refund keeps remaining balance intact and marks order partially_refunded
  const partial = await processSubscriptionRefund({
    orderReference: order.order_reference,
    organizationId: orgR.id,
    refundAmountPaise: 50000,
    reason: "Pro-rata partial adjustment",
    allowSandboxOwnerRefund: true,
  });
  assert.equal(partial.order.status, "partially_refunded");
  assert.equal(partial.totalRefundedPaise, 50000);
  assert.equal(partial.entitlementsRevoked, false);
  assert.ok(partial.creditNoteNumber.startsWith("KST-TEST-CN-"));

  // Over-refund attempt rejected (409)
  await assert.rejects(
    () =>
      processSubscriptionRefund({
        orderReference: order.order_reference,
        organizationId: orgR.id,
        refundAmountPaise: 90000, // exceeds remaining 67882
        reason: "Over-refund attempt",
        allowSandboxOwnerRefund: true,
      }),
    (err: any) => err?.statusCode === 409
  );

  // Remaining full refund revokes paid entitlements back to Starter
  const remainder = await processSubscriptionRefund({
    orderReference: order.order_reference,
    organizationId: orgR.id,
    refundAmountPaise: 67882,
    reason: "Complete remaining refund",
    allowSandboxOwnerRefund: true,
  });
  assert.equal(remainder.order.status, "refunded");
  assert.equal(remainder.totalRefundedPaise, 117882);
  assert.equal(remainder.entitlementsRevoked, true);
  assert.equal(remainder.organization?.subscription_tier, "starter");

  // Adjusted invoice displays credit note & net ₹0.00 settled
  const adjustedDoc = await buildOrderInvoiceDocument({
    orderReference: order.order_reference,
    requesterOrganizationId: orgR.id,
  });
  assert.equal(adjustedDoc.documentType, "CREDIT_NOTE_ADJUSTED_INVOICE");
  assert.equal(adjustedDoc.taxSummary.netPayableAfterRefundPaise, 0);
  assert.equal(adjustedDoc.creditNoteNumber, remainder.creditNoteNumber);

  // Cancel helper cleanly keeps starter & writes audit event
  const cancelledOrg = await cancelContractorSubscription(orgR.id, "owner-org-p17-refund");
  assert.equal(cancelledOrg.subscription_tier, "starter");
  assert.equal(cancelledOrg.subscription_status, "cancelled");
});

test("8. Segregated Live vs Test reconciliation detects discrepancies and verifies ₹0.00 worker commission", async () => {
  const orgRec = seedContractorOrg("org-p17-reconcile", "Brahmaputra Infra Guild", "Assam");
  const { order } = await createSubscriptionOrder({
    organizationId: orgRec.id,
    tier: "pro",
    cycle: "monthly",
    customerConsentAgreed: true,
  });
  await verifyAndCapturePayment({
    organizationId: orgRec.id,
    orderReference: order.order_reference,
    gatewayOrderId: order.gateway_order_id!,
    gatewayPaymentId: `pay_rec_${crypto.randomBytes(4).toString("hex")}`,
    amountPaise: 117882,
    currency: "INR",
    sandboxSimulateCapture: true,
  });

  const report = await getFinancialReconciliationReport({
    organizationId: orgRec.id,
    persistFindings: true,
    actorRole: "contractor",
  });

  // Live ledger stays strictly 0; sandbox test ledger records exact 117882 paise
  assert.equal(report.summary.live.orderCount, 0);
  assert.equal(report.summary.live.grossCapturedPaise, 0);
  assert.equal(report.summary.test.capturedCount, 1);
  assert.equal(report.summary.test.grossCapturedPaise, 117882);
  assert.equal(report.summary.test.workerCommissionPaise, 0);
  assert.equal(report.summary.isFullyReconciled, true);
  assert.ok(report.recentAuditEvents.length >= 2);

  // Pure reconciliation detects missing GST invoice discrepancy accurately
  const mismatched = reconcileOrdersWithGstLedger({
    orders: [
      {
        order_reference: "ORD-UNMATCHED-1",
        status: "captured",
        currency: "INR",
        base_amount: 999,
        gst_amount: 179.82,
        total_amount: 1178.82,
        base_amount_paise: 99900,
        gst_amount_paise: 17982,
        cgst_paise: 8991,
        sgst_paise: 8991,
        igst_paise: 0,
        total_amount_paise: 117882,
        refunded_amount_paise: 0,
        gateway_payment_id: "pay_orphan_check",
        is_test_mode: false,
      },
    ],
    gstInvoices: [],
  });
  assert.equal(mismatched.isFullyReconciled, false);
  assert.equal(mismatched.findings.length, 1);
  assert.equal(mismatched.findings[0].exceptionType, "unreconciled_gateway_difference");
  assert.equal(mismatched.live.grossCapturedPaise, 117882);
  assert.equal(mismatched.test.grossCapturedPaise, 0);

  // Domain validation guards
  assert.throws(() => assertValidOrderTransition("refunded", "captured"), /INVALID_ORDER_STATE_TRANSITION/);
  assert.equal(
    assertExactPaymentAmountAndCurrency({ expectedTotalPaise: 1000, receivedTotalPaise: 999 }).valid,
    false
  );
  assert.equal(
    validateRefundAmountPaise({
      orderStatus: "failed",
      totalAmountPaise: 1000,
      alreadyRefundedPaise: 0,
    }).valid,
    false
  );
});

test("9. Static hygiene: DESIGN.md v3.0 billing UI, zero hardcoded fake invoices & Migration 57 present", () => {
  const root = process.cwd();
  const consoleSrc = fs.readFileSync(
    path.join(root, "src/components/billing/billing-console.tsx"),
    "utf8"
  );
  assert.equal(/rounded-(xl|2xl|3xl)/.test(consoleSrc), false, "Billing UI must forbid rounded-xl/2xl/3xl per DESIGN.md v3.0");

  const gstRouteSrc = fs.readFileSync(
    path.join(root, "src/app/api/billing/gst-ledger/route.ts"),
    "utf8"
  );
  assert.equal(
    gstRouteSrc.includes("2499.0"),
    false,
    "GET /api/billing/gst-ledger must never return fabricated hardcoded ₹2,499 invoices"
  );

  const migrationSrc = fs.readFileSync(
    path.join(root, "supabase/migrations/20261227000009_phase17_financial_integrity_ledger.sql"),
    "utf8"
  );
  assert.match(migrationSrc, /chk_sub_orders_paise_sum/);
  assert.match(migrationSrc, /fn_prevent_financial_audit_mutation/);
  assert.match(migrationSrc, /worker_commission_paise BIGINT NOT NULL DEFAULT 0 CHECK \(worker_commission_paise = 0\)/);
});
