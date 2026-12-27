# KAAMSETU 2.0 — PHASE 17 IMPLEMENTATION & ACCEPTANCE PLAN
## Payments, Billing & Financial Integrity

- **Branch:** `upgrade/17-financial-integrity`
- **Base Commit:** `ab57ccd6cc83581ecef1097d9590f8d1e581a05b` (Phase 16 — AI, Voice & Multilingual Reliability)
- **Operating Scope:** `CLASS_B_CONTROLLED_ROLLOUT` (Guwahati Urban & Shillong Urban). Live financial operations remain **DISABLED** (fail-closed) unless explicitly authorized with `ENABLE_LIVE_PAYMENTS=true` and verified provider credentials.
- **Permanent Constitutional Invariant:** `platform_commission_amount = 0.00` (`worker_commission_paise = 0`) on artisan wages across all database tables, domain rules, APIs, and ledgers.

---

## 1. Confirmed Phase 17 Forensic Defect Register

| ID | Severity | Defect | Remediation |
|---|---|---|---|
| `DEF-17-01` | P0 | Floating-point rupee arithmetic (`Math.round(x * 0.18 * 100) / 100`, `toFixed(2)`, float sums) in `pricing-plans.ts`, `financial-reconciliation-service.ts`, and `financial-audit-service.ts` risks paise rounding drift. | Introduce pure integer minor-unit domain module `src/server/domain/financial-rules.ts` (`paise`, `1 INR = 100 paise`) powering all billing, GST (CGST/SGST/IGST), refund, and reconciliation calculations while preserving backward-compatible rupee fields. |
| `DEF-17-02` | P0 | `verifyAndCapturePayment` does not verify exact `amountPaise` / `currency === "INR"`, does not prevent reusing `gateway_payment_id` across orders, and allows re-capturing captured/refunded orders; `createSubscriptionOrder` lacks `idempotencyKey`; sandbox webhooks skip event-ID deduplication; `refund.processed` webhook fails to revoke paid entitlements; webhook signature prefers `PAYMENT_GATEWAY_SECRET` over `RAZORPAY_WEBHOOK_SECRET`. | Enforce server-side amount/currency/ownership/signature verification, single-use `gateway_payment_id`, order idempotency key deduplication, strict state-machine transitions (`created -> pending -> authorized -> captured -> partially_refunded -> refunded`, terminal `failed`/`refunded`), durable + sandbox webhook event-ID idempotency, webhook amount/currency mismatch exception logging, and automatic entitlement revocation + GST credit note reference on full refund. |
| `DEF-17-03` | P0 | `subscription_orders.invoice_url` points to `/api/contractor/billing/invoice/[orderReference]`, which returns `404` (route never implemented). | Build `GET /api/contractor/billing/invoice/[orderReference]` (JSON + `?format=html` printable tax invoice / credit note) with strict org ownership / admin RBAC, `409` for unpaid/failed orders, exact Assam (`18`) CGST+SGST vs inter-state IGST, `SAC 998313`, prominent `TEST / SANDBOX INVOICE` watermark on test orders, and truthful disclosure when `COMPANY_GSTIN` is not configured. |
| `DEF-17-04` | P0 | `createSubscriptionOrder` synthesizes fake `razorpay_ord_*` IDs even when Razorpay credentials are absent or `ENABLE_LIVE_PAYMENTS !== "true"`, and mixes test/sandbox records with live records. | Fail closed (`503 LIVE_PAYMENT_GATEWAY_NOT_CONFIGURED`) if live gateway is requested without `ENABLE_LIVE_PAYMENTS=true` + verified live credentials; tag every order/invoice/webhook/audit row with explicit `is_test_mode` and `transaction_mode` (`sandbox` \| `razorpay_test` \| `live`) and segregate live vs test totals in ledgers & reconciliation reports. |
| `DEF-17-05` | P1 | Database schema lacks integer paise columns & sum checks, `partially_refunded` state, `idempotency_key` & `gateway_payment_id` uniqueness, state-transition trigger, and append-only `financial_audit_events`. | Author idempotent Migration 57 (`20261227000009_phase17_financial_integrity_ledger.sql`), update `src/types/database.types.ts`, and verify with live PostgreSQL empty-DB + upgrade + T17 behavioral tests. |
| `DEF-17-06` | P1 | `GET /api/billing/gst-ledger` returns a fabricated hardcoded ₹2,499 invoice when `!isConfigured.supabase`; `GET/POST /api/billing/exceptions` lacks Zod validation, demo fallback, and `PATCH` resolution; no unified reconciliation endpoint exists. | Remove hardcoded fake invoice fallback in `/api/billing/gst-ledger`, harden `/api/billing/exceptions` with Zod + `PATCH` resolution + audit trail, add `GET/POST /api/billing/reconciliation` and `POST /api/contractor/billing/refund`. |
| `DEF-17-07` | P1 | Early subscription renewal clobbers remaining paid days (`Date.now() + expiryDays`); `POST /api/worker/payouts` does not call `PayoutService.validateZeroCommission`. | Compute renewal expiry from `max(now, existingExpiresAt) + cycleDays`; enforce `PayoutService.validateZeroCommission` and explicit zero-commission check in `/api/worker/payouts`. |
| `DEF-17-08` | P2 | Contractors lack a dedicated billing, GST invoice, and reconciliation workspace following `DESIGN.md` v3.0 (while preserving user's untouched `contractor-dashboard-view.tsx`). | Build `/contractor/billing` (`src/app/contractor/billing/page.tsx` + `src/components/billing/billing-console.tsx`) and printable HTML tax invoice strictly adhering to `DESIGN.md` v3.0 (Light/Dark, `>= 44px` touch targets, `tabular-nums`, zero `rounded-xl/2xl/3xl`, zero fake data). |

---

## 2. Acceptance Checklist

- [ ] Migration 57 passes fresh empty DB (`57/57`), upgrade DB, schema-drift, RLS, `SECURITY DEFINER` search_path, and T17 behavioral tests in live PostgreSQL.
- [ ] Pure `src/server/domain/financial-rules.ts` passes architecture boundary checks (zero impure imports) and eliminates float drift via integer paise arithmetic.
- [ ] Live financial gateway fails closed (`503`) without `ENABLE_LIVE_PAYMENTS=true` + verified credentials; test/sandbox transactions clearly segregated.
- [ ] Server-side order creation, payment capture verification, webhook signature + timestamp + event-ID idempotency, refund + entitlement revocation, invoice generation, reconciliation, and exception resolution all verified by automated tests (`test/phase-17-financial-integrity.test.ts`).
- [ ] `npm run typecheck`, `npm run check:boundaries`, `npm run lint`, `npm run test:core`, `npm run test:crypto`, `npm run check:migrations:live`, and `npm run build` all pass cleanly.
- [ ] Live Headless Chrome E2E on production build verifies `/contractor/billing` and printable HTML invoice at `1440px`, `768px`, and `360px` (Light & Dark) with zero console errors, zero 5xx, and zero horizontal overflow.
- [ ] Only Phase 17 files committed and pushed on `upgrade/17-financial-integrity` (preserving the 3 untouched user editor-formatted files), then stop for explicit approval.
