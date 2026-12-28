# KAAMSETU 2.0 — Project Renaissance: Phase 12 Report
## Customer Experience & Complete Booking Lifecycle

- **Phase Branch:** `upgrade/12-customer-bookings`
- **Base Commit:** `b652b7f83d67030985e4347600d007290e4aada9` (approved Phase 11)
- **Date Completed:** December 27, 2026
- **Operating Rollout Scope:** `CLASS_B_CONTROLLED_ROLLOUT` — Guwahati Urban (Assam, PIN `781001`–`781039`) & Shillong Urban (Meghalaya, PIN `793001`–`793022`)
- **Permanent Constitutional Invariant:** `platform_commission_amount = 0.00` on artisan wages

---

## 1. Executive Summary

Phase 12 delivers a complete, transactional, privacy-preserving customer-to-worker booking lifecycle across PostgreSQL, API routes, Customer Bookings Dashboard (`/customer/bookings`, `/bookings`), Public Worker Profile booking flow (`/profile/[slug]`), and Worker Dashboard Job Requests (`/dashboard`), verified end-to-end across separate Worker and Customer accounts in both automated regression suites and real headless Chrome.

### Defects Remediated

| Defect ID | Severity | Defect Identified in Audit | Remediation Implemented |
| :--- | :--- | :--- | :--- |
| **DEF-12-01** | P0 | Customer `BookingCard` showed a forbidden `"Technician Arrived (Start Job)"` CTA (`in_progress`) rejected with HTTP `403`, `CustomerBookingsContainer` silently swallowed status errors, and Worker `JobRequests` lacked `in_progress` and decline reason controls. | Unified role-based transition validation in `validateRoleBookingTransition()` and PostgreSQL RPC `transition_booking_atomic`; aligned Customer UI (Reschedule, Cancel, Confirm Completion on `in_progress`, Review, Support/Dispute) and Worker UI (Accept, Decline with reason, Start Work On-Site `in_progress`, Mark Completed); surfaced actionable error banners. |
| **DEF-12-02** | P0 | Missing `Idempotency-Key` support, missing PostgreSQL active duplicate constraint, and missing concurrent worker time-slot conflict protection on creation and worker acceptance. | Added idempotent migration `20261227000005_phase12_booking_lifecycle_notifications_disputes.sql` with `idempotency_key`, `uq_bookings_customer_idempotency_key`, `uq_bookings_active_duplicate`, `uq_bookings_worker_active_slot`, advisory-locked RPCs (`create_booking_atomic`, `transition_booking_atomic`, `reschedule_booking_atomic`), and atomic isolated demo store equivalents. |
| **DEF-12-03** | P0 | `src/lib/supabase/db/reviews.ts` fabricated `eligible: true` and hardcoded `"Rameshwarji"` reviews when Supabase was unconfigured, did not persist reviews in demo mode, and did not fail closed in live production. | Enforced database-backed and demo-persisted completed-booking eligibility, unique `booking_id` review constraint (`uq_reviews_booking_id` / `409 DUPLICATE_REVIEW`), worker review notifications, and strict HTTP `503` fail-closed behavior in live production. |
| **DEF-12-04** | P1 | Missing rescheduling endpoint/UI, missing booking dispute & support initiation endpoint/UI, and missing unread notification persistence/API/UI. | Created `public.user_notifications` (owner-only RLS) and `public.booking_disputes` (participant-only RLS); implemented `POST /api/bookings/[id]/reschedule`, `GET/POST /api/bookings/[id]/disputes`, and `GET/PATCH /api/notifications`; integrated unread notifications and Mark Read controls on both Customer and Worker dashboards. |
| **DEF-12-05** | P1 | Customer booking cards fell back to hardcoded `"Verified Trade Professional"` and `kaamscore: 820`, lacked privacy-preserving contact disclosure gating, and omitted explicit direct-settlement payment & ₹0.00 commission clarity. | Enriched `getCustomerBookings()` with truthful worker metadata, enforced `resolveBookingContactDisclosure()` (phone unlocked ONLY during `confirmed`/`in_progress`, hidden while `requested`/`cancelled`, archived after `completed`), and displayed clear wage + `₹0.00` commission + payment settlement status. |
| **DEF-12-06** | P1 | `BookingRequestDialog` lacked service selection chips, time-slot selection, client `Idempotency-Key`, and conflict/outage recovery messaging; customer booking components used legacy light-only styles and sub-44px buttons. | Upgraded `BookingRequestDialog`, `BookingCard`, `CustomerBookingsContainer`, `CustomerReviewDialog`, `CustomerDisputeDialog`, and `JobRequests` to `DESIGN.md` v3.0 Light/Dark semantic tokens, `>= 44px` touch targets, humanized copy, and single-row desktop header actions. |

---

## 2. Files Added & Modified

### Database & Types
- `supabase/migrations/20261227000005_phase12_booking_lifecycle_notifications_disputes.sql` — Extends `public.bookings` (`idempotency_key`, `payment_status`, `rescheduled_at`, `reschedule_count`, `reschedule_reason`, `worker_completed_at`, `customer_confirmed_at`, `dispute_status`), adds unique idempotency/duplicate/slot-conflict/review indexes, creates `public.user_notifications` (owner-only RLS) and `public.booking_disputes` (participant-only RLS), and creates service-role-only `SECURITY DEFINER` RPCs (`create_booking_atomic`, `transition_booking_atomic`, `reschedule_booking_atomic`).
- `src/types/database.types.ts` & `src/types/dashboard.ts` — Reconciled schema types for extended `bookings`, `user_notifications`, `booking_disputes`, and `DashboardBooking`.
- `scripts/verify-migrations.mjs` — Added live PostgreSQL behavioral test **T13** verifying atomic booking creation, idempotency replay, duplicate guard, overlapping slot conflict, `user_notifications` owner-only RLS, and `booking_disputes` participant-only RLS.

### Domain Rules, Schemas, Services & API Routes
- `src/server/domain/booking-rules.ts` — Added `validateRoleBookingTransition()`, `doBookingSlotsOverlap()`, `resolveBookingContactDisclosure()`, and `resolveBookingPaymentSummary()`.
- `src/schemas/booking.schema.ts` — Added `idempotency_key`, `final_cost`, `rescheduleBookingSchema`, `createBookingDisputeSchema`, and `markNotificationsReadSchema`.
- `src/lib/demo/local-demo-store.ts` — Added persisted `reviews`, `notifications`, `bookingDisputes`, `findBookingByIdempotencyKey`, `findWorkerSlotConflict`, `rescheduleBooking`, `markBookingDisputed`, and notification read-state methods.
- `src/lib/supabase/db/bookings.ts`, `src/lib/supabase/db/reviews.ts`, `src/lib/supabase/db/dashboard.ts` — Implemented transactional booking/transition/reschedule/dispute/notification operations, privacy-preserving contact disclosure across both customer and worker views, real review persistence & eligibility, and strict HTTP `503` fail-closed outage handling.
- `src/server/database/repositories/booking.repository.ts` & `src/server/services/booking.service.ts` — Exposed thin domain service/repository layer with permanent `platform_commission_amount = 0.00` checks.
- API Routes:
  - `src/app/api/bookings/route.ts`
  - `src/app/api/bookings/[id]/status/route.ts`
  - `src/app/api/bookings/[id]/reschedule/route.ts` *(new)*
  - `src/app/api/bookings/[id]/disputes/route.ts` *(new)*
  - `src/app/api/worker/bookings/[id]/route.ts`
  - `src/app/api/customer/bookings/route.ts`
  - `src/app/api/reviews/route.ts`
  - `src/app/api/notifications/route.ts` *(new)*

### Frontend Customer, Profile & Worker UI
- `src/components/profile/booking-request-dialog.tsx` & `src/components/profile/public-profile-container.tsx`
- `src/components/customer/booking-card.tsx`
- `src/components/customer/customer-bookings-container.tsx`
- `src/components/customer/customer-review-dialog.tsx`
- `src/components/customer/customer-dispute-dialog.tsx` *(new)*
- `src/app/customer/bookings/page.tsx`
- `src/components/dashboard/job-requests.tsx` & `src/components/dashboard/worker-dashboard-container.tsx`

### Regression Coverage & Governance Docs
- `test/phase-12-customer-bookings.test.ts` — 6 comprehensive suites covering full two-account lifecycle, idempotency & simultaneous request races, unauthorized role/cross-tenant isolation, disputes/cancellations/notifications, simulated HTTP `503` outage fail-closed recovery, and UI governance invariants.
- `test/phase-03-database-integrity.test.ts` & `package.json` — Registered Phase 12 in `npm run test:core` and allowed `>= 12` live PostgreSQL behavioral tests (now `13`).
- `docs/renaissance/12/PHASE_PLAN.md` & `docs/renaissance/12/PHASE_REPORT.md`

---

## 3. Automated & Live Verification Evidence

All verification gates passed cleanly after the final source edit:

| Gate | Command | Result |
| :--- | :--- | :--- |
| **TypeScript Type Check** | `npm run typecheck` | **PASS** — `0` errors |
| **Architecture Boundaries** | `npm run check:boundaries` | **PASS** — `520` files (`76` client modules), `0` cycles, `0` violations |
| **ESLint** | `npm run lint` | **PASS** — `0` errors, `0` warnings |
| **Core Regression Suite** | `(set -a && source .env.local && set +a && npm run test:core)` | **PASS** — **230 / 230** passed (`0` failures), including Phase 12 (`6/6`) and all Phases 02–11, 37, 50–54 |
| **Cryptographic Suite** | `(set -a && source .env.local && set +a && npm run test:crypto)` | **PASS** — **16 / 16** passed |
| **Live PostgreSQL Migrations & RLS** | `npm run check:migrations:live` | **PASS** — **53 / 53** empty-DB migrations, `127/127` tables RLS enabled, `0` unsecured `SECURITY DEFINER` RPCs, upgrade DB preserved, **13 / 13** live PostgreSQL tests (`T1`–`T13`) passed |
| **Production Build** | `npm run build` (clean shell) | **PASS** — `148 / 148` routes compiled cleanly |

---

## 4. Real Headless Chrome E2E & Visual Audit Evidence

Executed against a production build (`next start` on `http://127.0.0.1:3112` in isolated `demo` mode with high-entropy ephemeral secrets) using separate live Worker (`Bikash Borah Electrician`, `+919864099101`) and Customer (`Ananya Das`, `+919864099201`) accounts:

**12 / 12 Real Chrome E2E Journeys Passed (`0` console errors, `0` page errors, `0` horizontal overflow):**
1. Seeded separate real Worker & Customer accounts via live HTTP registration and onboarding APIs.
2. Customer opened `/profile/[workerSlug]` and submitted an idempotent ₹0.00 commission booking request (`BookingRequestDialog` with service preset chips, preferred date/time window, and privacy notice).
3. Customer Dashboard (`/customer/bookings`) while `requested` showed truthful worker info, ₹0.00 commission, hid worker phone (`Unlocks on Acceptance`), omitted forbidden `Start Job` CTA, and had `0px` overflow at `1440px`.
4. Customer rescheduled booking inline (`Rescheduled ×1` persisted).
5. Worker opened `/dashboard` -> `Customer Inquiries`: unread booking notification banner rendered, and customer phone remained hidden prior to acceptance.
6. Worker accepted booking (`confirmed`), verified customer phone unlocked after reload, and transitioned booking to `WORK IN PROGRESS` (`in_progress`).
7. Customer returned to `/customer/bookings`: received unread notifications for worker acceptance & on-site start, cleared unread badge via **Mark all read**, and saw worker phone unlocked while `in_progress`.
8. Customer confirmed job completion (`completed`): status settled directly with ₹0.00 commission, worker phone archived (`Archived`, phone hidden again), and **Leave Verified Review** unlocked.
9. Customer submitted a 5-star verified review: persisted on card and locked out duplicate review submission UI.
10. Customer initiated a booking support/dispute ticket: logged and surfaced `SUPPORT CASE OPEN` badge.
11. Verified `360px` Mobile Dark layout (`scrollWidth === 360`, `0` overflow, `0` console errors).
12. Intercepted `/api/customer/bookings` with HTTP `503` via CDP `Fetch.enable`: verified `ErrorState` rendered cleanly and recovered on clicking `Retry Loading Bookings`.

---

## 5. Security & Privacy Review

- **Atomic Race Protection:** PostgreSQL `pg_advisory_xact_lock` + row-level `FOR UPDATE` locks and unique partial indexes prevent duplicate submissions, idempotency collisions, concurrent overlapping slot bookings, and simultaneous status transition races.
- **Role-Based Lifecycle Enforcement:** Enforced server-side and inside PostgreSQL `transition_booking_atomic` (customers cannot accept, start work, or bypass `in_progress` completion; workers cannot skip `requested -> completed`; outsiders blocked `403` across status, reschedule, review, and dispute endpoints).
- **Privacy-Preserving Contact Disclosure:** Phone numbers are disclosed exclusively to authenticated participants while booking status is `confirmed` or `in_progress`, and never exposed while `requested`, `cancelled`, or after `completed`.
- **RLS Isolation:** `user_notifications` enforces strict owner-only `SELECT`/`UPDATE` (`auth.uid() = user_id`), and `booking_disputes` enforces strict participant-only access.
- **Zero Commission Invariant:** Enforced at Zod schema, domain rule, repository, API response, and PostgreSQL `CHECK (platform_commission_amount = 0.00)` levels.

---

## 6. Unchanged External Blockers (Not Claimed Resolved)

1. **Hosted Remote Supabase Project (`anwppwjlismjyovbyfmb.supabase.co`):** Still resolves `NXDOMAIN`; live database verification was executed against an isolated local disposable PostgreSQL instance (`53/53` migrations + `13/13` live PostgreSQL tests).
2. **Live Carrier SMS / DLT Credentials:** Twilio/MSG91 production secrets are not configured in this workspace; sandbox OTP verification remains isolated strictly to local/demo environments.

---

## 7. Next Action

Phase 12 is complete, verified, and committed on `upgrade/12-customer-bookings`. **Stopping here as required by the Project Renaissance protocol to await explicit user approval before starting Phase 13.**
