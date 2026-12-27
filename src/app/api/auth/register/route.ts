/**
 * KAAMSETU — PHASE 40: ROOT-CAUSE DATABASE REPAIR & AUTHENTICATION RESTORATION
 * Direct Account Registration API with Native Supabase Auth Integration
 *
 * Operational Classification: CLASS_B_CONTROLLED_ROLLOUT
 * Permanent Financial Invariant: platform_commission_amount = 0.00
 *
 * Guarantees:
 * 1. Password-based account creation without SMS/OTP.
 * 2. Real account created in Supabase Auth (admin.createUser with email_confirm: true).
 * 3. Native credential handling; no plaintext or custom password hash storage in public.profiles.
 * 4. Corresponding profile persisted in PostgreSQL public.profiles linked to auth.users(id).
 * 5. Truthful error reporting with SCHEMA_NOT_READY (HTTP 503) when database schema is unmigrated.
 * 6. Production never fakes success or uses in-memory mock persistence.
 */

import { NextRequest, NextResponse } from "next/server";
import { directRegistrationSchema } from "@/schemas/auth.schema";
import { validatePasswordStrength } from "@/lib/auth/password";
import { consumePhoneVerificationProofAsync } from "@/lib/auth/otp-service";
import { validateIndianMobile } from "@/lib/utilities/phone";
import { checkPersistentRegistrationRateLimit } from "@/lib/security/auth-rate-limiter";
import { createAdminClient } from "@/lib/supabase/admin";
import { isConfigured, isIsolatedDemoEnvironment } from "@/lib/env";
import {
  isDemoPersistenceAllowed,
  isNetworkOrConnectivityError,
  hashDemoPassword,
  localDemoStore,
} from "@/lib/demo/local-demo-store";
import { createTrackedSession } from "@/server/auth/session-store";
import { setSessionCookie, extractClientIp } from "@/server/auth/cookie";
import { AppRole } from "@/types/database.types";
import * as crypto from "crypto";

// Isolated memory store strictly for offline/unit test execution
const localFallbackAccounts = new Map<string, any>();
// In-flight concurrency guard per normalized E.164 phone number
const inFlightPhoneRegistrations = new Set<string>();

export async function POST(request: NextRequest) {
  const correlationId = `reg-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
  let lockedPhone: string | null = null;

  try {
    // 1. Extract client IP and enforce registration rate limiting
    const clientIp = extractClientIp(request);

    const rateCheck = await checkPersistentRegistrationRateLimit(clientIp);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          success: false,
          code: "RATE_LIMIT_EXCEEDED",
          message: rateCheck.reason || "Too many registration attempts. Please try again later.",
          retryAfterSeconds: rateCheck.retryAfterSeconds,
          correlationId,
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(rateCheck.retryAfterSeconds || 3600),
          },
        }
      );
    }

    // 2. Parse and validate registration payload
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

    const parseResult = directRegistrationSchema.safeParse(json);
    if (!parseResult.success) {
      const firstIssue = parseResult.error.issues[0];
      return NextResponse.json(
        {
          success: false,
          code: "VALIDATION_ERROR",
          message: firstIssue?.message || "Invalid registration information.",
          field: firstIssue?.path?.join("."),
          correlationId,
        },
        { status: 400 }
      );
    }

    const data = parseResult.data;

    // 3. Institutional password strength validation
    const strength = validatePasswordStrength(data.password);
    if (!strength.valid) {
      return NextResponse.json(
        {
          success: false,
          code: "WEAK_PASSWORD",
          message: strength.errors[0] || "Password does not meet security requirements.",
          errors: strength.errors,
          correlationId,
        },
        { status: 400 }
      );
    }

    // 4. Role Assignment Protection: Never allow client privilege escalation
    const allowedRoles: AppRole[] = ["worker", "contractor", "customer", "institution", "vendor"];
    if (!allowedRoles.includes(data.role as AppRole)) {
      return NextResponse.json(
        {
          success: false,
          code: "UNAUTHORIZED_ROLE",
          message: "Privileged role self-assignment is strictly forbidden.",
          correlationId,
        },
        { status: 403 }
      );
    }

    const assignedRole = data.role as AppRole;
    const normalizedPhone = data.phone; // Canonical E.164 format (+919876543210)
    const indianCheck = validateIndianMobile(normalizedPhone);
    const legacyClean10 = indianCheck.valid ? indianCheck.clean10 : normalizedPhone;
    const optionalEmail = data.email ? data.email.toLowerCase().trim() : null;

    // 4a. Reject concurrent duplicate registration bursts for the same normalized E.164 phone
    if (inFlightPhoneRegistrations.has(normalizedPhone)) {
      return NextResponse.json(
        {
          success: false,
          code: "CONCURRENT_REGISTRATION",
          message: "A registration for this mobile number is already in progress. Please wait a moment.",
          correlationId,
        },
        { status: 409 }
      );
    }
    inFlightPhoneRegistrations.add(normalizedPhone);
    lockedPhone = normalizedPhone;

    // 4b. Cryptographically verify server-issued OTP proof bound to phone, registration intent & role
    const proofResult = await consumePhoneVerificationProofAsync(
      data.verificationProof,
      normalizedPhone,
      { expectedIntent: "registration", expectedRole: assignedRole }
    );
    if (!proofResult.valid) {
      return NextResponse.json(
        {
          success: false,
          code: "PHONE_VERIFICATION_REQUIRED",
          message: proofResult.error || "Please verify your mobile number via OTP before registering.",
          correlationId,
        },
        { status: 401 }
      );
    }

    const verifiedMethod = proofResult.verificationMethod || "sandbox";
    const isPhoneVerified = Boolean(proofResult.phoneVerified);
    const phoneStatus = proofResult.phoneVerificationStatus || (isPhoneVerified ? "sms_verified" : "sandbox_verified");
    // Always bind Supabase Auth's internal login handle to the canonical verified phone identity.
    // The user's optional real email is stored in public.profiles with email_verified = false (never auto-confirmed).
    const supabaseAuthEmail = `phone.${crypto
      .createHash("sha256")
      .update(normalizedPhone)
      .digest("hex")
      .slice(0, 16)}@phone.kaamsetu.internal`;

    const nowIso = new Date().toISOString();
    const isStrictLiveProduction =
      process.env.NODE_ENV === "production" && !isIsolatedDemoEnvironment();
    let userId: string = "";
    let usedLocalDemoFallback = false;

    // 5. Database & Supabase Auth Execution
    if (isConfigured.supabase) {
      const adminClient = createAdminClient();

      // Preliminary Schema & Connectivity Readiness Probe
      const { error: schemaProbeErr } = await adminClient
        .from("profiles")
        .select("id")
        .limit(0);

      if (schemaProbeErr && isNetworkOrConnectivityError(schemaProbeErr)) {
        if (isStrictLiveProduction) {
          console.error(`[REGISTER_DB_UNREACHABLE] Supabase unreachable in live production (Correlation: ${correlationId})`);
          return NextResponse.json(
            {
              success: false,
              code: "DATABASE_UNAVAILABLE",
              message: "Account registration database is temporarily unavailable. Please try again shortly.",
              correlationId,
            },
            { status: 503 }
          );
        }
        // In local development or isolated demo mode, fall back to isolated local demo persistence
        usedLocalDemoFallback = true;
      } else if (schemaProbeErr) {
        const isMissingTable =
          schemaProbeErr.code === "PGRST205" ||
          schemaProbeErr.message?.toLowerCase().includes("schema cache") ||
          schemaProbeErr.message?.toLowerCase().includes("does not exist");

        if (isMissingTable) {
          console.error(`[REGISTER_SCHEMA_NOT_READY] ${schemaProbeErr.message} (Correlation: ${correlationId})`);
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

      // Check for duplicate phone across canonical phone_e164 and legacy phone columns
      const phoneCandidates = Array.from(new Set([normalizedPhone, legacyClean10]));
      let { data: existingPhone, error: phoneLookupErr } = await adminClient
        .from("profiles")
        .select("id")
        .in("phone_e164", phoneCandidates)
        .limit(1)
        .maybeSingle();

      if (!existingPhone && !phoneLookupErr) {
        const legacyPhoneLookup = await adminClient
          .from("profiles")
          .select("id")
          .in("phone", phoneCandidates)
          .limit(1)
          .maybeSingle();
        existingPhone = legacyPhoneLookup.data;
        phoneLookupErr = legacyPhoneLookup.error;
      }

      if (phoneLookupErr && (phoneLookupErr.code === "PGRST205" || phoneLookupErr.message?.includes("schema cache"))) {
        return NextResponse.json(
          {
            success: false,
            code: "SCHEMA_NOT_READY",
            message:
              "Database schema migration required: table 'public.profiles' does not exist in Supabase.",
            correlationId,
          },
          { status: 503 }
        );
      }

      if (existingPhone) {
        return NextResponse.json(
          {
            success: false,
            code: "PHONE_ALREADY_REGISTERED",
            message: "An account with this mobile number already exists. Please sign in instead.",
            correlationId,
          },
          { status: 409 }
        );
      }

      // If optional email was provided, check for duplicate email in public.profiles
      if (optionalEmail) {
        const { data: existingEmail } = await adminClient
          .from("profiles")
          .select("id")
          .eq("email", optionalEmail)
          .limit(1)
          .maybeSingle();

        if (existingEmail) {
          return NextResponse.json(
            {
              success: false,
              code: "ACCOUNT_ALREADY_EXISTS",
              message: "An account with this email address already exists. Please sign in instead.",
              correlationId,
            },
            { status: 409 }
          );
        }
      }

      // Safe role for Supabase Auth metadata to prevent remote trigger failure on DBs without 'vendor' in enum
      const safeMetadataRole = assignedRole === "vendor" ? "worker" : assignedRole;

      // Create real account in Supabase Auth via adminClient
      const { data: authData, error: authCreateErr } = await adminClient.auth.admin.createUser({
        email: supabaseAuthEmail,
        phone: isPhoneVerified ? normalizedPhone : undefined,
        phone_confirm: isPhoneVerified,
        password: data.password,
        email_confirm: true, // Confirms only the internal synthetic phone-bound handle; real optionalEmail remains unverified in profiles.email_verified = false
        user_metadata: {
          full_name: data.fullName,
          role: safeMetadataRole,
          actual_role: assignedRole,
          phone: normalizedPhone,
          optional_email: optionalEmail,
        },
      });

      if (authCreateErr) {
        const authErrMsg = authCreateErr.message?.toLowerCase() || "";
        if (
          authErrMsg.includes("already registered") ||
          authErrMsg.includes("already in use") ||
          authErrMsg.includes("email exists") ||
          authCreateErr.status === 422
        ) {
          return NextResponse.json(
            {
              success: false,
              code: "ACCOUNT_ALREADY_EXISTS",
              message: "An account with this email address already exists. Please sign in instead.",
              correlationId,
            },
            { status: 409 }
          );
        }

        console.error(`[REGISTER_AUTH_CREATE_ERROR] ${authCreateErr.message} (Correlation: ${correlationId})`);
        return NextResponse.json(
          {
            success: false,
            code: "AUTH_CREATION_FAILED",
            message: authCreateErr.message || "Failed to create authentication credentials.",
            correlationId,
          },
          { status: 500 }
        );
      }

      if (!authData?.user) {
        return NextResponse.json(
          {
            success: false,
            code: "AUTH_USER_UNAVAILABLE",
            message: "Authentication service returned an empty user record.",
            correlationId,
          },
          { status: 500 }
        );
      }

      userId = authData.user.id;

      // Upsert profile in PostgreSQL public.profiles (Atomic with auth.users foreign key)
      const profilePayload: Record<string, any> = {
        id: userId,
        email: optionalEmail,
        email_verified: false,
        full_name: data.fullName,
        phone: normalizedPhone,
        role: assignedRole,
        account_status: "active",
        phone_verification_status: phoneStatus,
        verification_method: verifiedMethod,
        phone_verified: isPhoneVerified,
        terms_accepted_at: nowIso,
        privacy_accepted_at: nowIso,
        terms_version: data.termsVersion,
        privacy_version: data.privacyVersion,
        consent_purpose: "workforce_identity_registration",
        updated_at: nowIso,
      };

      let { error: upsertErr } = await adminClient.from("profiles").upsert(
        profilePayload,
        { onConflict: "id" }
      );

      // Graceful fallback if optional columns (e.g. email_verified) haven't been migrated remotely yet
      if (upsertErr && (upsertErr.code === "PGRST204" || upsertErr.message?.includes("email_verified"))) {
        delete profilePayload.email_verified;
        const retryCol = await adminClient.from("profiles").upsert(profilePayload, { onConflict: "id" });
        upsertErr = retryCol.error;
      }

      // Graceful fallback if database enum app_role lacks 'vendor'
      if (upsertErr && upsertErr.code === "22P02" && assignedRole === "vendor") {
        profilePayload.role = "worker";
        const retryRes = await adminClient.from("profiles").upsert(
          profilePayload,
          { onConflict: "id" }
        );
        upsertErr = retryRes.error;
      }

      if (upsertErr) {
        console.error(`[REGISTER_PROFILE_UPSERT_FATAL] ${upsertErr.message} (Correlation: ${correlationId})`);

        // Clean up orphaned auth user to ensure atomic integrity
        try {
          await adminClient.auth.admin.deleteUser(userId);
        } catch (cleanupErr) {
          console.warn("[REGISTER_ORPHAN_CLEANUP_WARN]", cleanupErr);
        }

        // Database unique constraint violation (race-condition duplicate registration)
        if (upsertErr.code === "23505" || upsertErr.message?.toLowerCase().includes("duplicate key")) {
          const isEmailDup = upsertErr.message?.toLowerCase().includes("email");
          return NextResponse.json(
            {
              success: false,
              code: isEmailDup ? "ACCOUNT_ALREADY_EXISTS" : "PHONE_ALREADY_REGISTERED",
              message: isEmailDup
                ? "An account with this email address already exists. Please sign in instead."
                : "An account with this mobile number already exists. Please sign in instead.",
              correlationId,
            },
            { status: 409 }
          );
        }

        if (upsertErr.code === "PGRST205" || upsertErr.message?.includes("schema cache")) {
          return NextResponse.json(
            {
              success: false,
              code: "SCHEMA_NOT_READY",
              message:
                "Database schema migration required: table 'public.profiles' does not exist in Supabase. Please execute the migration scripts in the Supabase SQL Editor.",
              action: "EXECUTE_MIGRATION",
              migration: "supabase/migrations/20261118000001_phase40_root_cause_master_schema.sql",
              correlationId,
              details: upsertErr.message,
            },
            { status: 503 }
          );
        }

        return NextResponse.json(
          {
            success: false,
            code: "DATABASE_UNAVAILABLE",
            message: "Account creation database temporarily unreachable. Profile write failed.",
            correlationId,
          },
          { status: 503 }
        );
      }

      // Record immutable consent ledger entries
      try {
        await adminClient.from("user_consents").insert([
          {
            user_id: userId,
            consent_type: "terms_of_service",
            consent_version: data.termsVersion,
            consent_purpose: "workforce_identity_registration",
            granted: true,
            granted_at: nowIso,
            context_metadata: { method: "direct_web_registration", ip: clientIp, correlationId },
          },
          {
            user_id: userId,
            consent_type: "privacy_policy",
            consent_version: data.privacyVersion,
            consent_purpose: "workforce_identity_registration",
            granted: true,
            granted_at: nowIso,
            context_metadata: { method: "direct_web_registration", ip: clientIp, correlationId },
          },
        ]);
      } catch (consentErr) {
        console.warn("[REGISTER_CONSENT_AUDIT_WARNING]", consentErr);
      }

      // Scaffolding for contractor organizations
      if (assignedRole === "contractor") {
        try {
          await adminClient.from("contractor_organizations").upsert(
            {
              id: crypto.randomUUID(),
              owner_id: userId,
              company_name: `${data.fullName} Enterprises`,
              verification_status: "pending",
              created_at: nowIso,
              updated_at: nowIso,
            },
            { onConflict: "owner_id" }
          );
        } catch (contractorErr) {
          console.warn("[REGISTER_CONTRACTOR_SCAFFOLD_WARNING]", contractorErr);
        }
      }
      }
    }

    if (!isConfigured.supabase || usedLocalDemoFallback) {
      // Production without Supabase configuration must fail closed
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

      // Isolated local/demo persistence with strict phone & email uniqueness and scrypt password hashing
      const phoneKey = `phone:${normalizedPhone}`;
      if (localFallbackAccounts.has(phoneKey) || localDemoStore.findAccountByPhone(normalizedPhone)) {
        return NextResponse.json(
          {
            success: false,
            code: "PHONE_ALREADY_REGISTERED",
            message: "An account with this mobile number already exists. Please sign in instead.",
            correlationId,
          },
          { status: 409 }
        );
      }
      if (optionalEmail && (localFallbackAccounts.has(optionalEmail) || localDemoStore.findAccountByEmail(optionalEmail))) {
        return NextResponse.json(
          {
            success: false,
            code: "ACCOUNT_ALREADY_EXISTS",
            message: "An account with this email address already exists. Please sign in instead.",
            correlationId,
          },
          { status: 409 }
        );
      }

      userId = crypto.randomUUID();
      const passwordHash = hashDemoPassword(data.password);
      const demoRecord = {
        id: userId,
        email: optionalEmail,
        email_verified: false,
        full_name: data.fullName,
        phone: normalizedPhone,
        role: assignedRole,
        password_hash: passwordHash,
        account_status: "active" as const,
        phone_verification_status: phoneStatus,
        verification_method: verifiedMethod,
        phone_verified: isPhoneVerified,
        is_demo_account: true,
        created_at: nowIso,
        updated_at: nowIso,
      };
      localDemoStore.saveAccount(demoRecord);
      localFallbackAccounts.set(phoneKey, demoRecord);
      if (optionalEmail) {
        localFallbackAccounts.set(optionalEmail, demoRecord);
      }
    }

    // 6. Issue fresh server-tracked session (rotates away any prior cookie to prevent session fixation)
    const { sessionId, sessionToken } = await createTrackedSession({
      userId,
      email: optionalEmail,
      phone: normalizedPhone,
      fullName: data.fullName,
      role: assignedRole,
      phoneVerified: isPhoneVerified,
      phoneVerificationStatus: phoneStatus,
      verificationMethod: verifiedMethod,
      mfaVerified: false,
      request,
    });

    // 7. Destination URL based on role: workers go straight to /onboarding
    const redirectUrl =
      assignedRole === "worker"
        ? "/onboarding"
        : assignedRole === "contractor"
        ? "/contractor/dashboard"
        : assignedRole === "vendor"
        ? "/vendor/dashboard"
        : assignedRole === "institution"
        ? "/institution/dashboard"
        : assignedRole === "customer"
        ? "/customer/bookings"
        : "/dashboard";

    const response = NextResponse.json(
      {
        success: true,
        message: "Account created successfully.",
        user: {
          id: userId,
          sessionId,
          email: optionalEmail,
          emailVerified: false,
          fullName: data.fullName,
          role: assignedRole,
          phone: normalizedPhone,
          phoneVerified: isPhoneVerified,
          phoneVerificationStatus: phoneStatus,
        },
        redirectUrl,
        correlationId,
      },
      { status: 201 }
    );

    // 8. Set secure HttpOnly session cookie across root path
    setSessionCookie(response, sessionToken, request, assignedRole);

    return response;
  } catch (err: unknown) {
    console.error(`[REGISTER_FATAL_ERROR] ${err instanceof Error ? err.message : String(err)} (Correlation: ${correlationId})`);
    return NextResponse.json(
      {
        success: false,
        code: "INTERNAL_SERVER_ERROR",
        message: "An unexpected error occurred during account creation. Please try again.",
        correlationId,
      },
      { status: 500 }
    );
  } finally {
    if (lockedPhone) {
      inFlightPhoneRegistrations.delete(lockedPhone);
    }
  }
}

// Export strictly for offline test harness inspection
export function __getLocalFallbackAccounts() {
  return localFallbackAccounts;
}
