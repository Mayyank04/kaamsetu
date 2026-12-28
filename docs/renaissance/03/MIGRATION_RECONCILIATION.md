# KAAMSETU 2.0 — Phase 03 Migration Reconciliation & Historical Repair Ledger

**Phase:** Phase 03 — Database Recovery, Migration Reconciliation & RLS  
**Branch:** `upgrade/03-database-integrity`  
**Base Commit SHA:** `b82cad9e350346190a434dcacd4206bc6c0bdf68`  
**Date:** 2026-12-27  
**Execution Engine:** Live PostgreSQL 14.20 (disposable empty & representative upgrade clusters via `scripts/verify-migrations.mjs`)

---

## 1. Executive Summary: Before vs. After

Before Phase 03, the repository contained **48 SQL migrations** that had never been verified end-to-end against an empty PostgreSQL database or a representative legacy upgrade path. Running all 48 migrations verbatim on a fresh disposable PostgreSQL 14.20 instance failed on **5 migrations immediately** (`43 / 48` passing), and repairing the first pass unmasked **3 additional function-signature collisions** plus **1 critical runtime column-drift defect** (`get_rate_limit_status` referencing a non-existent `attempt_count` column) and **2 catastrophic `profiles` PII leaks**.

| Metric | Phase 03 Baseline (Pre-Repair) | Phase 03 Hardened (Post-Repair) | Verification Status |
|---|---|---|---|
| Total SQL migrations | 48 | **49** (`+1` authoritative Phase 03 hardening migration) | **VERIFIED** |
| Empty disposable DB apply (`ON_ERROR_STOP=1`) | **43 / 48 PASS (5 FAILED)** | **49 / 49 PASS (0 FAILED)** | **VERIFIED** |
| Representative Upgrade (`1..36 -> legacy seed -> 37..49`) | Broken at #31, #32, #36, #40, #48 | **49 / 49 PASS, 100% legacy rows preserved & normalized** | **VERIFIED** |
| `public` tables with RLS enabled | 116 / 119 (**3 OFF**) | **120 / 120 (100% ON)** | **VERIFIED** |
| `profiles` public `SELECT USING (true)` PII leaks | **2 migrations** (#36 and #40) | **0 (strict owner-only `auth.uid() = id`)** | **VERIFIED** |
| `SECURITY DEFINER` missing `SET search_path` | **3 functions** | **0 / 15 functions** | **VERIFIED** |
| `SECURITY DEFINER` executable by `PUBLIC` or `anon` | **7 functions** | **0 / 15 functions (`service_role` only)** | **VERIFIED** |
| `get_rate_limit_status(p_key)` live PostgreSQL call | **CRASH (`42703: no field attempt_count`)** | **17 / 17 live rate-limiter scenarios PASS** | **VERIFIED** |
| Database-level zero-commission `CHECK` on `bookings` | Missing (app-only / ledger trigger only) | **`chk_bookings_zero_commission` + trigger active** | **VERIFIED** |
| Storage RLS on `worker-avatars` bucket | **Missing (0 policies)** | **4 owner-folder policies (8 total across both buckets)** | **VERIFIED** |

---

## 2. Root-Cause Catalogue of All 9 Reconciled SQL Defects

Every historical fix was applied **non-destructively and idempotently** (`IF EXISTS`, `ADD COLUMN IF NOT EXISTS`, `DROP FUNCTION IF EXISTS` before changed `RETURNS TABLE` signatures) so existing deployments upgrade without dropping user data.

| # | Migration File | Severity | Exact PostgreSQL / Security Error Observed | Non-Destructive Repair Applied |
|---|---|---|---|---|
| 1 | `20261116000031_phase35_1_addendum_auth_and_otp.sql` | **P1** | `ERROR: relation "public.service_bookings" does not exist` (table is named `public.bookings`) | Wrapped legacy trigger guard inside `IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='service_bookings')` |
| 2 | `20261116000032_phase39_sandbox_account_and_verification_status.sql` | **P1** | `ERROR: cannot change return type of existing function verify_and_consume_otp(text,text)` | Added `DROP FUNCTION IF EXISTS public.verify_and_consume_otp(TEXT, TEXT);` and `SET search_path = public, pg_temp` |
| 3 | `20261117000033_phase39_3_rate_limit_and_otp_infrastructure.sql` | **P1** | `ERROR: cannot change return type of existing function verify_and_consume_otp(text,text)` (unmasked after #32 succeeded) | Added `DROP FUNCTION IF EXISTS public.verify_and_consume_otp(TEXT, TEXT);` |
| 4 | `20261117_master_infrastructure_repair.sql` | **P1** | `ERROR: cannot change return type of existing function verify_and_consume_otp(text,text)` | Added `DROP FUNCTION IF EXISTS public.verify_and_consume_otp(TEXT, TEXT);` |
| 5 | `20261118000001_phase40_root_cause_master_schema.sql` | **P0** | (a) `cannot change return type of check_and_increment_rate_limit(...)` & `get_rate_limit_status(text)`; (b) `handle_new_user()` lacked `SET search_path`; (c) Created `CREATE POLICY ... ON public.profiles FOR SELECT USING (true)` exposing all phone numbers & emails to anonymous callers | Added `DROP FUNCTION IF EXISTS` before both RPCs, pinned `SET search_path = public, pg_temp` on `handle_new_user`, and replaced public `profiles` SELECT policy with `USING (auth.uid() = id)` |
| 6 | `20261122000001_phase45_complete_production_master_schema.sql` | **P0** | (a) `column "district" of relation "service_coverage_areas" does not exist` & `operating_tier` check-constraint conflict with Phase 42 (`20261121000001`); (b) Re-introduced catastrophic `CREATE POLICY "profiles_public_read" ON public.profiles FOR SELECT USING (true)` PII leak | Added `ALTER TABLE public.service_coverage_areas ADD COLUMN IF NOT EXISTS` (`district`, `city`, `pincode_prefix`, `is_dispatch_active`), aligned seed upsert with `zone_code` and `'pilot_verified'`, and removed `profiles_public_read` |
| 7 | `20261125000001_phase51_rate_limit_max_attempt_lockout.sql` | **P1** | `cannot change return type of check_and_increment_rate_limit(text,int,int,int)` (unmasked after #36 succeeded) | Added `DROP FUNCTION IF EXISTS public.check_and_increment_rate_limit(TEXT, INT, INT, INT);` |
| 8 | `20261224000001_project_rebirth_otp_proofs_and_schema_reconcile.sql` | **P1** | `cannot change return type of verify_and_consume_otp(text,text)` | Added `DROP FUNCTION IF EXISTS public.verify_and_consume_otp(TEXT, TEXT);` |
| 9 | **Runtime RPC Drift (Migration 36 -> Migration 49)** | **P0** | Live `test/rate-limiter.test.ts` execution failed with PostgreSQL `42703: record "v_record" has no field "attempt_count"` in `get_rate_limit_status(text)` because `auth_rate_limits` uses column `count` (Migration 06), while Migration 36 overwrote `get_rate_limit_status` referencing `attempt_count` — causing every production OTP verification attempt to fail closed with HTTP 503 | Reconciled `public.get_rate_limit_status(TEXT)` in Migration 49 to return `(allowed BOOLEAN, current_count INT, remaining_seconds INT, is_blocked BOOLEAN)` reading `v_record.count`, synced `src/types/database.types.ts`, and added permanent live PostgreSQL check `T11` |

---

## 3. New Authoritative Phase 03 Hardening Migration (`#49`)

File: `supabase/migrations/20261227000001_phase03_database_integrity_and_rls_hardening.sql`

Summary of guarantees enforced idempotently on both empty and upgraded schemas:
1. **Canonical Identity & 6-Role Enum:** Reconciles `public.app_role` (`worker`, `customer`, `contractor`, `admin`, `institution`, `vendor`), nullable `email`, `email_verified`, and `phone_e164`.
2. **Continuous Phone Normalization & Uniqueness:** Creates pure `IMMUTABLE` function `public.normalize_phone_to_e164(TEXT)` + `BEFORE INSERT OR UPDATE` trigger `trg_normalize_profile_identity` + unique partial indexes `idx_profiles_phone_e164_unique` (blocking formatted duplicates across roles) and `idx_profiles_email_lower_unique` (allowing unlimited `NULL` emails while enforcing case-insensitive uniqueness on non-null emails).
3. **Orphan-Free Auth Trigger:** Reconciles single authoritative `on_auth_user_created` -> `handle_new_user()` trigger that blocks self-escalation to `admin` via signup metadata and supports optional email.
4. **Atomic Verification-Proof Replay & Rate-Limiter RPCs:** Adds `public.consume_verification_proof(p_jti, p_phone_hash, p_expires_at)` with `ON CONFLICT (jti) DO NOTHING` and automatic >1h expired-row pruning; reconciles `public.get_rate_limit_status(p_key)` against `auth_rate_limits.count`.
5. **100% RLS Coverage & `profiles` PII Lockdown:** Drops all permissive `SELECT` policies on `public.profiles`, locks `SELECT`/`INSERT`/`UPDATE` to `auth.uid() = id`, preserves non-PII `public.public_worker_profiles` view, adds explicit RLS policies to `service_coverage_areas`, `supported_languages`, `contractor_jobs`, and default-deny on `phone_uniqueness_audit`, plus a safety-net `ALTER TABLE ... ENABLE ROW LEVEL SECURITY` sweep across `public`.
6. **Storage RLS Parity:** Ensures both `portfolio-images` and `worker-avatars` buckets exist and enforces strict `(storage.foldername(name))[1] = auth.uid()::text` folder ownership across `INSERT`, `UPDATE`, `DELETE` on both buckets (`8` total policies).
7. **Universal `SECURITY DEFINER` Hardening:** Dynamically pins `SET search_path = public, pg_temp` and revokes `EXECUTE` from `PUBLIC, anon, authenticated` (granting exclusively to `service_role`) on all 15 `SECURITY DEFINER` functions in `public`.
8. **Zero-Commission & Booking Lifecycle Constraints:** Enforces `CHECK (platform_commission_amount = 0.00)`, `CHECK (estimated_cost > 0)`, `CHECK (final_cost >= 0)`, UUID-derived default `booking_reference`, anti-self-booking trigger check, and strict booking status transition state machine (`requested -> confirmed -> in_progress -> completed`).
9. **Anti-Privilege-Escalation Lock:** Extends `prevent_profile_privilege_escalation()` to protect `role`, `is_verified`, `phone_verified`, `phone_verification_status`, `email_verified`, and `account_status` against authenticated client tampering.
10. **Critical Indexes:** Adds targeted B-tree indexes across `bookings`, `worker_profiles`, `contractor_organizations`, `institutions`, and `vendors`.

---

## 4. Complete 49-Migration Reconciliation Inventory

| # | Migration File | Baseline Empty-DB | Phase 03 Empty-DB | Phase 03 Upgrade-DB | Action Taken |
|---|---|---|---|---|---|
| 01 | `20261114000001_initial_schema.sql` | PASS | **PASS** | **PASS** (legacy) | Unchanged |
| 02 | `20261114000002_row_level_security.sql` | PASS | **PASS** | **PASS** (legacy) | Unchanged |
| 03 | `20261114000003_storage_and_worker_controls.sql` | PASS | **PASS** | **PASS** (legacy) | Unchanged |
| 04 | `20261114000004_security_hardening.sql` | PASS | **PASS** | **PASS** (legacy) | Unchanged |
| 05 | `20261114000005_rls_security_reinforcement.sql` | PASS | **PASS** | **PASS** (legacy) | Unchanged |
| 06 | `20261114000006_persistent_rate_limiter_and_security_hardening.sql` | PASS | **PASS** | **PASS** (legacy) | Unchanged |
| 07 | `20261114000007_contractor_and_institutional_platform.sql` | PASS | **PASS** | **PASS** (legacy) | Unchanged |
| 08 | `20261114000008_commercial_launch_and_workforce_consent.sql` | PASS | **PASS** | **PASS** (legacy) | Unchanged |
| 09 | `20261114000009_production_operations_crm_and_webhooks.sql` | PASS | **PASS** | **PASS** (legacy) | Unchanged |
| 10 | `20261114000010_scale_multi_cohort_and_retention.sql` | PASS | **PASS** | **PASS** (legacy) | Unchanged |
| 11 | `20261114000011_national_multi_region_network.sql` | PASS | **PASS** | **PASS** (legacy) | Unchanged |
| 12 | `20261114000012_interstate_expansion_and_ecosystem.sql` | PASS | **PASS** | **PASS** (legacy) | Unchanged |
| 13 | `20261114000013_national_network_readiness.sql` | PASS | **PASS** | **PASS** (legacy) | Unchanged |
| 14 | `20261115000014_national_operations_scale.sql` | PASS | **PASS** | **PASS** (legacy) | Unchanged |
| 15 | `20261115000015_operational_proof_and_trust.sql` | PASS | **PASS** | **PASS** (legacy) | Unchanged |
| 16 | `20261115000016_verified_regional_growth.sql` | PASS | **PASS** | **PASS** (legacy) | Unchanged |
| 17 | `20261115000017_independent_verification_and_scale.sql` | PASS | **PASS** | **PASS** (legacy) | Unchanged |
| 18 | `20261115000018_national_ecosystem_and_responsible_finance.sql` | PASS | **PASS** | **PASS** (legacy) | Unchanged |
| 19 | `20261115000019_live_ecosystem_and_regional_activation.sql` | PASS | **PASS** | **PASS** (legacy) | Unchanged |
| 20 | `20261115000020_evidence_registry_and_outcome_verification.sql` | PASS | **PASS** | **PASS** (legacy) | Unchanged |
| 21 | `20261115000021_evidence_registry_v2_and_attestation.sql` | PASS | **PASS** | **PASS** (legacy) | Unchanged |
| 22 | `20261115000022_verified_regional_operations_and_ratification.sql` | PASS | **PASS** | **PASS** (legacy) | Unchanged |
| 23 | `20261115000023_independent_regional_assurance_and_audit.sql` | PASS | **PASS** | **PASS** (legacy) | Unchanged |
| 24 | `20261115000024_production_transition_and_institutional_execution.sql` | PASS | **PASS** | **PASS** (legacy) | Unchanged |
| 25 | `20261115000025_institutional_gate_closure_and_impact_replication.sql` | PASS | **PASS** | **PASS** (legacy) | Unchanged |
| 26 | `20261115000026_temporal_integrity_and_blocker_state_machine.sql` | PASS | **PASS** | **PASS** (legacy) | Unchanged |
| 27 | `20261115000027_w3c_credentials_and_dpdp_consent_enforcement.sql` | PASS | **PASS** | **PASS** (legacy) | Unchanged |
| 28 | `20261115000028_audit_hash_chaining_and_payout_disputes.sql` | PASS | **PASS** | **PASS** (legacy) | Unchanged |
| 29 | `20261115000029_independent_audit_attestations_and_dispute_appeals.sql` | PASS | **PASS** | **PASS** (legacy) | Unchanged |
| 30 | `20261116000030_phase35_1_security_and_financial_integrity.sql` | PASS | **PASS** | **PASS** (legacy) | Unchanged |
| 31 | `20261116000031_phase35_1_addendum_auth_and_otp.sql` | **FAIL** | **PASS** | **PASS** (legacy) | Repaired (`service_bookings` guard) |
| 32 | `20261116000032_phase39_sandbox_account_and_verification_status.sql` | **FAIL** | **PASS** | **PASS** (legacy) | Repaired (`DROP FUNCTION` + `search_path`) |
| 33 | `20261117000033_phase39_3_rate_limit_and_otp_infrastructure.sql` | PASS* | **PASS** | **PASS** (legacy) | Repaired (`DROP FUNCTION` before OTP RPC) |
| 34 | `20261117000034_phase39_4_account_lifecycle_and_persistence.sql` | PASS | **PASS** | **PASS** (legacy) | Unchanged |
| 35 | `20261117_master_infrastructure_repair.sql` | PASS* | **PASS** | **PASS** (legacy) | Repaired (`DROP FUNCTION` before OTP RPC) |
| 36 | `20261118000001_phase40_root_cause_master_schema.sql` | **FAIL** | **PASS** | **PASS** (legacy) | Repaired (`DROP FUNCTION`, `search_path`, closed PII policy) |
| 37 | `20261118_direct_registration_no_otp.sql` | PASS | **PASS** | **PASS** (upgrade) | Unchanged |
| 38 | `20261121000001_phase42_india_wide_expansion_schema.sql` | PASS | **PASS** | **PASS** (upgrade) | Unchanged |
| 39 | `20261121000002_phase44_small_vendor_and_universal_access.sql` | PASS | **PASS** | **PASS** (upgrade) | Unchanged |
| 40 | `20261122000001_phase45_complete_production_master_schema.sql` | **FAIL** | **PASS** | **PASS** (upgrade) | Repaired (`service_coverage_areas` columns/tier + removed `profiles_public_read`) |
| 41 | `20261122000002_phase45_multilingual_vendor_ecosystem.sql` | PASS | **PASS** | **PASS** (upgrade) | Unchanged |
| 42 | `20261122000003_phase46_universal_translation_ecosystem.sql` | PASS | **PASS** | **PASS** (upgrade) | Unchanged |
| 43 | `20261122000004_phase47_product_experience_excellence.sql` | PASS | **PASS** | **PASS** (upgrade) | Unchanged |
| 44 | `20261123000001_phase48_app_role_vendor_and_otp_schema.sql` | PASS | **PASS** | **PASS** (upgrade) | Unchanged |
| 45 | `20261125000001_phase51_rate_limit_max_attempt_lockout.sql` | PASS* | **PASS** | **PASS** (upgrade) | Repaired (`DROP FUNCTION` before rate-limit RPC) |
| 46 | `20261126000001_phase53_unique_phone_and_optional_email.sql` | PASS | **PASS** | **PASS** (upgrade) | Unchanged |
| 47 | `20261127000001_phase54_marketplace_and_phone_identity.sql` | PASS | **PASS** | **PASS** (upgrade) | Unchanged |
| 48 | `20261224000001_project_rebirth_otp_proofs_and_schema_reconcile.sql` | **FAIL** | **PASS** | **PASS** (upgrade) | Repaired (`DROP FUNCTION` before OTP RPC) |
| 49 | `20261227000001_phase03_database_integrity_and_rls_hardening.sql` | N/A (new) | **PASS** | **PASS** (upgrade) | **NEW Phase 03 authoritative hardening migration** |

*\*Note: Migrations 33, 35, and 45 initially passed only because earlier failures in #32 and #36 prevented conflicting function signatures from existing; once #32 and #36 succeeded, #33, #35, and #45 failed until repaired with `DROP FUNCTION IF EXISTS`.*
