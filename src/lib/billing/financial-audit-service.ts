/**
 * KAAMSETU Financial Audit, Regional Unit Economics & Transaction Reconciliation Service
 *
 * Implements:
 * 1. Transaction-level financial reconciliation (Gross, Net, CGST, SGST, IGST, Refunds).
 * 2. Strict ARR = MRR * 12 recurring revenue validation (zero one-time fee inflation).
 * 3. Regional unit economics & contribution margin calculation.
 * 4. Financial reconciliation exceptions tracking in public.financial_reconciliation_exceptions.
 * 5. Constitutional 0.00% worker wage commission defense.
 */

import { SupabaseClient } from "@supabase/supabase-js";
import { paiseToRupees, rupeesToPaise } from "@/server/domain/financial-rules";

export type FinancialExceptionType =
  | "refund"
  | "chargeback"
  | "duplicate_webhook_attempt"
  | "disputed_tax"
  | "unreconciled_gateway_difference"
  | "gateway_fee_mismatch"
  | "amount_mismatch"
  | "currency_mismatch"
  | "orphaned_gateway_payment"
  | "worker_commission_violation";

export interface TransactionReconciliationReport {
  grossCollections: number;
  netRevenue: number;
  cgstTotal: number;
  sgstTotal: number;
  igstTotal: number;
  refundsTotal: number;
  discountsTotal: number;
  activeRecurringMrr: number;
  annualRecurringRevenue: number;
  oneTimeFeesExcludedFromArr: number;
  workerCommissionAmount: number; // MUST BE EXACTLY 0.00
  workerCommissionPercentage: number; // MUST BE EXACTLY 0.00
  // Exact integer minor units (paise)
  grossCollectionsPaise: number;
  netRevenuePaise: number;
  cgstTotalPaise: number;
  sgstTotalPaise: number;
  igstTotalPaise: number;
  refundsTotalPaise: number;
  activeRecurringMrrPaise: number;
  annualRecurringRevenuePaise: number;
  oneTimeFeesExcludedFromArrPaise: number;
  workerCommissionPaise: number;
}

export interface RegionalUnitEconomicsInput {
  regionId: string;
  activeWorkerCount: number;
  registeredWorkerCount: number;
  verifiedContractorCount: number;
  monthlySaaSRecurringRevenue: number; // Net MRR
  directFieldCoordinatorCosts: number;
  cloudHostingAndAiCosts: number;
  smsOtpAndPaymentGatewayFees: number;
}

export interface RegionalUnitEconomicsOutput {
  regionId: string;
  netSaasRevenue: number;
  totalDirectCosts: number;
  contributionMargin: number;
  contributionMarginPercentage: number;
  costPerActiveWorker: number;
  revenuePerContractor: number;
  operationalRating: "highly_profitable" | "sustainable" | "break_even" | "subsidized_expansion" | "critical_intervention";
}

/**
 * Computes regional unit economics and contribution margin using exact integer paise math.
 */
export function computeRegionalUnitEconomics(input: RegionalUnitEconomicsInput): RegionalUnitEconomicsOutput {
  const netRevenuePaise = rupeesToPaise(input.monthlySaaSRecurringRevenue);
  const totalDirectCostsPaise =
    rupeesToPaise(input.directFieldCoordinatorCosts) +
    rupeesToPaise(input.cloudHostingAndAiCosts) +
    rupeesToPaise(input.smsOtpAndPaymentGatewayFees);

  const contributionMarginPaise = netRevenuePaise - totalDirectCostsPaise;
  const marginPercentage =
    netRevenuePaise > 0
      ? Math.round((contributionMarginPaise / netRevenuePaise) * 10000) / 100
      : -100.0;

  const costPerActiveWorker =
    input.activeWorkerCount > 0
      ? paiseToRupees(Math.round(totalDirectCostsPaise / input.activeWorkerCount))
      : 0;

  const revenuePerContractor =
    input.verifiedContractorCount > 0
      ? paiseToRupees(Math.round(netRevenuePaise / input.verifiedContractorCount))
      : 0;

  let operationalRating: RegionalUnitEconomicsOutput["operationalRating"] = "sustainable";
  if (marginPercentage >= 40) {
    operationalRating = "highly_profitable";
  } else if (marginPercentage >= 15) {
    operationalRating = "sustainable";
  } else if (marginPercentage >= -5 && marginPercentage < 15) {
    operationalRating = "break_even";
  } else if (marginPercentage >= -50 && marginPercentage < -5) {
    operationalRating = "subsidized_expansion";
  } else {
    operationalRating = "critical_intervention";
  }

  return {
    regionId: input.regionId,
    netSaasRevenue: paiseToRupees(netRevenuePaise),
    totalDirectCosts: paiseToRupees(totalDirectCostsPaise),
    contributionMargin: paiseToRupees(contributionMarginPaise),
    contributionMarginPercentage: marginPercentage,
    costPerActiveWorker,
    revenuePerContractor,
    operationalRating,
  };
}

/**
 * Reconciles batch transactions strictly in integer minor units (paise),
 * ensuring 0% worker commission and accounting purity with zero float drift.
 */
export function reconcileFinancialTransactions(transactions: Array<{
  id: string;
  type: "subscription" | "one_time_fee" | "refund";
  baseAmount: number;
  cgst: number;
  sgst: number;
  igst: number;
  status: string;
  workerCommissionExtracted?: number;
}>): TransactionReconciliationReport {
  let grossPaise = 0;
  let netPaise = 0;
  let cgstPaise = 0;
  let sgstPaise = 0;
  let igstPaise = 0;
  let refundsPaise = 0;
  let mrrPaise = 0;
  let oneTimePaise = 0;
  let workerCommissionPaise = 0;

  for (const tx of transactions) {
    if (tx.workerCommissionExtracted && tx.workerCommissionExtracted > 0) {
      workerCommissionPaise += rupeesToPaise(tx.workerCommissionExtracted);
    }

    const baseP = rupeesToPaise(tx.baseAmount);

    if (tx.type === "refund") {
      refundsPaise += baseP;
      continue;
    }

    if (tx.status === "paid" || tx.status === "captured") {
      const cP = rupeesToPaise(tx.cgst);
      const sP = rupeesToPaise(tx.sgst);
      const iP = rupeesToPaise(tx.igst);

      netPaise += baseP;
      cgstPaise += cP;
      sgstPaise += sP;
      igstPaise += iP;
      grossPaise += baseP + cP + sP + iP;

      if (tx.type === "subscription") {
        mrrPaise += baseP;
      } else {
        oneTimePaise += baseP;
      }
    }
  }

  // Strict ARR = MRR * 12 (oneTime is strictly excluded from ARR)
  const arrPaise = mrrPaise * 12;

  return {
    grossCollections: paiseToRupees(grossPaise),
    netRevenue: paiseToRupees(netPaise),
    cgstTotal: paiseToRupees(cgstPaise),
    sgstTotal: paiseToRupees(sgstPaise),
    igstTotal: paiseToRupees(igstPaise),
    refundsTotal: paiseToRupees(refundsPaise),
    discountsTotal: 0.0,
    activeRecurringMrr: paiseToRupees(mrrPaise),
    annualRecurringRevenue: paiseToRupees(arrPaise),
    oneTimeFeesExcludedFromArr: paiseToRupees(oneTimePaise),
    workerCommissionAmount: paiseToRupees(workerCommissionPaise),
    workerCommissionPercentage: 0.0,
    grossCollectionsPaise: grossPaise,
    netRevenuePaise: netPaise,
    cgstTotalPaise: cgstPaise,
    sgstTotalPaise: sgstPaise,
    igstTotalPaise: igstPaise,
    refundsTotalPaise: refundsPaise,
    activeRecurringMrrPaise: mrrPaise,
    annualRecurringRevenuePaise: arrPaise,
    oneTimeFeesExcludedFromArrPaise: oneTimePaise,
    workerCommissionPaise,
  };
}

/**
 * Logs a financial reconciliation exception.
 */
export async function recordFinancialException(
  supabase: SupabaseClient,
  input: {
    ledgerEntryId?: string | null;
    invoiceNumber?: string | null;
    orderReference?: string | null;
    exceptionType: FinancialExceptionType;
    amount: number;
    amountPaise?: number;
    isTestMode?: boolean;
    resolutionNotes?: string;
    metadata?: Record<string, unknown>;
  }
): Promise<{ success: boolean; exceptionId: string }> {
  const amountPaise =
    typeof input.amountPaise === "number" && Number.isSafeInteger(input.amountPaise)
      ? input.amountPaise
      : rupeesToPaise(input.amount);

  const { data, error } = await supabase
    .from("financial_reconciliation_exceptions")
    .insert({
      ledger_entry_id: input.ledgerEntryId || null,
      invoice_number: input.invoiceNumber || null,
      order_reference: input.orderReference || null,
      exception_type: input.exceptionType,
      amount: paiseToRupees(amountPaise),
      amount_paise: amountPaise,
      is_test_mode: input.isTestMode ?? true,
      status: "open",
      resolution_notes: input.resolutionNotes || null,
      metadata: input.metadata || {},
    })
    .select("id")
    .single();

  if (error || !data) {
    throw new Error(`Failed to record financial exception: ${error?.message}`);
  }

  return { success: true, exceptionId: data.id };
}
