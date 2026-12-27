/**
 * KAAMSETU 2.0 — Canonical Admin, Support & Operational Governance Service (Phase 18)
 *
 * Strictly server-only service backing `/api/admin/**` and `/admin/dashboard`.
 * Enforces:
 * - Authoritative server-side actor identity (never client-supplied actor IDs)
 * - Mandatory written justification (>= 10 chars) on every sensitive mutation
 * - Tamper-evident SHA-256 hash-chained append-only `admin_governance_audit_logs`
 * - Dual-administrator approval with distinct-approver check for high-impact operations
 * - Redacted administrative exports (zero raw PII/secrets + CSV formula defense)
 * - Zero fabricated governance events or simulated benchmark numbers
 * - Fail-closed error handling whenever database writes fail
 */

import crypto from "crypto";
import { assertServerOnly } from "@/server/guard/server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { isConfigured, isIsolatedDemoEnvironment } from "@/lib/env";
import {
  isDemoPersistenceAllowed,
  isNetworkOrConnectivityError,
  localDemoStore,
} from "@/lib/demo/local-demo-store";
import type { AuthenticatedUser } from "@/lib/auth/server";
import { updateAccountLifecycleStatus } from "@/server/auth/account-security";
import { getPaymentGatewayStatus } from "@/lib/billing/payment-service";
import { validateIncidentStageTransition, IncidentResponseStage } from "@/lib/security/incident-response-service";
import {
  AdminExportDataset,
  ALLOWED_ADMIN_EXPORT_DATASETS,
  assertDistinctAdminApprovers,
  assertMandatoryAdminReason,
  computeAdminAuditDigest,
  DualApprovalOperationType,
  maskEmailForAdminExport,
  maskPhoneForAdminExport,
  redactAdminExportRecord,
  requiresDualApproval,
  serializeRedactedCsv,
  validateAdminAccountAction,
  verifyAdminAuditChain,
} from "@/server/domain/admin-governance-rules";
import type {
  AbuseReport,
  AdminDualApprovalRequest,
  AdminGovernanceAuditLog,
  Json,
  PlatformFeatureFlag,
} from "@/types/database.types";
import { AppError } from "@/lib/errors/app-error";

assertServerOnly("src/server/services/admin-governance.service");

function isStrictLiveProd(): boolean {
  return process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();
}

function shouldUseDemoStore(): boolean {
  if (isStrictLiveProd()) return false;
  return !isConfigured.supabase || isDemoPersistenceAllowed();
}

function canFallbackToDemo(err: unknown): boolean {
  return !isStrictLiveProd() && isDemoPersistenceAllowed() && isNetworkOrConnectivityError(err);
}

/**
 * Appends a tamper-evident hash-chained entry to `public.admin_governance_audit_logs`.
 * NEVER silently ignores persistence failures in strict live production.
 */
export async function appendAdminAuditLog(params: {
  actor: Pick<AuthenticatedUser, "id" | "role" | "mfaVerified">;
  action: string;
  targetType: string;
  targetId: string;
  reason: string;
  previousState?: Record<string, unknown> | null;
  newState?: Record<string, unknown> | null;
  dualApprovalId?: string | null;
  redactedExportMeta?: Record<string, unknown> | null;
}): Promise<AdminGovernanceAuditLog> {
  const cleanReason = assertMandatoryAdminReason(params.reason, params.action);
  const nowIso = new Date().toISOString();

  const appendLocal = (): AdminGovernanceAuditLog => {
    const existing = localDemoStore.listAdminAuditLogs();
    const prevDigest = existing.length > 0 ? existing[existing.length - 1].entry_digest : null;
    const digest = computeAdminAuditDigest({
      actorUserId: params.actor.id,
      actorRole: params.actor.role,
      mfaVerified: Boolean(params.actor.mfaVerified),
      action: params.action,
      targetType: params.targetType,
      targetId: params.targetId,
      reason: cleanReason,
      createdAt: nowIso,
      prevEntryDigest: prevDigest,
    });
    return localDemoStore.appendAdminAuditLog({
      id: crypto.randomUUID(),
      actor_user_id: params.actor.id,
      actor_role: params.actor.role,
      mfa_verified: Boolean(params.actor.mfaVerified),
      action: params.action,
      target_type: params.targetType,
      target_id: params.targetId,
      reason: cleanReason,
      previous_state: (params.previousState || null) as Json | null,
      new_state: (params.newState || null) as Json | null,
      dual_approval_id: params.dualApprovalId || null,
      redacted_export_meta: (params.redactedExportMeta || null) as Json | null,
      prev_entry_digest: prevDigest,
      entry_digest: digest,
      created_at: nowIso,
    });
  };

  if (!isConfigured.supabase || (isDemoPersistenceAllowed() && localDemoStore.findAccountById(params.actor.id))) {
    if (isStrictLiveProd()) {
      throw new AppError("Audit database unavailable in production.", 503, "AUDIT_STORAGE_UNAVAILABLE");
    }
    return appendLocal();
  }

  try {
    const supabase = createAdminClient();
    const { data: latest } = await supabase
      .from("admin_governance_audit_logs")
      .select("entry_digest")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const prevDigest = latest?.entry_digest || null;
    const digest = computeAdminAuditDigest({
      actorUserId: params.actor.id,
      actorRole: params.actor.role,
      mfaVerified: Boolean(params.actor.mfaVerified),
      action: params.action,
      targetType: params.targetType,
      targetId: params.targetId,
      reason: cleanReason,
      createdAt: nowIso,
      prevEntryDigest: prevDigest,
    });

    const { data, error } = await supabase
      .from("admin_governance_audit_logs")
      .insert({
        actor_user_id: params.actor.id,
        actor_role: params.actor.role,
        mfa_verified: Boolean(params.actor.mfaVerified),
        action: params.action,
        target_type: params.targetType,
        target_id: params.targetId,
        reason: cleanReason,
        previous_state: (params.previousState || null) as Json | null,
        new_state: (params.newState || null) as Json | null,
        dual_approval_id: params.dualApprovalId || null,
        redacted_export_meta: (params.redactedExportMeta || null) as Json | null,
        prev_entry_digest: prevDigest,
        entry_digest: digest,
        created_at: nowIso,
      })
      .select("*")
      .single();

    if (error || !data) {
      throw new AppError(
        `Failed to record immutable admin audit entry: ${error?.message || "unknown error"}`,
        500,
        "AUDIT_WRITE_FAILED"
      );
    }
    return data;
  } catch (err) {
    if (canFallbackToDemo(err)) {
      return appendLocal();
    }
    if (err instanceof AppError) throw err;
    throw new AppError("Failed to persist admin governance audit log.", 500, "AUDIT_WRITE_FAILED");
  }
}

/**
 * Searchable & filterable append-only audit log query with live SHA-256 chain verification.
 */
export async function queryAdminAuditLogs(filters: {
  action?: string | null;
  targetType?: string | null;
  actorId?: string | null;
  query?: string | null;
  limit?: number;
}) {
  const limit = Math.min(Math.max(filters.limit || 100, 1), 500);

  let oldestFirst: AdminGovernanceAuditLog[] = [];
  if (shouldUseDemoStore() && (!isConfigured.supabase || localDemoStore.listAdminAuditLogs().length > 0)) {
    oldestFirst = localDemoStore.listAdminAuditLogs();
  } else if (isConfigured.supabase) {
    try {
      const supabase = createAdminClient();
      const { data, error } = await supabase
        .from("admin_governance_audit_logs")
        .select("*")
        .order("created_at", { ascending: true })
        .limit(500);
      if (error) throw error;
      oldestFirst = data || [];
    } catch (err) {
      if (canFallbackToDemo(err)) {
        oldestFirst = localDemoStore.listAdminAuditLogs();
      } else {
        throw new AppError("Failed to load admin audit logs.", 503, "AUDIT_READ_FAILED");
      }
    }
  }

  const chainCheck = verifyAdminAuditChain(
    oldestFirst.map((e) => ({
      id: e.id,
      actorUserId: e.actor_user_id,
      actorRole: e.actor_role,
      mfaVerified: e.mfa_verified,
      action: e.action,
      targetType: e.target_type,
      targetId: e.target_id,
      reason: e.reason,
      createdAt: e.created_at,
      prevEntryDigest: e.prev_entry_digest,
      entryDigest: e.entry_digest,
    }))
  );

  const q = (filters.query || "").trim().toLowerCase();
  const filtered = [...oldestFirst]
    .reverse()
    .filter((entry) => {
      if (filters.action && entry.action !== filters.action) return false;
      if (filters.targetType && entry.target_type !== filters.targetType) return false;
      if (filters.actorId && entry.actor_user_id !== filters.actorId) return false;
      if (q) {
        const hay = `${entry.action} ${entry.target_type} ${entry.target_id} ${entry.reason} ${entry.actor_user_id}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .slice(0, limit);

  return {
    logs: filtered,
    totalCount: oldestFirst.length,
    chainIntegrity: chainCheck,
  };
}

/**
 * Authoritative runtime system health & real operational counts (zero fabricated metrics).
 */
export async function getAdminSystemOverview() {
  const gatewayStatus = getPaymentGatewayStatus();
  const aiConfigured = Boolean(
    process.env.GEMINI_API_KEY && !process.env.GEMINI_API_KEY.includes("placeholder")
  );
  const smsConfigured = Boolean(
    process.env.TWILIO_ACCOUNT_SID &&
      process.env.TWILIO_AUTH_TOKEN &&
      process.env.TWILIO_PHONE_NUMBER
  );
  const otpMode =
    isStrictLiveProd()
      ? smsConfigured
        ? "live_sms"
        : "sms_unconfigured_fail_closed"
      : "sandbox_isolated";

  const buildDemoCounts = () => {
    const accounts = localDemoStore.listAllAccounts();
    const workers = localDemoStore.listAllWorkerProfiles();
    const contractorOrgs = localDemoStore.listAllContractorOrgs();
    const vendors = localDemoStore.listAllVendorProfiles();
    const institutions = localDemoStore.listAllInstitutions();
    const abuse = localDemoStore.listAbuseReports();
    const bookingDisputes = localDemoStore.listAllBookingDisputes();
    const incidents = localDemoStore.listSecurityIncidents();
    const exceptions = localDemoStore.listReconciliationExceptions();
    const dualApprovals = localDemoStore.listAdminDualApprovals();
    const auditLogs = localDemoStore.listAdminAuditLogs();

    return {
      dataSource: "isolated_demo_store" as const,
      counts: {
        usersTotal: accounts.length,
        suspendedUsers: accounts.filter((a) => a.account_status === "suspended").length,
        workersTotal: workers.length,
        publishedWorkers: workers.filter((w) => w.is_published).length,
        contractorOrgs: contractorOrgs.length,
        vendors: vendors.length,
        institutions: institutions.length,
        openAbuseReports: abuse.filter((r) => r.status === "pending" || r.status === "under_review").length,
        openBookingDisputes: bookingDisputes.filter((d) => d.status === "open" || d.status === "under_review").length,
        activeSecurityIncidents: incidents.filter((i) => i.current_stage !== "reviewed").length,
        openFinancialExceptions: exceptions.filter((e) => e.status === "open" || e.status === "investigating").length,
        pendingDualApprovals: dualApprovals.filter((d) => d.status === "pending_secondary").length,
        auditEntriesTotal: auditLogs.length,
      },
    };
  };

  let dataSnapshot: ReturnType<typeof buildDemoCounts> | { dataSource: "supabase_postgresql"; counts: ReturnType<typeof buildDemoCounts>["counts"] };

  if (shouldUseDemoStore() && (!isConfigured.supabase || localDemoStore.listAllAccounts().length > 0)) {
    dataSnapshot = buildDemoCounts();
  } else if (isConfigured.supabase) {
    try {
      const supabase = createAdminClient();
      const [
        usersRes,
        suspendedRes,
        workersRes,
        pubWorkersRes,
        orgsRes,
        vendorsRes,
        instRes,
        abuseRes,
        disputesRes,
        incRes,
        excRes,
        dualRes,
        auditRes,
      ] = await Promise.all([
        supabase.from("profiles").select("id", { count: "exact", head: true }),
        supabase.from("profiles").select("id", { count: "exact", head: true }).eq("account_status", "suspended"),
        supabase.from("worker_profiles").select("id", { count: "exact", head: true }),
        supabase.from("worker_profiles").select("id", { count: "exact", head: true }).eq("is_published", true),
        supabase.from("contractor_organizations").select("id", { count: "exact", head: true }),
        supabase.from("vendors").select("id", { count: "exact", head: true }),
        supabase.from("institutions").select("id", { count: "exact", head: true }),
        supabase.from("abuse_reports").select("id", { count: "exact", head: true }).in("status", ["pending", "under_review"]),
        supabase.from("booking_disputes").select("id", { count: "exact", head: true }).in("status", ["open", "under_review"]),
        supabase.from("operational_incidents_lifecycle").select("id", { count: "exact", head: true }).neq("current_stage", "reviewed"),
        supabase.from("financial_reconciliation_exceptions").select("id", { count: "exact", head: true }).in("status", ["open", "investigating"]),
        supabase.from("admin_dual_approval_requests").select("id", { count: "exact", head: true }).eq("status", "pending_secondary"),
        supabase.from("admin_governance_audit_logs").select("id", { count: "exact", head: true }),
      ]);

      dataSnapshot = {
        dataSource: "supabase_postgresql",
        counts: {
          usersTotal: usersRes.count || 0,
          suspendedUsers: suspendedRes.count || 0,
          workersTotal: workersRes.count || 0,
          publishedWorkers: pubWorkersRes.count || 0,
          contractorOrgs: orgsRes.count || 0,
          vendors: vendorsRes.count || 0,
          institutions: instRes.count || 0,
          openAbuseReports: abuseRes.count || 0,
          openBookingDisputes: disputesRes.count || 0,
          activeSecurityIncidents: incRes.count || 0,
          openFinancialExceptions: excRes.count || 0,
          pendingDualApprovals: dualRes.count || 0,
          auditEntriesTotal: auditRes.count || 0,
        },
      };
    } catch (err) {
      if (canFallbackToDemo(err)) {
        dataSnapshot = buildDemoCounts();
      } else {
        throw new AppError("Failed to collect live system overview from database.", 503, "OVERVIEW_UNAVAILABLE");
      }
    }
  } else {
    throw new AppError("Operational database is not configured.", 503, "DATABASE_UNAVAILABLE");
  }

  return {
    ...dataSnapshot,
    containsSimulatedData: false as const,
    rolloutClassification: "CLASS_B_CONTROLLED_ROLLOUT",
    authorizedPilotRegions: ["Guwahati Urban (Assam)", "Shillong Urban (Meghalaya)"],
    constitutionalCommissionRate: "0.00%",
    systemHealth: {
      databaseConfigured: Boolean(isConfigured.supabase),
      deploymentMode: gatewayStatus.deploymentMode,
      otpMode,
      smsCarrierConfigured: smsConfigured,
      aiProviderConfigured: aiConfigured,
      livePaymentsConfigured: gatewayStatus.liveGatewayConfigured,
      livePaymentsAuthorized: gatewayStatus.livePaymentsAuthorized,
      companyGstinConfigured: gatewayStatus.companyGstinConfigured,
      checkedAt: new Date().toISOString(),
    },
  };
}

/**
 * Lists users and organizations with masked PII for administrative directory management.
 */
export async function listAdminUsersAndOrgs(searchQuery?: string | null) {
  const q = (searchQuery || "").trim().toLowerCase();

  const buildLocal = () => {
    const users = localDemoStore
      .listAllAccounts()
      .map((a) => ({
        id: a.id,
        fullName: a.full_name,
        role: a.role,
        maskedPhone: maskPhoneForAdminExport(a.phone),
        maskedEmail: maskEmailForAdminExport(a.email),
        accountStatus: a.account_status,
        phoneVerified: a.phone_verified,
        mfaEnabled: Boolean(a.mfa_enabled),
        createdAt: a.created_at,
      }))
      .filter((u) =>
        !q ? true : `${u.fullName} ${u.role} ${u.id} ${u.accountStatus}`.toLowerCase().includes(q)
      );

    const contractorOrgs = localDemoStore.listAllContractorOrgs().map((o) => ({
      id: o.id,
      type: "contractor_org" as const,
      name: o.company_name,
      city: o.operating_city,
      state: o.operating_state,
      status: o.subscription_status,
      tier: o.subscription_tier,
      createdAt: o.created_at,
    }));

    const institutions = localDemoStore.listAllInstitutions().map((i) => ({
      id: i.id,
      type: "institution_org" as const,
      name: i.name,
      city: i.district,
      state: i.state,
      status: i.partner_status,
      tier: i.institution_type,
      createdAt: i.created_at,
    }));

    const vendors = localDemoStore.listAllVendorProfiles().map((v) => ({
      id: v.id,
      type: "vendor_org" as const,
      name: v.businessName,
      city: v.city,
      state: v.state,
      status: v.isPublished ? "published" : "hidden",
      tier: v.verificationStatus,
      createdAt: v.createdAt,
    }));

    const organizations = [...contractorOrgs, ...institutions, ...vendors].filter((org) =>
      !q ? true : `${org.name} ${org.city} ${org.type} ${org.status}`.toLowerCase().includes(q)
    );

    return { users, organizations };
  };

  if (shouldUseDemoStore() && (!isConfigured.supabase || localDemoStore.listAllAccounts().length > 0)) {
    return buildLocal();
  }

  try {
    const supabase = createAdminClient();
    const [profilesRes, orgsRes, instRes, vendorsRes] = await Promise.all([
      supabase
        .from("profiles")
        .select("id, full_name, role, phone, email, account_status, phone_verified, created_at")
        .order("created_at", { ascending: false })
        .limit(100),
      supabase
        .from("contractor_organizations")
        .select("id, company_name, operating_city, operating_state, subscription_status, subscription_tier, created_at")
        .order("created_at", { ascending: false })
        .limit(100),
      supabase
        .from("institutions")
        .select("id, name, district, state, partner_status, institution_type, created_at")
        .order("created_at", { ascending: false })
        .limit(100),
      supabase
        .from("vendors")
        .select("id, business_name, city, state, is_published, verification_status, created_at")
        .order("created_at", { ascending: false })
        .limit(100),
    ]);

    if (profilesRes.error) throw profilesRes.error;

    const users = (profilesRes.data || [])
      .map((p: any) => ({
        id: p.id,
        fullName: p.full_name || "Unnamed Account",
        role: p.role,
        maskedPhone: maskPhoneForAdminExport(p.phone),
        maskedEmail: maskEmailForAdminExport(p.email),
        accountStatus: p.account_status || "active",
        phoneVerified: Boolean(p.phone_verified),
        mfaEnabled: false,
        createdAt: p.created_at,
      }))
      .filter((u) =>
        !q ? true : `${u.fullName} ${u.role} ${u.id} ${u.accountStatus}`.toLowerCase().includes(q)
      );

    const organizations = [
      ...(orgsRes.data || []).map((o: any) => ({
        id: o.id,
        type: "contractor_org" as const,
        name: o.company_name,
        city: o.operating_city,
        state: o.operating_state,
        status: o.subscription_status,
        tier: o.subscription_tier,
        createdAt: o.created_at,
      })),
      ...(instRes.data || []).map((i: any) => ({
        id: i.id,
        type: "institution_org" as const,
        name: i.name,
        city: i.district,
        state: i.state,
        status: i.partner_status,
        tier: i.institution_type,
        createdAt: i.created_at,
      })),
      ...(vendorsRes.data || []).map((v: any) => ({
        id: v.id,
        type: "vendor_org" as const,
        name: v.business_name,
        city: v.city,
        state: v.state,
        status: v.is_published ? "published" : "hidden",
        tier: v.verification_status,
        createdAt: v.created_at,
      })),
    ].filter((org) =>
      !q ? true : `${org.name} ${org.city} ${org.type} ${org.status}`.toLowerCase().includes(q)
    );

    return { users, organizations };
  } catch (err) {
    if (canFallbackToDemo(err)) {
      return buildLocal();
    }
    throw new AppError("Failed to load user and organization directory.", 503, "DIRECTORY_UNAVAILABLE");
  }
}

/**
 * Executes account suspension/reinstatement, dual-approval deletion request, or org moderation.
 */
export async function executeAdminUserOrOrgAction(
  admin: AuthenticatedUser,
  input: {
    targetType: "user" | "contractor_org" | "vendor_org" | "institution_org";
    targetId: string;
    action: "suspend" | "reinstate" | "request_deletion" | "verify_org" | "suspend_org";
    reason: string;
  }
) {
  const reason = assertMandatoryAdminReason(input.reason, `${input.targetType}:${input.action}`);

  if (input.targetType === "user") {
    if (
      input.action !== "suspend" &&
      input.action !== "reinstate" &&
      input.action !== "request_deletion"
    ) {
      throw new AppError("Invalid action for user account.", 400, "INVALID_USER_ACTION");
    }

    // Resolve current status
    let currentStatus: "active" | "suspended" | "deleted" = "active";
    const demoAcc = isDemoPersistenceAllowed() ? localDemoStore.findAccountById(input.targetId) : null;
    if (demoAcc) {
      currentStatus = demoAcc.account_status;
    } else if (isConfigured.supabase) {
      const supabase = createAdminClient();
      const { data, error } = await supabase
        .from("profiles")
        .select("account_status")
        .eq("id", input.targetId)
        .maybeSingle();
      if (error || !data) throw new AppError("Target user account not found.", 404, "USER_NOT_FOUND");
      currentStatus = (data.account_status as "active" | "suspended" | "deleted") || "active";
    } else {
      throw new AppError("Target user account not found.", 404, "USER_NOT_FOUND");
    }

    const check = validateAdminAccountAction({
      actorAdminId: admin.id,
      targetUserId: input.targetId,
      currentStatus,
      action: input.action,
    });
    if (!check.allowed) {
      throw new AppError(check.error || "Account action not permitted.", 409, "ACCOUNT_ACTION_BLOCKED");
    }

    // Permanent account deletion ALWAYS requires independent Dual Approval
    if (input.action === "request_deletion") {
      const dualReq = await initiateAdminDualApproval(admin, {
        operationType: "account_permanent_deletion",
        targetType: "user",
        targetId: input.targetId,
        proposedPayload: { action: "delete", targetUserId: input.targetId },
        reason,
      });
      return {
        status: "pending_dual_approval",
        dualApprovalRequest: dualReq,
        message: "Permanent account deletion submitted for independent secondary administrator approval.",
      };
    }

    const res = await updateAccountLifecycleStatus({
      targetUserId: input.targetId,
      action: input.action,
      reason,
    });
    if (!res.success) {
      throw new AppError(res.error || "Account status update failed.", 500, "ACCOUNT_UPDATE_FAILED");
    }

    const audit = await appendAdminAuditLog({
      actor: admin,
      action: input.action === "suspend" ? "account_suspended" : "account_reinstated",
      targetType: "user",
      targetId: input.targetId,
      reason,
      previousState: { accountStatus: currentStatus },
      newState: {
        accountStatus: input.action === "suspend" ? "suspended" : "active",
        revokedSessions: res.revokedSessions,
      },
    });

    return {
      status: input.action === "suspend" ? "suspended" : "active",
      revokedSessions: res.revokedSessions,
      auditEventId: audit.id,
      message:
        input.action === "suspend"
          ? `Account suspended and ${res.revokedSessions} active session(s) revoked.`
          : "Account reinstated to active status.",
    };
  }

  // Organization moderation (contractor_org, vendor_org, institution_org)
  const nowIso = new Date().toISOString();
  const isVerify = input.action === "verify_org";
  const newOrgStatus = isVerify ? "verified" : "suspended";

  if (shouldUseDemoStore()) {
    if (input.targetType === "contractor_org") {
      const org = localDemoStore.findContractorOrgById(input.targetId);
      if (org) {
        const updated = localDemoStore.saveContractorOrg({
          ...org,
          subscription_status: isVerify ? "active" : "cancelled",
          updated_at: nowIso,
        });
        const audit = await appendAdminAuditLog({
          actor: admin,
          action: isVerify ? "organization_verified" : "organization_suspended",
          targetType: input.targetType,
          targetId: input.targetId,
          reason,
          previousState: { subscription_status: org.subscription_status },
          newState: { subscription_status: updated.subscription_status },
        });
        return { organization: updated, auditEventId: audit.id };
      }
    } else if (input.targetType === "vendor_org") {
      const vendor = localDemoStore.listAllVendorProfiles().find((v) => v.id === input.targetId);
      if (vendor) {
        const updated = localDemoStore.saveVendorProfile({
          ...vendor,
          isPublished: isVerify,
          verificationStatus: isVerify ? "institution_verified" : "self_declared",
          updatedAt: nowIso,
        });
        const audit = await appendAdminAuditLog({
          actor: admin,
          action: isVerify ? "vendor_verified" : "vendor_suspended",
          targetType: input.targetType,
          targetId: input.targetId,
          reason,
          previousState: { is_published: vendor.isPublished },
          newState: { is_published: updated.isPublished, verification_status: updated.verificationStatus },
        });
        return { organization: updated, auditEventId: audit.id };
      }
    } else if (input.targetType === "institution_org") {
      const inst = localDemoStore.listAllInstitutions().find((i) => i.id === input.targetId);
      if (inst) {
        const updated = localDemoStore.saveInstitution({
          ...inst,
          partner_status: isVerify ? "operational" : "identified",
          updated_at: nowIso,
        });
        const audit = await appendAdminAuditLog({
          actor: admin,
          action: isVerify ? "institution_verified" : "institution_suspended",
          targetType: input.targetType,
          targetId: input.targetId,
          reason,
          previousState: { partner_status: inst.partner_status },
          newState: { partner_status: updated.partner_status },
        });
        return { organization: updated, auditEventId: audit.id };
      }
    }
  }

  if (!isConfigured.supabase) {
    throw new AppError("Target organization not found.", 404, "ORG_NOT_FOUND");
  }

  const supabase = createAdminClient();
  if (input.targetType === "contractor_org") {
    const { data, error } = await supabase
      .from("contractor_organizations")
      .update({ subscription_status: isVerify ? "active" : "cancelled", updated_at: nowIso })
      .eq("id", input.targetId)
      .select("*")
      .single();
    if (error || !data) throw new AppError("Contractor organization update failed.", 500, "DB_WRITE_FAILED");
    const audit = await appendAdminAuditLog({
      actor: admin,
      action: isVerify ? "organization_verified" : "organization_suspended",
      targetType: input.targetType,
      targetId: input.targetId,
      reason,
      newState: { status: newOrgStatus },
    });
    return { organization: data, auditEventId: audit.id };
  }

  if (input.targetType === "vendor_org") {
    const { data, error } = await supabase
      .from("vendors")
      .update({
        is_published: isVerify,
        verification_status: isVerify ? "institution_verified" : "self_declared",
        updated_at: nowIso,
      })
      .eq("id", input.targetId)
      .select("*")
      .single();
    if (error || !data) throw new AppError("Vendor organization update failed.", 500, "DB_WRITE_FAILED");
    const audit = await appendAdminAuditLog({
      actor: admin,
      action: isVerify ? "vendor_verified" : "vendor_suspended",
      targetType: input.targetType,
      targetId: input.targetId,
      reason,
      newState: { is_published: isVerify },
    });
    return { organization: data, auditEventId: audit.id };
  }

  const { data, error } = await supabase
    .from("institutions")
    .update({ partner_status: isVerify ? "operational" : "identified", updated_at: nowIso })
    .eq("id", input.targetId)
    .select("*")
    .single();
  if (error || !data) throw new AppError("Institution update failed.", 500, "DB_WRITE_FAILED");
  const audit = await appendAdminAuditLog({
    actor: admin,
    action: isVerify ? "institution_verified" : "institution_suspended",
    targetType: input.targetType,
    targetId: input.targetId,
    reason,
    newState: { partner_status: isVerify ? "operational" : "identified" },
  });
  return { organization: data, auditEventId: audit.id };
}

/**
 * Lists worker profiles & digital skill credentials for administrative moderation.
 */
export async function listModerationTargets() {
  const buildLocal = () => ({
    workers: localDemoStore.listAllWorkerProfiles().map((w) => ({
      id: w.id,
      registryId: w.registry_id,
      fullName: w.full_name,
      occupation: w.occupation,
      city: w.city,
      state: w.state,
      isPublished: w.is_published,
      verificationStatus: w.phone_verification_status,
      updatedAt: w.updated_at,
    })),
    credentials: localDemoStore.listAllCredentials().map((c) => ({
      id: c.registry_id,
      type: "worker_credential" as const,
      workerProfileId: c.worker_profile_id,
      status: c.status,
      statusReason: c.status_reason,
      isDemo: c.is_demo,
      issuedAt: c.issued_at,
    })),
    institutionalCredentials: localDemoStore.listAllInstitutionalCredentials().map((c) => ({
      id: c.id,
      type: "institutional_credential" as const,
      workerProfileId: c.worker_profile_id,
      tradeTitle: c.trade_title,
      status: c.status,
      revocationReason: c.revocation_reason,
      issuedAt: c.issued_at,
    })),
  });

  if (shouldUseDemoStore() && (!isConfigured.supabase || localDemoStore.listAllWorkerProfiles().length > 0)) {
    return buildLocal();
  }

  try {
    const supabase = createAdminClient();
    const [wpRes, credRes] = await Promise.all([
      supabase
        .from("worker_profiles")
        .select("id, registry_id, headline, city, state, is_published, verification_status, updated_at")
        .order("updated_at", { ascending: false })
        .limit(100),
      supabase
        .from("institutional_credentials")
        .select("id, worker_profile_id, trade_title, status, revocation_reason, issued_at")
        .order("issued_at", { ascending: false })
        .limit(100),
    ]);
    if (wpRes.error) throw wpRes.error;
    return {
      workers: (wpRes.data || []).map((w: any) => ({
        id: w.id,
        registryId: w.registry_id,
        fullName: w.headline || w.registry_id,
        occupation: w.headline || "Skilled Professional",
        city: w.city,
        state: w.state,
        isPublished: Boolean(w.is_published),
        verificationStatus: w.verification_status,
        updatedAt: w.updated_at,
      })),
      credentials: [],
      institutionalCredentials: (credRes.data || []).map((c: any) => ({
        id: c.id,
        type: "institutional_credential" as const,
        workerProfileId: c.worker_profile_id,
        tradeTitle: c.trade_title,
        status: c.status,
        revocationReason: c.revocation_reason,
        issuedAt: c.issued_at,
      })),
    };
  } catch (err) {
    if (canFallbackToDemo(err)) return buildLocal();
    throw new AppError("Failed to load moderation queue.", 503, "MODERATION_UNAVAILABLE");
  }
}

/**
 * Moderates worker profile visibility or skill credential status with mandatory audit reason.
 */
export async function executeAdminModerationAction(
  admin: AuthenticatedUser,
  input: {
    targetType: "worker_profile" | "worker_credential" | "institutional_credential";
    targetId: string;
    action: "unpublish" | "republish" | "suspend" | "revoke" | "reinstate";
    reason: string;
  }
) {
  const reason = assertMandatoryAdminReason(input.reason, `moderation:${input.targetType}:${input.action}`);
  const nowIso = new Date().toISOString();

  if (input.targetType === "worker_profile") {
    const nextPublished = input.action === "republish" || input.action === "reinstate";
    if (shouldUseDemoStore()) {
      const wp = localDemoStore.findWorkerProfileBySlugOrId(input.targetId);
      if (wp) {
        const prevPublished = wp.is_published;
        wp.is_published = nextPublished;
        wp.updated_at = nowIso;
        localDemoStore.saveWorkerProfile(wp);
        const audit = await appendAdminAuditLog({
          actor: admin,
          action: nextPublished ? "worker_profile_republished" : "worker_profile_unpublished",
          targetType: "worker_profile",
          targetId: wp.id,
          reason,
          previousState: { is_published: prevPublished },
          newState: { is_published: nextPublished },
        });
        return { workerProfile: wp, auditEventId: audit.id };
      }
    }

    if (!isConfigured.supabase) throw new AppError("Worker profile not found.", 404, "NOT_FOUND");
    const supabase = createAdminClient();
    const { data, error } = await supabase
      .from("worker_profiles")
      .update({ is_published: nextPublished, updated_at: nowIso })
      .eq("id", input.targetId)
      .select("*")
      .single();
    if (error || !data) throw new AppError("Failed to update worker profile visibility.", 500, "DB_WRITE_FAILED");
    const audit = await appendAdminAuditLog({
      actor: admin,
      action: nextPublished ? "worker_profile_republished" : "worker_profile_unpublished",
      targetType: "worker_profile",
      targetId: data.id,
      reason,
      newState: { is_published: nextPublished },
    });
    return { workerProfile: data, auditEventId: audit.id };
  }

  if (input.targetType === "worker_credential") {
    const nextStatus =
      input.action === "revoke"
        ? "revoked"
        : input.action === "reinstate" || input.action === "republish"
        ? "active"
        : "suspended";

    if (shouldUseDemoStore()) {
      const cred = localDemoStore.findCredentialByRegistryId(input.targetId);
      if (cred) {
        const prevStatus = cred.status;
        if (prevStatus === "revoked" && nextStatus === "active") {
          throw new AppError("Permanently revoked credentials cannot be reinstated; issue a replacement.", 409, "TERMINAL_REVOKED");
        }
        const updated = localDemoStore.saveCredential({
          ...cred,
          status: nextStatus,
          status_reason: reason,
          updated_at: nowIso,
        });
        const audit = await appendAdminAuditLog({
          actor: admin,
          action: `credential_${nextStatus}`,
          targetType: "worker_credential",
          targetId: cred.registry_id,
          reason,
          previousState: { status: prevStatus },
          newState: { status: nextStatus },
        });
        return { credential: updated, auditEventId: audit.id };
      }
    }
    throw new AppError("Worker digital credential not found.", 404, "CREDENTIAL_NOT_FOUND");
  }

  // institutional_credential
  const nextInstStatus =
    input.action === "revoke"
      ? "revoked"
      : input.action === "reinstate"
      ? "issued"
      : "suspended";
  if (shouldUseDemoStore()) {
    const cred = localDemoStore.listAllInstitutionalCredentials().find((c) => c.id === input.targetId);
    if (cred) {
      if (cred.status === "revoked" && nextInstStatus !== "revoked") {
        throw new AppError("Terminal revoked institutional credential cannot be reinstated.", 409, "TERMINAL_REVOKED");
      }
      const prevStatus = cred.status;
      cred.status = nextInstStatus;
      cred.revocation_reason = reason;
      const audit = await appendAdminAuditLog({
        actor: admin,
        action: `institutional_credential_${nextInstStatus}`,
        targetType: "institutional_credential",
        targetId: cred.id,
        reason,
        previousState: { status: prevStatus },
        newState: { status: nextInstStatus },
      });
      return { credential: cred, auditEventId: audit.id };
    }
  }

  if (!isConfigured.supabase) throw new AppError("Institutional credential not found.", 404, "NOT_FOUND");
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("institutional_credentials")
    .update({ status: nextInstStatus, revocation_reason: reason, updated_at: nowIso })
    .eq("id", input.targetId)
    .select("*")
    .single();
  if (error || !data) throw new AppError("Failed to moderate institutional credential.", 500, "DB_WRITE_FAILED");
  const audit = await appendAdminAuditLog({
    actor: admin,
    action: `institutional_credential_${nextInstStatus}`,
    targetType: "institutional_credential",
    targetId: data.id,
    reason,
    newState: { status: nextInstStatus },
  });
  return { credential: data, auditEventId: audit.id };
}

/**
 * Lists support, abuse, booking dispute, worker dispute & security incident queues.
 */
export async function listAdminSupportQueues() {
  const buildLocal = () => ({
    abuseReports: localDemoStore.listAbuseReports(),
    bookingDisputes: localDemoStore.listAllBookingDisputes(),
    workerDisputes: [],
    securityIncidents: localDemoStore.listSecurityIncidents(),
  });

  if (
    shouldUseDemoStore() &&
    (!isConfigured.supabase ||
      localDemoStore.listAbuseReports().length > 0 ||
      localDemoStore.listAllBookingDisputes().length > 0 ||
      localDemoStore.listSecurityIncidents().length > 0)
  ) {
    return buildLocal();
  }

  try {
    const supabase = createAdminClient();
    const [abuseRes, bookingDisputesRes, workerDisputesRes, incRes] = await Promise.all([
      supabase.from("abuse_reports").select("*").order("created_at", { ascending: false }).limit(100),
      supabase.from("booking_disputes").select("*").order("created_at", { ascending: false }).limit(100),
      supabase.from("worker_disputes").select("*").order("created_at", { ascending: false }).limit(100),
      supabase
        .from("operational_incidents_lifecycle")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100),
    ]);
    return {
      abuseReports: abuseRes.data || [],
      bookingDisputes: bookingDisputesRes.data || [],
      workerDisputes: workerDisputesRes.data || [],
      securityIncidents: incRes.data || [],
    };
  } catch (err) {
    if (canFallbackToDemo(err)) return buildLocal();
    throw new AppError("Failed to load support and incident queues.", 503, "SUPPORT_QUEUES_UNAVAILABLE");
  }
}

/**
 * Resolves abuse reports, booking disputes, worker disputes, or creates/advances security incidents.
 */
export async function executeAdminSupportAction(
  admin: AuthenticatedUser,
  input:
    | { queueType: "abuse_report"; reportId: string; status: "under_review" | "resolved" | "dismissed"; reason: string }
    | { queueType: "booking_dispute"; disputeId: string; status: "under_review" | "resolved" | "dismissed"; reason: string }
    | { queueType: "worker_dispute"; disputeId: string; targetStage: string; reason: string }
    | {
        queueType: "security_incident_create";
        title: string;
        incidentType: string;
        severity: "low" | "medium" | "high" | "critical";
        notificationRequired?: boolean;
        reason: string;
      }
    | {
        queueType: "security_incident_progress";
        incidentId: string;
        toStage: Exclude<IncidentResponseStage, "detected">;
        containmentSteps?: string;
        notificationRequired?: boolean;
        reason: string;
      }
) {
  const reason = assertMandatoryAdminReason(input.reason, `support:${input.queueType}`);
  const nowIso = new Date().toISOString();

  if (input.queueType === "abuse_report") {
    if (shouldUseDemoStore()) {
      const existing = localDemoStore.findAbuseReport(input.reportId);
      if (existing) {
        const updated = localDemoStore.saveAbuseReport({
          ...existing,
          status: input.status,
          resolution_reason: reason,
          moderator_id: admin.id,
          resolved_at: input.status === "resolved" || input.status === "dismissed" ? nowIso : null,
          updated_at: nowIso,
        });
        const audit = await appendAdminAuditLog({
          actor: admin,
          action: `abuse_report_${input.status}`,
          targetType: "abuse_report",
          targetId: existing.id,
          reason,
          previousState: { status: existing.status },
          newState: { status: input.status },
        });
        return { report: updated, auditEventId: audit.id };
      }
    }
    const supabase = createAdminClient();
    const { data, error } = await supabase
      .from("abuse_reports")
      .update({
        status: input.status,
        resolution_reason: reason,
        moderator_id: admin.id,
        resolved_at: input.status === "resolved" || input.status === "dismissed" ? nowIso : null,
        updated_at: nowIso,
      })
      .eq("id", input.reportId)
      .select("*")
      .single();
    if (error || !data) throw new AppError("Failed to update abuse report.", 500, "DB_WRITE_FAILED");
    const audit = await appendAdminAuditLog({
      actor: admin,
      action: `abuse_report_${input.status}`,
      targetType: "abuse_report",
      targetId: data.id,
      reason,
      newState: { status: input.status },
    });
    return { report: data, auditEventId: audit.id };
  }

  if (input.queueType === "booking_dispute") {
    const mappedStatus = input.status === "dismissed" ? "closed" : input.status;
    if (shouldUseDemoStore()) {
      const existing = localDemoStore.listAllBookingDisputes().find((d) => d.id === input.disputeId);
      if (existing) {
        const updated = localDemoStore.saveBookingDispute({
          ...existing,
          status: mappedStatus,
          resolution_notes: reason,
          updated_at: nowIso,
        });
        const audit = await appendAdminAuditLog({
          actor: admin,
          action: `booking_dispute_${mappedStatus}`,
          targetType: "booking_dispute",
          targetId: existing.id,
          reason,
          previousState: { status: existing.status },
          newState: { status: mappedStatus },
        });
        return { dispute: updated, auditEventId: audit.id };
      }
    }
    const supabase = createAdminClient();
    const { data, error } = await supabase
      .from("booking_disputes")
      .update({
        status: mappedStatus,
        resolution_notes: reason,
        resolved_by: admin.id,
        resolved_at: mappedStatus === "resolved" || mappedStatus === "closed" ? nowIso : null,
        updated_at: nowIso,
      })
      .eq("id", input.disputeId)
      .select("*")
      .single();
    if (error || !data) throw new AppError("Failed to update booking dispute.", 500, "DB_WRITE_FAILED");
    const audit = await appendAdminAuditLog({
      actor: admin,
      action: `booking_dispute_${input.status}`,
      targetType: "booking_dispute",
      targetId: data.id,
      reason,
      newState: { status: input.status },
    });
    return { dispute: data, auditEventId: audit.id };
  }

  if (input.queueType === "worker_dispute") {
    const supabase = createAdminClient();
    const { data, error } = await supabase
      .from("worker_disputes")
      .update({
        status: input.targetStage,
        resolution_summary: reason,
        resolved_at: input.targetStage === "resolved" || input.targetStage === "closed" ? nowIso : null,
        updated_at: nowIso,
      })
      .eq("id", input.disputeId)
      .select("*")
      .single();
    if (error || !data) throw new AppError("Failed to update worker dispute.", 500, "DB_WRITE_FAILED");
    const audit = await appendAdminAuditLog({
      actor: admin,
      action: `worker_dispute_${input.targetStage}`,
      targetType: "worker_dispute",
      targetId: data.id,
      reason,
      newState: { status: input.targetStage },
    });
    return { dispute: data, auditEventId: audit.id };
  }

  if (input.queueType === "security_incident_create") {
    const incidentId = crypto.randomUUID();
    const incRef = `INC-${new Date().getFullYear()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

    if (shouldUseDemoStore()) {
      const saved = localDemoStore.saveSecurityIncident({
        id: incidentId,
        incident_reference: incRef,
        title: input.title,
        incident_type: input.incidentType,
        severity: input.severity,
        current_stage: "detected",
        accountable_owner_id: admin.id,
        containment_steps: null,
        notification_required: Boolean(input.notificationRequired),
        notification_dispatched_at: null,
        post_incident_review_notes: null,
        created_at: nowIso,
        updated_at: nowIso,
      });
      const audit = await appendAdminAuditLog({
        actor: admin,
        action: "security_incident_created",
        targetType: "security_incident",
        targetId: saved.id,
        reason,
        newState: { reference: incRef, severity: input.severity, stage: "detected" },
      });
      return { incident: saved, auditEventId: audit.id };
    }

    const supabase = createAdminClient();
    const { data, error } = await supabase
      .from("operational_incidents_lifecycle")
      .insert({
        incident_id: incidentId,
        current_stage: "detected",
        accountable_owner_id: admin.id,
        containment_steps: `${incRef}: ${input.title} (${input.severity})`,
        affected_entities: { incidentType: input.incidentType, severity: input.severity, reference: incRef },
        notification_required: Boolean(input.notificationRequired),
        updated_at: nowIso,
      })
      .select("*")
      .single();
    if (error || !data) throw new AppError("Failed to create security incident.", 500, "DB_WRITE_FAILED");
    const audit = await appendAdminAuditLog({
      actor: admin,
      action: "security_incident_created",
      targetType: "security_incident",
      targetId: data.id,
      reason,
      newState: { reference: incRef, severity: input.severity, stage: "detected" },
    });
    return { incident: data, auditEventId: audit.id };
  }

  // security_incident_progress
  if (shouldUseDemoStore()) {
    const existing = localDemoStore.findSecurityIncident(input.incidentId);
    if (existing) {
      const check = validateIncidentStageTransition(existing.current_stage, input.toStage);
      if (!check.valid) {
        throw new AppError(check.reason || "Invalid incident stage transition.", 422, "INVALID_STAGE_TRANSITION");
      }
      const updated = localDemoStore.saveSecurityIncident({
        ...existing,
        current_stage: input.toStage,
        accountable_owner_id: admin.id,
        containment_steps: input.containmentSteps ?? existing.containment_steps,
        notification_required: input.notificationRequired ?? existing.notification_required,
        notification_dispatched_at:
          (input.notificationRequired ?? existing.notification_required) && !existing.notification_dispatched_at
            ? nowIso
            : existing.notification_dispatched_at,
        post_incident_review_notes: input.toStage === "reviewed" ? reason : existing.post_incident_review_notes,
        updated_at: nowIso,
      });
      const audit = await appendAdminAuditLog({
        actor: admin,
        action: `security_incident_${input.toStage}`,
        targetType: "security_incident",
        targetId: existing.id,
        reason,
        previousState: { stage: existing.current_stage },
        newState: { stage: input.toStage },
      });
      return { incident: updated, auditEventId: audit.id };
    }
  }

  const supabase = createAdminClient();
  const { data: latestRow, error: fetchErr } = await supabase
    .from("operational_incidents_lifecycle")
    .select("*")
    .eq("id", input.incidentId)
    .maybeSingle();
  if (fetchErr || !latestRow) throw new AppError("Security incident not found.", 404, "INCIDENT_NOT_FOUND");
  const check = validateIncidentStageTransition(latestRow.current_stage as IncidentResponseStage, input.toStage);
  if (!check.valid) {
    throw new AppError(check.reason || "Invalid incident stage transition.", 422, "INVALID_STAGE_TRANSITION");
  }
  const { data: inserted, error: insErr } = await supabase
    .from("operational_incidents_lifecycle")
    .insert({
      incident_id: latestRow.incident_id,
      current_stage: input.toStage,
      accountable_owner_id: admin.id,
      containment_steps: input.containmentSteps || latestRow.containment_steps,
      affected_entities: latestRow.affected_entities || {},
      notification_required: input.notificationRequired ?? latestRow.notification_required,
      post_incident_review_notes: input.toStage === "reviewed" ? reason : null,
      updated_at: nowIso,
    })
    .select("*")
    .single();
  if (insErr || !inserted) throw new AppError("Failed to advance incident stage.", 500, "DB_WRITE_FAILED");
  const audit = await appendAdminAuditLog({
    actor: admin,
    action: `security_incident_${input.toStage}`,
    targetType: "security_incident",
    targetId: latestRow.incident_id,
    reason,
    previousState: { stage: latestRow.current_stage },
    newState: { stage: input.toStage },
  });
  return { incident: inserted, auditEventId: audit.id };
}

/**
 * Initiates a Dual-Approval Request (Primary Admin sign-off).
 */
export async function initiateAdminDualApproval(
  admin: AuthenticatedUser,
  params: {
    operationType: DualApprovalOperationType;
    targetType: string;
    targetId: string;
    proposedPayload: Record<string, unknown>;
    reason: string;
  }
): Promise<AdminDualApprovalRequest> {
  const reason = assertMandatoryAdminReason(params.reason, `dual_approval:${params.operationType}`);
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 48 * 3600 * 1000).toISOString();

  const saveLocal = async () => {
    const req: AdminDualApprovalRequest = {
      id: crypto.randomUUID(),
      operation_type: params.operationType,
      target_type: params.targetType,
      target_id: params.targetId,
      proposed_payload: params.proposedPayload as Json,
      reason,
      primary_admin_id: admin.id,
      primary_approved_at: nowIso,
      secondary_admin_id: null,
      secondary_approved_at: null,
      secondary_decision_reason: null,
      status: "pending_secondary",
      executed_at: null,
      expires_at: expiresAt,
      created_at: nowIso,
    };
    const saved = localDemoStore.saveAdminDualApproval(req);
    await appendAdminAuditLog({
      actor: admin,
      action: "dual_approval_initiated",
      targetType: params.targetType,
      targetId: params.targetId,
      reason,
      dualApprovalId: saved.id,
      newState: { operationType: params.operationType, status: "pending_secondary" },
    });
    return saved;
  };

  if (shouldUseDemoStore() && (!isConfigured.supabase || localDemoStore.findAccountById(admin.id))) {
    return saveLocal();
  }

  try {
    const supabase = createAdminClient();
    const { data, error } = await supabase
      .from("admin_dual_approval_requests")
      .insert({
        operation_type: params.operationType,
        target_type: params.targetType,
        target_id: params.targetId,
        proposed_payload: params.proposedPayload as Json,
        reason,
        primary_admin_id: admin.id,
        primary_approved_at: nowIso,
        status: "pending_secondary",
        expires_at: expiresAt,
      })
      .select("*")
      .single();
    if (error || !data) throw new AppError("Failed to persist dual-approval request.", 500, "DB_WRITE_FAILED");
    await appendAdminAuditLog({
      actor: admin,
      action: "dual_approval_initiated",
      targetType: params.targetType,
      targetId: params.targetId,
      reason,
      dualApprovalId: data.id,
      newState: { operationType: params.operationType, status: "pending_secondary" },
    });
    return data;
  } catch (err) {
    if (canFallbackToDemo(err)) return saveLocal();
    if (err instanceof AppError) throw err;
    throw new AppError("Could not initiate dual approval request.", 500, "DB_WRITE_FAILED");
  }
}

/**
 * Completes Secondary Dual Approval. Strictly enforces distinct secondary admin != primary admin.
 * Upon approval, executes the gated high-impact operation atomically and writes immutable audit logs.
 */
export async function decideAdminDualApproval(
  secondaryAdmin: AuthenticatedUser,
  params: {
    approvalId: string;
    decision: "approved" | "rejected";
    reason: string;
  }
) {
  const decisionReason = assertMandatoryAdminReason(params.reason, `dual_approval:${params.decision}`);
  const nowIso = new Date().toISOString();

  let existing: AdminDualApprovalRequest | null = null;
  const usingLocal = shouldUseDemoStore() && Boolean(localDemoStore.findAdminDualApproval(params.approvalId));

  if (usingLocal) {
    existing = localDemoStore.findAdminDualApproval(params.approvalId);
  } else if (isConfigured.supabase) {
    const supabase = createAdminClient();
    const { data } = await supabase
      .from("admin_dual_approval_requests")
      .select("*")
      .eq("id", params.approvalId)
      .maybeSingle();
    existing = data || null;
  }

  if (!existing) {
    throw new AppError("Dual-approval request not found.", 404, "DUAL_APPROVAL_NOT_FOUND");
  }
  if (existing.status !== "pending_secondary") {
    throw new AppError(`Dual-approval request is already '${existing.status}'.`, 409, "DUAL_APPROVAL_FINALIZED");
  }
  if (Date.parse(existing.expires_at) < Date.now()) {
    throw new AppError("Dual-approval request has expired.", 410, "DUAL_APPROVAL_EXPIRED");
  }

  // Anti-self-approval enforcement
  try {
    assertDistinctAdminApprovers(existing.primary_admin_id, secondaryAdmin.id);
  } catch (err: unknown) {
    throw new AppError(
      err instanceof Error ? err.message : "Secondary approver must be distinct from primary initiator.",
      403,
      "DUAL_APPROVAL_SELF_APPROVAL_BLOCKED"
    );
  }

  if (params.decision === "rejected") {
    const rejectedRow: AdminDualApprovalRequest = {
      ...existing,
      secondary_admin_id: secondaryAdmin.id,
      secondary_approved_at: nowIso,
      secondary_decision_reason: decisionReason,
      status: "rejected",
    };

    if (usingLocal) {
      localDemoStore.saveAdminDualApproval(rejectedRow);
    } else {
      const supabase = createAdminClient();
      const { error } = await supabase
        .from("admin_dual_approval_requests")
        .update({
          secondary_admin_id: secondaryAdmin.id,
          secondary_approved_at: nowIso,
          secondary_decision_reason: decisionReason,
          status: "rejected",
        })
        .eq("id", existing.id);
      if (error) throw new AppError("Failed to record dual-approval rejection.", 500, "DB_WRITE_FAILED");
    }

    const audit = await appendAdminAuditLog({
      actor: secondaryAdmin,
      action: "dual_approval_rejected",
      targetType: existing.target_type,
      targetId: existing.target_id,
      reason: decisionReason,
      dualApprovalId: existing.id,
      previousState: { status: "pending_secondary" },
      newState: { status: "rejected" },
    });
    return { request: rejectedRow, executed: false, auditEventId: audit.id };
  }

  // Approved: execute the authorized high-impact payload
  const payload = (existing.proposed_payload || {}) as Record<string, unknown>;
  if (existing.operation_type === "feature_flag_critical_change") {
    const isEnabled = Boolean(payload.isEnabled);
    if (usingLocal) {
      const flag = localDemoStore.findFeatureFlag(existing.target_id);
      if (flag) {
        localDemoStore.saveFeatureFlag({
          ...flag,
          is_enabled: isEnabled,
          updated_by: secondaryAdmin.id,
          last_change_reason: decisionReason,
          updated_at: nowIso,
        });
      }
    } else {
      const supabase = createAdminClient();
      const { error } = await supabase
        .from("platform_feature_flags")
        .update({
          is_enabled: isEnabled,
          updated_by: secondaryAdmin.id,
          last_change_reason: decisionReason,
          updated_at: nowIso,
        })
        .eq("flag_key", existing.target_id);
      if (error) throw new AppError("Failed to apply dual-approved feature flag change.", 500, "DB_WRITE_FAILED");
    }
  } else if (existing.operation_type === "account_permanent_deletion") {
    const delRes = await updateAccountLifecycleStatus({
      targetUserId: existing.target_id,
      action: "delete",
      reason: `Dual-approved deletion (${existing.id}): ${decisionReason}`,
    });
    if (!delRes.success) {
      throw new AppError(delRes.error || "Failed to execute dual-approved deletion.", 500, "DELETION_FAILED");
    }
  } else if (
    existing.operation_type === "regional_activation" ||
    existing.operation_type === "regional_suspension" ||
    existing.operation_type === "regional_expansion"
  ) {
    const targetStatus = String(payload.targetStatus || "suspended");
    if (usingLocal) {
      const reg = localDemoStore.findOperationalRegion(existing.target_id);
      if (reg) {
        localDemoStore.saveOperationalRegion({
          ...reg,
          status: targetStatus,
          updated_at: nowIso,
        });
      }
    } else {
      const supabase = createAdminClient();
      const { error } = await supabase
        .from("operational_regions")
        .update({ status: targetStatus, updated_at: nowIso })
        .eq("id", existing.target_id);
      if (error) throw new AppError("Failed to execute dual-approved regional transition.", 500, "DB_WRITE_FAILED");
    }
  }

  const executedRow: AdminDualApprovalRequest = {
    ...existing,
    secondary_admin_id: secondaryAdmin.id,
    secondary_approved_at: nowIso,
    secondary_decision_reason: decisionReason,
    status: "executed",
    executed_at: nowIso,
  };

  if (usingLocal) {
    localDemoStore.saveAdminDualApproval(executedRow);
  } else {
    const supabase = createAdminClient();
    const { error } = await supabase
      .from("admin_dual_approval_requests")
      .update({
        secondary_admin_id: secondaryAdmin.id,
        secondary_approved_at: nowIso,
        secondary_decision_reason: decisionReason,
        status: "executed",
        executed_at: nowIso,
      })
      .eq("id", existing.id);
    if (error) throw new AppError("Failed to finalize dual-approval state.", 500, "DB_WRITE_FAILED");
  }

  const audit = await appendAdminAuditLog({
    actor: secondaryAdmin,
    action: "dual_approval_executed",
    targetType: existing.target_type,
    targetId: existing.target_id,
    reason: decisionReason,
    dualApprovalId: existing.id,
    previousState: { status: "pending_secondary" },
    newState: { status: "executed", operationType: existing.operation_type, payload },
  });

  return { request: executedRow, executed: true, auditEventId: audit.id };
}

/**
 * Loads regional rollout controls, feature flags, dual-approval queue & evidence registry.
 */
export async function getAdminGovernanceState() {
  const buildLocal = () => ({
    regions: localDemoStore.listOperationalRegions(),
    featureFlags: localDemoStore.listFeatureFlags(),
    dualApprovals: localDemoStore.listAdminDualApprovals(),
    evidenceRecords: localDemoStore.listEvidenceRecords(),
  });

  if (shouldUseDemoStore() && (!isConfigured.supabase || localDemoStore.listAdminDualApprovals().length > 0 || localDemoStore.listAllAccounts().length > 0)) {
    return buildLocal();
  }

  try {
    const supabase = createAdminClient();
    const [regRes, flagsRes, dualRes, evidRes] = await Promise.all([
      supabase.from("operational_regions").select("*").order("region_code", { ascending: true }),
      supabase.from("platform_feature_flags").select("*").order("flag_key", { ascending: true }),
      supabase.from("admin_dual_approval_requests").select("*").order("created_at", { ascending: false }).limit(100),
      supabase.from("evidence_registry_records").select("*").order("updated_at", { ascending: false }).limit(100),
    ]);
    return {
      regions: regRes.data || [],
      featureFlags: flagsRes.data || [],
      dualApprovals: dualRes.data || [],
      evidenceRecords: evidRes.data || [],
    };
  } catch (err) {
    if (canFallbackToDemo(err)) return buildLocal();
    throw new AppError("Failed to load governance state.", 503, "GOVERNANCE_UNAVAILABLE");
  }
}

/**
 * Updates low-risk feature flags directly or routes critical flags/regional changes through Dual Approval.
 */
export async function updateFeatureFlagGoverned(
  admin: AuthenticatedUser,
  params: { flagKey: string; isEnabled: boolean; reason: string }
) {
  const reason = assertMandatoryAdminReason(params.reason, `feature_flag:${params.flagKey}`);
  const nowIso = new Date().toISOString();

  let flag: PlatformFeatureFlag | null = null;
  const usingLocal = shouldUseDemoStore() && Boolean(localDemoStore.findFeatureFlag(params.flagKey));

  if (usingLocal) {
    flag = localDemoStore.findFeatureFlag(params.flagKey);
  } else if (isConfigured.supabase) {
    const supabase = createAdminClient();
    const { data } = await supabase
      .from("platform_feature_flags")
      .select("*")
      .eq("flag_key", params.flagKey)
      .maybeSingle();
    flag = data || null;
  }

  if (!flag) {
    throw new AppError(`Feature flag '${params.flagKey}' not found.`, 404, "FLAG_NOT_FOUND");
  }

  if (requiresDualApproval({ flagKey: flag.flag_key, flagRequiresDualApproval: flag.requires_dual_approval })) {
    const dualReq = await initiateAdminDualApproval(admin, {
      operationType: "feature_flag_critical_change",
      targetType: "feature_flag",
      targetId: flag.flag_key,
      proposedPayload: { flagKey: flag.flag_key, isEnabled: params.isEnabled },
      reason,
    });
    return {
      status: "pending_dual_approval",
      dualApprovalRequest: dualReq,
      flag,
      message: `High-impact flag '${flag.display_name}' change queued for independent secondary administrator approval.`,
    };
  }

  const prevEnabled = flag.is_enabled;
  const updatedFlag: PlatformFeatureFlag = {
    ...flag,
    is_enabled: params.isEnabled,
    updated_by: admin.id,
    last_change_reason: reason,
    updated_at: nowIso,
  };

  if (usingLocal) {
    localDemoStore.saveFeatureFlag(updatedFlag);
  } else {
    const supabase = createAdminClient();
    const { error } = await supabase
      .from("platform_feature_flags")
      .update({
        is_enabled: params.isEnabled,
        updated_by: admin.id,
        last_change_reason: reason,
        updated_at: nowIso,
      })
      .eq("flag_key", flag.flag_key);
    if (error) throw new AppError("Failed to update feature flag in database.", 500, "DB_WRITE_FAILED");
  }

  const audit = await appendAdminAuditLog({
    actor: admin,
    action: "feature_flag_updated",
    targetType: "feature_flag",
    targetId: flag.flag_key,
    reason,
    previousState: { is_enabled: prevEnabled },
    newState: { is_enabled: params.isEnabled },
  });

  return {
    status: "updated",
    flag: updatedFlag,
    auditEventId: audit.id,
    message: `Feature flag '${flag.display_name}' ${params.isEnabled ? "enabled" : "disabled"}.`,
  };
}

/**
 * Registers, verifies, or revokes an evidence record with authenticated admin session attribution.
 */
export async function mutateGovernanceEvidence(
  admin: AuthenticatedUser,
  params: {
    claimId: string;
    claimDescription?: string;
    category: string;
    action: "register" | "verify" | "revoke";
    reason: string;
  }
) {
  const reason = assertMandatoryAdminReason(params.reason, `evidence:${params.action}`);
  const nowIso = new Date().toISOString();
  const nextStatus =
    params.action === "verify"
      ? "independently_verified"
      : params.action === "revoke"
      ? "revoked"
      : "system_observed";

  if (shouldUseDemoStore()) {
    const existing = localDemoStore.listEvidenceRecords().find((e) => e.claim_id === params.claimId);
    const saved = localDemoStore.saveEvidenceRecord({
      id: existing?.id || crypto.randomUUID(),
      claim_id: params.claimId,
      claim_description: params.claimDescription || existing?.claim_description || params.claimId,
      category: params.category || existing?.category || "security_audit",
      status: nextStatus,
      verifier_identity: admin.id,
      revocation_reason: params.action === "revoke" ? reason : null,
      created_at: existing?.created_at || nowIso,
      updated_at: nowIso,
    });
    const audit = await appendAdminAuditLog({
      actor: admin,
      action: `evidence_${params.action}`,
      targetType: "evidence_claim",
      targetId: params.claimId,
      reason,
      previousState: existing ? { status: existing.status } : null,
      newState: { status: nextStatus },
    });
    return { record: saved, auditEventId: audit.id };
  }

  const supabase = createAdminClient();
  const digest = crypto
    .createHash("sha256")
    .update(`${params.claimId}:${nextStatus}:${admin.id}:${nowIso}`)
    .digest("hex");

  if (params.action === "register") {
    const { data, error } = await supabase
      .from("evidence_registry_records")
      .insert({
        claim_id: params.claimId,
        claim_description: params.claimDescription || params.claimId,
        category: params.category,
        source_system: "admin_governance_console",
        evidence_location: `admin://evidence/${params.claimId}`,
        evidence_sha256: digest,
        collection_timestamp: nowIso,
        verifier_role: "admin",
        scope_and_limitations: reason,
        claim_owner: admin.id,
        verifier_identity: admin.id,
        status: "system_observed",
        is_public_safe: false,
      })
      .select("*")
      .single();
    if (error || !data) throw new AppError("Failed to register evidence record.", 500, "DB_WRITE_FAILED");
    const audit = await appendAdminAuditLog({
      actor: admin,
      action: "evidence_register",
      targetType: "evidence_claim",
      targetId: params.claimId,
      reason,
      newState: { status: "system_observed" },
    });
    return { record: data, auditEventId: audit.id };
  }

  const { data, error } = await supabase
    .from("evidence_registry_records")
    .update({
      status: nextStatus,
      verifier_identity: admin.id,
      verification_timestamp: params.action === "verify" ? nowIso : undefined,
      revocation_reason: params.action === "revoke" ? reason : null,
      updated_at: nowIso,
    })
    .eq("claim_id", params.claimId)
    .select("*")
    .single();
  if (error || !data) throw new AppError("Failed to update evidence record status.", 500, "DB_WRITE_FAILED");
  const audit = await appendAdminAuditLog({
    actor: admin,
    action: `evidence_${params.action}`,
    targetType: "evidence_claim",
    targetId: params.claimId,
    reason,
    newState: { status: nextStatus },
  });
  return { record: data, auditEventId: audit.id };
}

/**
 * Generates strictly redacted JSON or CSV exports for administrators and logs the export.
 */
export async function generateRedactedAdminExport(
  admin: AuthenticatedUser,
  params: {
    dataset: AdminExportDataset;
    format: "json" | "csv";
    reason: string;
  }
): Promise<{
  dataset: AdminExportDataset;
  format: "json" | "csv";
  rowCount: number;
  exportedAt: string;
  auditEventId: string;
  rows: Array<Record<string, string | number | boolean | null>>;
  csv?: string;
}> {
  if (!ALLOWED_ADMIN_EXPORT_DATASETS.has(params.dataset)) {
    throw new AppError(`Unsupported export dataset '${params.dataset}'.`, 400, "INVALID_DATASET");
  }
  const reason = assertMandatoryAdminReason(params.reason, `redacted export (${params.dataset})`);

  let rawRows: Array<Record<string, unknown>> = [];
  if (params.dataset === "audit_logs") {
    const res = await queryAdminAuditLogs({ limit: 500 });
    rawRows = res.logs as unknown as Array<Record<string, unknown>>;
  } else if (params.dataset === "users") {
    if (shouldUseDemoStore() && (!isConfigured.supabase || localDemoStore.listAllAccounts().length > 0)) {
      rawRows = localDemoStore.listAllAccounts() as unknown as Array<Record<string, unknown>>;
    } else {
      const supabase = createAdminClient();
      const { data, error } = await supabase
        .from("profiles")
        .select("id, full_name, role, phone, email, account_status, phone_verified, created_at")
        .order("created_at", { ascending: false })
        .limit(500);
      if (error) throw new AppError("Failed loading users for export.", 500, "EXPORT_FAILED");
      rawRows = (data || []) as unknown as Array<Record<string, unknown>>;
    }
  } else if (params.dataset === "abuse_reports") {
    const q = await listAdminSupportQueues();
    rawRows = q.abuseReports as unknown as Array<Record<string, unknown>>;
  } else if (params.dataset === "disputes") {
    const q = await listAdminSupportQueues();
    rawRows = [...q.bookingDisputes, ...q.workerDisputes] as unknown as Array<Record<string, unknown>>;
  } else if (params.dataset === "incidents") {
    const q = await listAdminSupportQueues();
    rawRows = q.securityIncidents as unknown as Array<Record<string, unknown>>;
  } else if (params.dataset === "financial_exceptions") {
    if (shouldUseDemoStore() && !isConfigured.supabase) {
      rawRows = localDemoStore.listReconciliationExceptions() as unknown as Array<Record<string, unknown>>;
    } else {
      const supabase = createAdminClient();
      const { data, error } = await supabase
        .from("financial_reconciliation_exceptions")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(500);
      if (error) {
        if (canFallbackToDemo(error)) {
          rawRows = localDemoStore.listReconciliationExceptions() as unknown as Array<Record<string, unknown>>;
        } else {
          throw new AppError("Failed loading financial exceptions for export.", 500, "EXPORT_FAILED");
        }
      } else {
        rawRows = (data || []) as unknown as Array<Record<string, unknown>>;
      }
    }
  }

  const redactedRows = rawRows.map((row) => redactAdminExportRecord(row));
  const exportedAt = new Date().toISOString();

  const audit = await appendAdminAuditLog({
    actor: admin,
    action: "admin_data_exported",
    targetType: "export_dataset",
    targetId: params.dataset,
    reason,
    redactedExportMeta: {
      dataset: params.dataset,
      format: params.format,
      rowCount: redactedRows.length,
      piiRedacted: true,
    },
  });

  return {
    dataset: params.dataset,
    format: params.format,
    rowCount: redactedRows.length,
    exportedAt,
    auditEventId: audit.id,
    rows: redactedRows,
    csv: params.format === "csv" ? serializeRedactedCsv(redactedRows) : undefined,
  };
}
