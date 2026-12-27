import { describe, test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { __setTestSession, __resetTestSession, AuthenticatedUser } from "../src/lib/auth/server";
import { localDemoStore } from "../src/lib/demo/local-demo-store";
import {
  buildPublicVendorView,
  calculateVendorProfileCompletion,
  evaluateVendorEnquiryTransition,
  resolveVendorVerificationSummary,
} from "../src/server/domain/vendor-rules";

import {
  GET as getVendorProfile,
  POST as postVendorProfile,
  PATCH as patchVendorProfile,
} from "../src/app/api/vendor/profile/route";
import {
  GET as getVendorDraft,
  POST as postVendorDraft,
  DELETE as deleteVendorDraft,
} from "../src/app/api/vendor/draft/route";
import {
  GET as getVendorSettings,
  PATCH as patchVendorSettings,
} from "../src/app/api/vendor/settings/route";
import {
  GET as getVendorMedia,
  POST as postVendorMedia,
  DELETE as deleteVendorMedia,
} from "../src/app/api/vendor/media/route";
import {
  GET as getVendorEnquiries,
  POST as postVendorEnquiry,
} from "../src/app/api/vendor/enquiries/route";
import { PATCH as patchVendorEnquiry } from "../src/app/api/vendor/enquiries/[id]/route";
import { GET as getPublicVendor } from "../src/app/api/vendors/[slug]/route";

function makeReq(
  url: string,
  method = "GET",
  body?: unknown,
  extraHeaders?: Record<string, string>
): NextRequest {
  const init: RequestInit = {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(extraHeaders || {}),
    },
  };
  if (body !== undefined) {
    init.body = JSON.stringify(body);
  }
  return new NextRequest(url, init as ConstructorParameters<typeof NextRequest>[1]);
}

function makeSession(
  overrides: Partial<AuthenticatedUser> & { id: string; role: AuthenticatedUser["role"] }
): AuthenticatedUser {
  return {
    phone: "+919864300001",
    fullName: "Test Actor",
    isDemo: true,
    accountStatus: "active",
    isPhoneVerified: true,
    phoneVerificationStatus: "sandbox_verified",
    onboardingCompleted: true,
    ...overrides,
  };
}

// Valid minimal 1x1 PNG binary buffer (passes magic-byte signature validation)
const VALID_PNG_BYTES = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
  "hex"
);

describe("Phase 15 — Vendor & Small-Business Lifecycle, Role Boundaries, Media Security & Cross-Vendor Isolation", () => {
  const vendorA = makeSession({
    id: "p15-vendor-a",
    role: "vendor",
    fullName: "Anjali Bezbaruah",
    phone: "+919864310001",
  });
  const vendorB = makeSession({
    id: "p15-vendor-b",
    role: "vendor",
    fullName: "Rohan Sangma",
    phone: "+919864310002",
  });
  const worker1 = makeSession({
    id: "p15-worker-1",
    role: "worker",
    fullName: "Dipak Hazarika",
    phone: "+919864310011",
    workerProfileId: "p15-wp-1",
  });
  const customer1 = makeSession({
    id: "p15-customer-1",
    role: "customer",
    fullName: "Neha Bordoloi",
    phone: "+919864310021",
  });
  const contractor1 = makeSession({
    id: "p15-contractor-1",
    role: "contractor",
    fullName: "Bikash Contractors",
    phone: "+919864310031",
  });

  beforeEach(() => {
    localDemoStore.reset();
    __resetTestSession();

    const now = new Date().toISOString();
    for (const s of [vendorA, vendorB, worker1, customer1, contractor1]) {
      localDemoStore.saveAccount({
        id: s.id,
        full_name: s.fullName,
        phone: s.phone!,
        email: null,
        email_verified: false,
        role: s.role,
        password_hash: "scrypt$test$hash",
        verification_method: "sandbox_otp",
        phone_verified: true,
        phone_verification_status: "sandbox_verified",
        account_status: "active",
        is_demo_account: true,
        onboarding_completed: true,
        onboarding_completed_at: now,
        created_at: now,
        updated_at: now,
      });
    }
  });

  afterEach(() => {
    __resetTestSession();
    localDemoStore.reset();
  });

  // ── 1. PURE DOMAIN RULES & HONEST VERIFICATION / PRIVACY PROJECTIONS ───────
  test("Domain rules enforce honest profile scoring, verification tiers, enquiry state machine, and privacy redaction", () => {
    const partialScore = calculateVendorProfileCompletion({
      businessName: "Assam Loom Studio",
      city: "Guwahati",
      state: "Assam",
      pincode: "781001",
    });
    assert.ok(partialScore > 0 && partialScore < 100);

    const selfVer = resolveVendorVerificationSummary(
      { verificationStatus: "self_declared" },
      "sandbox_verified"
    );
    assert.equal(selfVer.isGovernanceVerified, false);
    assert.equal(selfVer.label, "Self-Declared Business");

    const instVer = resolveVendorVerificationSummary(
      { verificationStatus: "institution_verified" },
      "sms_verified"
    );
    assert.equal(instVer.isGovernanceVerified, true);

    // Cross-vendor enquiry transition denied
    const crossVendor = evaluateVendorEnquiryTransition({
      currentStatus: "new",
      action: "accept",
      actorRole: "vendor",
      isVendorOwner: false,
      isCustomerOwner: false,
    });
    assert.equal(crossVendor.allowed, false);
    assert.equal(crossVendor.statusCode, 403);

    // Terminal state guard
    const terminalBlock = evaluateVendorEnquiryTransition({
      currentStatus: "completed",
      action: "decline",
      actorRole: "vendor",
      isVendorOwner: true,
      isCustomerOwner: false,
    });
    assert.equal(terminalBlock.allowed, false);
    assert.equal(terminalBlock.statusCode, 409);

    // Public projection returns null when unpublished
    const hiddenView = buildPublicVendorView(
      {
        id: "v-1",
        userId: "u-1",
        slug: "test-shop",
        businessName: "Test Shop",
        displayName: "Test Shop",
        ownerName: "Owner",
        primaryCategory: "clothing",
        secondaryCategories: [],
        subcategory: "tailor",
        businessDescription: "Tailoring workshop",
        preferredLanguage: "en",
        supportedCustomerLanguages: ["en"],
        businessPhone: "+919864310001",
        contactPreference: "phone",
        businessAddress: "Shop 12, Fancy Bazaar",
        state: "Assam",
        district: "Kamrup Metropolitan",
        city: "Guwahati",
        locality: "Fancy Bazaar",
        pincode: "781001",
        stallType: "retail_shop",
        operatingHours: "10 AM - 7 PM",
        serviceRadiusKm: 10,
        serviceAreas: ["Fancy Bazaar"],
        deliveryAvailable: false,
        allowDirectContact: true,
        showPhonePublicly: false,
        showAddressPublicly: false,
        notificationPreferences: {
          newEnquiries: true,
          bookingUpdates: true,
          verificationUpdates: true,
          dailySummary: false,
          preferredChannel: "in_app",
        },
        productCatalog: [],
        servicesCatalog: [],
        businessImages: [],
        priceModel: "fixed",
        availability: "open_today",
        yearsInBusiness: 5,
        categoryAttributes: {},
        verificationStatus: "self_declared",
        platformCommissionAmount: 0,
        profileCompletion: 70,
        isPublished: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      []
    );
    assert.equal(hiddenView, null);
  });

  // ── 2. AUTHORITATIVE ROLE BOUNDARIES & ANTI-SPOOFING ───────────────────────
  test("Non-vendor roles (worker/customer/contractor) are strictly blocked from vendor APIs and verification spoofing is denied", async () => {
    for (const nonVendor of [worker1, customer1, contractor1]) {
      __setTestSession(nonVendor);
      assert.equal((await getVendorProfile()).status, 403);
      assert.equal(
        (
          await postVendorProfile(
            makeReq("http://localhost/api/vendor/profile", "POST", {
              businessName: "Unauthorized Shop",
            })
          )
        ).status,
        403
      );
      assert.equal((await getVendorSettings()).status, 403);
      assert.equal((await getVendorMedia()).status, 403);
      assert.equal((await getVendorDraft()).status, 403);
    }

    // Vendor A attempting verification or commission spoofing -> 403
    __setTestSession(vendorA);
    const spoofVer = await postVendorProfile(
      makeReq("http://localhost/api/vendor/profile", "POST", {
        businessName: "Brahmaputra Tailors",
        verificationStatus: "institution_verified",
      })
    );
    assert.equal(spoofVer.status, 403);

    const spoofComm = await patchVendorProfile(
      makeReq("http://localhost/api/vendor/profile", "PATCH", {
        platformCommissionAmount: 50,
      })
    );
    assert.equal(spoofComm.status, 403);
  });

  // ── 3. COMPLETE VENDOR LIFECYCLE, PRIVACY CONTROLS, MEDIA & ENQUIRIES ──────
  test("Full vendor lifecycle: draft -> profile -> privacy/availability/notifications -> secure media -> customer enquiry -> cross-vendor isolation", async () => {
    // 1. Vendor A saves draft, resumes, then saves full business profile
    __setTestSession(vendorA);
    const saveDraft = await postVendorDraft(
      new Request("http://localhost/api/vendor/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          draftStep: 2,
          draftPayload: { businessName: "Brahmaputra Silk & Tailoring" },
        }),
      })
    );
    assert.equal(saveDraft.status, 200);
    const readDraft = await (await getVendorDraft()).json();
    assert.equal(readDraft.draft.draft_step, 2);

    const saveProf = await postVendorProfile(
      makeReq("http://localhost/api/vendor/profile", "POST", {
        businessName: "Brahmaputra Silk & Tailoring",
        ownerName: "Anjali Bezbaruah",
        primaryCategory: "clothing",
        subcategory: "tailor",
        businessDescription:
          "Traditional Assamese Mekhela Chador tailoring, alterations, and bridal blouse stitching.",
        businessPhone: "+919864310001",
        email: "anjali@brahmaputra-tailors.example",
        contactPreference: "whatsapp",
        businessAddress: "Shop 14, Panbazar Main Road",
        state: "Assam",
        district: "Kamrup Metropolitan",
        city: "Guwahati",
        locality: "Panbazar",
        pincode: "781001",
        stallType: "retail_shop",
        operatingHours: "10:00 AM - 07:30 PM (Mon-Sat)",
        serviceRadiusKm: 12,
        serviceAreas: ["Panbazar", "Fancy Bazaar", "Dispur"],
        deliveryAvailable: true,
        availability: "open_today",
        yearsInBusiness: 9,
        servicesCatalog: [
          {
            id: "svc-1",
            name: "Custom Blouse Stitching",
            price: 650,
            priceType: "fixed",
            durationEstimate: "2 days",
          },
        ],
        productCatalog: [
          {
            id: "item-1",
            name: "Hand-Embroidered Cotton Dupatta",
            price: 950,
            unit: "piece",
            inStock: true,
          },
        ],
      })
    );
    assert.equal(saveProf.status, 200);
    const savedVendor = (await saveProf.json()).vendor;
    assert.equal(savedVendor.verificationStatus, "self_declared");
    assert.equal(savedVendor.platformCommissionAmount, 0);
    assert.ok(savedVendor.slug.includes("brahmaputra-silk"));

    // Draft cleared automatically upon full profile save
    const draftAfter = await (await getVendorDraft()).json();
    assert.equal(draftAfter.draft, null);

    // 2. Privacy & Notification Settings Control
    const patchPrivacy = await patchVendorSettings(
      makeReq("http://localhost/api/vendor/settings", "PATCH", {
        showPhonePublicly: false,
        showAddressPublicly: false,
        availability: "by_appointment",
        notificationPreferences: {
          newEnquiries: true,
          bookingUpdates: true,
          verificationUpdates: true,
          dailySummary: true,
          preferredChannel: "whatsapp",
        },
      })
    );
    assert.equal(patchPrivacy.status, 200);

    // Public vendor endpoint respects privacy redaction & Cache-Control: no-store
    const pubRes1 = await getPublicVendor(
      makeReq(`http://localhost/api/vendors/${savedVendor.slug}`),
      { params: Promise.resolve({ slug: savedVendor.slug }) }
    );
    assert.equal(pubRes1.status, 200);
    assert.equal(pubRes1.headers.get("cache-control"), "no-store, max-age=0");
    const pubVendor1 = (await pubRes1.json()).data.vendor;
    assert.equal(pubVendor1.publicPhone, null, "Phone must be redacted when showPhonePublicly=false");
    assert.equal(pubVendor1.publicAddress, null, "Street address must be redacted when showAddressPublicly=false");
    assert.equal(pubVendor1.availability, "by_appointment");
    assert.equal(pubVendor1.verificationLabel, "Self-Declared Business");

    // Toggle public visibility OFF -> immediately returns 404 publicly
    await patchVendorSettings(
      makeReq("http://localhost/api/vendor/settings", "PATCH", { isPublished: false })
    );
    const hiddenPub = await getPublicVendor(
      makeReq(`http://localhost/api/vendors/${savedVendor.slug}`),
      { params: Promise.resolve({ slug: savedVendor.slug }) }
    );
    assert.equal(hiddenPub.status, 404);

    // Re-enable public visibility
    await patchVendorSettings(
      makeReq("http://localhost/api/vendor/settings", "PATCH", { isPublished: true })
    );

    // 3. Secure Media Upload: Reject spoofed PNG & SVG, Accept valid magic-byte PNG
    const badForm = new FormData();
    badForm.append(
      "file",
      new File([Buffer.from("<svg onload=alert(1)>")], "xss.png", { type: "image/png" })
    );
    const badUpload = await postVendorMedia(
      new NextRequest("http://localhost/api/vendor/media", { method: "POST", body: badForm })
    );
    assert.equal(badUpload.status, 400);

    const svgForm = new FormData();
    svgForm.append(
      "file",
      new File([Buffer.from("<svg></svg>")], "bad.svg", { type: "image/svg+xml" })
    );
    const svgUpload = await postVendorMedia(
      new NextRequest("http://localhost/api/vendor/media", { method: "POST", body: svgForm })
    );
    assert.equal(svgUpload.status, 400);

    const goodForm = new FormData();
    goodForm.append("file", new File([VALID_PNG_BYTES], "storefront.png", { type: "image/png" }));
    goodForm.append("kind", "storefront");
    goodForm.append("caption", "Panbazar tailoring workshop");
    const goodUpload = await postVendorMedia(
      new NextRequest("http://localhost/api/vendor/media", { method: "POST", body: goodForm })
    );
    assert.equal(goodUpload.status, 201);
    const uploadedAsset = (await goodUpload.json()).data.asset;
    assert.equal(uploadedAsset.sha256Digest.length, 64);

    // 4. Customer Enquiry Lifecycle + Controlled Rollout + Idempotency + Self-Enquiry Guard
    // Vendor A self-enquiry blocked -> 400
    const selfEnq = await postVendorEnquiry(
      makeReq("http://localhost/api/vendor/enquiries", "POST", {
        vendorId: savedVendor.id,
        enquiryType: "service_booking",
        serviceOrItemName: "Custom Blouse Stitching",
        message: "Self test enquiry",
        locationCity: "Guwahati",
        locationPincode: "781001",
      })
    );
    assert.equal(selfEnq.status, 400);

    // Customer 1 out-of-rollout PIN (Mumbai 400001) -> 403
    __setTestSession(customer1);
    const outOfScope = await postVendorEnquiry(
      makeReq("http://localhost/api/vendor/enquiries", "POST", {
        vendorId: savedVendor.id,
        enquiryType: "service_booking",
        serviceOrItemName: "Custom Blouse Stitching",
        message: "Need stitching in Mumbai",
        locationCity: "Mumbai",
        locationState: "Maharashtra",
        locationPincode: "400001",
      })
    );
    assert.equal(outOfScope.status, 403);

    // Customer 1 valid Guwahati enquiry with Idempotency-Key -> 201, replay -> 200
    const enq1Res = await postVendorEnquiry(
      makeReq(
        "http://localhost/api/vendor/enquiries",
        "POST",
        {
          vendorId: savedVendor.id,
          enquiryType: "service_booking",
          serviceOrItemName: "Custom Blouse Stitching",
          message: "Need two silk blouses stitched for Bihu.",
          locationCity: "Guwahati",
          locationState: "Assam",
          locationPincode: "781006",
          estimatedAmount: 1300,
        },
        { "Idempotency-Key": "p15-idem-001" }
      )
    );
    assert.equal(enq1Res.status, 201);
    const enq1 = (await enq1Res.json()).data.enquiry;
    assert.equal(enq1.platformCommissionAmount, 0);
    assert.equal(enq1.status, "new");

    const enq1Replay = await postVendorEnquiry(
      makeReq(
        "http://localhost/api/vendor/enquiries",
        "POST",
        {
          vendorId: savedVendor.id,
          enquiryType: "service_booking",
          serviceOrItemName: "Custom Blouse Stitching",
          message: "Need two silk blouses stitched for Bihu.",
          locationCity: "Guwahati",
          locationState: "Assam",
          locationPincode: "781006",
        },
        { "Idempotency-Key": "p15-idem-001" }
      )
    );
    assert.equal(enq1Replay.status, 200);
    assert.equal((await enq1Replay.json()).data.enquiry.id, enq1.id);

    // Customer cannot accept own enquiry -> 403
    const custAcceptBlocked = await patchVendorEnquiry(
      makeReq(`http://localhost/api/vendor/enquiries/${enq1.id}`, "PATCH", { action: "accept" }),
      { params: Promise.resolve({ id: enq1.id }) }
    );
    assert.equal(custAcceptBlocked.status, 403);

    // 5. Cross-Vendor Isolation (Vendor B)
    __setTestSession(vendorB);
    await postVendorProfile(
      makeReq("http://localhost/api/vendor/profile", "POST", {
        businessName: "Shillong Bamboo Works",
        ownerName: "Rohan Sangma",
        primaryCategory: "artisan_traditional",
        subcategory: "handicrafts",
        state: "Meghalaya",
        district: "East Khasi Hills",
        city: "Shillong",
        locality: "Police Bazar",
        pincode: "793001",
      })
    );

    const bEnquiries = await (await getVendorEnquiries()).json();
    assert.equal(bEnquiries.data.enquiries.length, 0, "Vendor B must see 0 of Vendor A enquiries");

    const bMedia = await (await getVendorMedia()).json();
    assert.equal(bMedia.data.mediaAssets.length, 0, "Vendor B must see 0 of Vendor A media");

    // Vendor B cannot delete Vendor A's media or modify Vendor A's enquiry
    const crossDelMedia = await deleteVendorMedia(
      makeReq(`http://localhost/api/vendor/media?assetId=${uploadedAsset.id}`, "DELETE")
    );
    assert.equal(crossDelMedia.status, 404);

    const crossPatchEnq = await patchVendorEnquiry(
      makeReq(`http://localhost/api/vendor/enquiries/${enq1.id}`, "PATCH", {
        action: "decline",
        responseNote: "Cross-vendor sabotage",
      }),
      { params: Promise.resolve({ id: enq1.id }) }
    );
    assert.equal(crossPatchEnq.status, 403);

    // 6. Vendor A completes full enquiry lifecycle: new -> accepted -> scheduled -> completed
    __setTestSession(vendorA);
    const acceptRes = await patchVendorEnquiry(
      makeReq(`http://localhost/api/vendor/enquiries/${enq1.id}`, "PATCH", {
        action: "accept",
        responseNote: "Confirmed! Bring measurements tomorrow morning.",
      }),
      { params: Promise.resolve({ id: enq1.id }) }
    );
    assert.equal(acceptRes.status, 200);
    assert.equal((await acceptRes.json()).data.enquiry.status, "accepted");

    const schedRes = await patchVendorEnquiry(
      makeReq(`http://localhost/api/vendor/enquiries/${enq1.id}`, "PATCH", {
        action: "schedule",
        responseNote: "Scheduled pickup for Saturday 5 PM.",
      }),
      { params: Promise.resolve({ id: enq1.id }) }
    );
    assert.equal(schedRes.status, 200);

    const compRes = await patchVendorEnquiry(
      makeReq(`http://localhost/api/vendor/enquiries/${enq1.id}`, "PATCH", {
        action: "complete",
        responseNote: "Delivered and settled directly with zero commission.",
      }),
      { params: Promise.resolve({ id: enq1.id }) }
    );
    assert.equal(compRes.status, 200);

    // Terminal state blocks further changes -> 409
    const postTerm = await patchVendorEnquiry(
      makeReq(`http://localhost/api/vendor/enquiries/${enq1.id}`, "PATCH", { action: "decline" }),
      { params: Promise.resolve({ id: enq1.id }) }
    );
    assert.equal(postTerm.status, 409);

    // Vendor A deletes own media cleanly -> 200
    const delOwnMedia = await deleteVendorMedia(
      makeReq(`http://localhost/api/vendor/media?assetId=${uploadedAsset.id}`, "DELETE")
    );
    assert.equal(delOwnMedia.status, 200);
    await deleteVendorDraft();

    // Dashboard snapshot reflects exact real business activity
    const finalDash = (await (await getVendorProfile()).json()).data;
    assert.equal(finalDash.metrics.totalEnquiries, 1);
    assert.equal(finalDash.metrics.completedEnquiries, 1);
    assert.equal(finalDash.metrics.platformCommissionAmount, 0);
  });

  // ── 4. STATIC AUTHORITATIVE ROLE, NO WORKER MUTATION & DESIGN GOVERNANCE ───
  test("Authoritative DB role resolution, zero worker_profiles mutation in VendorRepository, and DESIGN.md v3.0 compliance", () => {
    const root = process.cwd();

    const authServerSrc = fs.readFileSync(path.join(root, "src/lib/auth/server.ts"), "utf-8");
    assert.ok(
      authServerSrc.includes("Authoritative role strictly from public.profiles.role"),
      "Auth server must resolve roles strictly from public.profiles.role"
    );

    const vendorRepoSrc = fs.readFileSync(
      path.join(root, "src/server/database/repositories/vendor.repository.ts"),
      "utf-8"
    );
    assert.ok(
      !vendorRepoSrc.includes('from("worker_profiles")'),
      "VendorRepository must not fall back to mutating or querying worker_profiles"
    );

    const uiFiles = [
      "src/components/vendor/vendor-dashboard-view.tsx",
      "src/components/vendor/dynamic-vendor-form.tsx",
      "src/components/vendor/public-vendor-enquiry-form.tsx",
      "src/app/vendor/[slug]/page.tsx",
    ];
    for (const rel of uiFiles) {
      const src = fs.readFileSync(path.join(root, rel), "utf-8");
      assert.ok(
        !/rounded-(xl|2xl|3xl)/.test(src),
        `${rel} must obey DESIGN.md v3.0 calibrated radius standard`
      );
      assert.ok(
        !src.includes("images.unsplash.com"),
        `${rel} must not contain hardcoded placeholder Unsplash URLs`
      );
      assert.ok(
        !src.includes("Verified profile"),
        `${rel} must not hardcode unearned 'Verified profile' labels`
      );
    }
  });
});
