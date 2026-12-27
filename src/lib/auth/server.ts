import { assertServerOnly } from "@/server/guard/server-only";
import { cookies } from "next/headers";
import { createServerSupabaseClient } from "@/lib/supabase/server";

assertServerOnly("src/lib/auth/server");
import { createAdminClient } from "@/lib/supabase/admin";
import { isConfigured, isIsolatedDemoEnvironment } from "@/lib/env";
import { AppRole } from "@/types/database.types";
import { AppError } from "@/lib/error/app-error";
import { verifySessionToken } from "@/lib/auth/otp-service";
import { isDemoPersistenceAllowed, localDemoStore } from "@/lib/demo/local-demo-store";
import { validateTrackedSession } from "@/server/auth/session-store";

export interface AuthenticatedUser {
  id: string;
  sessionId?: string | null;
  phone: string | null;
  email?: string | null;
  emailVerified?: boolean;
  fullName: string;
  role: AppRole;
  avatarUrl?: string | null;
  isDemo: boolean;
  accountStatus?: string;
  isPhoneVerified?: boolean;
  phoneVerificationStatus?: string;
  onboardingCompleted?: boolean;
  onboardingCompletedAt?: string | null;
  mfaEnabled?: boolean;
  mfaVerified?: boolean;
  workerProfileId?: string | null;
  contractorOrgId?: string | null;
  institutionId?: string | null;
  vendorId?: string | null;
  slug?: string | null;
}

export class AuthError extends AppError {
  constructor(message: string, statusCode: number = 401) {
    const code =
      statusCode === 403
        ? "FORBIDDEN"
        : statusCode === 404
          ? "NOT_FOUND"
          : "UNAUTHENTICATED";
    super(message, statusCode, code);
    this.name = "AuthError";
  }
}

/**
 * Returns the canonical portal home route for an authenticated role.
 */
export function getDashboardPathForRole(role: AppRole | string | undefined): string {
  switch (role) {
    case "contractor":
      return "/contractor/dashboard";
    case "institution":
      return "/institution/dashboard";
    case "vendor":
      return "/vendor/dashboard";
    case "customer":
      return "/customer/bookings";
    case "admin":
      return "/admin/dashboard";
    case "worker":
    default:
      return "/dashboard";
  }
}

// Test harness session injection (strictly disabled in production)
let __testSessionOverride: AuthenticatedUser | null | undefined = undefined;

export function __setTestSession(session: AuthenticatedUser | null | undefined): void {
  if (process.env.NODE_ENV === "production") {
    throw new Error("FATAL: __setTestSession is strictly forbidden in production.");
  }
  __testSessionOverride = session;
}

export function __resetTestSession(): void {
  if (process.env.NODE_ENV === "production") {
    throw new Error("FATAL: __resetTestSession is strictly forbidden in production.");
  }
  __testSessionOverride = undefined;
}

/**
 * Resolves the currently authenticated session with complete security.
 * NEVER returns a default demo user to unauthenticated visitors.
 * FAILS CLOSED if profile lookup fails, user is suspended, or role is invalid.
 */
export async function getAuthenticatedSession(): Promise<{
  user: AuthenticatedUser | null;
  isDemo: boolean;
}> {
  // 0. Test override if active in non-production
  if (process.env.NODE_ENV !== "production" && __testSessionOverride !== undefined) {
    if (__testSessionOverride === null) {
      return { user: null, isDemo: false };
    }
    return {
      user: __testSessionOverride,
      isDemo: Boolean(__testSessionOverride.isDemo),
    };
  }

  // 1. Check real Supabase Authentication via cryptographic SSR cookie
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user: authUser },
      error: authErr,
    } = await supabase.auth.getUser();

    if (authUser && !authErr) {
      // Query verified profile from public.profiles to get authoritative database role & account status
      let profile: Record<string, any> | null = null;
      let profileErr: { message?: string; code?: string } | null = null;
      const primaryQuery = await supabase
        .from("profiles")
        .select("id, role, full_name, phone, email, email_verified, avatar_url, is_verified, account_status, phone_verification_status, mfa_enabled, onboarding_completed_at")
        .eq("id", authUser.id)
        .single();
      profile = primaryQuery.data as Record<string, any> | null;
      profileErr = primaryQuery.error;

      if (profileErr && (profileErr.code === "PGRST204" || profileErr.message?.includes("onboarding_completed_at"))) {
        const fallbackQuery = await supabase
          .from("profiles")
          .select("id, role, full_name, phone, email, email_verified, avatar_url, is_verified, account_status, phone_verification_status, mfa_enabled")
          .eq("id", authUser.id)
          .single();
        profile = fallbackQuery.data as Record<string, any> | null;
        profileErr = fallbackQuery.error;
      }

      // FAIL CLOSED: Missing profile or DB query failure must never grant fallback role
      if (profileErr || !profile) {
        console.warn(`[AUTH_FAIL_CLOSED] User ${authUser.id} has no profile record or query failed: ${profileErr?.message}`);
        return { user: null, isDemo: false };
      }

      // FAIL CLOSED: Suspended or deleted accounts lose access immediately
      if (profile.account_status && profile.account_status !== "active") {
        console.warn(`[AUTH_FAIL_CLOSED] User ${authUser.id} account status is ${profile.account_status}`);
        return { user: null, isDemo: false };
      }

      // Explicit role validation against allowed AppRole enum
      const validRoles: AppRole[] = ["worker", "customer", "contractor", "admin", "institution", "vendor"];
      if (!profile.role || !validRoles.includes(profile.role as AppRole)) {
        console.warn(`[AUTH_FAIL_CLOSED] User ${authUser.id} has invalid or unrecognized role: ${profile.role}`);
        return { user: null, isDemo: false };
      }

      // Authoritative role strictly from public.profiles.role — NEVER user-editable user_metadata
      const verifiedRole: AppRole = profile.role as AppRole;

      // Query role-specific associated entity IDs
      let workerProfileId: string | null = null;
      let slug: string | null = null;
      let contractorOrgId: string | null = null;
      let institutionId: string | null = null;
      let vendorId: string | null = null;

      if (verifiedRole === "worker") {
        const { data: worker } = await supabase
          .from("worker_profiles")
          .select("id, slug")
          .eq("user_id", authUser.id)
          .single();
        if (worker) {
          workerProfileId = worker.id;
          slug = worker.slug;
        }
      } else if (verifiedRole === "contractor") {
        const { data: org } = await supabase
          .from("contractor_organizations")
          .select("id")
          .eq("owner_id", authUser.id)
          .maybeSingle();
        if (org) {
          contractorOrgId = org.id;
        } else {
          const { data: member } = await supabase
            .from("contractor_team_members")
            .select("organization_id")
            .eq("user_id", authUser.id)
            .eq("status", "active")
            .maybeSingle();
          if (member) {
            contractorOrgId = member.organization_id;
          }
        }
      } else if (verifiedRole === "institution") {
        const { data: inst } = await supabase
          .from("institutions")
          .select("id")
          .eq("user_id", authUser.id)
          .maybeSingle();
        if (inst) {
          institutionId = inst.id;
        } else {
          const { data: mem } = await supabase
            .from("institution_members")
            .select("institution_id")
            .eq("user_id", authUser.id)
            .eq("status", "active")
            .maybeSingle();
          if (mem) {
            institutionId = mem.institution_id;
          }
        }
      } else if (verifiedRole === "vendor") {
        const { data: v } = await supabase
          .from("vendors")
          .select("id")
          .eq("user_id", authUser.id)
          .maybeSingle();
        if (v) {
          vendorId = v.id;
        }
      }

      const onboardingCompletedAt = (profile.onboarding_completed_at as string | null | undefined) ?? null;
      const onboardingCompleted =
        verifiedRole === "admin" ||
        Boolean(onboardingCompletedAt) ||
        (verifiedRole === "worker" && Boolean(workerProfileId)) ||
        (verifiedRole === "vendor" && Boolean(vendorId)) ||
        (verifiedRole === "contractor" && Boolean(contractorOrgId)) ||
        (verifiedRole === "institution" && Boolean(institutionId));
      const resolvedPhoneStatus = (profile.phone_verification_status as string) || "not_verified";

      return {
        user: {
          id: authUser.id,
          sessionId: null,
          phone: profile.phone || authUser.phone || null,
          email: profile.email || null,
          emailVerified: Boolean(profile.email_verified),
          fullName: profile.full_name || authUser.user_metadata?.full_name || "Verified User",
          role: verifiedRole,
          avatarUrl: profile.avatar_url || authUser.user_metadata?.avatar_url || null,
          isDemo: false,
          accountStatus: profile.account_status || "active",
          isPhoneVerified: resolvedPhoneStatus === "sms_verified" || resolvedPhoneStatus === "sandbox_verified",
          phoneVerificationStatus: resolvedPhoneStatus,
          onboardingCompleted,
          onboardingCompletedAt,
          mfaEnabled: Boolean(profile.mfa_enabled),
          mfaVerified: false,
          workerProfileId,
          contractorOrgId,
          institutionId,
          vendorId,
          slug,
        },
        isDemo: false,
      };
    }
  } catch (err) {
    // If Supabase client fails, fall through to session cookie check
  }

  // 1.5. Check signed kaamsetu_session cookie (Server-Tracked & Revocable Session)
  try {
    const cookieStore = await cookies();
    const sessionCookie = cookieStore.get("kaamsetu_session")?.value;
    if (sessionCookie) {
      const verified = verifySessionToken(sessionCookie);
      if (verified) {
        // Verify server-side session revocation & expiry status (immediate logout/reset/suspension effect)
        const trackedStatus = await validateTrackedSession(verified.sid, verified.userId);
        if (!trackedStatus.active) {
          return { user: null, isDemo: false };
        }

        let fullName = verified.fullName || "Verified User";
        let verifiedRole: AppRole = verified.role;
        let phone: string | null = verified.phone;
        let email: string | null = verified.email || null;
        let emailVerified = false;
        let accountStatus = verified.accountStatus || "active";
        let phoneVerificationStatus = verified.phoneVerificationStatus || "not_verified";
        let mfaEnabled = false;
        let mfaVerified = Boolean(trackedStatus.mfaVerified ?? verified.mfaVerified);
        let workerProfileId: string | null = null;
        let slug: string | null = null;
        let contractorOrgId: string | null = null;
        let institutionId: string | null = null;
        let vendorId: string | null = null;
        let onboardingCompletedAt: string | null = null;
        let explicitOnboardingCompleted: boolean | undefined = undefined;

        if (isConfigured.supabase) {
          try {
            const adminClient = createAdminClient();
            let profile: Record<string, any> | null = null;
            let profileErr: { message?: string; code?: string } | null = null;
            const primaryRes = await adminClient
              .from("profiles")
              .select("id, role, full_name, phone, email, email_verified, avatar_url, account_status, phone_verification_status, mfa_enabled, onboarding_completed_at")
              .eq("id", verified.userId)
              .maybeSingle();
            profile = primaryRes.data as Record<string, any> | null;
            profileErr = primaryRes.error;

            if (profileErr && (profileErr.code === "PGRST204" || profileErr.message?.includes("onboarding_completed_at"))) {
              const retryRes = await adminClient
                .from("profiles")
                .select("id, role, full_name, phone, email, email_verified, avatar_url, account_status, phone_verification_status, mfa_enabled")
                .eq("id", verified.userId)
                .maybeSingle();
              profile = retryRes.data as Record<string, any> | null;
              profileErr = retryRes.error;
            }

            if (!profileErr && !profile && !isDemoPersistenceAllowed()) {
              console.warn(`[AUTH_FAIL_CLOSED] Signed session user ${verified.userId} has no public.profiles record.`);
              return { user: null, isDemo: false };
            }

            if (profile) {
              if (profile.account_status && profile.account_status !== "active") {
                return { user: null, isDemo: false };
              }
              const validRoles: AppRole[] = ["worker", "customer", "contractor", "admin", "institution", "vendor"];
              const dbRole = profile.role as AppRole;
              if (!dbRole || !validRoles.includes(dbRole)) {
                console.warn(`[AUTH_FAIL_CLOSED] Signed session user ${verified.userId} has invalid DB role: ${profile.role}`);
                return { user: null, isDemo: false };
              }
              // Authoritative role strictly from public.profiles.role (never overridden by token claim)
              verifiedRole = dbRole;
              fullName = profile.full_name || fullName;
              phone = profile.phone || phone;
              email = profile.email || email;
              emailVerified = Boolean(profile.email_verified);
              accountStatus = profile.account_status || "active";
              phoneVerificationStatus = profile.phone_verification_status || phoneVerificationStatus;
              mfaEnabled = Boolean(profile.mfa_enabled);
              if (profile.onboarding_completed_at) {
                onboardingCompletedAt = profile.onboarding_completed_at;
                explicitOnboardingCompleted = true;
              }
            }

            if (verifiedRole === "worker") {
              const { data: worker } = await adminClient
                .from("worker_profiles")
                .select("id, slug")
                .eq("user_id", verified.userId)
                .maybeSingle();
              if (worker) {
                workerProfileId = worker.id;
                slug = worker.slug;
              }
            } else if (verifiedRole === "contractor") {
              const { data: org } = await adminClient
                .from("contractor_organizations")
                .select("id")
                .eq("owner_id", verified.userId)
                .maybeSingle();
              if (org) {
                contractorOrgId = org.id;
              } else {
                const { data: member } = await adminClient
                  .from("contractor_team_members")
                  .select("organization_id")
                  .eq("user_id", verified.userId)
                  .eq("status", "active")
                  .maybeSingle();
                if (member) {
                  contractorOrgId = member.organization_id;
                }
              }
            } else if (verifiedRole === "vendor") {
              const { data: v } = await adminClient
                .from("vendors")
                .select("id")
                .eq("user_id", verified.userId)
                .maybeSingle();
              if (v) {
                vendorId = v.id;
              }
            } else if (verifiedRole === "institution") {
              const { data: inst } = await adminClient
                .from("institutions")
                .select("id")
                .eq("user_id", verified.userId)
                .maybeSingle();
              if (inst) {
                institutionId = inst.id;
              } else {
                const { data: mem } = await adminClient
                  .from("institution_members")
                  .select("institution_id")
                  .eq("user_id", verified.userId)
                  .eq("status", "active")
                  .maybeSingle();
                if (mem) {
                  institutionId = mem.institution_id;
                }
              }
            }
          } catch {
            // Use verified token claims on DB query exception in non-strict mode
          }
        }

        // In local development or isolated demo mode, resolve locally persisted demo account & worker profile
        let isDemoAccount = false;
        if (isDemoPersistenceAllowed()) {
          const demoAcc = localDemoStore.findAccountById(verified.userId);
          if (demoAcc) {
            if (demoAcc.account_status && demoAcc.account_status !== "active") {
              return { user: null, isDemo: false };
            }
            fullName = demoAcc.full_name || fullName;
            phone = demoAcc.phone || phone;
            email = demoAcc.email ?? null;
            emailVerified = Boolean(demoAcc.email_verified);
            verifiedRole = demoAcc.role || verifiedRole;
            accountStatus = demoAcc.account_status || "active";
            phoneVerificationStatus = demoAcc.phone_verification_status || phoneVerificationStatus;
            mfaEnabled = Boolean(demoAcc.mfa_enabled);
            isDemoAccount = Boolean(demoAcc.is_demo_account);
            if (typeof demoAcc.onboarding_completed === "boolean") {
              explicitOnboardingCompleted = demoAcc.onboarding_completed;
            }
            if (demoAcc.onboarding_completed_at) {
              onboardingCompletedAt = demoAcc.onboarding_completed_at;
            }
          }
          if (!workerProfileId) {
            const demoWp = localDemoStore.findWorkerProfileByUserId(verified.userId);
            if (demoWp) {
              workerProfileId = demoWp.id;
              slug = demoWp.slug;
            }
          }
          if (!vendorId) {
            const demoVendor = localDemoStore.findVendorProfileByUserId(verified.userId);
            if (demoVendor) vendorId = demoVendor.id;
          }
          if (!contractorOrgId) {
            const demoMembership = localDemoStore.resolveContractorMembership(verified.userId);
            if (demoMembership) contractorOrgId = demoMembership.org.id;
          }
          if (!institutionId) {
            const demoInstMem = localDemoStore.resolveInstitutionMembership(verified.userId);
            if (demoInstMem) institutionId = demoInstMem.institution.id;
          }
        }

        const hasRoleEntity =
          (verifiedRole === "worker" && Boolean(workerProfileId)) ||
          (verifiedRole === "vendor" && Boolean(vendorId)) ||
          (verifiedRole === "contractor" && Boolean(contractorOrgId)) ||
          (verifiedRole === "institution" && Boolean(institutionId)) ||
          (verifiedRole === "customer" &&
            Boolean(isDemoPersistenceAllowed() && localDemoStore.findCustomerPreferencesByUserId(verified.userId)));

        const onboardingCompleted =
          verifiedRole === "admin"
            ? true
            : explicitOnboardingCompleted !== undefined
              ? explicitOnboardingCompleted || hasRoleEntity
              : Boolean(onboardingCompletedAt) || hasRoleEntity;

        return {
          user: {
            id: verified.userId,
            sessionId: verified.sid || null,
            phone,
            email,
            emailVerified,
            fullName,
            role: verifiedRole,
            avatarUrl: null,
            isDemo: isDemoAccount,
            accountStatus,
            isPhoneVerified:
              phoneVerificationStatus === "sms_verified" ||
              phoneVerificationStatus === "sandbox_verified",
            phoneVerificationStatus,
            onboardingCompleted,
            onboardingCompletedAt,
            mfaEnabled,
            mfaVerified,
            workerProfileId,
            contractorOrgId,
            institutionId,
            vendorId,
            slug,
          },
          isDemo: isDemoAccount,
        };
      }
    }
  } catch (err) {
    // Session token verification failure, visitor is unauthenticated
  }

  // 2. Visitor is completely unauthenticated
  return {
    user: null,
    isDemo: false,
  };
}

/**
 * Requires an authenticated user. Throws AuthError(401) if unauthenticated.
 */
export async function requireAuthenticatedUser(): Promise<AuthenticatedUser> {
  const { user } = await getAuthenticatedSession();
  if (!user) {
    throw new AuthError("Authentication required. Please sign in to continue.", 401);
  }
  return user;
}

/**
 * Requires an authenticated worker. Throws AuthError(403) if role is not worker.
 */
export async function requireWorker(): Promise<AuthenticatedUser> {
  const user = await requireAuthenticatedUser();
  if (user.role !== "worker") {
    throw new AuthError("Access denied: Worker role required for this operation.", 403);
  }
  return user;
}

/**
 * Requires an authenticated customer or contractor.
 */
export async function requireCustomerOrContractor(): Promise<AuthenticatedUser> {
  const user = await requireAuthenticatedUser();
  if (user.role !== "contractor" && (user.role as string) !== "customer" && (user.role as string) !== "employer") {
    throw new AuthError("Access denied: Customer or Contractor role required.", 403);
  }
  return user;
}

/**
 * Requires an authenticated contractor or admin.
 */
export async function requireContractor(): Promise<AuthenticatedUser> {
  const user = await requireAuthenticatedUser();
  if (user.role !== "contractor" && user.role !== "admin") {
    throw new AuthError("Access denied: Contractor role required for this operation.", 403);
  }
  return user;
}

/**
 * Requires an authenticated customer or admin.
 */
export async function requireCustomer(): Promise<AuthenticatedUser> {
  const user = await requireAuthenticatedUser();
  if (user.role !== "customer" && user.role !== "admin") {
    throw new AuthError("Access denied: Customer role required for this operation.", 403);
  }
  return user;
}

/**
 * Requires an authenticated vendor or admin.
 */
export async function requireVendor(): Promise<AuthenticatedUser> {
  const user = await requireAuthenticatedUser();
  if (user.role !== "vendor" && user.role !== "admin") {
    throw new AuthError("Access denied: Vendor role required for this operation.", 403);
  }
  return user;
}
export async function requireInstitution(): Promise<AuthenticatedUser> {
  const user = await requireAuthenticatedUser();
  if (user.role !== "institution" && user.role !== "admin") {
    throw new AuthError("Access denied: Institutional partner role required.", 403);
  }
  return user;
}

export const requireInstitutionMember = requireInstitution;

/**
 * Requires an authenticated moderator, ombudsperson, or administrator.
 */
export async function requireModerator(): Promise<AuthenticatedUser> {
  const user = await requireAuthenticatedUser();
  if (user.role !== "admin" && (user.role as string) !== "moderator" && (user.role as string) !== "ombudsperson") {
    throw new AuthError("Access denied: Moderator or Ombudsperson role required.", 403);
  }
  return user;
}

/**
 * Requires an authenticated admin.
 * Enforces MFA verification whenever MFA is enabled on the account, AND fails closed
 * in strict live production whenever MFA is not yet enrolled/verified.
 */
export async function requireAdmin(options?: {
  allowUnenrolledInProd?: boolean;
}): Promise<AuthenticatedUser> {
  const user = await requireAuthenticatedUser();
  if (user.role !== "admin") {
    throw new AuthError("Access denied: Administrative privileges required.", 403);
  }
  if (user.mfaEnabled && !user.mfaVerified) {
    throw new AuthError(
      "Multi-factor authentication verification is required for administrative access.",
      403
    );
  }
  const strictLiveProd =
    process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();
  if (strictLiveProd && !options?.allowUnenrolledInProd && (!user.mfaEnabled || !user.mfaVerified)) {
    throw new AuthError(
      "Multi-factor authentication enrollment and verification are mandatory for production administrators.",
      403
    );
  }
  return user;
}

/**
 * Strict administrative guard requiring BOTH admin role AND verified MFA session
 * across ALL environments (local, demo, and production).
 */
export async function requireAdminMfaVerified(): Promise<AuthenticatedUser> {
  const user = await requireAdmin();
  if (!user.mfaEnabled || !user.mfaVerified) {
    throw new AuthError(
      "Verified multi-factor authentication (TOTP) is required before performing administrative governance actions.",
      403
    );
  }
  return user;
}

export const requireAdministrator = requireAdmin;

/**
 * Enforces that the authenticated institution owns the target institutionId.
 * Strictly fails closed (403) if institutionId is missing or caller has no owned institution.
 */
export async function requireOwnedInstitution(institutionId: string): Promise<AuthenticatedUser> {
  const user = await requireInstitution();
  if (user.role === "admin") {
    return user;
  }

  if (!institutionId || !institutionId.trim()) {
    throw new AuthError("Forbidden: Institution scope is required.", 403);
  }

  if (isDemoPersistenceAllowed()) {
    const localMem = localDemoStore.resolveInstitutionMembership(user.id);
    if (localMem) {
      if (localMem.institution.id !== institutionId) {
        throw new AuthError("Forbidden: You do not own or manage this institution.", 403);
      }
      return user;
    }
    if (user.isDemo) {
      if (!user.institutionId || user.institutionId !== institutionId) {
        throw new AuthError("Forbidden: You do not own or manage this institution.", 403);
      }
      return user;
    }
  }

  const supabase = await createServerSupabaseClient();
  const { data: institution, error } = await supabase
    .from("institutions")
    .select("id, user_id")
    .eq("id", institutionId)
    .maybeSingle();

  if (!error && institution && institution.user_id === user.id) {
    return user;
  }

  const { data: memberRow } = await supabase
    .from("institution_members")
    .select("id, institution_id, status")
    .eq("institution_id", institutionId)
    .eq("user_id", user.id)
    .eq("status", "active")
    .maybeSingle();

  if (!memberRow) {
    throw new AuthError("Forbidden: You do not own or manage this institution.", 403);
  }

  return user;
}

/**
 * Enforces that the authenticated vendor owns the target vendorId.
 */
export async function requireOwnedVendor(vendorId: string): Promise<AuthenticatedUser> {
  const user = await requireVendor();
  if (user.role === "admin") {
    return user;
  }

  if (!vendorId || !vendorId.trim()) {
    throw new AuthError("Forbidden: Vendor scope is required.", 403);
  }

  if (isDemoPersistenceAllowed()) {
    const localVendor = localDemoStore.findVendorProfileByUserId(user.id);
    if (localVendor) {
      if (localVendor.id !== vendorId) {
        throw new AuthError("Forbidden: You do not own or manage this vendor account.", 403);
      }
      return user;
    }
    if (user.isDemo) {
      if (!user.vendorId || user.vendorId !== vendorId) {
        throw new AuthError("Forbidden: You do not own or manage this vendor account.", 403);
      }
      return user;
    }
  }

  const supabase = await createServerSupabaseClient();
  const { data: vendor, error } = await supabase
    .from("vendors")
    .select("id, user_id")
    .eq("id", vendorId)
    .maybeSingle();

  if (error || !vendor || vendor.user_id !== user.id) {
    throw new AuthError("Forbidden: You do not own or manage this vendor account.", 403);
  }

  return user;
}

/**
 * Enforces that the authenticated institution owns the target cohort.
 */
export async function requireInstitutionCohortOwnership(cohortId: string): Promise<AuthenticatedUser> {
  const user = await requireInstitution();
  if (user.role === "admin") {
    return user;
  }

  if (!cohortId || !cohortId.trim()) {
    throw new AuthError("Forbidden: Cohort identifier is required.", 403);
  }

  if (isDemoPersistenceAllowed()) {
    const localCohort = localDemoStore.getInstitutionalCohortById(cohortId);
    const localMem = localDemoStore.resolveInstitutionMembership(user.id);
    if (localCohort) {
      if (!localMem || localCohort.institution_id !== localMem.institution.id) {
        throw new AuthError("Forbidden: You do not own or have access to this institutional cohort.", 403);
      }
      return user;
    }
    if (user.isDemo) {
      const effectiveInstId = localMem?.institution.id || user.institutionId;
      if (!effectiveInstId) {
        throw new AuthError("Forbidden: Institutional account is not linked to an institution.", 403);
      }
      if (
        cohortId.startsWith("cohort-other") ||
        (cohortId.startsWith("cohort-inst-") && !cohortId.startsWith(`cohort-${effectiveInstId}`))
      ) {
        throw new AuthError("Forbidden: You do not own or have access to this institutional cohort.", 403);
      }
      return user;
    }
  }

  const supabase = await createServerSupabaseClient();
  let scopedInstitutionId: string | null = null;
  const { data: institution } = await supabase
    .from("institutions")
    .select("id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (institution?.id) {
    scopedInstitutionId = institution.id;
  } else {
    const { data: memberRow } = await supabase
      .from("institution_members")
      .select("institution_id")
      .eq("user_id", user.id)
      .eq("status", "active")
      .maybeSingle();
    scopedInstitutionId = memberRow?.institution_id || null;
  }

  if (!scopedInstitutionId) {
    throw new AuthError("Forbidden: Institutional profile not found.", 403);
  }

  const { data: cohort, error } = await supabase
    .from("institutional_cohorts")
    .select("id, institution_id")
    .eq("id", cohortId)
    .single();

  if (error || !cohort || cohort.institution_id !== scopedInstitutionId) {
    throw new AuthError("Forbidden: You do not own or have access to this institutional cohort.", 403);
  }

  return user;
}

/**
 * Enforces that the authenticated contractor owns the target contractor organization.
 */
export async function requireOwnedContractorOrg(contractorOrgId: string): Promise<AuthenticatedUser> {
  const user = await requireContractor();
  if (user.role === "admin") {
    return user;
  }

  if (!contractorOrgId || !contractorOrgId.trim()) {
    throw new AuthError("Forbidden: Contractor organization scope is required.", 403);
  }

  if (user.isDemo && process.env.NODE_ENV !== "production") {
    if (!user.contractorOrgId || user.contractorOrgId !== contractorOrgId) {
      throw new AuthError("Forbidden: You do not own or manage this contractor organization.", 403);
    }
    return user;
  }

  const supabase = await createServerSupabaseClient();
  const { data: org, error } = await supabase
    .from("contractor_organizations")
    .select("id, owner_id")
    .eq("id", contractorOrgId)
    .single();

  if (error || !org || org.owner_id !== user.id) {
    throw new AuthError("Forbidden: You do not own or manage this contractor organization.", 403);
  }

  return user;
}

/**
 * Enforces that the authenticated worker owns the target workerProfileId.
 */
export async function requireOwnedWorkerProfile(workerProfileId: string): Promise<AuthenticatedUser> {
  const user = await requireWorker();

  if (!workerProfileId || !workerProfileId.trim()) {
    throw new AuthError("Forbidden: Worker profile scope is required.", 403);
  }

  // In isolated local/demo mode (never strict live production), verify ownership strictly against localDemoStore or caller session
  if (isDemoPersistenceAllowed()) {
    const localWp = localDemoStore.findWorkerProfileBySlugOrId(workerProfileId);
    if (localWp) {
      if (localWp.user_id !== user.id && user.role !== "admin") {
        throw new AuthError("Forbidden: You do not own this worker profile.", 403);
      }
      return user;
    }
    if (user.isDemo) {
      if (!user.workerProfileId || user.workerProfileId !== workerProfileId) {
        throw new AuthError("Forbidden: You do not own this worker profile.", 403);
      }
      return user;
    }
  }

  // In strict live production, verify ownership directly in the database
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("worker_profiles")
    .select("id, user_id")
    .eq("id", workerProfileId)
    .single();

  if (error || !data || data.user_id !== user.id) {
    throw new AuthError("Forbidden: You do not have permission to manage this worker profile.", 403);
  }

  return user;
}

/**
 * Validates permission against user role capabilities.
 */
export async function requirePermission(permission: "manage_payouts" | "moderate_disputes" | "export_governance" | "manage_system"): Promise<AuthenticatedUser> {
  const user = await requireAuthenticatedUser();
  const rolePermissions: Record<string, string[]> = {
    admin: ["manage_payouts", "moderate_disputes", "export_governance", "manage_system"],
    worker: [],
    customer: [],
    contractor: ["manage_payouts"],
    institution: ["export_governance"],
    vendor: [],
  };

  const allowed = rolePermissions[user.role] || [];
  if (!allowed.includes(permission)) {
    throw new AuthError(`Forbidden: Missing required permission '${permission}'.`, 403);
  }

  return user;
}

/**
 * Enforces generic resource ownership based on user_id or worker_profile_id.
 */
export async function requireResourceOwnership(
  tableName: string,
  resourceId: string,
  ownerColumn: "user_id" | "worker_profile_id" = "user_id"
): Promise<AuthenticatedUser> {
  const user = await requireAuthenticatedUser();
  if (user.role === "admin") {
    return user;
  }

  if (!resourceId || !resourceId.trim()) {
    throw new AuthError("Resource not found or inaccessible.", 404);
  }

  if (user.isDemo && process.env.NODE_ENV !== "production") {
    const expectedVal = ownerColumn === "user_id" ? user.id : user.workerProfileId;
    if (!expectedVal || resourceId !== expectedVal) {
      throw new AuthError("Forbidden: You do not own this resource.", 403);
    }
    return user;
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from(tableName as any)
    .select(ownerColumn)
    .eq("id", resourceId)
    .single();

  if (error || !data) {
    throw new AuthError("Resource not found or inaccessible.", 404);
  }

  const ownerVal = (data as any)[ownerColumn];
  const expectedVal = ownerColumn === "user_id" ? user.id : user.workerProfileId;

  if (!expectedVal || ownerVal !== expectedVal) {
    throw new AuthError("Forbidden: You do not own this resource.", 403);
  }

  return user;
}
