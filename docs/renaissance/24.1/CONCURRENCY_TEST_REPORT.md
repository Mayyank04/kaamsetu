# KAAMSETU 2.0 — Phase 24.1 Concurrency & Transaction Test Report

**Phase:** Phase 24.1
**Suite Executed:** `npm run test:integration` (`test/phase-03-database-integrity.test.ts` + `test/phase-21-db-concurrency-rls-integration.test.ts`)
**Evidence Status:** `VERIFIED` (11/11 PASS locally on PostgreSQL 16 AND remotely on GitHub Actions `postgres:16-alpine` in runs `52735778594` & `52737270971`)

---

## Verified Concurrent & Transactional Invariants

| Concurrency / Atomicity Scenario | Mechanism Under Test | Observed Result | Status |
|---|---|---|---|
| Normalized E.164 phone uniqueness across personas | Trigger normalization + unique index under concurrent inserts (`+919876543210` vs `09876543210`) | Exactly 1 account succeeds; duplicate rejected | `VERIFIED` |
| Atomic single-use OTP consumption | Parallel `pg.Pool` calls to `verify_and_consume_otp` | Exactly 1 `VERIFIED`, all concurrent replays receive `ALREADY_CONSUMED` | `VERIFIED` |
| Verification-proof single-use replay defense | Parallel `pg.Pool` calls to `consume_verification_proof` | Exactly 1 `CONSUMED`, concurrent replays receive `ALREADY_CONSUMED`, expired rejected | `VERIFIED` |
| Concurrent booking idempotency & slot conflict | Parallel `pg.Pool` calls to `create_booking_atomic` with advisory lock (`pg_advisory_xact_lock`) & partial unique indexes | Identical idempotency key returns original row; overlapping worker slot rejected | `VERIFIED` |
| Financial zero-commission & integer-paise invariant | `chk_bookings_zero_commission`, `worker_commission_paise = 0`, INR currency lock, unique `gateway_payment_id` | Non-zero commission, invalid state transitions, and duplicate payment captures rejected at DB level | `VERIFIED` |
| Institutional & admin dual-approval integrity | `CHECK` constraint enforcing distinct approver identities | Self-approval rejected at PostgreSQL constraint layer | `VERIFIED` |
| Append-only audit & consent immutability | Triggers/RLS blocking `UPDATE`/`DELETE` on `financial_audit_events`, `admin_governance_audit_logs`, `user_consents` | Tampering attempts rejected | `VERIFIED` |
| Rate-limiter atomic counter increment | `check_and_increment_rate_limit` / `get_rate_limit_status` / clear RPCs | Atomic increment to lockout threshold without lost updates | `VERIFIED` |
