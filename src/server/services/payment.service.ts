/**
 * KAAMSETU — Payments & Commercial Billing Domain Service
 * Encapsulates contractor subscription billing, webhook verification, refunds,
 * GST invoices, and ledger reconciliation while preserving permanent 0.00%
 * commission on artisan wages.
 */

import { assertServerOnly } from "@/server/guard/server-only";
import {
  buildOrderInvoiceDocument,
  cancelContractorSubscription,
  createSubscriptionOrder,
  getFinancialReconciliationReport,
  getOrganizationBillingHistory,
  getPaymentGatewayStatus,
  processPaymentWebhookEvent,
  processSubscriptionRefund,
  recordFinancialAuditEvent,
  renderInvoiceHtml,
  verifyAndCapturePayment,
  verifyWebhookReplayDefense,
  verifyWebhookSignature,
} from "@/lib/billing/payment-service";
import {
  calculateGstInvoice,
  recordGstInvoice,
} from "@/lib/billing/financial-reconciliation-service";

assertServerOnly("src/server/services/payment.service");

export class PaymentService {
  public static getPaymentGatewayStatus = getPaymentGatewayStatus;
  public static createSubscriptionOrder = createSubscriptionOrder;
  public static verifyAndCapturePayment = verifyAndCapturePayment;
  public static processSubscriptionRefund = processSubscriptionRefund;
  public static cancelContractorSubscription = cancelContractorSubscription;
  public static getOrganizationBillingHistory = getOrganizationBillingHistory;
  public static buildOrderInvoiceDocument = buildOrderInvoiceDocument;
  public static renderInvoiceHtml = renderInvoiceHtml;
  public static getFinancialReconciliationReport = getFinancialReconciliationReport;
  public static recordFinancialAuditEvent = recordFinancialAuditEvent;
  public static verifyWebhookSignature = verifyWebhookSignature;
  public static verifyWebhookReplayDefense = verifyWebhookReplayDefense;
  public static processPaymentWebhookEvent = processPaymentWebhookEvent;
  public static calculateGstInvoice = calculateGstInvoice;
  public static recordGstInvoice = recordGstInvoice;
}
