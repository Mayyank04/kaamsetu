/**
 * KAAMSETU 2.0 — PHASE 11: PROFESSIONAL DISCOVERY & MARKETPLACE EXCELLENCE REGRESSION SUITE
 *
 * Verifies:
 * 1. 12-category taxonomy preservation & localized English/Hindi/Assamese/Bengali search
 * 2. Name, skill, profession, localized keyword & location search via GET /api/workers
 * 3. Server-side pagination (page + opaque cursor), totalCount, hasMore, and multi-mode sorting
 * 4. Controlled rollout geography enforcement (Guwahati Urban & Shillong Urban pilot_only vs nationwide discovery)
 * 5. Exclusion of suspended, deleted, and unpublished worker accounts across /api/workers, /profile/[slug], and /api/verify/[registryId]
 * 6. Privacy-preserving public payloads (zero user_id, phone, email, password_hash, aadhaar_hash)
 * 7. Empty-result truthfulness & fail-closed HTTP 503 on database outage (zero fabricated production fallback)
 * 8. Authoritative badge honesty & Phase 07/11 UI governance across /find-professionals, /explore, and ProfessionalCard
 */

import { describe, test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { NextRequest } from "next/server";

import {
  getAllCategories,
  searchCategories,
  resolveLocalizedCategorySlugsForQuery,
} from "../src/lib/constants/marketplace-categories";
import {
  __setTestMarketplaceOutage,
  getPublishedWorkerProfilesPage,
} from "../src/lib/supabase/db/profiles";
import { sendOtp, verifyOtp, __resetMemoryOtpStore } from "../src/lib/auth/otp-service";
import { __resetMemoryRateLimitStore } from "../src/lib/security/rate-limiter";
import { __setTestSession, __resetTestSession, AuthenticatedUser } from "../src/lib/auth/server";
import { localDemoStore } from "../src/lib/demo/local-demo-store";
import { getWorkerDashboardData } from "../src/lib/supabase/db/dashboard";

import { GET as categoriesGetRoute } from "../src/app/api/categories/route";
import { GET as workersGetRoute } from "../src/app/api/workers/route";
import { GET as publicVerifyRoute } from "../src/app/api/verify/[registryId]/route";
import { POST as registerRoute, __getLocalFallbackAccounts } from "../src/app/api/auth/register/route";
import { POST as workerOnboardingSaveRoute } from "../src/app/api/worker/onboarding/save/route";

let phoneSeq = 9300000100;
function nextPhone(): string {
  phoneSeq += 1;
  return `+91${phoneSeq}`;
}

let ipSeq = 10;
function nextIp(): string {
  ipSeq += 1;
  return `10.110.${Math.floor(ipSeq / 200) + 1}.${(ipSeq % 200) + 1}`;
}

function makePostReq(url: string, body: unknown, ip?: string): NextRequest {
  return new NextRequest(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-forwarded-for": ip || nextIp(),
    },
    body: JSON.stringify(body),
  });
}

async function seedOnboardedWorker(params: {
  fullName: string;
  occupation: string;
  category: string;
  city: string;
  state: string;
  pincode: string;
  dailyRateMin: number;
  dailyRateMax: number;
  yearsExperience: number;
  isPublished?: boolean;
  skills?: string[];
}) {
  const phone = nextPhone();
  const ip = nextIp();
  const password = "StrongMarketplacePass2026!";

  const sendRes = await sendOtp({
    phone,
    role: "worker",
    fullName: params.fullName,
    intent: "registration",
    termsAccepted: true,
    clientIp: ip,
  });
  assert.equal(sendRes.success, true);

  const verRes = await verifyOtp({
    phone,
    otp: sendRes.sandboxCode!,
    role: "worker",
    fullName: params.fullName,
    intent: "registration",
    deferAccountCreation: true,
    termsAccepted: true,
  });
  assert.equal(verRes.success, true);

  const regRes = await registerRoute(
    makePostReq(
      "http://localhost:3000/api/auth/register",
      {
        fullName: params.fullName,
        phone,
        verificationProof: verRes.verificationProof,
        password,
        confirmPassword: password,
        role: "worker",
        termsAccepted: true,
        privacyAccepted: true,
      },
      ip
    )
  );
  const regJson = await regRes.json();
  assert.equal(regRes.status, 201);

  const userSession: AuthenticatedUser = {
    id: regJson.user.id,
    phone,
    email: null,
    emailVerified: false,
    fullName: params.fullName,
    role: "worker",
    isDemo: true,
    onboardingCompleted: false,
  };
  __setTestSession(userSession);

  const saveRes = await workerOnboardingSaveRoute(
    makePostReq("http://localhost:3000/api/worker/onboarding/save", {
      fullName: params.fullName,
      occupation: params.occupation,
      category: params.category,
      headline: `${params.occupation} in ${params.city}`,
      bio: `Skilled ${params.occupation} serving customers in ${params.city}, ${params.state}.`,
      yearsExperience: params.yearsExperience,
      city: params.city,
      state: params.state,
      pincode: params.pincode,
      dailyRateMin: params.dailyRateMin,
      dailyRateMax: params.dailyRateMax,
      skills: params.skills || [params.occupation],
      equipmentHandled: ["Standard Toolkit"],
      languages: ["Assamese", "Hindi"],
      isPublished: params.isPublished ?? true,
      workerConfirmedVoice: true,
    })
  );
  const saveJson = await saveRes.json();
  assert.equal(saveRes.status, 200);

  return {
    userId: regJson.user.id as string,
    profile: saveJson.data as { id: string; registryId: string; slug: string },
  };
}

describe("Phase 11 — Professional Discovery & Marketplace Excellence", () => {
  beforeEach(() => {
    __setTestMarketplaceOutage(false);
    __resetMemoryOtpStore();
    __resetMemoryRateLimitStore();
    __resetTestSession();
    __getLocalFallbackAccounts().clear();
    localDemoStore.reset();
  });

  afterEach(() => {
    __setTestMarketplaceOutage(false);
    __resetTestSession();
  });

  test("1. Preserves 12-category taxonomy and supports English, Hindi, Assamese & Bengali localized search", async () => {
    const categories = getAllCategories();
    assert.equal(categories.length, 12);

    // Assamese search ("বৈদ্যুতিক" -> electrical, "কাঠমিস্ত্ৰী" -> carpentry)
    assert.ok(searchCategories("বৈদ্যুতিক").some((c) => c.slug === "electrical"));
    assert.ok(searchCategories("কাঠমিস্ত্ৰী").some((c) => c.slug === "carpentry-furniture"));

    // Bengali search ("ছুতোর" -> carpentry, "দর্জি" -> tailoring)
    assert.ok(searchCategories("ছুতোর").some((c) => c.slug === "carpentry-furniture"));
    assert.ok(searchCategories("দর্জি").some((c) => c.slug === "tailoring-fashion"));

    // Hindi search ("नलसाज" -> plumbing)
    assert.ok(resolveLocalizedCategorySlugsForQuery("नलसाज").includes("plumbing"));

    // API localized category query
    const catRes = await categoriesGetRoute(
      new NextRequest("http://localhost:3000/api/categories?q=%E0%A6%AC%E0%A7%88%E0%A6%A6%E0%A7%8D%E0%A6%AF%E0%A7%81%E0%A6%A4%E0%A6%BF%E0%A6%95")
    );
    assert.equal(catRes.status, 200);
    const catJson = await catRes.json();
    assert.ok(catJson.data.some((c: { slug: string }) => c.slug === "electrical"));

    // Worker discovery localized search resolves plumbers from Hindi keyword "नलसाज"
    const workerHindiRes = await workersGetRoute(
      new NextRequest("http://localhost:3000/api/workers?search=%E0%A4%A8%E0%A4%B2%E0%A4%B8%E0%A4%BE%E0%A4%9C")
    );
    assert.equal(workerHindiRes.status, 200);
    const workerHindiJson = await workerHindiRes.json();
    assert.ok(workerHindiJson.data.length > 0, "Hindi localized query must match plumbing professionals");
  });

  test("2. Implements cursor/offset pagination and server-side sorting (score, experience, rate_asc, rate_desc, availability)", async () => {
    // Page 1 (limit 3)
    const p1Res = await workersGetRoute(
      new NextRequest("http://localhost:3000/api/workers?limit=3&page=1&sort=score")
    );
    assert.equal(p1Res.status, 200);
    const p1Json = await p1Res.json();
    assert.equal(p1Json.data.length, 3);
    assert.ok(p1Json.meta.pagination.totalCount > 3);
    assert.equal(p1Json.meta.pagination.hasMore, true);
    assert.ok(p1Json.meta.pagination.nextCursor, "Opaque nextCursor must be returned");

    // Verify descending KAAMSCORE order
    const scores = p1Json.data.map((w: { kaamscore: number }) => w.kaamscore);
    assert.ok(scores[0] >= scores[1] && scores[1] >= scores[2]);

    // Page 2 via cursor (zero overlap with Page 1)
    const cursor = encodeURIComponent(p1Json.meta.pagination.nextCursor);
    const p2Res = await workersGetRoute(
      new NextRequest(`http://localhost:3000/api/workers?limit=3&cursor=${cursor}&sort=score`)
    );
    assert.equal(p2Res.status, 200);
    const p2Json = await p2Res.json();
    assert.ok(p2Json.data.length > 0);
    assert.equal(p2Json.meta.pagination.offset, 3);
    const p1Ids = new Set(p1Json.data.map((w: { id: string }) => w.id));
    for (const w of p2Json.data) {
      assert.equal(p1Ids.has(w.id), false, "Cursor page 2 must not duplicate page 1 items");
    }

    // Verify rate_asc sort
    const rateRes = await workersGetRoute(
      new NextRequest("http://localhost:3000/api/workers?limit=6&sort=rate_asc")
    );
    const rateJson = await rateRes.json();
    const minRates = rateJson.data
      .map((w: { daily_rate_min?: number | null }) => w.daily_rate_min)
      .filter((v: unknown): v is number => typeof v === "number" && v > 0);
    for (let i = 1; i < minRates.length; i++) {
      assert.ok(minRates[i] >= minRates[i - 1], "rate_asc must sort daily_rate_min ascending");
    }

    // Verify experience sort
    const expRes = await workersGetRoute(
      new NextRequest("http://localhost:3000/api/workers?limit=6&sort=experience")
    );
    const expJson = await expRes.json();
    const exps = expJson.data.map((w: { years_experience: number }) => w.years_experience);
    for (let i = 1; i < exps.length; i++) {
      assert.ok(exps[i] <= exps[i - 1], "experience sort must be descending");
    }
  });

  test("3. Enforces controlled rollout geography (Guwahati & Shillong pilot_only vs nationwide discovery tagging)", async () => {
    const pilotRes = await workersGetRoute(
      new NextRequest("http://localhost:3000/api/workers?rolloutScope=pilot_only&limit=50")
    );
    assert.equal(pilotRes.status, 200);
    const pilotJson = await pilotRes.json();
    assert.ok(pilotJson.data.length > 0);
    assert.equal(pilotJson.meta.rollout.classification, "CLASS_B_CONTROLLED_ROLLOUT");
    for (const w of pilotJson.data) {
      assert.equal(w.isDispatchEligible, true, `${w.city} returned under pilot_only must be dispatch eligible`);
      assert.ok(
        w.rolloutZone === "Guwahati Urban" || w.rolloutZone === "Shillong Urban",
        `Unexpected rolloutZone: ${w.rolloutZone}`
      );
    }

    // Worker outside pilot (Pune) is excluded from pilot_only and tagged Discovery Only in all
    const puneWorker = await seedOnboardedWorker({
      fullName: "Prakash Kulkarni NonPilot",
      occupation: "Plumber",
      category: "plumbing",
      city: "Pune",
      state: "Maharashtra",
      pincode: "411001",
      dailyRateMin: 900,
      dailyRateMax: 1300,
      yearsExperience: 8,
    });

    const pilotSearch = await workersGetRoute(
      new NextRequest("http://localhost:3000/api/workers?search=Prakash%20Kulkarni%20NonPilot&rolloutScope=pilot_only")
    );
    const pilotSearchJson = await pilotSearch.json();
    assert.equal(pilotSearchJson.data.length, 0, "Non-pilot worker must be excluded when rolloutScope=pilot_only");

    const allSearch = await workersGetRoute(
      new NextRequest("http://localhost:3000/api/workers?search=Prakash%20Kulkarni%20NonPilot&rolloutScope=all")
    );
    const allSearchJson = await allSearch.json();
    assert.equal(allSearchJson.data.length, 1);
    assert.equal(allSearchJson.data[0].registry_id, puneWorker.profile.registryId);
    assert.equal(allSearchJson.data[0].isDispatchEligible, false);
    assert.equal(allSearchJson.data[0].rolloutZone, null);
  });

  test("4. Excludes suspended, deleted, and unpublished workers across discovery, public profiles & verification; never leaks PII or unearned tiers", async () => {
    const activeW = await seedOnboardedWorker({
      fullName: "ActivePhase11 Worker",
      occupation: "Electrician",
      category: "electrical",
      city: "Guwahati",
      state: "Assam",
      pincode: "781001",
      dailyRateMin: 850,
      dailyRateMax: 1250,
      yearsExperience: 5,
      isPublished: true,
    });
    const suspendedW = await seedOnboardedWorker({
      fullName: "SuspendedPhase11 Worker",
      occupation: "Electrician",
      category: "electrical",
      city: "Guwahati",
      state: "Assam",
      pincode: "781001",
      dailyRateMin: 850,
      dailyRateMax: 1250,
      yearsExperience: 5,
      isPublished: true,
    });
    const deletedW = await seedOnboardedWorker({
      fullName: "DeletedPhase11 Worker",
      occupation: "Electrician",
      category: "electrical",
      city: "Guwahati",
      state: "Assam",
      pincode: "781001",
      dailyRateMin: 850,
      dailyRateMax: 1250,
      yearsExperience: 5,
      isPublished: true,
    });
    const privateW = await seedOnboardedWorker({
      fullName: "PrivatePhase11 Worker",
      occupation: "Electrician",
      category: "electrical",
      city: "Guwahati",
      state: "Assam",
      pincode: "781001",
      dailyRateMin: 850,
      dailyRateMax: 1250,
      yearsExperience: 5,
      isPublished: false,
    });

    // Suspend suspendedW & delete deletedW at account level
    const suspAcc = localDemoStore.findAccountById(suspendedW.userId)!;
    localDemoStore.saveAccount({ ...suspAcc, account_status: "suspended" });
    const delAcc = localDemoStore.findAccountById(deletedW.userId)!;
    localDemoStore.saveAccount({ ...delAcc, account_status: "deleted" });

    // Search for Phase11 workers -> ONLY activeW should appear!
    const res = await workersGetRoute(
      new NextRequest("http://localhost:3000/api/workers?search=Phase11%20Worker&limit=20")
    );
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.data.length, 1);
    assert.equal(json.data[0].registry_id, activeW.profile.registryId);

    // Honest tier & zero private PII on returned item
    assert.notEqual(json.data[0].honestTier, "Institution Verified");
    assert.notEqual(json.data[0].honestTier, "Sovereign Master");
    assert.equal("user_id" in json.data[0], false);
    assert.equal("phone" in json.data[0], false);
    assert.equal("email" in json.data[0], false);
    assert.equal("password_hash" in json.data[0], false);

    // Suspended and deleted workers must NOT resolve on /profile/[slug] or /api/verify/[registryId]
    assert.equal(await getWorkerDashboardData(suspendedW.profile.slug), null);
    assert.equal(await getWorkerDashboardData(deletedW.profile.slug), null);

    const verSusp = await publicVerifyRoute(
      new NextRequest(`http://localhost:3000/api/verify/${suspendedW.profile.registryId}`),
      { params: Promise.resolve({ registryId: suspendedW.profile.registryId }) }
    );
    const verSuspJson = await verSusp.json();
    assert.equal(verSuspJson.data.status, "suspended");
    assert.equal(verSuspJson.data.worker, null);

    const verPriv = await publicVerifyRoute(
      new NextRequest(`http://localhost:3000/api/verify/${privateW.profile.registryId}`),
      { params: Promise.resolve({ registryId: privateW.profile.registryId }) }
    );
    assert.equal(verPriv.status, 403);
  });

  test("5. Returns truthful empty results and fails closed with HTTP 503 on database outage (never substitutes fabricated workers)", async () => {
    // 5a. Empty results
    const emptyRes = await workersGetRoute(
      new NextRequest("http://localhost:3000/api/workers?search=NonExistentCraftXYZ99999")
    );
    assert.equal(emptyRes.status, 200);
    const emptyJson = await emptyRes.json();
    assert.deepEqual(emptyJson.data, []);
    assert.equal(emptyJson.meta.pagination.totalCount, 0);
    assert.equal(emptyJson.meta.pagination.hasMore, false);

    // 5b. Simulated database outage -> HTTP 503, zero fabricated workers
    __setTestMarketplaceOutage(true);
    const outageRes = await workersGetRoute(
      new NextRequest("http://localhost:3000/api/workers?search=Electrician")
    );
    assert.equal(outageRes.status, 503);
    const outageJson = await outageRes.json();
    assert.equal(outageJson.success, false);
    assert.equal(outageJson.data, undefined);
    __setTestMarketplaceOutage(false);

    // 5c. Strict live production with unconfigured Supabase MUST throw 503 (never return FEATURED_PROFESSIONALS)
    const origNodeEnv = process.env.NODE_ENV;
    const origDeployEnv = process.env.KAAMSETU_DEPLOYMENT_ENV;
    const origSupaUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    try {
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";
      process.env.KAAMSETU_DEPLOYMENT_ENV = "live";
      delete process.env.NEXT_PUBLIC_SUPABASE_URL;

      await assert.rejects(
        () => getPublishedWorkerProfilesPage({ search: "Electrician" }),
        (err: unknown) => {
          const status = (err as { statusCode?: number })?.statusCode;
          return status === 503 || status === 500;
        },
        "Strict live production must fail closed instead of substituting fabricated workers"
      );
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = origNodeEnv;
      if (origDeployEnv === undefined) delete process.env.KAAMSETU_DEPLOYMENT_ENV;
      else process.env.KAAMSETU_DEPLOYMENT_ENV = origDeployEnv;
      if (origSupaUrl !== undefined) process.env.NEXT_PUBLIC_SUPABASE_URL = origSupaUrl;
    }
  });

  test("6. Marketplace UI enforces authoritative badges, URL sync, real error/empty states & anti-slop governance", () => {
    const root = process.cwd();
    const findSrc = fs.readFileSync(path.join(root, "src/app/find-professionals/page.tsx"), "utf8");
    const exploreSrc = fs.readFileSync(path.join(root, "src/app/explore/page.tsx"), "utf8");
    const cardSrc = fs.readFileSync(path.join(root, "src/components/identity/professional-card.tsx"), "utf8");

    for (const [name, src] of [
      ["find-professionals", findSrc],
      ["explore", exploreSrc],
      ["professional-card", cardSrc],
    ] as const) {
      assert.equal(/\brounded-(xl|2xl|3xl)\b/.test(src), false, `${name} contains forbidden rounded-xl/2xl/3xl`);
    }

    // No hardcoded Institution Verified fallback on /find-professionals
    assert.equal(findSrc.includes('"Institution Verified"'), false);
    assert.ok(findSrc.includes("window.history.replaceState"), "find-professionals must sync search state to URL");
    assert.ok(findSrc.includes("ErrorState"), "find-professionals must render ErrorState with retry");
    assert.ok(findSrc.includes("EmptyState"), "find-professionals must render EmptyState");
    assert.ok(findSrc.includes("Load More Professionals"), "find-professionals must include pagination/load more");

    // No fabricated FEATURED_PROFESSIONALS preload or silent fallback on /explore
    assert.equal(exploreSrc.includes("useState(FEATURED_PROFESSIONALS)"), false);
    assert.ok(exploreSrc.includes("ErrorState"), "explore must render ErrorState instead of fabricated fallback");

    // No unconditional peer_verified or [DEMO RECORD] on ProfessionalCard
    assert.equal(cardSrc.includes("[DEMO RECORD]"), false);
    assert.ok(cardSrc.includes("hasPeerVerification && <TrustBadge type=\"peer_verified\""), "peer_verified badge must be gated on real endorsements");
  });
});
