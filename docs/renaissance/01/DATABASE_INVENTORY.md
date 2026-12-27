# KAAMSETU 2.0 — Phase 01: Complete Database, Migration, RLS & Storage Inventory

**Audit Date:** 2026-12-27  
**Branch:** `upgrade/01-independent-baseline-audit`  
**Base Commit:** `b75690a530343c06ceb4b9a46105ce80ec028f48`  
**Live Database Runtime Verification Status:** **BLOCKED** — Configured Supabase host `anwppwjlismjyovbyfmb.supabase.co` returns DNS `NXDOMAIN` (`fetch failed`). All inventory counts below are **VERIFIED** statically from the 48 SQL migration files in `supabase/migrations/`.

---

## 1. Executive Summary

| Asset Type | Count in Repo SQL | Notes |
|---|---|---|
| SQL Migration Files | **48** | Chronological `20261114000001` through `20261224000001` (reconciles stale "31 migrations" claim in `ARCHITECTURE.md`) |
| Declared Tables | **120** | **118** have `ENABLE ROW LEVEL SECURITY`; **2** lack RLS (`service_coverage_areas`, `supported_languages`) |
| RLS Policies (`CREATE POLICY`) | **271** | Static count across migrations; live runtime enforcement is **BLOCKED** until Supabase is restored |
| PostgreSQL Functions / RPCs | **26** | Includes atomic rate-limit, OTP consume, zero-commission, and immutability trigger functions |
| Database Triggers | **15** | Enforces immutability, zero-commission, booking transitions, and profile anti-escalation |
| Storage Buckets | **1** | `portfolio-images` (configured in `20261114000003_storage_and_worker_controls.sql`) |

---

## 2. Deep Audit of Latest Migration (`20261224000001_project_rebirth_otp_proofs_and_schema_reconcile.sql`)

Inspected line-by-line:
1. **`public.consumed_verification_proofs` (VERIFIED IN SQL, UNAPPLIED/UNVERIFIED ON LIVE DB):**
   - Creates table `(jti TEXT PRIMARY KEY, phone_hash TEXT NOT NULL, consumed_at TIMESTAMPTZ, expires_at TIMESTAMPTZ)` with index on `expires_at`, RLS enabled, and strict `service_role` policy.
   - **Finding DB-01 (P1):** No scheduled cleanup/purge job or `DELETE` TTL trigger exists for expired rows in `consumed_verification_proofs`; table will grow unbounded in production.
   - **Finding DB-02 (P0 — Coupled with Application Code):** `src/lib/auth/otp-service.ts:388-395` silently swallows non-23505 errors when inserting into `consumed_verification_proofs`, defeating multi-instance replay protection if this migration is not applied.
2. **`public.bookings.platform_commission_amount` Reconciliation:**
   - Adds column `ADD COLUMN IF NOT EXISTS platform_commission_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00`.
   - **Finding DB-03 (P1):** Does **NOT** enforce `CHECK (platform_commission_amount = 0.00)` on `bookings` if the table was created by an older migration without the constraint.
3. **`public.otp_challenges` & `public.profiles` Indexes:**
   - Reconciles `otp_challenges`, `profiles.email_verified`, `profiles.phone_verification_status`, and partial unique index on normalized phone numbers.
   - **Finding DB-04 (P2):** Duplicate phone numbers in pre-existing production databases (if any exist once restored) must be audited prior to creating unique indexes; migration should remain idempotent and non-destructive.
4. **Migration Naming Ordering Anomaly (Finding DB-05 — P2):**
   - Two files use 8-digit dates instead of 14-digit timestamps: `20261117_master_infrastructure_repair.sql` and `20261118_direct_registration_no_otp.sql`. Supabase CLI `supabase db push` expects strict numeric timestamp prefixes and may sort `20261117_` unexpectedly relative to `20261117000033_`!
5. **Code-to-Schema Column Mismatch (Finding DB-06 — P1):**
   - `src/app/api/worker/opportunities/route.ts:44-48` reads `wp.operating_city`, `wp.experience_years`, and `occupations.title_en`. Actual schema columns in `worker_profiles` and `occupations` are `city`, `years_experience`, and `name`.
   - `src/lib/supabase/db/profiles.ts:272-383` ignores `categorySlug`, `subcategory`, `phoneVerificationStatus`, and `skill` filters in the live Supabase query branch (only applied in mock/demo helper!).

---

## 3. Tables Without Row-Level Security (2 of 120)

| Table | First Created In | Risk Assessment | Recommendation |
|---|---|---|---|
| `service_coverage_areas` | `20261121000001_phase42_india_wide_expansion_schema.sql` | P3 — Public geo reference table, but without RLS any authenticated role with default grants could potentially write if privileges are misconfigured | Enable RLS with explicit `SELECT`-only public policy and `service_role` write policy (Phase 02) |
| `supported_languages` | `20261122000002_phase45_multilingual_vendor_ecosystem.sql` | P3 — Public language registry without explicit RLS | Enable RLS with explicit `SELECT`-only public policy and `service_role` write policy (Phase 02) |

---

## 4. Complete List of All 48 SQL Migrations

| # | Migration File |
|---|---|
| 1 | `supabase/migrations/20261114000001_initial_schema.sql` |
| 2 | `supabase/migrations/20261114000002_row_level_security.sql` |
| 3 | `supabase/migrations/20261114000003_storage_and_worker_controls.sql` |
| 4 | `supabase/migrations/20261114000004_security_hardening.sql` |
| 5 | `supabase/migrations/20261114000005_rls_security_reinforcement.sql` |
| 6 | `supabase/migrations/20261114000006_persistent_rate_limiter_and_security_hardening.sql` |
| 7 | `supabase/migrations/20261114000007_contractor_and_institutional_platform.sql` |
| 8 | `supabase/migrations/20261114000008_commercial_launch_and_workforce_consent.sql` |
| 9 | `supabase/migrations/20261114000009_production_operations_crm_and_webhooks.sql` |
| 10 | `supabase/migrations/20261114000010_scale_multi_cohort_and_retention.sql` |
| 11 | `supabase/migrations/20261114000011_national_multi_region_network.sql` |
| 12 | `supabase/migrations/20261114000012_interstate_expansion_and_ecosystem.sql` |
| 13 | `supabase/migrations/20261114000013_national_network_readiness.sql` |
| 14 | `supabase/migrations/20261115000014_national_operations_scale.sql` |
| 15 | `supabase/migrations/20261115000015_operational_proof_and_trust.sql` |
| 16 | `supabase/migrations/20261115000016_verified_regional_growth.sql` |
| 17 | `supabase/migrations/20261115000017_independent_verification_and_scale.sql` |
| 18 | `supabase/migrations/20261115000018_national_ecosystem_and_responsible_finance.sql` |
| 19 | `supabase/migrations/20261115000019_live_ecosystem_and_regional_activation.sql` |
| 20 | `supabase/migrations/20261115000020_evidence_registry_and_outcome_verification.sql` |
| 21 | `supabase/migrations/20261115000021_evidence_registry_v2_and_attestation.sql` |
| 22 | `supabase/migrations/20261115000022_verified_regional_operations_and_ratification.sql` |
| 23 | `supabase/migrations/20261115000023_independent_regional_assurance_and_audit.sql` |
| 24 | `supabase/migrations/20261115000024_production_transition_and_institutional_execution.sql` |
| 25 | `supabase/migrations/20261115000025_institutional_gate_closure_and_impact_replication.sql` |
| 26 | `supabase/migrations/20261115000026_temporal_integrity_and_blocker_state_machine.sql` |
| 27 | `supabase/migrations/20261115000027_w3c_credentials_and_dpdp_consent_enforcement.sql` |
| 28 | `supabase/migrations/20261115000028_audit_hash_chaining_and_payout_disputes.sql` |
| 29 | `supabase/migrations/20261115000029_independent_audit_attestations_and_dispute_appeals.sql` |
| 30 | `supabase/migrations/20261116000030_phase35_1_security_and_financial_integrity.sql` |
| 31 | `supabase/migrations/20261116000031_phase35_1_addendum_auth_and_otp.sql` |
| 32 | `supabase/migrations/20261116000032_phase39_sandbox_account_and_verification_status.sql` |
| 33 | `supabase/migrations/20261117000033_phase39_3_rate_limit_and_otp_infrastructure.sql` |
| 34 | `supabase/migrations/20261117000034_phase39_4_account_lifecycle_and_persistence.sql` |
| 35 | `supabase/migrations/20261117_master_infrastructure_repair.sql` |
| 36 | `supabase/migrations/20261118000001_phase40_root_cause_master_schema.sql` |
| 37 | `supabase/migrations/20261118_direct_registration_no_otp.sql` |
| 38 | `supabase/migrations/20261121000001_phase42_india_wide_expansion_schema.sql` |
| 39 | `supabase/migrations/20261121000002_phase44_small_vendor_and_universal_access.sql` |
| 40 | `supabase/migrations/20261122000001_phase45_complete_production_master_schema.sql` |
| 41 | `supabase/migrations/20261122000002_phase45_multilingual_vendor_ecosystem.sql` |
| 42 | `supabase/migrations/20261122000003_phase46_universal_translation_ecosystem.sql` |
| 43 | `supabase/migrations/20261122000004_phase47_product_experience_excellence.sql` |
| 44 | `supabase/migrations/20261123000001_phase48_app_role_vendor_and_otp_schema.sql` |
| 45 | `supabase/migrations/20261125000001_phase51_rate_limit_max_attempt_lockout.sql` |
| 46 | `supabase/migrations/20261126000001_phase53_unique_phone_and_optional_email.sql` |
| 47 | `supabase/migrations/20261127000001_phase54_marketplace_and_phone_identity.sql` |
| 48 | `supabase/migrations/20261224000001_project_rebirth_otp_proofs_and_schema_reconcile.sql` |

---

## 5. Complete List of All 26 PostgreSQL Functions / RPCs

| # | Function / RPC Name | Defined / Redefined In Migration(s) |
|---|---|---|
| 1 | `check_and_increment_rate_limit` | `20261114000005_rls_security_reinforcement.sql`, `20261114000006_persistent_rate_limiter_and_security_hardening.sql`, `20261117000033_phase39_3_rate_limit_and_otp_infrastructure.sql`, `20261117_master_infrastructure_repair.sql`, `20261118000001_phase40_root_cause_master_schema.sql`, `20261125000001_phase51_rate_limit_max_attempt_lockout.sql` |
| 2 | `check_worker_booking_eligibility` | `20261116000031_phase35_1_addendum_auth_and_otp.sql` |
| 3 | `clear_rate_limit` | `20261114000006_persistent_rate_limiter_and_security_hardening.sql` |
| 4 | `enforce_appeal_non_retaliation` | `20261115000029_independent_audit_attestations_and_dispute_appeals.sql` |
| 5 | `enforce_attestation_evidence_immutability` | `20261115000029_independent_audit_attestations_and_dispute_appeals.sql` |
| 6 | `enforce_blocker_audit_log_immutability` | `20261115000026_temporal_integrity_and_blocker_state_machine.sql` |
| 7 | `enforce_checkpoint_immutability` | `20261115000028_audit_hash_chaining_and_payout_disputes.sql` |
| 8 | `enforce_consent_audit_immutability` | `20261115000027_w3c_credentials_and_dpdp_consent_enforcement.sql` |
| 9 | `enforce_dispute_audit_immutability` | `20261115000028_audit_hash_chaining_and_payout_disputes.sql` |
| 10 | `enforce_dr_log_immutability` | `20261115000029_independent_audit_attestations_and_dispute_appeals.sql` |
| 11 | `enforce_phase46_zero_commission` | `20261122000003_phase46_universal_translation_ecosystem.sql` |
| 12 | `enforce_work_record_integrity` | `20261114000005_rls_security_reinforcement.sql`, `20261114000006_persistent_rate_limiter_and_security_hardening.sql` |
| 13 | `fn_prevent_ledger_clawback_and_commission` | `20261116000030_phase35_1_security_and_financial_integrity.sql` |
| 14 | `fn_prevent_payout_tampering` | `20261116000030_phase35_1_security_and_financial_integrity.sql` |
| 15 | `generate_worker_profile_slug` | `20261114000001_initial_schema.sql` |
| 16 | `get_rate_limit_status` | `20261114000006_persistent_rate_limiter_and_security_hardening.sql`, `20261117_master_infrastructure_repair.sql`, `20261118000001_phase40_root_cause_master_schema.sql` |
| 17 | `guard_payout_dispute_closure` | `20261115000028_audit_hash_chaining_and_payout_disputes.sql` |
| 18 | `handle_new_auth_user` | `20261114000001_initial_schema.sql`, `20261114000006_persistent_rate_limiter_and_security_hardening.sql` |
| 19 | `handle_new_user` | `20261118000001_phase40_root_cause_master_schema.sql` |
| 20 | `handle_updated_at` | `20261114000001_initial_schema.sql` |
| 21 | `prevent_profile_privilege_escalation` | `20261114000005_rls_security_reinforcement.sql`, `20261114000006_persistent_rate_limiter_and_security_hardening.sql` |
| 22 | `register_direct_user_account` | `20261118_direct_registration_no_otp.sql` |
| 23 | `register_user_account` | `20261117000034_phase39_4_account_lifecycle_and_persistence.sql`, `20261117_master_infrastructure_repair.sql` |
| 24 | `validate_blocker_lifecycle_transition` | `20261115000027_w3c_credentials_and_dpdp_consent_enforcement.sql` |
| 25 | `validate_booking_status_transition` | `20261114000004_security_hardening.sql`, `20261114000005_rls_security_reinforcement.sql`, `20261114000006_persistent_rate_limiter_and_security_hardening.sql` |
| 26 | `verify_and_consume_otp` | `20261116000031_phase35_1_addendum_auth_and_otp.sql`, `20261116000032_phase39_sandbox_account_and_verification_status.sql`, `20261117000033_phase39_3_rate_limit_and_otp_infrastructure.sql`, `20261117_master_infrastructure_repair.sql`, `20261224000001_project_rebirth_otp_proofs_and_schema_reconcile.sql` |

---

## 6. Complete List of All 15 Database Triggers

| # | Trigger Name | Target Table | Migration |
|---|---|---|---|
| 1 | `trg_validate_booking_status` | `bookings` | `20261114000004_security_hardening.sql` |
| 2 | `trg_prevent_profile_privilege_escalation` | `profiles` | `20261114000005_rls_security_reinforcement.sql` |
| 3 | `trg_enforce_work_record_integrity` | `work_records` | `20261114000005_rls_security_reinforcement.sql` |
| 4 | `trg_blocker_audit_immutability` | `institutional_blocker_transition_audit_logs` | `20261115000026_temporal_integrity_and_blocker_state_machine.sql` |
| 5 | `trg_consent_audit_immutability` | `worker_consent_audit_events` | `20261115000027_w3c_credentials_and_dpdp_consent_enforcement.sql` |
| 6 | `trg_audit_checkpoint_immutability` | `audit_chain_checkpoints` | `20261115000028_audit_hash_chaining_and_payout_disputes.sql` |
| 7 | `trg_payout_dispute_closure_guard` | `worker_payout_dispute_records` | `20261115000028_audit_hash_chaining_and_payout_disputes.sql` |
| 8 | `trg_dispute_audit_immutability` | `worker_payout_dispute_events` | `20261115000028_audit_hash_chaining_and_payout_disputes.sql` |
| 9 | `trg_audit_attestation_immutability` | `independent_audit_attestations` | `20261115000029_independent_audit_attestations_and_dispute_appeals.sql` |
| 10 | `trg_dispute_appeal_non_retaliation` | `worker_dispute_appeals` | `20261115000029_independent_audit_attestations_and_dispute_appeals.sql` |
| 11 | `trg_dr_log_immutability` | `production_dr_execution_log` | `20261115000029_independent_audit_attestations_and_dispute_appeals.sql` |
| 12 | `trg_prevent_ledger_clawback` | `payment_records_ledger` | `20261116000030_phase35_1_security_and_financial_integrity.sql` |
| 13 | `trg_prevent_payout_tampering` | `worker_payout_confirmations` | `20261116000030_phase35_1_security_and_financial_integrity.sql` |
| 14 | `trg_check_worker_booking_eligibility` | `service_bookings` | `20261116000031_phase35_1_addendum_auth_and_otp.sql` |
| 15 | `on_auth_user_created` | `auth` | `20261118000001_phase40_root_cause_master_schema.sql` |

---

## 7. Complete Inventory of All 120 Declared Tables

| # | Table Name | RLS Enabled in SQL | Migration(s) |
|---|---|---|---|
| 1 | `abuse_reports` | Yes | `20261114000007_contractor_and_institutional_platform.sql` |
| 2 | `analytics_provenance_events` | Yes | `20261115000016_verified_regional_growth.sql` |
| 3 | `audit_chain_checkpoints` | Yes | `20261115000028_audit_hash_chaining_and_payout_disputes.sql` |
| 4 | `audit_evidence_review_events` | Yes | `20261115000023_independent_regional_assurance_and_audit.sql` |
| 5 | `auth_rate_limits` | Yes | `20261114000005_rls_security_reinforcement.sql`, `20261114000006_persistent_rate_limiter_and_security_hardening.sql`, `20261117000033_phase39_3_rate_limit_and_otp_infrastructure.sql`, `20261117_master_infrastructure_repair.sql`, `20261118000001_phase40_root_cause_master_schema.sql` |
| 6 | `bookings` | Yes | `20261114000001_initial_schema.sql`, `20261122000001_phase45_complete_production_master_schema.sql` |
| 7 | `business_categories` | Yes | `20261122000002_phase45_multilingual_vendor_ecosystem.sql` |
| 8 | `business_subcategories` | Yes | `20261122000002_phase45_multilingual_vendor_ecosystem.sql` |
| 9 | `class_a_readiness_audits` | Yes | `20261115000024_production_transition_and_institutional_execution.sql` |
| 10 | `cohort_participants` | Yes | `20261114000007_contractor_and_institutional_platform.sql` |
| 11 | `cohort_trainee_progress` | Yes | `20261114000008_commercial_launch_and_workforce_consent.sql` |
| 12 | `consumed_verification_proofs` | Yes | `20261224000001_project_rebirth_otp_proofs_and_schema_reconcile.sql` |
| 13 | `contractor_customer_health` | Yes | `20261114000010_scale_multi_cohort_and_retention.sql` |
| 14 | `contractor_customer_success_events` | Yes | `20261115000016_verified_regional_growth.sql` |
| 15 | `contractor_jobs` | Yes | `20261122000001_phase45_complete_production_master_schema.sql` |
| 16 | `contractor_organizations` | Yes | `20261114000007_contractor_and_institutional_platform.sql`, `20261117000034_phase39_4_account_lifecycle_and_persistence.sql`, `20261117_master_infrastructure_repair.sql`, `20261118000001_phase40_root_cause_master_schema.sql` |
| 17 | `contractor_projects` | Yes | `20261114000007_contractor_and_institutional_platform.sql` |
| 18 | `contractor_team_members` | Yes | `20261114000010_scale_multi_cohort_and_retention.sql` |
| 19 | `contractor_workforce` | Yes | `20261114000007_contractor_and_institutional_platform.sql` |
| 20 | `credential_registry` | Yes | `20261114000005_rls_security_reinforcement.sql`, `20261122000001_phase45_complete_production_master_schema.sql` |
| 21 | `crm_contractor_leads` | Yes | `20261114000009_production_operations_crm_and_webhooks.sql` |
| 22 | `cross_region_project_staffing` | Yes | `20261114000013_national_network_readiness.sql` |
| 23 | `custom_localities` | Yes | `20261121000001_phase42_india_wide_expansion_schema.sql`, `20261122000001_phase45_complete_production_master_schema.sql` |
| 24 | `customer_recent_searches` | Yes | `20261122000004_phase47_product_experience_excellence.sql` |
| 25 | `enterprise_pilot_authorizations` | Yes | `20261115000024_production_transition_and_institutional_execution.sql` |
| 26 | `enterprise_pilot_engagements` | Yes | `20261115000019_live_ecosystem_and_regional_activation.sql` |
| 27 | `enterprise_sync_logs` | Yes | `20261115000018_national_ecosystem_and_responsible_finance.sql` |
| 28 | `evidence_attestation_events` | Yes | `20261115000021_evidence_registry_v2_and_attestation.sql` |
| 29 | `evidence_registry_records` | Yes | `20261115000020_evidence_registry_and_outcome_verification.sql` |
| 30 | `external_ecosystem_transactions` | Yes | `20261115000018_national_ecosystem_and_responsible_finance.sql` |
| 31 | `financial_gst_ledger` | Yes | `20261115000014_national_operations_scale.sql` |
| 32 | `financial_reconciliation_exceptions` | Yes | `20261115000015_operational_proof_and_trust.sql` |
| 33 | `identity_access_audit_logs` | Yes | `20261114000011_national_multi_region_network.sql` |
| 34 | `independent_audit_attestations` | Yes | `20261115000029_independent_audit_attestations_and_dispute_appeals.sql` |
| 35 | `institution_audit_logs` | Yes | `20261114000008_commercial_launch_and_workforce_consent.sql` |
| 36 | `institution_authorized_signatories` | Yes | `20261115000014_national_operations_scale.sql` |
| 37 | `institutional_blocker_evaluations` | Yes | `20261115000025_institutional_gate_closure_and_impact_replication.sql` |
| 38 | `institutional_blocker_transition_audit_logs` | Yes | `20261115000026_temporal_integrity_and_blocker_state_machine.sql` |
| 39 | `institutional_cohorts` | Yes | `20261114000007_contractor_and_institutional_platform.sql` |
| 40 | `institutional_credentials` | Yes | `20261114000012_interstate_expansion_and_ecosystem.sql` |
| 41 | `institutional_instrument_reviews` | Yes | `20261115000023_independent_regional_assurance_and_audit.sql` |
| 42 | `institutional_onboarding_lifecycle` | Yes | `20261115000016_verified_regional_growth.sql` |
| 43 | `institutional_partner_api_keys` | Yes | `20261114000012_interstate_expansion_and_ecosystem.sql` |
| 44 | `institutional_ratification_records` | Yes | `20261115000022_verified_regional_operations_and_ratification.sql` |
| 45 | `institutions` | Yes | `20261114000007_contractor_and_institutional_platform.sql` |
| 46 | `live_ecosystem_participants` | Yes | `20261115000019_live_ecosystem_and_regional_activation.sql` |
| 47 | `metric_evidence_records` | Yes | `20261115000017_independent_verification_and_scale.sql` |
| 48 | `occupations` | Yes | `20261114000001_initial_schema.sql`, `20261118000001_phase40_root_cause_master_schema.sql`, `20261122000001_phase45_complete_production_master_schema.sql` |
| 49 | `offline_verification_logs` | Yes | `20261114000013_national_network_readiness.sql` |
| 50 | `operational_claim_reconciliations` | Yes | `20261115000023_independent_regional_assurance_and_audit.sql` |
| 51 | `operational_incidents_lifecycle` | Yes | `20261115000015_operational_proof_and_trust.sql` |
| 52 | `operational_regions` | Yes | `20261114000011_national_multi_region_network.sql` |
| 53 | `opportunity_feedback_reports` | Yes | `20261114000012_interstate_expansion_and_ecosystem.sql` |
| 54 | `otp_challenges` | Yes | `20261116000031_phase35_1_addendum_auth_and_otp.sql`, `20261117000033_phase39_3_rate_limit_and_otp_infrastructure.sql`, `20261117_master_infrastructure_repair.sql`, `20261118000001_phase40_root_cause_master_schema.sql`, `20261224000001_project_rebirth_otp_proofs_and_schema_reconcile.sql` |
| 55 | `partner_crm_records` | Yes | `20261114000011_national_multi_region_network.sql` |
| 56 | `payment_records_ledger` | Yes | `20261114000013_national_network_readiness.sql` |
| 57 | `payment_webhook_events` | Yes | `20261114000009_production_operations_crm_and_webhooks.sql` |
| 58 | `phone_uniqueness_audit` | Yes | `20261126000001_phase53_unique_phone_and_optional_email.sql` |
| 59 | `portfolio` | Yes | `20261114000001_initial_schema.sql` |
| 60 | `production_dr_execution_log` | Yes | `20261115000029_independent_audit_attestations_and_dispute_appeals.sql` |
| 61 | `production_release_manifests` | Yes | `20261115000024_production_transition_and_institutional_execution.sql` |
| 62 | `profile_corrections` | Yes | `20261114000007_contractor_and_institutional_platform.sql` |
| 63 | `profiles` | Yes | `20261114000001_initial_schema.sql`, `20261117_master_infrastructure_repair.sql`, `20261118000001_phase40_root_cause_master_schema.sql`, `20261122000001_phase45_complete_production_master_schema.sql` |
| 64 | `project_crew_assignments` | Yes | `20261114000010_scale_multi_cohort_and_retention.sql` |
| 65 | `regional_administrators` | Yes | `20261114000011_national_multi_region_network.sql` |
| 66 | `regional_dual_approvals` | Yes | `20261115000015_operational_proof_and_trust.sql` |
| 67 | `regional_expansion_readiness` | Yes | `20261114000010_scale_multi_cohort_and_retention.sql` |
| 68 | `regional_launch_milestones` | Yes | `20261115000014_national_operations_scale.sql` |
| 69 | `regional_launch_transitions` | Yes | `20261114000013_national_network_readiness.sql` |
| 70 | `regional_market_evaluations` | Yes | `20261115000022_verified_regional_operations_and_ratification.sql` |
| 71 | `regional_network_liquidity_snapshots` | Yes | `20261115000016_verified_regional_growth.sql` |
| 72 | `regional_operating_reviews` | Yes | `20261115000023_independent_regional_assurance_and_audit.sql` |
| 73 | `regional_operational_incidents` | Yes | `20261115000014_national_operations_scale.sql` |
| 74 | `regional_operational_scorecards` | Yes | `20261115000015_operational_proof_and_trust.sql` |
| 75 | `regional_service_telemetry` | Yes | `20261115000014_national_operations_scale.sql` |
| 76 | `review_moderation_appeals` | Yes | `20261115000015_operational_proof_and_trust.sql` |
| 77 | `reviews` | Yes | `20261114000001_initial_schema.sql`, `20261122000001_phase45_complete_production_master_schema.sql` |
| 78 | `service_coverage_areas` | **NO** | `20261121000001_phase42_india_wide_expansion_schema.sql`, `20261122000001_phase45_complete_production_master_schema.sql` |
| 79 | `skills` | Yes | `20261114000001_initial_schema.sql`, `20261118000001_phase40_root_cause_master_schema.sql`, `20261122000001_phase45_complete_production_master_schema.sql` |
| 80 | `skills_gap_recommendations` | Yes | `20261114000011_national_multi_region_network.sql` |
| 81 | `state_launch_gate_evaluations` | Yes | `20261115000017_independent_verification_and_scale.sql` |
| 82 | `subscription_orders` | Yes | `20261114000008_commercial_launch_and_workforce_consent.sql` |
| 83 | `supported_languages` | **NO** | `20261122000002_phase45_multilingual_vendor_ecosystem.sql` |
| 84 | `sustained_regional_operations_records` | Yes | `20261115000025_institutional_gate_closure_and_impact_replication.sql` |
| 85 | `tool_financing_pilot_applications` | Yes | `20261115000019_live_ecosystem_and_regional_activation.sql` |
| 86 | `translation_cache` | Yes | `20261122000003_phase46_universal_translation_ecosystem.sql` |
| 87 | `translation_feedback` | Yes | `20261122000003_phase46_universal_translation_ecosystem.sql` |
| 88 | `translation_language_capabilities` | Yes | `20261122000003_phase46_universal_translation_ecosystem.sql` |
| 89 | `translation_provider_configs` | Yes | `20261122000003_phase46_universal_translation_ecosystem.sql` |
| 90 | `user_consents` | Yes | `20261117000034_phase39_4_account_lifecycle_and_persistence.sql`, `20261117_master_infrastructure_repair.sql`, `20261118000001_phase40_root_cause_master_schema.sql` |
| 91 | `user_preferences` | Yes | `20261122000002_phase45_multilingual_vendor_ecosystem.sql` |
| 92 | `user_translation_preferences` | Yes | `20261122000003_phase46_universal_translation_ecosystem.sql` |
| 93 | `vendor_drafts` | Yes | `20261122000004_phase47_product_experience_excellence.sql` |
| 94 | `vendors` | Yes | `20261122000002_phase45_multilingual_vendor_ecosystem.sql` |
| 95 | `voice_interaction_logs` | Yes | `20261122000002_phase45_multilingual_vendor_ecosystem.sql` |
| 96 | `w3c_verifiable_credential_registry` | Yes | `20261115000027_w3c_credentials_and_dpdp_consent_enforcement.sql` |
| 97 | `work_records` | Yes | `20261114000001_initial_schema.sql` |
| 98 | `worker_association_events` | Yes | `20261114000009_production_operations_crm_and_webhooks.sql` |
| 99 | `worker_consent_audit_events` | Yes | `20261115000015_operational_proof_and_trust.sql` |
| 100 | `worker_dispute_appeals` | Yes | `20261115000029_independent_audit_attestations_and_dispute_appeals.sql` |
| 101 | `worker_disputes` | Yes | `20261114000012_interstate_expansion_and_ecosystem.sql` |
| 102 | `worker_economic_snapshots` | Yes | `20261115000023_independent_regional_assurance_and_audit.sql` |
| 103 | `worker_financial_consents` | Yes | `20261115000018_national_ecosystem_and_responsible_finance.sql` |
| 104 | `worker_identity_access_grants` | Yes | `20261114000011_national_multi_region_network.sql` |
| 105 | `worker_identity_exports` | Yes | `20261114000010_scale_multi_cohort_and_retention.sql` |
| 106 | `worker_impact_evaluations` | Yes | `20261115000024_production_transition_and_institutional_execution.sql` |
| 107 | `worker_impact_replication_studies` | Yes | `20261115000025_institutional_gate_closure_and_impact_replication.sql` |
| 108 | `worker_opportunity_applications` | Yes | `20261114000011_national_multi_region_network.sql` |
| 109 | `worker_outcome_cohorts` | Yes | `20261115000017_independent_verification_and_scale.sql` |
| 110 | `worker_outcome_milestones` | Yes | `20261115000020_evidence_registry_and_outcome_verification.sql` |
| 111 | `worker_payment_verification_events` | Yes | `20261115000023_independent_regional_assurance_and_audit.sql` |
| 112 | `worker_payout_confirmations` | Yes | `20261115000016_verified_regional_growth.sql` |
| 113 | `worker_payout_dispute_events` | Yes | `20261115000028_audit_hash_chaining_and_payout_disputes.sql` |
| 114 | `worker_payout_dispute_records` | Yes | `20261115000028_audit_hash_chaining_and_payout_disputes.sql` |
| 115 | `worker_privacy_settings` | Yes | `20261115000014_national_operations_scale.sql` |
| 116 | `worker_profiles` | Yes | `20261114000001_initial_schema.sql`, `20261117_master_infrastructure_repair.sql`, `20261118000001_phase40_root_cause_master_schema.sql`, `20261122000001_phase45_complete_production_master_schema.sql` |
| 117 | `worker_skills` | Yes | `20261114000001_initial_schema.sql`, `20261118000001_phase40_root_cause_master_schema.sql`, `20261122000001_phase45_complete_production_master_schema.sql` |
| 118 | `worker_support_assignments` | Yes | `20261115000016_verified_regional_growth.sql` |
| 119 | `workforce_invitations` | Yes | `20261114000008_commercial_launch_and_workforce_consent.sql` |
| 120 | `workforce_opportunities` | Yes | `20261114000011_national_multi_region_network.sql` |
