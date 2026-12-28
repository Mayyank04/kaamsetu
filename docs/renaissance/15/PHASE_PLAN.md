# PHASE 15 IMPLEMENTATION & ACCEPTANCE PLAN — Vendor & Small-Business Product Completion

**Branch:** `upgrade/15-vendor-ecosystem`  
**Base Commit SHA (Phase 14):** `28803c9aab429b696e8846a7c1d6234c47f403ef`  
**Operating Scope:** `CLASS_B_CONTROLLED_ROLLOUT` (Guwahati Urban & Shillong Urban)  
**Constitutional Invariant:** `platform_commission_amount = 0.00` on artisan/vendor services & local offerings  
**Scope Boundary:** Local business & service discovery/enquiries only — no unrelated e-commerce cart/checkout platform.

---

## 1. Audited Defects to Remediate

| ID | Severity | Area | Confirmed Defect | Remediation |
|---|---|---|---|---|
| `DEF-15-01` | P0 | `vendor.repository.ts`, `role-onboarding.service.ts` | Column mismatch (`primary_category`/`years_in_business`), raw snake_case cast as camelCase `VendorProfile`, silent demo drop (`v-dev-...`), silent fallback mutating `worker_profiles`, blind reset of `verification_status` | Reconcile `public.vendors` schema, make `public.vendors` the sole authoritative vendor table with clean row mapping, remove `worker_profiles` mutation fallback, persist cleanly to DB & isolated demo store |
| `DEF-15-02` | P0 | `public.vendors` RLS & triggers | No owner `SELECT` policy when `is_published = false`; no `verification_status` anti-spoofing trigger; no DB check requiring `profiles.role = 'vendor'` on insert | Add Migration 56 with private-owner read policy, role-enforced insert policy, `prevent_vendor_verification_spoofing` trigger, and live PG test `T16` |
| `DEF-15-03` | P1 | Customer enquiries & bookings | Vendor dashboard hardcodes `0 Pending` with no enquiry backend or customer-to-vendor workflow | Add `public.vendor_enquiries` table, atomic transition RPC, pure state-machine domain rules, `GET/POST /api/vendor/enquiries`, `PATCH /api/vendor/enquiries/[id]`, and real enquiry management UI |
| `DEF-15-04` | P1 | Storefront media uploads | Arbitrary unchecked URL pasting & hardcoded Unsplash default image | Add `POST/DELETE /api/vendor/media` with strict JPG/PNG/WEBP magic-byte verification, `5MB` cap, path-traversal sanitization, ownership binding, and private/public storage handling |
| `DEF-15-05` | P1 | Visibility, privacy, availability & notifications | No privacy switches (`showPhonePublicly`, `showAddressPublicly`, `allowDirectContact`), no service-area/availability management, no notification preferences, no public privacy-filtered vendor page | Add `PATCH /api/vendor/profile`, `GET/PATCH /api/vendor/settings`, `GET /api/vendors/[slug]`, and `/vendor/[slug]` respecting all privacy & unpublished (`404`) controls |
| `DEF-15-06` | P2 | `vendor-dashboard-view.tsx`, `dynamic-vendor-form.tsx` | Hardcoded `"Verified profile"` label on self-declared data, light-only hardcoded colors, sub-44px buttons | Rebuild Vendor Dashboard & onboarding form strictly to `DESIGN.md` v3.0 (Light & Dark semantic tokens, honest verification tiers, `>= 44px` touch targets, humanized copy, zero fake metrics) |

---

## 2. Role Boundary & Authorization Invariants

- **Authoritative Role Resolution:** Vendor authorization is granted **strictly** from `public.profiles.role = 'vendor'` (or `'admin'`) in PostgreSQL / signed server session — NEVER from user-editable `auth.users.user_metadata`.
- **Worker / Vendor Reconciliation:**
  - `worker`-role accounts manage `public.worker_profiles` on `/dashboard` and receive `403` on all `/api/vendor/*` routes.
  - `vendor`-role accounts manage `public.vendors` on `/vendor/dashboard` and receive `403` on all `/api/worker/*` routes.
  - `VendorRepository` NEVER writes to `public.worker_profiles`.
- **Cross-Vendor Isolation:** Vendor B cannot view Vendor A's private draft, private settings, media management, notification preferences, or customer enquiries (`0` rows returned on lists; `403`/`404` on direct IDs).

---

## 3. Acceptance Criteria

1. Migration 56 passes `npm run check:migrations:live` (`56/56` empty DB migrations, `100%` RLS coverage, `0` unsafe `SECURITY DEFINER`, upgrade preserved, `16/16` live PG tests `T1`–`T16`).
2. Complete vendor lifecycle (onboarding → profile/category/service editing → visibility/privacy controls → availability & service areas → secure media upload → customer enquiry creation & vendor accept/schedule/complete/decline → notification preferences → cross-vendor & role isolation) passes in `test/phase-15-vendor-ecosystem.test.ts` and `npm run test:core`.
3. `npm run typecheck`, `npm run check:boundaries`, `npm run lint`, `npm run test:crypto`, and clean `npm run build` all pass with zero errors.
4. Real Headless Chrome E2E (`next start` port `3115`) passes across Vendor A, Customer 1, Worker 1 (role boundary check), and Vendor B (cross-vendor isolation) with `0` console/page errors, `0` horizontal overflow at `1440px`, `768px`, and `360px` Light & Dark, and visual critique of every captured screenshot.
