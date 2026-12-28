import crypto from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { isConfigured, isIsolatedDemoEnvironment } from "@/lib/env";
import {
  isDemoPersistenceAllowed,
  isNetworkOrConnectivityError,
  localDemoStore,
} from "@/lib/demo/local-demo-store";
import {
  calculateMinorUnitGstBreakdown,
  DEFAULT_PLATFORM_STATE_CODE,
  DEFAULT_SAC_CODE,
  paiseToRupees,
  rupeesToPaise,
} from "@/server/domain/financial-rules";
import type { FinancialGstLedger } from "@/types/database.types";

export interface GstInvoiceInput {
  organizationId: string;
  orderReference?: string | null;
  invoiceNumber?: string | null;
  regionId?: string | null;
  taxableAmount: number;
  taxableAmountPaise?: number;
  contractorStateCode: string;
  platformStateCode?: string; // Default Assam (18)
  isTestMode?: boolean;
  sacCode?: string;
}

export interface GstTaxBreakdown {
  invoiceNumber: string;
  taxableAmount: number;
  gstRate: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalTaxAmount: number;
  grandTotal: number;
  // Exact integer minor units (paise)
  taxableAmountPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalTaxPaise: number;
  grandTotalPaise: number;
  isInterstate: boolean;
  stateCode: string;
  sacCode: string;
}

/**
 * Computes compliant 18% GST breakdown strictly in integer minor units (paise):
 * CGST 9% + SGST 9% for Assam (18) intra-state; IGST 18% for inter-state.
 */
export function calculateGstInvoice(input: GstInvoiceInput): GstTaxBreakdown {
  const baseAmountPaise =
    typeof input.taxableAmountPaise === "number" && Number.isSafeInteger(input.taxableAmountPaise)
      ? input.taxableAmountPaise
      : rupeesToPaise(input.taxableAmount);

  const gst = calculateMinorUnitGstBreakdown({
    baseAmountPaise,
    contractorStateCode: input.contractorStateCode,
    platformStateCode: input.platformStateCode || DEFAULT_PLATFORM_STATE_CODE,
    sacCode: input.sacCode || DEFAULT_SAC_CODE,
  });

  const prefix = input.isTestMode ? "KST-TEST-INV" : "KST-INV";
  const invoiceNumber =
    input.invoiceNumber ||
    `${prefix}-${new Date().getFullYear()}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;

  return {
    invoiceNumber,
    taxableAmount: gst.baseAmount,
    gstRate: gst.gstRatePercent,
    cgstAmount: gst.cgstAmount,
    sgstAmount: gst.sgstAmount,
    igstAmount: gst.igstAmount,
    totalTaxAmount: gst.gstAmount,
    grandTotal: gst.totalAmount,
    taxableAmountPaise: gst.baseAmountPaise,
    cgstPaise: gst.cgstPaise,
    sgstPaise: gst.sgstPaise,
    igstPaise: gst.igstPaise,
    totalTaxPaise: gst.gstAmountPaise,
    grandTotalPaise: gst.totalAmountPaise,
    isInterstate: gst.isInterstate,
    stateCode: gst.contractorStateCode,
    sacCode: gst.sacCode,
  };
}

/**
 * Records a reconciled GST invoice in `public.financial_gst_ledger` (or isolated demo store).
 */
export async function recordGstInvoice(input: GstInvoiceInput): Promise<FinancialGstLedger> {
  const isStrictLive = process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();
  const isTestMode = input.isTestMode ?? !isStrictLive;
  const breakdown = calculateGstInvoice({ ...input, isTestMode });
  const nowIso = new Date().toISOString();

  const buildLocalRecord = (): FinancialGstLedger => ({
    id: crypto.randomUUID(),
    invoice_number: breakdown.invoiceNumber,
    order_reference: input.orderReference || null,
    organization_id: input.organizationId,
    region_id: input.regionId || null,
    taxable_amount: breakdown.taxableAmount,
    taxable_amount_paise: breakdown.taxableAmountPaise,
    gst_rate: breakdown.gstRate,
    cgst_amount: breakdown.cgstAmount,
    cgst_paise: breakdown.cgstPaise,
    sgst_amount: breakdown.sgstAmount,
    sgst_paise: breakdown.sgstPaise,
    igst_amount: breakdown.igstAmount,
    igst_paise: breakdown.igstPaise,
    total_tax_amount: breakdown.totalTaxAmount,
    total_tax_paise: breakdown.totalTaxPaise,
    grand_total: breakdown.grandTotal,
    grand_total_paise: breakdown.grandTotalPaise,
    state_code: breakdown.stateCode,
    is_interstate: breakdown.isInterstate,
    is_test_mode: isTestMode,
    credit_note_number: null,
    sac_code: breakdown.sacCode,
    payment_date: nowIso,
    reconciliation_status: "reconciled",
    created_at: nowIso,
  });

  if (isDemoPersistenceAllowed() && localDemoStore.findContractorOrgById(input.organizationId)) {
    return localDemoStore.saveGstInvoice(buildLocalRecord());
  }

  if (!isConfigured.supabase) {
    if (isStrictLive || !isDemoPersistenceAllowed()) {
      throw new Error("Database client unavailable in production.");
    }
    return localDemoStore.saveGstInvoice(buildLocalRecord());
  }

  try {
    const supabase = createAdminClient();
    const { data, error } = await supabase
      .from("financial_gst_ledger")
      .insert({
        invoice_number: breakdown.invoiceNumber,
        order_reference: input.orderReference || null,
        organization_id: input.organizationId,
        region_id: input.regionId || null,
        taxable_amount: breakdown.taxableAmount,
        taxable_amount_paise: breakdown.taxableAmountPaise,
        gst_rate: breakdown.gstRate,
        cgst_amount: breakdown.cgstAmount,
        cgst_paise: breakdown.cgstPaise,
        sgst_amount: breakdown.sgstAmount,
        sgst_paise: breakdown.sgstPaise,
        igst_amount: breakdown.igstAmount,
        igst_paise: breakdown.igstPaise,
        total_tax_amount: breakdown.totalTaxAmount,
        total_tax_paise: breakdown.totalTaxPaise,
        grand_total: breakdown.grandTotal,
        grand_total_paise: breakdown.grandTotalPaise,
        state_code: breakdown.stateCode,
        is_interstate: breakdown.isInterstate,
        is_test_mode: isTestMode,
        sac_code: breakdown.sacCode,
        reconciliation_status: "reconciled",
      })
      .select()
      .single();

    if (error || !data) {
      throw new Error(`Failed to record GST invoice: ${error?.message || "unknown error"}`);
    }

    return data;
  } catch (err) {
    if (!isStrictLive && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
      return localDemoStore.saveGstInvoice(buildLocalRecord());
    }
    throw err;
  }
}

/**
 * Computes verifiable SaaS revenue metrics strictly in integer paise ensuring
 * ARR never conflates one-time fees and worker commission stays 0.00%.
 */
export function computeFinancialSaaSMetrics(subscriptions: {
  monthlyRecurringBase: number;
  oneTimePilotFees?: number;
  activeContractorCount: number;
}) {
  const mrrPaise = rupeesToPaise(subscriptions.monthlyRecurringBase);
  const oneTimePaise = rupeesToPaise(subscriptions.oneTimePilotFees || 0);
  const arrPaise = mrrPaise * 12; // Strictly recurring MRR * 12
  const grossCollectionsPaise = mrrPaise + oneTimePaise;
  const gst = calculateMinorUnitGstBreakdown({ baseAmountPaise: grossCollectionsPaise });

  return {
    mrr: paiseToRupees(mrrPaise),
    arr: paiseToRupees(arrPaise),
    grossCollections: paiseToRupees(grossCollectionsPaise),
    gstCollected: gst.gstAmount,
    netRevenue: paiseToRupees(grossCollectionsPaise),
    mrrPaise,
    arrPaise,
    grossCollectionsPaise,
    gstCollectedPaise: gst.gstAmountPaise,
    activeContractorCount: subscriptions.activeContractorCount,
    commissionTakeRateOnWorkers: 0.0, // Constitutional invariant: 0.00%
  };
}
