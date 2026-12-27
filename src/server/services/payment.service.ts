/**
 * KAAMSETU — Payments & Commercial Billing Domain Service
 * Encapsulates contractor subscription billing, webhook verification, and GST invoices
 * while preserving permanent 0.00% commission on artisan wages.
 */

import { assertServerOnly } from "@/server/guard/server-only";
import {
  createSubscriptionOrder,
  verifyWebhookSignature,
  verifyWebhookReplayDefense,
  processPaymentWebhookEvent,
} from "@/lib/billing/payment-service";
import {
  calculateGstInvoice,
  recordGstInvoice,
} from "@/lib/billing/financial-reconciliation-service";

assertServerOnly("src/server/services/payment.service");

export class PaymentService {
  public static createSubscriptionOrder = createSubscriptionOrder;
  public static verifyWebhookSignature = verifyWebhookSignature;
  public static verifyWebhookReplayDefense = verifyWebhookReplayDefense;
  public static processPaymentWebhookEvent = processPaymentWebhookEvent;
  public static calculateGstInvoice = calculateGstInvoice;
  public static recordGstInvoice = recordGstInvoice;
}
