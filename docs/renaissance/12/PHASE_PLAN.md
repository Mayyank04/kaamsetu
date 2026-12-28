# KAAMSETU 2.0 — Project Renaissance: Phase 12 Plan
## Customer Experience & Complete Booking Lifecycle

- **Branch:** `upgrade/12-customer-bookings`
- **Base Commit:** `b652b7f83d67030985e4347600d007290e4aada9` (approved Phase 11)
- **Operating Scope:** `CLASS_B_CONTROLLED_ROLLOUT` — Guwahati Urban (PIN `781001`–`781039`) & Shillong Urban (PIN `793001`–`793022`)
- **Permanent Constitutional Invariant:** `platform_commission_amount = 0.00` on all artisan wages

---

## 1. Audit Findings & Defect Register

| ID | Severity | Finding | File / Area | Remediation |
| :--- | :--- | :--- | :--- | :--- |
| **DEF-12-01** | P0 | Customer UI (`BookingCard`) offers a "Start Job (`in_progress`)" button that the backend rejects with HTTP `403`, and `CustomerBookingsContainer` swallows error responses silently. Worker UI (`JobRequests`) lacks `in_progress` transition, decline reason, and rescheduling. | `src/components/customer/booking-card.tsx`, `src/components/customer/customer-bookings-container.tsx`, `src/components/dashboard/job-requests.tsx`, `src/app/api/bookings/[id]/status/route.ts` | Align role-based state machine (`BookingRules`) across backend, PostgreSQL RPC, Customer UI, and Worker UI; surface visible error/recovery states. |
| **DEF-12-02** | P0 | No `Idempotency-Key` support, no database-backed duplicate constraint, and no concurrent worker time-slot conflict protection on booking creation or worker acceptance. | `supabase/migrations/`, `src/app/api/bookings/route.ts`, `src/lib/supabase/db/bookings.ts`, `src/lib/demo/local-demo-store.ts` | Add `idempotency_key`, unique partial indexes (`uq_bookings_customer_idempotency_key`, `uq_bookings_active_duplicate`, `uq_bookings_worker_active_slot`), and transactional PostgreSQL RPCs (`create_booking_atomic`, `transition_booking_atomic`, `reschedule_booking_atomic`) plus matching atomic serialization in isolated demo store. |
| **DEF-12-03** | P0 | `src/lib/supabase/db/reviews.ts` returns fake `eligible: true` and hardcoded `"Rameshwarji"` reviews when Supabase is unconfigured, does not persist reviews in isolated demo mode, and does not fail closed in live production. | `src/lib/supabase/db/reviews.ts`, `src/app/api/reviews/route.ts`, `src/lib/demo/local-demo-store.ts` | Enforce strict DB-backed & demo-persisted completed-booking eligibility, unique `booking_id` review constraint (`409 DUPLICATE_REVIEW`), strict live-production fail-closed `503`, and attach real reviews to worker profiles and customer booking items. |
| **DEF-12-04** | P1 | Missing rescheduling endpoint/UI, missing customer/participant booking dispute & support initiation endpoint/UI, and missing notification delivery + unread state persistence/API/UI. | `src/app/api/bookings/[id]/reschedule/route.ts`, `src/app/api/bookings/[id]/disputes/route.ts`, `src/app/api/notifications/route.ts` | Create `user_notifications` & `booking_disputes` tables with strict RLS, implement REST APIs, auto-deliver unread notifications on every lifecycle event, and integrate into customer & worker dashboards. |
| **DEF-12-05** | P1 | `getCustomerBookings` does not enrich local/demo bookings with real worker details or privacy-preserving contact disclosure (`BookingCard` falls back to `"Verified Trade Professional"` & `kaamscore: 820`), and pricing/payment settlement status is unclear. | `src/lib/supabase/db/bookings.ts`, `src/components/customer/booking-card.tsx` | Enrich bookings with truthful worker details, enforce privacy-preserving contact disclosure (phone unlocked ONLY during `confirmed`/`in_progress`, locked while `requested`/`cancelled`, archived after `completed`), and display clear wage + `₹0.00` commission + direct settlement payment status. |
| **DEF-12-06** | P1 | `BookingRequestDialog` lacks service preset selection, time-slot selection, client `Idempotency-Key`, and explicit outage/conflict recovery; customer booking pages/dialogs still use outdated light-only classes, sub-44px controls, and marketing copy. | `src/components/profile/booking-request-dialog.tsx`, `src/components/customer/*`, `src/components/dashboard/job-requests.tsx` | Upgrade profile-to-booking flow and customer/worker booking UIs to `DESIGN.md` v3.0 Light/Dark semantic tokens, `>= 44px` touch targets, humanized copy, and accessible error/empty/loading states. |

---

## 2. Canonical Role-Based Booking State Machine

- **States:** `requested` → `confirmed` → `in_progress` → `completed` | `cancelled`
- **Role-Based Transitions:**
  - `requested → confirmed`: Assigned **Worker** (or Admin) only; verifies worker slot availability atomically.
  - `requested → cancelled`: **Customer** (withdraw) or assigned **Worker** (decline with reason).
  - `confirmed → in_progress`: Assigned **Worker** (or Admin) only.
  - `confirmed → completed`: Assigned **Worker** (or Admin) only (preserving existing Phase 05 / Rebirth worker completion path).
  - `confirmed → cancelled`: **Customer** or assigned **Worker** (with optional cancellation reason).
  - `in_progress → completed`: **Customer** (completion confirmation) or assigned **Worker** (or Admin).
  - `in_progress → cancelled`: **Customer** or assigned **Worker** (with mandatory/recorded reason).
  - `completed` & `cancelled`: **Immutable terminal states** (no status reopening; customer may still submit 1 verified review on `completed` or open a support/dispute ticket).
- **Rescheduling (`requested` or `confirmed` only):**
  - Authorized **Customer** or assigned **Worker** may reschedule to a valid future slot; checks worker slot conflict atomically, increments `reschedule_count`, records `reschedule_reason`, and notifies the counterparty.

---

## 3. Privacy-Preserving Contact Disclosure Policy

- `requested`: Contact locked (`disclosure_status = "locked_until_accepted"`). Neither party sees the other's phone number.
- `confirmed` / `in_progress`: Active work window (`disclosure_status = "unlocked_active"`). Authorized booking participants receive counterparty phone for direct coordination.
- `completed`: Archived (`disclosure_status = "archived_completed"`). Raw phone no longer exposed on booking cards; support/dispute and review flows remain available.
- `cancelled`: Locked (`disclosure_status = "locked_cancelled"`). Raw phone never exposed.

---

## 4. Verification Plan

1. `npm run check:migrations:live` (empty DB + upgrade DB + catalog security + live Postgres booking/RLS/notification/dispute tests).
2. `test/phase-12-customer-bookings.test.ts` (wired into `test:core`): full customer + worker lifecycle, idempotent retries, simultaneous duplicate/slot-conflict requests, unauthorized role/cross-user transitions, rescheduling, completion confirmation, review eligibility & duplicate blocking, dispute initiation, notification unread/read lifecycle, privacy-preserving contact masking, zero-commission enforcement, and simulated DB outage fail-closed `503`.
3. `npm run typecheck`, `npm run check:boundaries`, `npm run lint`, `npm run test:core`, `npm run test:crypto`, clean `npm run build`.
4. Real headless Chrome E2E & visual audit across `1440px` and `360px` (Light & Dark modes) using separate live Customer and Worker accounts end-to-end: profile → booking request → worker dashboard accept/start → customer reschedule/completion confirmation → review submission → dispute initiation → notification inbox read/unread → simulated `503` outage recovery.
