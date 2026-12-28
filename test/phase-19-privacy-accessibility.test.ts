import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import * as crypto from "node:crypto";
import { NextRequest } from "next/server";

import {
  sanitizePublicWorkerProfileData,
  PERSONAL_DATA_INVENTORY,
  CLIENT_STORAGE_INVENTORY,
  PRIVACY_CONSENT_PURPOSES,
  validateDeletionConfirmationPhrase,
  buildAnonymizedDeletedPhone,
  computeExportSha256,
  maskPhoneForPrivacySummary,
} from "../src/server/domain/privacy-rules";
import { localDemoStore, hashDemoPassword } from "../src/lib/demo/local-demo-store";
import { createTrackedSession } from "../src/server/auth/session-store";
import { SESSION_COOKIE_NAME } from "../src/server/auth/cookie";
import { signReauthProof } from "../src/server/auth/mfa";
import { GET as getConsents, POST as postConsent } from "../src/app/api/privacy/consents/route";
import { GET as getPrivacyExport } from "../src/app/api/privacy/export/route";
import { POST as postPrivacyDeletion } from "../src/app/api/privacy/deletion/route";
import { GET as getWorkerIdentityExport } from "../src/app/api/worker/identity/export/route";
import type { WorkerDashboardData } from "../src/types/dashboard";

const ROOT = process.cwd();
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

function makeAuthRequest(url: string, opts: { method?: string; cookie?: string; body?: unknown } = {}) {
  const headers = new Headers();
  headers.set("origin", "http://localhost:3000");
  headers.set("x-forwarded-for", "127.0.0.1");
  if (opts.cookie) {
    headers.set("cookie", `${SESSION_COOKIE_NAME}=${opts.cookie}`);
  }
  if (opts.body !== undefined) {
    headers.set("content-type", "application/json");
  }
  return new NextRequest(url, {
    method: opts.method || "GET",
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
}

describe("Phase 19 — Privacy Engineering, Accessibility & Compliance Readiness", () => {
  beforeEach(() => {
    localDemoStore.reset();
    process.env.KAAMSETU_DEPLOYMENT_ENV = "demo";
  });

  it("1. Pure privacy rules strip private bookings/PII from public profiles and maintain full data & storage inventories", () => {
    const rawDashboard: WorkerDashboardData = {
      profile: {
        id: "wp-priv-1",
        userId: "secret-user-uuid-999",
        registryId: "IN-AS-2026-1901-KS",
        slug: "bimal-das-guwahati",
        fullName: "Bimal Das",
        occupation: "Carpenter",
        occupationSlug: "carpenter",
        category: "Carpentry",
        headline: "Furniture & Door Carpenter",
        bio: "12 years wood joinery experience",
        yearsExperience: 12,
        hourlyRate: null,
        dailyRateMin: 700,
        dailyRateMax: 950,
        city: "Guwahati",
        state: "Assam",
        pincode: "781005",
        serviceRadiusKm: 15,
        languages: ["Assamese", "Hindi"],
        kaamScore: { totalScore: 520, level: 2, tier: "Phone Verified", percentile: 0 },
        aadhaarVerified: true,
        digiLockerLinked: true,
        isPublished: true,
        availabilityStatus: "available",
        phoneVerificationStatus: "sandbox_verified",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      skills: [],
      portfolio: [],
      bookings: [
        {
          id: "bk-secret-1",
          bookingReference: "BK-PRIVATE-999",
          clientName: "Private Customer Name",
          clientPhone: "+919864001122",
          serviceTitle: "Cabinet Door Repair",
          description: "Private home entry code 4411",
          locationAddress: "House 22, Dispur Secret Lane",
          locationCity: "Guwahati",
          scheduledStart: new Date().toISOString(),
          estimatedCost: 850,
          status: "confirmed",
          createdAt: new Date().toISOString(),
        },
      ],
      workRecords: [],
      reviews: [],
      analytics: {
        profileViewsThisWeek: 44,
        totalProfileViews: 200,
        cardScans: 18,
        inquiriesCount: 7,
        completionPercentage: 80,
        completionTasks: [],
      },
    };

    const sanitized = sanitizePublicWorkerProfileData(rawDashboard);
    const serialized = JSON.stringify(sanitized);

    assert.deepEqual(sanitized.bookings, [], "Public profile must strip all bookings");
    assert.equal(sanitized.profile.userId, "", "Public profile must strip internal userId");
    assert.equal(sanitized.profile.pincode, "", "Public profile must omit exact pincode");
    assert.equal(sanitized.profile.aadhaarVerified, false, "Unbacked aadhaarVerified must not leak");
    assert.equal(sanitized.profile.digiLockerLinked, false, "Unbacked digiLockerLinked must not leak");
    assert.equal(serialized.includes("+919864001122"), false, "Customer phone must never appear in public payload");
    assert.equal(serialized.includes("Dispur Secret Lane"), false, "Customer home address must never appear in public payload");
    assert.equal(serialized.includes("secret-user-uuid-999"), false, "Internal auth UUID must never leak");

    assert.ok(PERSONAL_DATA_INVENTORY.length >= 8, "Data inventory must cover all core features");
    for (const item of PERSONAL_DATA_INVENTORY) {
      assert.ok(item.dataElements.length > 0 && item.retentionPeriod.length > 10);
    }
    assert.ok(
      CLIENT_STORAGE_INVENTORY.some((s) => s.name === "kaamsetu_session" && s.mechanism === "cookie"),
      "Client storage inventory must document kaamsetu_session cookie"
    );
    assert.ok(
      CLIENT_STORAGE_INVENTORY.some((s) => s.name === "kaamsetu_recent_searches" && s.mechanism === "localStorage"),
      "Client storage inventory must document localStorage recent searches"
    );
    assert.ok(PRIVACY_CONSENT_PURPOSES.some((p) => p.code === "public_directory_listing"));
    assert.equal(validateDeletionConfirmationPhrase("DELETE MY ACCOUNT"), true);
    assert.equal(validateDeletionConfirmationPhrase("delete"), false);
    assert.ok(buildAnonymizedDeletedPhone("user-1").startsWith("deleted:"));
    assert.equal(maskPhoneForPrivacySummary("+919864001122"), "+91••••••22");
  });

  it("2. Consent withdrawal unpublishes profiles, personal data export verifies SHA-256, and reauth deletion scrubs PII & revokes sessions", async () => {
    const prevSupaUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const prevServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    try {
      // Unauthenticated calls strictly fail with 401
      const unauthGet = await getConsents();
      assert.equal(unauthGet.status, 401);

      // Seed active worker with published profile & signed session
      const workerUserId = crypto.randomUUID();
      const nowIso = new Date().toISOString();
      localDemoStore.saveAccount({
        id: workerUserId,
        full_name: "Pranab Kalita",
        phone: "+919864191901",
        email: "pranab.kalita@example.org",
        email_verified: false,
        role: "worker",
        password_hash: hashDemoPassword("StrongPass#2026"),
        verification_method: "sandbox_otp",
        phone_verified: true,
        phone_verification_status: "sandbox_verified",
        account_status: "active",
        onboarding_completed: true,
        mfa_enabled: false,
        is_demo_account: true,
        created_at: nowIso,
        updated_at: nowIso,
      });

      const wpId = `wp-${crypto.randomUUID().slice(0, 8)}`;
      localDemoStore.saveWorkerProfile({
        id: wpId,
        user_id: workerUserId,
        registry_id: "IN-AS-2026-1919-KS",
        slug: "pranab-kalita-guwahati",
        full_name: "Pranab Kalita",
        occupation: "Electrician",
        category: "Electrical",
        category_slug: "electrical",
        headline: "House Wiring Technician",
        bio: "Guwahati residential wiring specialist",
        years_experience: 8,
        city: "Guwahati",
        state: "Assam",
        district: "Kamrup Metropolitan",
        locality: "Paltan Bazaar",
        pincode: "781001",
        service_radius_km: 15,
        daily_rate_min: 700,
        daily_rate_max: 900,
        languages: ["Assamese", "Hindi"],
        skills: ["House Wiring"],
        equipment_handled: ["Multimeter"],
        kaamscore: 480,
        kaamscore_level: 2,
        is_published: true,
        availability_status: "available",
        phone_verification_status: "sandbox_verified",
        is_dispatch_eligible: true,
        profile_type: "service_worker",
        created_at: nowIso,
        updated_at: nowIso,
      });

      const { sessionToken, sessionId } = await createTrackedSession({
        userId: workerUserId,
        role: "worker",
        phone: "+919864191901",
        email: "pranab.kalita@example.org",
        fullName: "Pranab Kalita",
        mfaVerified: false,
      });

      // Mock request cookies for Next.js server helper via header-based API routes
      // Note: Next.js cookies() cannot run outside request async storage in unit test, so test PrivacyService directly + route input guards
      const { PrivacyService } = await import("../src/server/services/privacy.service");
      const mockUser = {
        id: workerUserId,
        role: "worker" as const,
        fullName: "Pranab Kalita",
        phone: "+919864191901",
        email: "pranab.kalita@example.org",
        emailVerified: false,
        phoneVerificationStatus: "sandbox_verified" as const,
        workerProfileId: wpId,
        sessionId,
        mfaEnabled: false,
        mfaVerified: false,
        isDemo: true,
      };

      // A. Overview reflects published profile
      const overviewBefore = await PrivacyService.getPrivacyOverview(mockUser);
      assert.equal(overviewBefore.accountSummary.hasPublishedWorkerProfile, true);
      assert.equal(
        overviewBefore.consents.find((c) => c.code === "public_directory_listing")?.granted,
        true
      );

      // B. Attempting to withdraw mandatory core consent is rejected
      await assert.rejects(
        () =>
          PrivacyService.recordConsentDecision(mockUser, {
            consentType: "terms_and_privacy_core",
            action: "withdrawn",
            sourceSurface: "privacy_center",
          }),
        /Core account processing cannot be withdrawn/i
      );

      // C. Withdrawing public_directory_listing immediately unpublishes the worker profile
      const withdrawRes = await PrivacyService.recordConsentDecision(
        mockUser,
        {
          consentType: "public_directory_listing",
          action: "withdrawn",
          sourceSurface: "privacy_center",
        },
        "127.0.0.1"
      );
      assert.equal(withdrawRes.sideEffects.directoryVisibilityChanged, true);
      assert.equal(withdrawRes.sideEffects.isNowPublished, false);
      assert.equal(localDemoStore.findWorkerProfileByUserId(workerUserId)?.is_published, false);

      const overviewAfter = await PrivacyService.getPrivacyOverview(mockUser);
      assert.equal(overviewAfter.accountSummary.hasPublishedWorkerProfile, false);
      assert.ok(
        overviewAfter.consentHistory.some(
          (h) => h.consentType === "public_directory_listing" && h.action === "withdrawn"
        )
      );

      // D. Personal data export produces authentic user archive with verifiable SHA-256 digest
      const exported = await PrivacyService.exportUserPersonalData(mockUser);
      assert.equal(exported.sha256, computeExportSha256(exported.archive));
      assert.equal((exported.archive.account as { fullName: string }).fullName, "Pranab Kalita");
      assert.equal(JSON.stringify(exported.archive).includes("Master Teak Wood Carpenter"), false);
      assert.ok(
        localDemoStore.listPrivacyDataRequests(workerUserId).some((r) => r.request_type === "data_export")
      );

      // E. Self-service deletion scrubs PII, marks account deleted, and revokes all active sessions
      const reauthProof = signReauthProof({
        userId: workerUserId,
        sid: sessionId,
        purpose: "account_status",
        method: "password",
      });
      const delRes = await PrivacyService.executeSelfServiceAccountDeletion(
        mockUser,
        {
          reauthProof,
          confirmationPhrase: "DELETE MY ACCOUNT",
          reason: "Testing self-service erasure",
        },
        "127.0.0.1"
      );
      assert.equal(delRes.accountStatus, "deleted");
      assert.ok(delRes.revokedSessions >= 1, "All active sessions must be revoked on deletion");

      const scrubbedAcc = localDemoStore.findAccountById(workerUserId);
      assert.equal(scrubbedAcc?.account_status, "deleted");
      assert.equal(scrubbedAcc?.full_name, "Deleted Account");
      assert.equal(scrubbedAcc?.email, null);
      assert.ok(scrubbedAcc?.phone.startsWith("deleted:"));
      assert.equal(localDemoStore.findWorkerProfileByUserId(workerUserId)?.is_published, false);
      assert.ok(localDemoStore.getSession(sessionId)?.revoked_at, "Session must be revoked");

      // Verify route handlers fail closed on unauthenticated requests
      const unauthExport = await getPrivacyExport(makeAuthRequest("http://localhost:3000/api/privacy/export"));
      assert.equal(unauthExport.status, 401);
      const unauthPostConsent = await postConsent(
        makeAuthRequest("http://localhost:3000/api/privacy/consents", {
          method: "POST",
          body: { consentType: "voice_ai_processing", action: "withdrawn" },
        })
      );
      assert.equal(unauthPostConsent.status, 401);
      const unauthDel = await postPrivacyDeletion(
        makeAuthRequest("http://localhost:3000/api/privacy/deletion", {
          method: "POST",
          body: { reauthProof: "x".repeat(20), confirmationPhrase: "DELETE MY ACCOUNT" },
        })
      );
      assert.equal(unauthDel.status, 401);
      const unauthWorkerExp = await getWorkerIdentityExport(
        makeAuthRequest("http://localhost:3000/api/worker/identity/export")
      );
      assert.equal(unauthWorkerExp.status, 401);
      assert.ok(sessionToken.length > 20);
    } finally {
      if (prevSupaUrl !== undefined) process.env.NEXT_PUBLIC_SUPABASE_URL = prevSupaUrl;
      if (prevServiceKey !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = prevServiceKey;
    }
  });

  it("3. Eliminates unsupported Aadhaar/DigiLocker/government claims and aligns Privacy & Terms honestly", () => {
    const checkedUiFiles = [
      "src/components/identity/trust-badge.tsx",
      "src/components/identity/sovereign-card.tsx",
      "src/components/identity/credential-dialog.tsx",
      "src/components/identity/professional-card.tsx",
      "src/components/profile/profile-hero.tsx",
      "src/components/dashboard/dashboard-header.tsx",
      "src/components/dashboard/skills-manager.tsx",
      "src/components/profile/profile-skills.tsx",
      "src/app/find-professionals/page.tsx",
    ];
    const forbiddenClaims = [
      "Aadhaar Verified",
      "AADHAAR LINKED",
      "DIGILOCKER LINKED",
      "DigiLocker Linked",
      "Aadhaar and DigiLocker Verified",
      "National Skill Registry Linked",
      "NATIONAL SOVEREIGN SKILL CREDENTIAL",
    ];

    for (const file of checkedUiFiles) {
      const src = readSrc(file);
      for (const forbidden of forbiddenClaims) {
        assert.equal(
          src.includes(forbidden),
          false,
          `${file} must not display unsupported government/Aadhaar claim: "${forbidden}"`
        );
      }
    }

    const workerExportSrc = readSrc("src/app/api/worker/identity/export/route.ts");
    assert.equal(
      workerExportSrc.includes("Master Teak Wood Carpenter"),
      false,
      "Worker identity export route must not return fabricated hardcoded mock dossiers"
    );

    const privacyPage = readSrc("src/app/privacy/page.tsx");
    assert.ok(privacyPage.includes("Not Legal Certification"), "Privacy page must not claim legal certification");
    assert.ok(privacyPage.includes("PERSONAL_DATA_INVENTORY"), "Privacy page must render live data inventory");
    assert.ok(privacyPage.includes("CLIENT_STORAGE_INVENTORY"), "Privacy page must render cookie/localStorage inventory");
    assert.ok(privacyPage.includes("/account/privacy"), "Privacy page must link to Privacy & Data Rights Center");

    const termsPage = readSrc("src/app/terms/page.tsx");
    assert.ok(termsPage.includes("not a government agency"), "Terms must clarify non-government status");
    assert.ok(termsPage.includes("/account/privacy"), "Terms must link to Privacy & Data Rights Center");
  });

  it("4. Enforces WCAG 2.2 AA landmarks, heading hierarchy, modal focus traps, explicit labels & HTTPS cookie hardening", () => {
    // A. No duplicate nested <main> landmarks on repaired pages/views
    const noNestedMainFiles = [
      "src/app/translate/page.tsx",
      "src/app/account/security/page.tsx",
      "src/app/account/privacy/page.tsx",
      "src/app/vendor/[slug]/page.tsx",
      "src/components/vendor/vendor-dashboard-view.tsx",
    ];
    for (const file of noNestedMainFiles) {
      assert.equal(
        /<main\b/.test(readSrc(file)),
        false,
        `${file} must not nest a duplicate <main> inside RootLayout's <main id="main-content">`
      );
    }

    // B. Footer uses <h2> instead of skipping to <h4> and links to /account/privacy
    const footerSrc = readSrc("src/components/layout/institutional-footer.tsx");
    assert.equal(/<h4\b/.test(footerSrc), false, "Footer must not skip heading levels to <h4>");
    assert.ok(footerSrc.includes("/account/privacy"), "Footer must link to /account/privacy");

    // C. Focus trap hook wired into ALL custom modals & mobile drawer
    const modalFiles = [
      "src/components/layout/institutional-header.tsx",
      "src/components/translation/translation-dialog.tsx",
      "src/components/translation/translated-content.tsx",
      "src/components/profile/qr-dialog.tsx",
      "src/components/profile/booking-request-dialog.tsx",
      "src/components/profile/profile-portfolio.tsx",
      "src/components/dashboard/profile-editor-modal.tsx",
      "src/components/dashboard/portfolio-manager.tsx",
      "src/components/dashboard/worker-dashboard-container.tsx",
      "src/components/customer/customer-dispute-dialog.tsx",
      "src/components/customer/customer-review-dialog.tsx",
      "src/components/onboarding/onboarding-wizard.tsx",
    ];
    for (const file of modalFiles) {
      assert.ok(
        readSrc(file).includes("useModalFocusTrap"),
        `${file} must wire useModalFocusTrap for WCAG 2.2 AA modal keyboard trapping & focus restoration`
      );
    }

    // D. CredentialDialog renders <DialogTitle> for Radix accessible name
    assert.ok(readSrc("src/components/identity/credential-dialog.tsx").includes("<DialogTitle>"));

    // E. Global WCAG 2.2 AA focus appearance, focus-not-obscured & reduced motion rules
    const css = readSrc("src/app/globals.css");
    assert.ok(css.includes("focus-visible"), "globals.css must style focus-visible outlines");
    assert.ok(css.includes("scroll-margin-top"), "globals.css must prevent sticky header obscuring focused elements");
    assert.ok(css.includes("prefers-reduced-motion"), "globals.css must honor prefers-reduced-motion");

    // F. Account security inputs all have explicit <label htmlFor=...> & semantic dark-safe tokens
    const secPage = readSrc("src/app/account/security/page.tsx");
    for (const id of ["sec-reauth-password", "mfa-confirm-code", "sec-new-email", "sec-email-code", "sec-new-password", "sec-confirm-password"]) {
      assert.ok(secPage.includes(`htmlFor="${id}"`), `Account security input #${id} must have an explicit label`);
    }

    // G. Public profile SSR route sanitizes payload before passing to client component
    const publicProfilePage = readSrc("src/app/profile/[slug]/page.tsx");
    assert.ok(publicProfilePage.includes("sanitizePublicWorkerProfileData"));

    // H. Locale cookie adds Secure over HTTPS
    const i18nCtx = readSrc("src/lib/i18n/i18n-context.tsx");
    assert.ok(i18nCtx.includes("; Secure"), "kaamsetu_user_locale cookie must append Secure on HTTPS");
  });
});
