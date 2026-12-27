import { describe, test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { NextRequest } from "next/server";

import { POST as postBooking } from "../src/app/api/bookings/route";
import { PATCH as patchBookingStatus } from "../src/app/api/bookings/[id]/status/route";
import { POST as postReschedule } from "../src/app/api/bookings/[id]/reschedule/route";
import {
  GET as getBookingDisputes,
  POST as postBookingDispute,
} from "../src/app/api/bookings/[id]/disputes/route";
import { PATCH as patchWorkerBooking } from "../src/app/api/worker/bookings/[id]/route";
import { GET as getCustomerBookingsRoute } from "../src/app/api/customer/bookings/route";
import {
  GET as getReviewsEligibility,
  POST as postReview,
} from "../src/app/api/reviews/route";
import {
  GET as getNotifications,
  PATCH as patchNotifications,
} from "../src/app/api/notifications/route";
import { __setTestSession, AuthenticatedUser } from "../src/lib/auth/server";
import { localDemoStore } from "../src/lib/demo/local-demo-store";
import { __setTestBookingOutage } from "../src/lib/supabase/db/bookings";
import { getWorkerDashboardData } from "../src/lib/supabase/db/dashboard";

let testCaseSeq = 0;

function makeJsonReq(
  url: string,
  method: string,
  body?: unknown,
  extraHeaders?: Record<string, string>
): NextRequest {
  return new NextRequest(url, {
    method,
    headers: {
      "Content-Type": "application/json",
      "x-forwarded-for": `198.51.100.${(testCaseSeq % 200) + 10}`,
      ...(extraHeaders || {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

function seedUsersAndWorker() {
  testCaseSeq += 1;
  const tag = `t${testCaseSeq}`;
  const now = new Date().toISOString();

  const workerUserId = `u-p12-worker-${tag}`;
  const customer1Id = `u-p12-customer-1-${tag}`;
  const customer2Id = `u-p12-customer-2-${tag}`;

  localDemoStore.saveAccount({
    id: workerUserId,
    email: null,
    email_verified: false,
    full_name: "Bikash Borah Electrician",
    phone: "+919864012101",
    role: "worker",
    password_hash: "scrypt:salt:hash",
    account_status: "active",
    phone_verification_status: "sandbox_verified",
    verification_method: "sandbox_otp",
    phone_verified: true,
    is_demo_account: true,
    onboarding_completed: true,
    created_at: now,
    updated_at: now,
  });

  localDemoStore.saveWorkerProfile({
    id: "wp-p12-worker-1",
    user_id: workerUserId,
    registry_id: "IN-AS-2026-P121-KS",
    slug: "bikash-borah-guwahati-p12",
    full_name: "Bikash Borah Electrician",
    occupation: "Residential Electrician",
    category: "Electrical",
    category_slug: "electrical",
    headline: "Inverter & Distribution Panel Electrician",
    bio: "Licensed residential wiring & MCB panel technician in Guwahati.",
    years_experience: 9,
    daily_rate_min: 1100,
    daily_rate_max: 1600,
    city: "Guwahati",
    state: "Assam",
    district: "Kamrup Metropolitan",
    locality: "Paltan Bazaar",
    pincode: "781001",
    service_radius_km: 25,
    languages: ["English", "Assamese", "Hindi"],
    skills: ["MCB Distribution Panel", "Home Inverter Wiring"],
    equipment_handled: ["Multimeter", "Clamp Meter"],
    kaamscore: 760,
    kaamscore_level: 4,
    is_published: true,
    availability_status: "available",
    phone_verification_status: "sandbox_verified",
    is_dispatch_eligible: true,
    profile_type: "service_professional",
    created_at: now,
    updated_at: now,
  });

  localDemoStore.saveAccount({
    id: customer1Id,
    email: "ananya@example.com",
    email_verified: false,
    full_name: "Ananya Das",
    phone: "+919864012201",
    role: "customer",
    password_hash: "scrypt:salt:hash",
    account_status: "active",
    phone_verification_status: "sandbox_verified",
    verification_method: "sandbox_otp",
    phone_verified: true,
    is_demo_account: true,
    onboarding_completed: true,
    created_at: now,
    updated_at: now,
  });

  localDemoStore.saveAccount({
    id: customer2Id,
    email: null,
    email_verified: false,
    full_name: "Pradip Kalita",
    phone: "+919864012202",
    role: "customer",
    password_hash: "scrypt:salt:hash",
    account_status: "active",
    phone_verification_status: "sandbox_verified",
    verification_method: "sandbox_otp",
    phone_verified: true,
    is_demo_account: true,
    onboarding_completed: true,
    created_at: now,
    updated_at: now,
  });

  const workerUser: AuthenticatedUser = {
    id: workerUserId,
    email: null,
    phone: "+919864012101",
    fullName: "Bikash Borah Electrician",
    role: "worker",
    workerProfileId: "wp-p12-worker-1",
    isDemo: true,
    onboardingCompleted: true,
  };

  const customer1: AuthenticatedUser = {
    id: customer1Id,
    email: "ananya@example.com",
    phone: "+919864012201",
    fullName: "Ananya Das",
    role: "customer",
    workerProfileId: null,
    isDemo: true,
    onboardingCompleted: true,
  };

  const customer2: AuthenticatedUser = {
    id: customer2Id,
    email: null,
    phone: "+919864012202",
    fullName: "Pradip Kalita",
    role: "customer",
    workerProfileId: null,
    isDemo: true,
    onboardingCompleted: true,
  };

  return { workerUser, customer1, customer2 };
}

describe("Phase 12 — Customer Experience & Complete Booking Lifecycle", () => {
  beforeEach(() => {
    localDemoStore.reset();
    __setTestBookingOutage(false);
    __setTestSession(null);
  });

  afterEach(() => {
    __setTestBookingOutage(false);
    __setTestSession(null);
    localDemoStore.reset();
  });

  test("1. Full Customer-to-Worker lifecycle: request -> reschedule -> accept -> in_progress -> complete -> review -> privacy contact disclosure & zero commission", async () => {
    const { workerUser, customer1 } = seedUsersAndWorker();
    const initialSlot = new Date(Date.now() + 86400000 * 3).toISOString();
    const rescheduledSlot = new Date(Date.now() + 86400000 * 4).toISOString();

    // Step 1: Customer creates booking
    __setTestSession(customer1);
    const createRes = await postBooking(
      makeJsonReq(
        "http://localhost:3000/api/bookings",
        "POST",
        {
          worker_profile_id: "wp-p12-worker-1",
          service_title: "MCB Distribution Panel Upgrade",
          description: "Replace 8-way MCB box with RCCB safety breaker",
          location_address: "House 14, GS Road, Paltan Bazaar",
          location_city: "Guwahati",
          location_state: "Assam",
          location_pincode: "781001",
          scheduled_start: initialSlot,
          estimated_cost: 1600,
          platform_commission_amount: 0,
        },
        { "Idempotency-Key": "idem-p12-lifecycle-001" }
      )
    );
    assert.equal(createRes.status, 200);
    const createJson = await createRes.json();
    assert.equal(createJson.success, true);
    assert.equal(createJson.meta.platformCommissionAmount, 0);
    assert.equal(createJson.meta.idempotentReplay, false);
    const bookingId = createJson.data.id;
    assert.equal(createJson.data.status, "requested");
    assert.equal(createJson.data.platform_commission_amount, 0);

    // Privacy check while 'requested': customer must NOT see worker's phone
    const custList1 = await (await getCustomerBookingsRoute()).json();
    assert.equal(custList1.data.length, 1);
    assert.equal(custList1.data[0].worker_profile.full_name, "Bikash Borah Electrician");
    assert.equal(custList1.data[0].contact_disclosure.status, "locked_until_accepted");
    assert.equal(custList1.data[0].contact_disclosure.phone, null);
    assert.equal(custList1.data[0].pricing.platformCommissionAmount, 0);
    assert.equal(custList1.data[0].review_state.eligible, false);

    // Worker received unread notification AND cannot see customer's phone while 'requested'
    __setTestSession(workerUser);
    const workerNotif1 = await (await getNotifications()).json();
    assert.equal(workerNotif1.meta.unreadCount, 1);
    assert.equal(workerNotif1.data[0].type, "booking_requested");
    const workerDashPending = await getWorkerDashboardData("bikash-borah-guwahati-p12");
    assert.equal(workerDashPending.bookings[0].clientPhone, undefined);

    // Step 2: Customer reschedules before worker accepts
    __setTestSession(customer1);
    const reschedRes = await postReschedule(
      makeJsonReq(`http://localhost:3000/api/bookings/${bookingId}/reschedule`, "POST", {
        scheduled_start: rescheduledSlot,
        reason: "Building power shutdown scheduled next morning",
      }),
      { params: Promise.resolve({ id: bookingId }) }
    );
    assert.equal(reschedRes.status, 200);
    const reschedJson = await reschedRes.json();
    assert.equal(reschedJson.data.reschedule_count, 1);
    assert.equal(reschedJson.data.scheduled_start, rescheduledSlot);

    // Step 3: Worker accepts booking -> contact disclosure unlocks for BOTH parties
    __setTestSession(workerUser);
    const acceptRes = await patchWorkerBooking(
      makeJsonReq(`http://localhost:3000/api/worker/bookings/${bookingId}`, "PATCH", {
        status: "confirmed",
      }),
      { params: Promise.resolve({ id: bookingId }) }
    );
    assert.equal(acceptRes.status, 200);

    const workerDashAccepted = await getWorkerDashboardData("bikash-borah-guwahati-p12");
    assert.equal(workerDashAccepted.bookings[0].clientPhone, "+919864012201");

    __setTestSession(customer1);
    const custListAccepted = await (await getCustomerBookingsRoute()).json();
    assert.equal(custListAccepted.data[0].contact_disclosure.status, "unlocked_active");
    assert.equal(custListAccepted.data[0].contact_disclosure.phone, "+919864012101");
    assert.ok(custListAccepted.meta.unreadNotificationCount >= 1);

    // Step 4: Worker starts work on-site (in_progress)
    __setTestSession(workerUser);
    const startRes = await patchWorkerBooking(
      makeJsonReq(`http://localhost:3000/api/worker/bookings/${bookingId}`, "PATCH", {
        status: "in_progress",
      }),
      { params: Promise.resolve({ id: bookingId }) }
    );
    assert.equal(startRes.status, 200);
    assert.equal((await startRes.json()).data.status, "in_progress");

    // Step 5: Customer confirms completion -> contact archived, direct payment settled, review eligible
    __setTestSession(customer1);
    const completeRes = await patchBookingStatus(
      makeJsonReq(`http://localhost:3000/api/bookings/${bookingId}/status`, "PATCH", {
        status: "completed",
      }),
      { params: Promise.resolve({ id: bookingId }) }
    );
    assert.equal(completeRes.status, 200);
    const completeJson = await completeRes.json();
    assert.equal(completeJson.data.status, "completed");
    assert.equal(completeJson.data.payment_status, "settled_direct");
    assert.equal(completeJson.data.platform_commission_amount, 0);

    const custListCompleted = await (await getCustomerBookingsRoute()).json();
    assert.equal(custListCompleted.data[0].contact_disclosure.status, "archived_completed");
    assert.equal(custListCompleted.data[0].contact_disclosure.phone, null);
    assert.equal(custListCompleted.data[0].review_state.eligible, true);

    // Review eligibility GET confirms eligible
    const eligRes = await getReviewsEligibility(
      new NextRequest(
        `http://localhost:3000/api/reviews?worker_profile_id=wp-p12-worker-1&booking_id=${bookingId}`
      )
    );
    assert.equal((await eligRes.json()).data.eligible, true);

    // Step 6: Customer submits verified review -> persists & blocks duplicate review (409)
    const revRes = await postReview(
      makeJsonReq("http://localhost:3000/api/reviews", "POST", {
        booking_id: bookingId,
        worker_profile_id: "wp-p12-worker-1",
        rating: 5,
        quality_rating: 5,
        punctuality_rating: 5,
        comment: "Clean RCCB wiring, tested earth leakage properly, on-time arrival.",
      })
    );
    assert.equal(revRes.status, 200);
    assert.equal((await revRes.json()).success, true);

    const dupRevRes = await postReview(
      makeJsonReq("http://localhost:3000/api/reviews", "POST", {
        booking_id: bookingId,
        worker_profile_id: "wp-p12-worker-1",
        rating: 4,
        comment: "Duplicate attempt should be rejected cleanly.",
      })
    );
    assert.equal(dupRevRes.status, 409);

    // Worker dashboard reflects real submitted review AND received review notification
    __setTestSession(workerUser);
    const workerDashDone = await getWorkerDashboardData("bikash-borah-guwahati-p12");
    assert.equal(workerDashDone.reviews.length, 1);
    assert.equal(workerDashDone.reviews[0].customerName, "Ananya Das");
    assert.equal(workerDashDone.bookings[0].clientPhone, undefined);
  });

  test("2. Idempotent retries, simultaneous duplicate submissions & concurrent worker slot conflicts", async () => {
    const { workerUser, customer1, customer2 } = seedUsersAndWorker();
    const slotIso = new Date(Date.now() + 86400000 * 5).toISOString();
    const overlappingSlotIso = new Date(Date.parse(slotIso) + 45 * 60 * 1000).toISOString();

    const basePayload = {
      worker_profile_id: "wp-p12-worker-1",
      service_title: "Home Inverter Installation",
      location_address: "Zoo Road, Tiniali",
      location_city: "Guwahati",
      location_state: "Assam",
      location_pincode: "781024",
      scheduled_start: slotIso,
      estimated_cost: 1400,
      platform_commission_amount: 0,
    };

    // Simultaneous submissions WITH same Idempotency-Key -> both return 200 with exact same booking ID
    __setTestSession(customer1);
    const [idemA, idemB] = await Promise.all([
      postBooking(
        makeJsonReq("http://localhost:3000/api/bookings", "POST", basePayload, {
          "Idempotency-Key": "idem-same-key-99",
        })
      ),
      postBooking(
        makeJsonReq("http://localhost:3000/api/bookings", "POST", basePayload, {
          "Idempotency-Key": "idem-same-key-99",
        })
      ),
    ]);
    assert.equal(idemA.status, 200);
    assert.equal(idemB.status, 200);
    const jsonA = await idemA.json();
    const jsonB = await idemB.json();
    assert.equal(jsonA.data.id, jsonB.data.id);
    assert.equal(jsonA.meta.idempotentReplay || jsonB.meta.idempotentReplay, true);
    assert.equal(localDemoStore.getCustomerBookings(customer1.id).length, 1);

    // Reusing same Idempotency-Key with DIFFERENT service -> 409 IDEMPOTENCY_CONFLICT
    const keyMismatchRes = await postBooking(
      makeJsonReq(
        "http://localhost:3000/api/bookings",
        "POST",
        { ...basePayload, service_title: "Completely Different Rewiring" },
        { "Idempotency-Key": "idem-same-key-99" }
      )
    );
    assert.equal(keyMismatchRes.status, 409);
    assert.equal((await keyMismatchRes.json()).code, "IDEMPOTENCY_CONFLICT");

    // Simultaneous duplicate requests WITHOUT Idempotency-Key -> 1 succeeds (200), 1 rejected (409 DUPLICATE_BOOKING)
    const noKeyPayload = {
      ...basePayload,
      service_title: "Fan Capacitor Replacement",
      scheduled_start: new Date(Date.now() + 86400000 * 6).toISOString(),
    };
    const [dupA, dupB] = await Promise.all([
      postBooking(makeJsonReq("http://localhost:3000/api/bookings", "POST", noKeyPayload)),
      postBooking(makeJsonReq("http://localhost:3000/api/bookings", "POST", noKeyPayload)),
    ]);
    const dupStatuses = [dupA.status, dupB.status].sort((a, b) => a - b);
    assert.deepEqual(dupStatuses, [200, 409]);

    // Customer 2 requests overlapping slot while Customer 1's booking is still 'requested' -> allowed as pending
    __setTestSession(customer2);
    const c2PendingRes = await postBooking(
      makeJsonReq("http://localhost:3000/api/bookings", "POST", {
        ...basePayload,
        service_title: "AC Stabilizer Setup",
        scheduled_start: overlappingSlotIso,
      })
    );
    assert.equal(c2PendingRes.status, 200);
    const c2BookingId = (await c2PendingRes.json()).data.id;

    // Worker accepts Customer 1's booking -> then attempting to accept overlapping Customer 2 fails with 409 WORKER_SLOT_CONFLICT
    __setTestSession(workerUser);
    const acc1 = await patchWorkerBooking(
      makeJsonReq(`http://localhost:3000/api/worker/bookings/${jsonA.data.id}`, "PATCH", {
        status: "confirmed",
      }),
      { params: Promise.resolve({ id: jsonA.data.id }) }
    );
    assert.equal(acc1.status, 200);

    const acc2 = await patchWorkerBooking(
      makeJsonReq(`http://localhost:3000/api/worker/bookings/${c2BookingId}`, "PATCH", {
        status: "confirmed",
      }),
      { params: Promise.resolve({ id: c2BookingId }) }
    );
    assert.equal(acc2.status, 409);
    assert.equal((await acc2.json()).code, "WORKER_SLOT_CONFLICT");

    // New booking request on the already-confirmed overlapping slot immediately fails with 409 WORKER_SLOT_CONFLICT
    __setTestSession(customer2);
    const directConflictRes = await postBooking(
      makeJsonReq("http://localhost:3000/api/bookings", "POST", {
        ...basePayload,
        service_title: "Earthing Rod Check",
        scheduled_start: new Date(Date.parse(slotIso) + 30 * 60 * 1000).toISOString(),
      })
    );
    assert.equal(directConflictRes.status, 409);
    assert.equal((await directConflictRes.json()).code, "WORKER_SLOT_CONFLICT");
  });

  test("3. Unauthorized transitions, cross-tenant isolation, zero-commission & rollout enforcement", async () => {
    const { workerUser, customer1, customer2 } = seedUsersAndWorker();
    const slotIso = new Date(Date.now() + 86400000 * 3).toISOString();

    // Non-zero commission rejected
    __setTestSession(customer1);
    const badComm = await postBooking(
      makeJsonReq("http://localhost:3000/api/bookings", "POST", {
        worker_profile_id: "wp-p12-worker-1",
        service_title: "Commission Violation Test",
        location_address: "GS Road, Guwahati",
        location_city: "Guwahati",
        location_state: "Assam",
        location_pincode: "781001",
        scheduled_start: slotIso,
        estimated_cost: 1200,
        platform_commission_amount: 120,
      })
    );
    assert.equal(badComm.status, 400);

    // Out-of-pilot PIN rejected
    const outPilot = await postBooking(
      makeJsonReq("http://localhost:3000/api/bookings", "POST", {
        worker_profile_id: "wp-p12-worker-1",
        service_title: "Outside Rollout Test",
        location_address: "Connaught Place",
        location_city: "New Delhi",
        location_state: "Delhi",
        location_pincode: "110001",
        scheduled_start: slotIso,
        estimated_cost: 1200,
        platform_commission_amount: 0,
      })
    );
    assert.equal(outPilot.status, 403);

    // Create legitimate booking
    const okRes = await postBooking(
      makeJsonReq("http://localhost:3000/api/bookings", "POST", {
        worker_profile_id: "wp-p12-worker-1",
        service_title: "Switchboard Repair",
        location_address: "Six Mile, Guwahati",
        location_city: "Guwahati",
        location_state: "Assam",
        location_pincode: "781022",
        scheduled_start: slotIso,
        estimated_cost: 1000,
        platform_commission_amount: 0,
      })
    );
    const bookingId = (await okRes.json()).data.id;

    // Customer CANNOT accept (403) or start work (403)
    const custAccept = await patchBookingStatus(
      makeJsonReq(`http://localhost:3000/api/bookings/${bookingId}/status`, "PATCH", {
        status: "confirmed",
      }),
      { params: Promise.resolve({ id: bookingId }) }
    );
    assert.equal(custAccept.status, 403);

    // Worker accepts -> Customer STILL cannot mark in_progress (403) or jump confirmed -> completed (403)
    __setTestSession(workerUser);
    await patchWorkerBooking(
      makeJsonReq(`http://localhost:3000/api/worker/bookings/${bookingId}`, "PATCH", {
        status: "confirmed",
      }),
      { params: Promise.resolve({ id: bookingId }) }
    );

    __setTestSession(customer1);
    const custStart = await patchBookingStatus(
      makeJsonReq(`http://localhost:3000/api/bookings/${bookingId}/status`, "PATCH", {
        status: "in_progress",
      }),
      { params: Promise.resolve({ id: bookingId }) }
    );
    assert.equal(custStart.status, 403);

    const custSkipComplete = await patchBookingStatus(
      makeJsonReq(`http://localhost:3000/api/bookings/${bookingId}/status`, "PATCH", {
        status: "completed",
      }),
      { params: Promise.resolve({ id: bookingId }) }
    );
    assert.equal(custSkipComplete.status, 403);

    // Outsider Customer 2 blocked on reschedule, disputes GET/POST, and status PATCH
    __setTestSession(customer2);
    assert.equal(
      (
        await postReschedule(
          makeJsonReq(`http://localhost:3000/api/bookings/${bookingId}/reschedule`, "POST", {
            scheduled_start: new Date(Date.now() + 86400000 * 7).toISOString(),
          }),
          { params: Promise.resolve({ id: bookingId }) }
        )
      ).status,
      403
    );
    assert.equal(
      (
        await postBookingDispute(
          makeJsonReq(`http://localhost:3000/api/bookings/${bookingId}/disputes`, "POST", {
            category: "support_help",
            reason: "Unauthorized outsider attempting to file a dispute",
          }),
          { params: Promise.resolve({ id: bookingId }) }
        )
      ).status,
      403
    );
    assert.equal(
      (
        await getBookingDisputes(
          new NextRequest(`http://localhost:3000/api/bookings/${bookingId}/disputes`),
          { params: Promise.resolve({ id: bookingId }) }
        )
      ).status,
      403
    );
  });

  test("4. Disputes, cancellation/decline flow, and unread notification read-state lifecycle", async () => {
    const { workerUser, customer1 } = seedUsersAndWorker();
    const slot1 = new Date(Date.now() + 86400000 * 3).toISOString();
    const slot2 = new Date(Date.now() + 86400000 * 6).toISOString();

    // Booking 1: Worker declines with reason -> customer notified, payment waived, review denied
    __setTestSession(customer1);
    const bk1Res = await postBooking(
      makeJsonReq("http://localhost:3000/api/bookings", "POST", {
        worker_profile_id: "wp-p12-worker-1",
        service_title: "Geyser Wiring Check",
        location_address: "Dispur Last Gate",
        location_city: "Guwahati",
        location_state: "Assam",
        location_pincode: "781006",
        scheduled_start: slot1,
        estimated_cost: 900,
      })
    );
    const bk1Id = (await bk1Res.json()).data.id;

    __setTestSession(workerUser);
    const declineRes = await patchWorkerBooking(
      makeJsonReq(`http://localhost:3000/api/worker/bookings/${bk1Id}`, "PATCH", {
        status: "cancelled",
        cancellation_reason: "Out of station on that date",
      }),
      { params: Promise.resolve({ id: bk1Id }) }
    );
    assert.equal(declineRes.status, 200);
    const declined = (await declineRes.json()).data;
    assert.equal(declined.status, "cancelled");
    assert.equal(declined.payment_status, "waived_cancelled");

    __setTestSession(customer1);
    const reviewOnCancelled = await postReview(
      makeJsonReq("http://localhost:3000/api/reviews", "POST", {
        booking_id: bk1Id,
        worker_profile_id: "wp-p12-worker-1",
        rating: 1,
        comment: "Should not allow review on cancelled booking",
      })
    );
    assert.equal(reviewOnCancelled.status, 400);

    // Booking 2: Accepted -> Customer initiates dispute/support -> duplicate active dispute blocked (409)
    const bk2Res = await postBooking(
      makeJsonReq("http://localhost:3000/api/bookings", "POST", {
        worker_profile_id: "wp-p12-worker-1",
        service_title: "Ceiling Fan Installation",
        location_address: "Chandmari Colony",
        location_city: "Guwahati",
        location_state: "Assam",
        location_pincode: "781003",
        scheduled_start: slot2,
        estimated_cost: 1100,
      })
    );
    const bk2Id = (await bk2Res.json()).data.id;

    __setTestSession(workerUser);
    await patchWorkerBooking(
      makeJsonReq(`http://localhost:3000/api/worker/bookings/${bk2Id}`, "PATCH", {
        status: "confirmed",
      }),
      { params: Promise.resolve({ id: bk2Id }) }
    );

    __setTestSession(customer1);
    const dispRes = await postBookingDispute(
      makeJsonReq(`http://localhost:3000/api/bookings/${bk2Id}/disputes`, "POST", {
        category: "pricing_mismatch",
        reason: "Need clarification on additional wiring material estimate before arrival.",
      }),
      { params: Promise.resolve({ id: bk2Id }) }
    );
    assert.equal(dispRes.status, 200);
    const dispJson = await dispRes.json();
    assert.equal(dispJson.data.status, "open");

    const dupDispRes = await postBookingDispute(
      makeJsonReq(`http://localhost:3000/api/bookings/${bk2Id}/disputes`, "POST", {
        category: "support_help",
        reason: "Duplicate open dispute attempt on same booking.",
      }),
      { params: Promise.resolve({ id: bk2Id }) }
    );
    assert.equal(dupDispRes.status, 409);

    // Notification read/unread flow for customer
    const notifBefore = await (await getNotifications()).json();
    assert.ok(notifBefore.meta.unreadCount >= 2);
    const firstNotifId = notifBefore.data[0].id;

    const markOneRes = await patchNotifications(
      makeJsonReq("http://localhost:3000/api/notifications", "PATCH", {
        notificationId: firstNotifId,
      })
    );
    assert.equal(markOneRes.status, 200);
    const markOneJson = await markOneRes.json();
    assert.equal(markOneJson.data.unreadCount, notifBefore.meta.unreadCount - 1);

    const markAllRes = await patchNotifications(
      makeJsonReq("http://localhost:3000/api/notifications", "PATCH", {
        markAllRead: true,
      })
    );
    assert.equal(markAllRes.status, 200);
    assert.equal((await markAllRes.json()).data.unreadCount, 0);
  });

  test("5. Simulated database / provider outage fails closed with HTTP 503 and recovers cleanly", async () => {
    const { customer1 } = seedUsersAndWorker();
    __setTestSession(customer1);

    __setTestBookingOutage(true);

    const createOutage = await postBooking(
      makeJsonReq("http://localhost:3000/api/bookings", "POST", {
        worker_profile_id: "wp-p12-worker-1",
        service_title: "Outage Recovery Wiring",
        location_address: "Paltan Bazaar, Guwahati",
        location_city: "Guwahati",
        location_state: "Assam",
        location_pincode: "781001",
        scheduled_start: new Date(Date.now() + 86400000 * 3).toISOString(),
        estimated_cost: 1500,
      })
    );
    assert.equal(createOutage.status, 503);
    assert.equal((await createOutage.json()).code, "DATABASE_UNAVAILABLE");

    const listOutage = await getCustomerBookingsRoute();
    assert.equal(listOutage.status, 503);

    const notifOutage = await getNotifications();
    assert.equal(notifOutage.status, 503);

    // Clean recovery once database returns
    __setTestBookingOutage(false);
    const recoveredList = await getCustomerBookingsRoute();
    assert.equal(recoveredList.status, 200);
    assert.equal((await recoveredList.json()).data.length, 0);
  });

  test("6. Phase 12 UI governance invariants (zero rounded-xl/2xl/3xl, no customer in_progress CTA, honest fallbacks)", () => {
    const root = process.cwd();
    const uiFiles = [
      "src/components/profile/booking-request-dialog.tsx",
      "src/components/customer/booking-card.tsx",
      "src/components/customer/customer-bookings-container.tsx",
      "src/components/customer/customer-review-dialog.tsx",
      "src/components/customer/customer-dispute-dialog.tsx",
      "src/components/dashboard/job-requests.tsx",
    ];

    for (const rel of uiFiles) {
      const src = fs.readFileSync(path.join(root, rel), "utf8");
      assert.equal(
        /rounded-(xl|2xl|3xl)/.test(src),
        false,
        `${rel} must not use forbidden rounded-xl/2xl/3xl classes`
      );
    }

    const bookingCardSrc = fs.readFileSync(
      path.join(root, "src/components/customer/booking-card.tsx"),
      "utf8"
    );
    assert.equal(
      bookingCardSrc.includes("Technician Arrived (Start Job)"),
      false,
      "Customer BookingCard must not expose worker-only in_progress transition"
    );
    assert.equal(
      bookingCardSrc.includes("Verified Trade Professional"),
      false,
      "Customer BookingCard must not fabricate fallback worker credentials"
    );

    const dialogSrc = fs.readFileSync(
      path.join(root, "src/components/profile/booking-request-dialog.tsx"),
      "utf8"
    );
    assert.ok(dialogSrc.includes("Idempotency-Key"), "BookingRequestDialog must send Idempotency-Key");
    assert.ok(dialogSrc.includes("₹0.00"), "BookingRequestDialog must disclose ₹0.00 commission");
  });
});
