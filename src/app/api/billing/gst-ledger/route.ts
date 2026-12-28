import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { isConfigured, isIsolatedDemoEnvironment } from "@/lib/env";
import {
  isDemoPersistenceAllowed,
  isNetworkOrConnectivityError,
  localDemoStore,
} from "@/lib/demo/local-demo-store";
import {
  AuthError,
  requireAdmin,
  requireAuthenticatedUser,
  requireOwnedContractorOrg,
} from "@/lib/auth/server";
import { handleApiError, ValidationError } from "@/lib/error/handler";
import { recordGstInvoice } from "@/lib/billing/financial-reconciliation-service";

const createGstInvoiceSchema = z.object({
  organizationId: z.string().trim().min(1, "organizationId is required"),
  orderReference: z.string().trim().max(80).optional().nullable(),
  regionId: z.string().uuid().optional().nullable(),
  taxableAmount: z.number().positive("taxableAmount must be positive").max(100_000_000),
  contractorStateCode: z
    .string()
    .trim()
    .regex(/^[0-3][0-9]$/, "contractorStateCode must be a valid 2-digit Indian GST state code"),
  platformStateCode: z
    .string()
    .trim()
    .regex(/^[0-3][0-9]$/)
    .optional(),
  isTestMode: z.boolean().optional(),
});

export async function GET(req: NextRequest) {
  try {
    const user = await requireAuthenticatedUser();
    if (user.role !== "contractor" && user.role !== "admin") {
      throw new AuthError("Forbidden: Contractor or Admin role required.", 403);
    }

    const { searchParams } = new URL(req.url);
    const organizationId = searchParams.get("organizationId")?.trim();

    if (!organizationId) {
      return NextResponse.json({ error: "Missing organizationId" }, { status: 400 });
    }

    await requireOwnedContractorOrg(organizationId);

    const isStrictLive = process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();

    // Return real persisted org invoices from isolated demo store (NEVER fabricated hardcoded ₹2,499 entries)
    if (
      isDemoPersistenceAllowed() &&
      (!isConfigured.supabase || localDemoStore.findContractorOrgById(organizationId))
    ) {
      return NextResponse.json({
        success: true,
        invoices: localDemoStore.listOrganizationGstInvoices(organizationId),
      });
    }

    if (!isConfigured.supabase) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }

    try {
      const supabase = createAdminClient();
      const { data, error } = await supabase
        .from("financial_gst_ledger")
        .select("*")
        .eq("organization_id", organizationId)
        .order("created_at", { ascending: false });

      if (error) {
        throw new Error("Failed to load GST ledger invoices.");
      }

      return NextResponse.json({ success: true, invoices: data || [] });
    } catch (err) {
      if (!isStrictLive && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
        return NextResponse.json({
          success: true,
          invoices: localDemoStore.listOrganizationGstInvoices(organizationId),
        });
      }
      throw err;
    }
  } catch (err: unknown) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    await requireAdmin();
    const body = await req.json().catch(() => null);
    const parsed = createGstInvoiceSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ||
          "Missing or invalid fields: organizationId, taxableAmount, contractorStateCode",
        parsed.error.issues
      );
    }

    const invoice = await recordGstInvoice({
      organizationId: parsed.data.organizationId,
      orderReference: parsed.data.orderReference,
      regionId: parsed.data.regionId,
      taxableAmount: parsed.data.taxableAmount,
      contractorStateCode: parsed.data.contractorStateCode,
      platformStateCode: parsed.data.platformStateCode,
      isTestMode: parsed.data.isTestMode,
    });

    return NextResponse.json({ success: true, invoice }, { status: 201 });
  } catch (err: unknown) {
    return handleApiError(err);
  }
}
