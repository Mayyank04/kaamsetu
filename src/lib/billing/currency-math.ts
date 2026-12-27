/**
 * KAAMSETU 2.0 — Pure Isomorphic Minor-Unit (Paise) Currency & Indian GST Arithmetic
 *
 * Safe for both server and client bundles (zero secrets, zero I/O).
 * Executes all rupee & GST calculations in exact integer paise (1 INR = 100 paise)
 * to eliminate IEEE-754 floating-point drift.
 */

export const ZERO_WORKER_COMMISSION_PAISE = 0 as const;
export const ZERO_WORKER_COMMISSION_INR = 0.0 as const;
export const STANDARD_GST_RATE_BPS = 1800 as const; // 18.00%
export const STANDARD_GST_RATE_PERCENT = 18 as const;
export const DEFAULT_PLATFORM_STATE_CODE = "18" as const; // Assam
export const DEFAULT_PLATFORM_STATE_NAME = "Assam" as const;
export const DEFAULT_SAC_CODE = "998313" as const; // Software & IT support services
export const CANONICAL_CURRENCY = "INR" as const;

export interface MinorUnitGstBreakdown {
  baseAmountPaise: number;
  gstRateBps: number;
  gstRatePercent: number;
  gstAmountPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalAmountPaise: number;
  baseAmount: number;
  gstAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalAmount: number;
  currency: "INR";
  contractorStateCode: string;
  platformStateCode: string;
  isInterstate: boolean;
  sacCode: string;
}

const INDIAN_STATE_NAME_TO_GST_CODE: Record<string, string> = {
  "jammu and kashmir": "01",
  "himachal pradesh": "02",
  punjab: "03",
  chandigarh: "04",
  uttarakhand: "05",
  haryana: "06",
  delhi: "07",
  rajasthan: "08",
  "uttar pradesh": "09",
  bihar: "10",
  sikkim: "11",
  "arunachal pradesh": "12",
  nagaland: "13",
  manipur: "14",
  mizoram: "15",
  tripura: "16",
  meghalaya: "17",
  assam: "18",
  "west bengal": "19",
  jharkhand: "20",
  odisha: "21",
  chhattisgarh: "22",
  "madhya pradesh": "23",
  gujarat: "24",
  maharashtra: "27",
  "andhra pradesh": "37",
  karnataka: "29",
  goa: "30",
  kerala: "32",
  "tamil nadu": "33",
  telangana: "36",
};

/**
 * Converts a rupee amount into exact integer paise (1 INR = 100 paise).
 */
export function rupeesToPaise(rupees: number, options?: { allowNegative?: boolean }): number {
  if (typeof rupees !== "number" || !Number.isFinite(rupees)) {
    throw new Error("INVALID_CURRENCY_AMOUNT: Amount must be a finite number.");
  }
  if (!options?.allowNegative && rupees < 0) {
    throw new Error("NEGATIVE_CURRENCY_AMOUNT: Monetary amount cannot be negative.");
  }
  const fixed = rupees.toFixed(2);
  const negative = fixed.startsWith("-");
  const unsigned = negative ? fixed.slice(1) : fixed;
  const [whole, frac = "00"] = unsigned.split(".");
  const paise = Number(whole) * 100 + Number(frac.padEnd(2, "0").slice(0, 2));
  if (!Number.isSafeInteger(paise)) {
    throw new Error("CURRENCY_OVERFLOW: Amount exceeds safe integer paise range.");
  }
  return negative ? -paise : paise;
}

/**
 * Converts exact integer paise to a 2-decimal INR rupee number without floating drift.
 */
export function paiseToRupees(paise: number): number {
  if (typeof paise !== "number" || !Number.isSafeInteger(paise)) {
    throw new Error("INVALID_MINOR_UNIT: Paise must be a safe integer.");
  }
  const negative = paise < 0;
  const abs = Math.abs(paise);
  const whole = Math.floor(abs / 100);
  const rem = abs % 100;
  return Number(`${negative ? "-" : ""}${whole}.${String(rem).padStart(2, "0")}`);
}

/**
 * Formats integer paise as an Indian Rupee string (e.g. 117882 -> "₹1,178.82").
 */
export function formatInrFromPaise(paise: number): string {
  const rupees = paiseToRupees(paise);
  const isNeg = rupees < 0;
  const abs = Math.abs(rupees);
  const formatted = abs.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${isNeg ? "-" : ""}₹${formatted}`;
}

/**
 * Resolves a valid 2-digit Indian GST state code from GSTIN, explicit state code, or state name.
 */
export function resolveIndianGstStateCode(params: {
  gstin?: string | null;
  stateCode?: string | null;
  stateName?: string | null;
}): string {
  const gstinClean = (params.gstin || "").trim().toUpperCase();
  if (/^[0-3][0-9][A-Z0-9]{13}$/.test(gstinClean)) {
    return gstinClean.slice(0, 2);
  }
  const rawCode = (params.stateCode || "").trim();
  if (/^[0-3][0-9]$/.test(rawCode)) {
    return rawCode;
  }
  const stateKey = (params.stateName || "").trim().toLowerCase();
  if (stateKey && INDIAN_STATE_NAME_TO_GST_CODE[stateKey]) {
    return INDIAN_STATE_NAME_TO_GST_CODE[stateKey];
  }
  return DEFAULT_PLATFORM_STATE_CODE;
}

/**
 * Computes exact integer-paise 18% GST breakdown (CGST+SGST intra-state Assam 18, IGST inter-state).
 */
export function calculateMinorUnitGstBreakdown(input: {
  baseAmountPaise: number;
  contractorStateCode?: string | null;
  platformStateCode?: string;
  gstRateBps?: number;
  sacCode?: string;
}): MinorUnitGstBreakdown {
  if (!Number.isSafeInteger(input.baseAmountPaise) || input.baseAmountPaise < 0) {
    throw new Error("INVALID_BASE_AMOUNT_PAISE: baseAmountPaise must be a non-negative safe integer.");
  }
  const gstRateBps = input.gstRateBps ?? STANDARD_GST_RATE_BPS;
  if (!Number.isSafeInteger(gstRateBps) || gstRateBps < 0 || gstRateBps > 5000) {
    throw new Error("INVALID_GST_RATE_BPS: GST basis points must be between 0 and 5000.");
  }

  const platformStateCode = resolveIndianGstStateCode({
    stateCode: input.platformStateCode || DEFAULT_PLATFORM_STATE_CODE,
  });
  const contractorStateCode = resolveIndianGstStateCode({
    stateCode: input.contractorStateCode || platformStateCode,
  });
  const isInterstate = contractorStateCode !== platformStateCode;

  const gstAmountPaise = Math.floor((input.baseAmountPaise * gstRateBps + 5000) / 10000);
  const totalAmountPaise = input.baseAmountPaise + gstAmountPaise;

  let cgstPaise = 0;
  let sgstPaise = 0;
  let igstPaise = 0;

  if (isInterstate) {
    igstPaise = gstAmountPaise;
  } else {
    cgstPaise = Math.floor(gstAmountPaise / 2);
    sgstPaise = gstAmountPaise - cgstPaise;
  }

  return {
    baseAmountPaise: input.baseAmountPaise,
    gstRateBps,
    gstRatePercent: gstRateBps / 100,
    gstAmountPaise,
    cgstPaise,
    sgstPaise,
    igstPaise,
    totalAmountPaise,
    baseAmount: paiseToRupees(input.baseAmountPaise),
    gstAmount: paiseToRupees(gstAmountPaise),
    cgstAmount: paiseToRupees(cgstPaise),
    sgstAmount: paiseToRupees(sgstPaise),
    igstAmount: paiseToRupees(igstPaise),
    totalAmount: paiseToRupees(totalAmountPaise),
    currency: CANONICAL_CURRENCY,
    contractorStateCode,
    platformStateCode,
    isInterstate,
    sacCode: input.sacCode || DEFAULT_SAC_CODE,
  };
}
