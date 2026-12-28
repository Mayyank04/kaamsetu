/**
 * KAAMSETU Dynamic Pricing Engine & Feature Configuration
 *
 * Implements configuration-based pricing, annual discount logic, and exact
 * integer minor-unit (paise) 18% GST tax calculation (CGST+SGST intra-state Assam 18,
 * IGST inter-state) without floating-point drift.
 */

import {
  calculateMinorUnitGstBreakdown,
  DEFAULT_PLATFORM_STATE_CODE,
  DEFAULT_SAC_CODE,
  formatInrFromPaise,
  paiseToRupees,
  rupeesToPaise,
} from "@/lib/billing/currency-math";

export type SubscriptionTier = "starter" | "pro" | "business";
export type BillingCycle = "monthly" | "annual";

export interface PricingPlanConfig {
  tier: SubscriptionTier;
  name: string;
  badge?: string;
  recommended?: boolean;
  maxRosterWorkers: number;
  priceMonthlyInr: number;
  priceAnnualInr: number; // 2 months free discount embedded
  priceMonthlyPaise: number;
  priceAnnualPaise: number;
  trialDays: number;
  features: string[];
  complianceFeatures: string[];
  supportSla: string;
  isSelfServe: boolean;
}

export interface OrderBillingBreakdown {
  tier: SubscriptionTier;
  billingCycle: BillingCycle;
  baseAmount: number;
  discountAmount: number;
  taxableAmount: number;
  gstRate: number; // 0.18
  gstAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalAmount: number;
  // Exact integer minor units (paise: 1 INR = 100 paise)
  baseAmountPaise: number;
  discountAmountPaise: number;
  taxableAmountPaise: number;
  gstAmountPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalAmountPaise: number;
  contractorStateCode: string;
  platformStateCode: string;
  isInterstate: boolean;
  sacCode: string;
  currency: "INR";
  renewalDescription: string;
}

export const PRICING_PLANS: Record<SubscriptionTier, PricingPlanConfig> = {
  starter: {
    tier: "starter",
    name: "Contractor Starter",
    maxRosterWorkers: 5,
    priceMonthlyInr: 0,
    priceAnnualInr: 0,
    priceMonthlyPaise: 0,
    priceAnnualPaise: 0,
    trialDays: 0,
    isSelfServe: true,
    supportSla: "Standard Email (48 hr SLA)",
    features: [
      "Up to 5 active workforce roster members",
      "Single project crew allocation",
      "Public QR skill card verification",
      "Standard worker association tracking",
    ],
    complianceFeatures: [
      "Basic online skill card view",
    ],
  },
  pro: {
    tier: "pro",
    name: "Contractor Pro",
    badge: "MOST POPULAR",
    recommended: true,
    maxRosterWorkers: 25,
    priceMonthlyInr: 999,
    priceAnnualInr: 9990, // Saves ₹1,998 (2 months free)
    priceMonthlyPaise: 99900,
    priceAnnualPaise: 999000,
    trialDays: 14,
    isSelfServe: true,
    supportSla: "Priority WhatsApp & Phone Dispatch (4 hr SLA)",
    features: [
      "Up to 25 active workforce roster members",
      "Multi-project crew assignment & scheduling",
      "Cryptographic work record signing & batch verification",
      "Two-sided workforce invitation & consent workflow",
      "Exportable client compliance dossiers (PDF/Print)",
    ],
    complianceFeatures: [
      "Aadhaar privacy-masked verification badges",
      "Civic experience tier certificates",
      "Police verification status tracking",
    ],
  },
  business: {
    tier: "business",
    name: "Contractor Business",
    badge: "ENTERPRISE",
    maxRosterWorkers: 100,
    priceMonthlyInr: 2999,
    priceAnnualInr: 29990, // Saves ₹5,998 (2 months free)
    priceMonthlyPaise: 299900,
    priceAnnualPaise: 2999000,
    trialDays: 14,
    isSelfServe: true,
    supportSla: "Dedicated Enterprise Account Manager (1 hr SLA)",
    features: [
      "Up to 100 active workforce roster members",
      "Multi-supervisor site access & sub-contractor management",
      "Dispute-free daily wage settlement tracking & ledger",
      "Direct API integration for ERP & construction management",
      "On-site worker onboarding & QR card setup",
    ],
    complianceFeatures: [
      "Full DISCOM & PWD tender audit compliance bundle",
      "Batch worker cryptographic assertion ledger",
      "Custom SLA & indemnification reporting",
    ],
  },
};

/**
 * Calculates complete, tax-compliant invoice breakdown in exact integer paise.
 * Enforces 18% GST (Goods and Services Tax, India, SAC 998313).
 */
export function calculateBillingBreakdown(
  tier: SubscriptionTier,
  cycle: BillingCycle = "monthly",
  contractorStateCode: string = DEFAULT_PLATFORM_STATE_CODE
): OrderBillingBreakdown {
  const plan = PRICING_PLANS[tier];
  if (!plan) {
    throw new Error(`Invalid plan tier: ${tier}`);
  }

  const isAnnual = cycle === "annual";
  const baseAmountPaise = isAnnual
    ? plan.priceAnnualPaise ?? rupeesToPaise(plan.priceAnnualInr)
    : plan.priceMonthlyPaise ?? rupeesToPaise(plan.priceMonthlyInr);

  // Annual discount savings (e.g. 12 * 99900 - 999000 = 199800 paise = ₹1,998)
  const fullYearNoDiscountPaise = plan.priceMonthlyPaise * 12;
  const discountAmountPaise =
    isAnnual && plan.priceMonthlyPaise > 0
      ? fullYearNoDiscountPaise - plan.priceAnnualPaise
      : 0;

  const gst = calculateMinorUnitGstBreakdown({
    baseAmountPaise,
    contractorStateCode,
    platformStateCode: DEFAULT_PLATFORM_STATE_CODE,
    sacCode: DEFAULT_SAC_CODE,
  });

  const formattedTotal = formatInrFromPaise(gst.totalAmountPaise);
  const renewalDescription = isAnnual
    ? `Billed annually at ${formattedTotal} (incl. 18% GST). Renews after 365 days.`
    : `Billed monthly at ${formattedTotal} (incl. 18% GST). Renews every 30 days.`;

  return {
    tier,
    billingCycle: cycle,
    baseAmount: gst.baseAmount,
    discountAmount: paiseToRupees(discountAmountPaise),
    taxableAmount: gst.baseAmount,
    gstRate: 0.18,
    gstAmount: gst.gstAmount,
    cgstAmount: gst.cgstAmount,
    sgstAmount: gst.sgstAmount,
    igstAmount: gst.igstAmount,
    totalAmount: gst.totalAmount,
    baseAmountPaise: gst.baseAmountPaise,
    discountAmountPaise,
    taxableAmountPaise: gst.baseAmountPaise,
    gstAmountPaise: gst.gstAmountPaise,
    cgstPaise: gst.cgstPaise,
    sgstPaise: gst.sgstPaise,
    igstPaise: gst.igstPaise,
    totalAmountPaise: gst.totalAmountPaise,
    contractorStateCode: gst.contractorStateCode,
    platformStateCode: gst.platformStateCode,
    isInterstate: gst.isInterstate,
    sacCode: gst.sacCode,
    currency: "INR",
    renewalDescription,
  };
}
