import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isConfigured, isIsolatedDemoEnvironment } from "@/lib/env";
import {
  isDemoPersistenceAllowed,
  isNetworkOrConnectivityError,
  localDemoStore,
} from "@/lib/demo/local-demo-store";
import { requireAdmin } from "@/lib/auth/server";
import { handleApiError, NotFoundError, ValidationError } from "@/lib/error/handler";
import { recordFinancialException } from "@/lib/billing/financial-audit-service";
import { recordFinancialAuditEvent } from "@/lib/billing/payment-service";
import {
  createBillingExceptionSchema,
  resolveBillingExceptionSchema,
} from "@/schemas/contractor.schema";
import { paiseToRupees, rupeesToPaise } from "@/server/domain/financial-rules";

export async function GET(req: NextRequest) {
  try {
    await requireAdmin();
    const { searchParams } = new URL(req.url);
    const status = searchParams.get("status");
    const isStrictLive = process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();

    if (!isConfigured.supabase && isDemoPersistenceAllowed()) {
      return NextResponse.json({
        success: true,
        exceptions: localDemoStore.listReconciliationExceptions(status),
      });
    }

    try {
      const supabase = createAdminClient();
      let query = supabase
        .from("financial_reconciliation_exceptions")
        .select("*")
        .order("created_at", { ascending: false });
      if (status) {
        query = query.eq("status", status);
      }

      const { data, error } = await query;
      if (error) throw error;
      return NextResponse.json({ success: true, exceptions: data || [] });
    } catch (err) {
      if (!isStrictLive && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
        return NextResponse.json({
          success: true,
          exceptions: localDemoStore.listReconciliationExceptions(status),
        });
      }
      return NextResponse.json(
        { error: "An internal server error occurred. Please try again later." },
        { status: 500 }
      );
    }
  } catch (err: unknown) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const adminUser = await requireAdmin();
    const body = await req.json().catch(() => null);
    const parsed = createBillingExceptionSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid financial exception payload.",
        parsed.error.issues
      );
    }

    const amountPaise = rupeesToPaise(parsed.data.amount);
    const isStrictLive = process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();
    const isTestMode = parsed.data.isTestMode ?? !isStrictLive;

    const saveLocal = async () => {
      const saved = localDemoStore.saveReconciliationException({
        id: crypto.randomUUID(),
        ledger_entry_id: parsed.data.ledgerEntryId || null,
        invoice_number: parsed.data.invoiceNumber || null,
        order_reference: parsed.data.orderReference || null,
        exception_type: parsed.data.exceptionType,
        amount: paiseToRupees(amountPaise),
        amount_paise: amountPaise,
        currency: "INR",
        status: "open",
        is_test_mode: isTestMode,
        resolution_notes: parsed.data.resolutionNotes || null,
        resolved_by: null,
        resolved_at: null,
        metadata: {},
        created_at: new Date().toISOString(),
      });
      await recordFinancialAuditEvent({
        actorUserId: adminUser.id,
        actorRole: "admin",
        eventType: "exception_opened",
        orderReference: saved.order_reference,
        invoiceNumber: saved.invoice_number,
        amountPaise,
        isTestMode,
        summary: `Opened ${saved.exception_type} reconciliation exception (${saved.id}).`,
      });
      return NextResponse.json(
        { success: true, exceptionId: saved.id, exception: saved },
        { status: 201 }
      );
    };

    if (!isConfigured.supabase && isDemoPersistenceAllowed()) {
      return await saveLocal();
    }

    try {
      const supabase = createAdminClient();
      const result = await recordFinancialException(supabase, {
        ledgerEntryId: parsed.data.ledgerEntryId,
        invoiceNumber: parsed.data.invoiceNumber,
        orderReference: parsed.data.orderReference,
        exceptionType: parsed.data.exceptionType,
        amount: paiseToRupees(amountPaise),
        amountPaise,
        isTestMode,
        resolutionNotes: parsed.data.resolutionNotes,
      });

      await recordFinancialAuditEvent({
        actorUserId: adminUser.id,
        actorRole: "admin",
        eventType: "exception_opened",
        orderReference: parsed.data.orderReference || null,
        invoiceNumber: parsed.data.invoiceNumber || null,
        amountPaise,
        isTestMode,
        summary: `Opened ${parsed.data.exceptionType} reconciliation exception (${result.exceptionId}).`,
      });

      return NextResponse.json(result, { status: 201 });
    } catch (err) {
      if (!isStrictLive && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
        return await saveLocal();
      }
      throw err;
    }
  } catch (err: unknown) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const adminUser = await requireAdmin();
    const body = await req.json().catch(() => null);
    const parsed = resolveBillingExceptionSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid exception resolution payload.",
        parsed.error.issues
      );
    }

    const nowIso = new Date().toISOString();
    const isResolved = parsed.data.status.startsWith("resolved_") || parsed.data.status === "written_off";
    const isStrictLive = process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();

    const resolveLocal = async () => {
      const existing = localDemoStore.findReconciliationExceptionById(parsed.data.exceptionId);
      if (!existing) throw new NotFoundError("Financial reconciliation exception");
      const updated = localDemoStore.saveReconciliationException({
        ...existing,
        status: parsed.data.status,
        resolution_notes: parsed.data.resolutionNotes,
        resolved_by: isResolved ? adminUser.id : existing.resolved_by,
        resolved_at: isResolved ? nowIso : existing.resolved_at,
      });
      await recordFinancialAuditEvent({
        actorUserId: adminUser.id,
        actorRole: "admin",
        eventType: "exception_resolved",
        orderReference: updated.order_reference,
        invoiceNumber: updated.invoice_number,
        amountPaise: updated.amount_paise || rupeesToPaise(updated.amount),
        isTestMode: Boolean(updated.is_test_mode ?? true),
        summary: `Updated exception ${updated.id} to '${updated.status}': ${parsed.data.resolutionNotes}`,
      });
      return NextResponse.json({ success: true, exception: updated });
    };

    if (
      isDemoPersistenceAllowed() &&
      (!isConfigured.supabase ||
        localDemoStore.findReconciliationExceptionById(parsed.data.exceptionId))
    ) {
      return await resolveLocal();
    }

    try {
      const supabase = createAdminClient();
      const { data, error } = await supabase
        .from("financial_reconciliation_exceptions")
        .update({
          status: parsed.data.status,
          resolution_notes: parsed.data.resolutionNotes,
          resolved_by: isResolved ? adminUser.id : null,
          resolved_at: isResolved ? nowIso : null,
        })
        .eq("id", parsed.data.exceptionId)
        .select("*")
        .single();

      if (error || !data) throw new NotFoundError("Financial reconciliation exception");

      await recordFinancialAuditEvent({
        actorUserId: adminUser.id,
        actorRole: "admin",
        eventType: "exception_resolved",
        orderReference: data.order_reference,
        invoiceNumber: data.invoice_number,
        amountPaise: data.amount_paise || rupeesToPaise(Number(data.amount || 0)),
        isTestMode: Boolean(data.is_test_mode ?? true),
        summary: `Updated exception ${data.id} to '${data.status}': ${parsed.data.resolutionNotes}`,
      });

      return NextResponse.json({ success: true, exception: data });
    } catch (err) {
      if (!isStrictLive && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err)) {
        return await resolveLocal();
      }
      throw err;
    }
  } catch (err: unknown) {
    return handleApiError(err);
  }
}
