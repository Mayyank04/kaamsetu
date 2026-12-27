/**
 * KAAMSETU — PHASE 40: ROOT-CAUSE DATABASE REPAIR & AUTHENTICATION RESTORATION
 * Direct Password Authentication API with Native Supabase Auth
 *
 * Operational Classification: CLASS_B_CONTROLLED_ROLLOUT
 * Permanent Financial Invariant: platform_commission_amount = 0.00
 *
 * Guarantees:
 * 1. Native Supabase Auth credential validation (signInWithPassword).
 * 2. Mobile-to-email resolution via public.profiles.
 * 3. Rate limiting and brute-force protection.
 * 4. Dual-session cookie issuance (kaamsetu_session + Supabase SSR compatibility).
 * 5. Truthful SCHEMA_NOT_READY (HTTP 503) error when database schema is unmigrated.
 */

import { NextRequest, NextResponse } from "next/server";
import { directLoginSchema } from "@/schemas/auth.schema";
import {
  checkPersistentLoginRateLimit,
  recordFailedLoginAttempt,
  clearLoginAttempts,
} from "@/lib/security/auth-rate-limiter";
import { createAdminClient } from "@/lib/supabase/admin";
import { isConfigured, env, isIsolatedDemoEnvironment } from "@/lib/env";
import {
  isDemoPersistenceAllowed,
  isNetworkOrConnectivityError,
  verifyDemoPassword,
  localDemoStore,
} from "@/lib/demo/local-demo-store";
import { AppRole } from "@/types/database.types";
import { validateIndianMobile, normalizePhoneNumber } from "@/lib/utilities/phone";
import { __getLocalFallbackAccounts } from "@/app/api/auth/register/route";
import { createTrackedSession } from "@/server/auth/session-store";
import { setSessionCookie, extractClientIp } from "@/server/auth/cookie";
import { getUserMfaStatus } from "@/server/auth/account-security";
import { signMfaChallengeToken, isMandatoryMfaRole } from "@/server/auth/mfa";
import { createClient } from "@supabase/supabase-js";
import * as crypto from "crypto";

export async function POST(request: NextRequest) {
  const correlationId = `login-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;

  try {
    // 1. Extract client IP and enforce brute-force rate limiting
    const clientIp = extractClientIp(request);

    let json: unknown;
    try {
      json = await request.json();
    } catch {
      return NextResponse.json(
        {
          success: false,
          code: "INVALID_PAYLOAD",
          message: "Invalid request payload format.",
          correlationId,
        },
        { status: 400 }
      );
    }

    const parseResult = directLoginSchema.safeParse(json);
    if (!parseResult.success) {
      const firstIssue = parseResult.error.issues[0];
      return NextResponse.json(
        {
          success: false,
          code: "VALIDATION_ERROR",
          message: firstIssue?.message || "Invalid login credentials format.",
          correlationId,
        },
        { status: 400 }
      );
    }

    // SECURITY (DEF-P0-01): Never accept or trust a client-supplied role during sign in.
    // The account's role is always resolved strictly from authoritative database/account records.
    const { identifier, password } = parseResult.data;
    const cleanIdentifier = identifier.trim();

    // 2. Enforce login rate limit (persistent in production)
    const rateCheck = await checkPersistentLoginRateLimit(cleanIdentifier, clientIp);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          success: false,
          code: "TOO_MANY_ATTEMPTS",
          message: rateCheck.reason || "Too many failed login attempts. Please try again later.",
          retryAfterSeconds: rateCheck.retryAfterSeconds,
          correlationId,
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(rateCheck.retryAfterSeconds || 900),
          },
        }
      );
    }

    let authenticatedUserId: string | null = null;
    let userEmail: string | null = null;
    let userPhone: string | null = null;
    let userFullName: string = "Verified User";
    let userRole: AppRole = "worker";
    let isPhoneVerified: boolean = false;
    let phoneVerificationStatus: string = "not_verified";

    const isStrictLiveProduction =
      process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();
    let usedLocalDemoFallback = false;

    // 3. Supabase Authentication Execution
    if (isConfigured.supabase) {
      const adminClient = createAdminClient();

      // Check schema & connectivity readiness
      const { error: schemaProbeErr } = await adminClient
        .from("profiles")
        .select("id")
        .limit(0);

      if (schemaProbeErr && isNetworkOrConnectivityError(schemaProbeErr)) {
        if (isStrictLiveProduction) {
          console.error(`[LOGIN_DB_UNREACHABLE] Supabase unreachable in live production (Correlation: ${correlationId})`);
          return NextResponse.json(
            {
              success: false,
              code: "DATABASE_UNAVAILABLE",
              message: "Authentication database is temporarily unavailable. Please try again shortly.",
              correlationId,
            },
            { status: 503 }
          );
        }
        usedLocalDemoFallback = true;
      } else if (schemaProbeErr) {
        const isMissingTable =
          schemaProbeErr.code === "PGRST205" ||
          schemaProbeErr.message?.toLowerCase().includes("schema cache") ||
          schemaProbeErr.message?.toLowerCase().includes("does not exist");

        if (isMissingTable) {
          console.error(`[LOGIN_SCHEMA_NOT_READY] ${schemaProbeErr.message} (Correlation: ${correlationId})`);
          return NextResponse.json(
            {
              success: false,
              code: "SCHEMA_NOT_READY",
              message:
                "Database schema migration required: table 'public.profiles' does not exist in Supabase. Please apply migration 20261118000001_phase40_root_cause_master_schema.sql in the Supabase Dashboard SQL Editor.",
              action: "EXECUTE_MIGRATION",
              migration: "supabase/migrations/20261118000001_phase40_root_cause_master_schema.sql",
              correlationId,
              details: schemaProbeErr.message,
            },
            { status: 503 }
          );
        }
      }

      if (!usedLocalDemoFallback) {

        // Resolve email for authentication
        let emailToAuth: string;
        if (cleanIdentifier.includes("@")) {
          const lowerEmail = cleanIdentifier.toLowerCase();
          // Resolve phone-bound synthetic auth handle via profile lookup first (supports unverified optional email sign-in),
          // falling back to direct email for legacy pre-Phase-53 accounts.
          const { data: emailProfile } = await adminClient
            .from("profiles")
            .select("id")
            .eq("email", lowerEmail)
            .limit(1)
            .maybeSingle();

          if (emailProfile?.id) {
            const { data: authUserLookup } = await adminClient.auth.admin.getUserById(emailProfile.id);
            emailToAuth = authUserLookup?.user?.email || lowerEmail;
          } else {
            emailToAuth = lowerEmail;
          }
        } else {
          // Resolve mobile number across E.164 and legacy 10-digit formats
          const norm = normalizePhoneNumber(cleanIdentifier);
          const indian = validateIndianMobile(cleanIdentifier);
          const candidates = Array.from(
            new Set(
              [norm.valid ? norm.e164 : "", indian.valid ? indian.clean10 : "", cleanIdentifier].filter(
                Boolean
              )
            )
          );

          let { data: phoneProfile, error: phoneLookupErr } = await adminClient
            .from("profiles")
            .select("id, email, phone, phone_e164")
            .in("phone_e164", candidates)
            .limit(1)
            .maybeSingle();

          if (!phoneProfile && !phoneLookupErr) {
            const legacyLookup = await adminClient
              .from("profiles")
              .select("id, email, phone")
              .in("phone", candidates)
              .limit(1)
              .maybeSingle();
            phoneProfile = legacyLookup.data as typeof phoneProfile;
            phoneLookupErr = legacyLookup.error;
          }

          if (phoneLookupErr || !phoneProfile) {
            recordFailedLoginAttempt(cleanIdentifier, clientIp);
            return NextResponse.json(
              {
                success: false,
                code: "INVALID_CREDENTIALS",
                message: "Invalid email, mobile number, or password.",
                correlationId,
              },
              { status: 401 }
            );
          }

          // Resolve canonical Supabase Auth email from auth.users (handles both synthetic phone handles and legacy accounts)
          const { data: authUserLookup } = await adminClient.auth.admin.getUserById(phoneProfile.id);
          if (authUserLookup?.user?.email) {
            emailToAuth = authUserLookup.user.email;
          } else if (phoneProfile.email) {
            emailToAuth = phoneProfile.email.toLowerCase();
          } else {
            recordFailedLoginAttempt(cleanIdentifier, clientIp);
            return NextResponse.json(
              {
                success: false,
                code: "INVALID_CREDENTIALS",
                message: "Invalid email, mobile number, or password.",
                correlationId,
              },
              { status: 401 }
            );
          }
        }

        // Native Supabase Auth sign in using Anon client
        const anonClient = createClient(
          env.NEXT_PUBLIC_SUPABASE_URL || "",
          env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "",
          { auth: { autoRefreshToken: false, persistSession: false } }
        );

        const { data: authData, error: authErr } = await anonClient.auth.signInWithPassword({
          email: emailToAuth,
          password,
        });

        if (authErr || !authData?.user) {
          recordFailedLoginAttempt(cleanIdentifier, clientIp);
          return NextResponse.json(
            {
              success: false,
              code: "INVALID_CREDENTIALS",
              message: "Invalid email, mobile number, or password.",
              correlationId,
            },
            { status: 401 }
          );
        }

        authenticatedUserId = authData.user.id;
        userEmail = authData.user.email || emailToAuth;

        // Query authoritative profile from public.profiles
        const { data: profile, error: profileErr } = await adminClient
          .from("profiles")
          .select("*")
          .eq("id", authenticatedUserId)
          .maybeSingle();

        if (profileErr && (profileErr.code === "PGRST205" || profileErr.message?.includes("schema cache"))) {
          return NextResponse.json(
            {
              success: false,
              code: "SCHEMA_NOT_READY",
              message: "Database schema migration required: table 'public.profiles' does not exist in Supabase.",
              correlationId,
            },
            { status: 503 }
          );
        }

        if (profile) {
          if (profile.account_status && profile.account_status !== "active") {
            return NextResponse.json(
              {
                success: false,
                code: "ACCOUNT_INACTIVE",
                message: "Your account is currently inactive. Please contact support.",
                correlationId,
              },
              { status: 403 }
            );
          }

          const validRoles: AppRole[] = ["worker", "contractor", "customer", "institution", "vendor", "admin"];
          const dbRole = profile.role as AppRole;
          if (!dbRole || !validRoles.includes(dbRole)) {
            return NextResponse.json(
              {
                success: false,
                code: "ACCOUNT_ROLE_INVALID",
                message: "Your account role could not be verified. Please contact support.",
                correlationId,
              },
              { status: 403 }
            );
          }

          userFullName = profile.full_name || userFullName;
          // Authoritative role strictly from public.profiles.role — NEVER user-editable user_metadata
          userRole = dbRole;
          userPhone = profile.phone_e164 || profile.phone || userPhone;
          userEmail = profile.email ?? null;
          isPhoneVerified = Boolean(profile.phone_verified);
          phoneVerificationStatus = profile.phone_verification_status || "not_verified";
        } else {
          // FAIL CLOSED: Never fall back to client-editable user_metadata for authorization role
          return NextResponse.json(
            {
              success: false,
              code: "PROFILE_NOT_FOUND",
              message: "Account profile not found. Please contact support or complete registration.",
              correlationId,
            },
            { status: 403 }
          );
        }
      }
    }

    if (!isConfigured.supabase || usedLocalDemoFallback) {
      // Production without Supabase credentials must fail closed
      if (isStrictLiveProduction || !isDemoPersistenceAllowed()) {
        return NextResponse.json(
          {
            success: false,
            code: "DATABASE_UNAVAILABLE",
            message: "Database service is not configured. Production requires active Supabase credentials.",
            correlationId,
          },
          { status: 503 }
        );
      }

      // Isolated local/demo account lookup + scrypt password verification
      const fallbackStore = __getLocalFallbackAccounts();
      const normPhone = !cleanIdentifier.includes("@") ? normalizePhoneNumber(cleanIdentifier) : null;
      let matchedAccount =
        (cleanIdentifier.includes("@")
          ? localDemoStore.findAccountByEmail(cleanIdentifier)
          : localDemoStore.findAccountByPhone(normPhone?.valid ? normPhone.e164 : cleanIdentifier)) ||
        fallbackStore.get(cleanIdentifier.toLowerCase()) ||
        (normPhone?.valid ? fallbackStore.get(`phone:${normPhone.e164}`) : undefined);

      if (!matchedAccount) {
        for (const account of fallbackStore.values()) {
          if (
            account.phone === cleanIdentifier ||
            (normPhone?.valid && account.phone === normPhone.e164) ||
            account.email === cleanIdentifier.toLowerCase()
          ) {
            matchedAccount = account;
            break;
          }
        }
      }

      if (!matchedAccount) {
        recordFailedLoginAttempt(cleanIdentifier, clientIp);
        return NextResponse.json(
          {
            success: false,
            code: "INVALID_CREDENTIALS",
            message: "Invalid email, mobile number, or password.",
            correlationId,
          },
          { status: 401 }
        );
      }

      // Block suspended or deleted accounts immediately
      if (matchedAccount.account_status && matchedAccount.account_status !== "active") {
        return NextResponse.json(
          {
            success: false,
            code: "ACCOUNT_INACTIVE",
            message:
              matchedAccount.account_status === "deleted"
                ? "This account has been closed."
                : "Your account is currently suspended. Please contact support.",
            correlationId,
          },
          { status: 403 }
        );
      }

      // Verify scrypt password hash whenever stored (always enforced for registered demo accounts)
      if (matchedAccount.password_hash && !verifyDemoPassword(password, matchedAccount.password_hash)) {
        recordFailedLoginAttempt(cleanIdentifier, clientIp);
        return NextResponse.json(
          {
            success: false,
            code: "INVALID_CREDENTIALS",
            message: "Invalid email, mobile number, or password.",
            correlationId,
          },
          { status: 401 }
        );
      }

      authenticatedUserId = matchedAccount.id;
      userEmail = matchedAccount.email;
      userPhone = matchedAccount.phone;
      userFullName = matchedAccount.full_name;
      // Authoritative stored role only — never accept client-supplied role override
      userRole = matchedAccount.role;
      isPhoneVerified = Boolean(matchedAccount.phone_verified);
      phoneVerificationStatus = matchedAccount.phone_verification_status || "sandbox_verified";
    }

    // 4. Clear failed attempts upon successful password authentication
    clearLoginAttempts(cleanIdentifier, clientIp);

    if (!authenticatedUserId) {
      return NextResponse.json(
        {
          success: false,
          code: "AUTHENTICATION_FAILED",
          message: "Unable to resolve authenticated user identity.",
          correlationId,
        },
        { status: 401 }
      );
    }

    const defaultRedirectUrl =
      userRole === "worker"
        ? "/dashboard"
        : userRole === "contractor"
          ? "/contractor/dashboard"
          : userRole === "vendor"
            ? "/vendor/dashboard"
            : userRole === "institution"
              ? "/institution/dashboard"
              : userRole === "customer"
                ? "/customer/bookings"
                : "/dashboard";

    // 4b. MFA Step-Up Gate: When TOTP MFA is enabled, do NOT issue a session cookie until verified
    const mfaStatus = await getUserMfaStatus(authenticatedUserId);
    if (mfaStatus.mfaEnabled) {
      const mfaChallengeToken = signMfaChallengeToken({
        userId: authenticatedUserId,
        role: userRole,
        email: userEmail,
        phone: userPhone,
        fullName: userFullName,
        phoneVerified: isPhoneVerified,
        phoneVerificationStatus,
        redirectUrl: defaultRedirectUrl,
      });

      return NextResponse.json(
        {
          success: true,
          mfaRequired: true,
          mfaChallengeToken,
          message: "Enter your 6-digit authenticator code or a recovery code to finish signing in.",
          correlationId,
        },
        { status: 200 }
      );
    }

    const mfaSetupRequired = isMandatoryMfaRole(userRole) && !mfaStatus.mfaEnabled;
    const redirectUrl = mfaSetupRequired ? "/account/security?setupMfa=1" : defaultRedirectUrl;

    // 5. Mint fresh server-tracked session (rotates away any prior cookie to prevent session fixation)
    const { sessionId, sessionToken } = await createTrackedSession({
      userId: authenticatedUserId,
      email: userEmail,
      phone: userPhone,
      fullName: userFullName,
      role: userRole,
      phoneVerified: isPhoneVerified,
      phoneVerificationStatus,
      verificationMethod: "none",
      mfaVerified: false,
      request,
    });

    const response = NextResponse.json(
      {
        success: true,
        message: mfaSetupRequired
          ? "Signed in. Set up two-factor authentication before accessing administrative controls."
          : "Signed in successfully.",
        mfaSetupRequired,
        user: {
          id: authenticatedUserId,
          sessionId,
          email: userEmail,
          fullName: userFullName,
          role: userRole,
          phone: userPhone,
          phoneVerified: isPhoneVerified,
          phoneVerificationStatus,
          mfaEnabled: false,
        },
        redirectUrl,
        correlationId,
      },
      { status: 200 }
    );

    // 6. Set secure HttpOnly session cookie across root path
    setSessionCookie(response, sessionToken, request, userRole);

    return response;
  } catch (err: unknown) {
    console.error(`[LOGIN_FATAL_ERROR] ${err instanceof Error ? err.message : String(err)} (Correlation: ${correlationId})`);
    return NextResponse.json(
      {
        success: false,
        code: "INTERNAL_SERVER_ERROR",
        message: "An unexpected error occurred during authentication. Please try again.",
        correlationId,
      },
      { status: 500 }
    );
  }
}
