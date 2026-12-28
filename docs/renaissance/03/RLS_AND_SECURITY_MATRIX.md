# KAAMSETU 2.0 — Phase 03 RLS Coverage, Storage & SECURITY DEFINER Audit Matrix

**Phase:** Phase 03 — Database Recovery, Migration Reconciliation & RLS  
**Branch:** `upgrade/03-database-integrity`  
**Date:** 2026-12-27  
**Catalog Source:** Live PostgreSQL 14.20 catalog dump after applying all 49 reconciled migrations

---

## 1. Security Posture Summary

| Security Dimension | Baseline (Pre-Phase 03) | Post-Phase 03 | Status |
|---|---|---|---|
| Public Tables with RLS Enabled | 116 / 119 (**3 OFF**: `service_coverage_areas`, `supported_languages`, `contractor_jobs`) | **120 / 120 (100%)** | **VERIFIED** |
| Active RLS Policies in `public` | Permissive PII leaks on `profiles` | **260 policies** (owner/tenant-scoped; 4 internal security tables strictly default-deny) | **VERIFIED** |
| `public.profiles` Anonymous PII Read | **VULNERABLE** (`USING (true)` in #36 & #40) | **BLOCKED (`0` rows for `anon` and cross-user `authenticated`)** | **VERIFIED** |
| Storage Buckets & RLS Policies | `worker-avatars` had **0 policies** | **2 buckets (`portfolio-images`, `worker-avatars`), 8 policies** | **VERIFIED** |
| `SECURITY DEFINER` Functions Missing `search_path` | **3 functions** | **0 / 15 (`search_path=public, pg_temp` on 100%)** | **VERIFIED** |
| `SECURITY DEFINER` Executable by `PUBLIC` / `anon` / `authenticated` | **7 functions** | **0 / 15 (`service_role` ONLY)** | **VERIFIED** |
| Profile Privilege & Verification Escalation Trigger | Only locked `role` & `is_verified` | Locks `role`, `is_verified`, `phone_verified`, `phone_verification_status`, `email_verified`, `account_status` | **VERIFIED** |
| Foreign Key & Unique Index Integrity | Unaudited | **140 foreign keys, 176 unique indexes** | **VERIFIED** |

---

## 2. `public.profiles` PII Lockdown Policy Matrix

| Policy Name | Command | Condition (`USING` / `WITH CHECK`) | Effect |
|---|---|---|---|
| `profiles_select_own` | `SELECT` | `auth.uid() = id` | `anon` sees `0` rows; User A cannot read User B's `phone`, `phone_e164`, or `email` |
| `profiles_insert_own` / `Users can insert their own profile` | `INSERT` | `auth.uid() = id` | Users may only insert their own identity record |
| `profiles_update_own` / `Users can update their own profile` | `UPDATE` | `auth.uid() = id` | Trigger `prevent_profile_privilege_escalation()` prevents self-modifying `role` or verification status |

Public marketplace display reads non-PII columns exclusively through `public.public_worker_profiles` (which excludes `phone`, `phone_e164`, and `email`) and published `public.worker_profiles` (`is_published = true`).

---

## 3. Storage Bucket RLS Matrix (`storage.objects`)

| Bucket ID | Policy Name | Command | Role(s) | Ownership Enforcement |
|---|---|---|---|---|
| `portfolio-images` | `Public read access for portfolio images` | `SELECT` | `public` | Public portfolio showcase read |
| `portfolio-images` | `Workers can upload portfolio images to own folder only` | `INSERT` | `authenticated` | `(storage.foldername(name))[1] = auth.uid()::text` |
| `portfolio-images` | `Workers can update own portfolio images only` | `UPDATE` | `authenticated` | `(storage.foldername(name))[1] = auth.uid()::text` |
| `portfolio-images` | `Workers can delete own portfolio images only` | `DELETE` | `authenticated` | `(storage.foldername(name))[1] = auth.uid()::text` |
| `worker-avatars` | `Public read access for worker avatars` | `SELECT` | `public` | Public avatar display read |
| `worker-avatars` | `Workers can upload own avatar only` | `INSERT` | `authenticated` | `(storage.foldername(name))[1] = auth.uid()::text` |
| `worker-avatars` | `Workers can update own avatar only` | `UPDATE` | `authenticated` | `(storage.foldername(name))[1] = auth.uid()::text` |
| `worker-avatars` | `Workers can delete own avatar only` | `DELETE` | `authenticated` | `(storage.foldername(name))[1] = auth.uid()::text` |

Verified live in `T6`: owner inserts into both buckets succeed; cross-user folder insert into `worker-avatars` (`<other_user_id>/spoof.jpg`) is rejected by PostgreSQL RLS.

---

## 4. Complete `SECURITY DEFINER` Function Audit (15 / 15 Hardened)

| # | Function Signature (`public`) | `proconfig` (`search_path`) | `anon` EXEC | `authenticated` EXEC | `service_role` EXEC |
|---|---|---|---|---|---|
| 1 | `check_and_increment_rate_limit(p_key text, p_max_attempts integer, p_window_seconds integer, p_block_seconds integer)` | `search_path=public, pg_temp` | `false` | `false` | `true` |
| 2 | `clear_rate_limit(p_key text)` | `search_path=public, pg_temp` | `false` | `false` | `true` |
| 3 | `consume_verification_proof(p_jti text, p_phone_hash text, p_expires_at timestamp with time zone)` | `search_path=public, pg_temp` | `false` | `false` | `true` |
| 4 | `enforce_work_record_integrity()` | `search_path=public, pg_temp` | `false` | `false` | `true` |
| 5 | `fn_normalize_profile_identity()` | `search_path=public, pg_temp` | `false` | `false` | `true` |
| 6 | `fn_prevent_ledger_clawback_and_commission()` | `search_path=public, pg_temp` | `false` | `false` | `true` |
| 7 | `fn_prevent_payout_tampering()` | `search_path=public, pg_temp` | `false` | `false` | `true` |
| 8 | `get_rate_limit_status(p_key text)` | `search_path=public, pg_temp` | `false` | `false` | `true` |
| 9 | `handle_new_auth_user()` | `search_path=public, pg_temp` | `false` | `false` | `true` |
| 10 | `handle_new_user()` | `search_path=public, pg_temp` | `false` | `false` | `true` |
| 11 | `prevent_profile_privilege_escalation()` | `search_path=public, pg_temp` | `false` | `false` | `true` |
| 12 | `register_direct_user_account(p_user_id uuid, p_full_name text, p_email text, p_password_hash text, p_password_salt text, p_role text, p_phone text, p_terms_version text, p_privacy_version text)` | `search_path=public, pg_temp` | `false` | `false` | `true` |
| 13 | `register_user_account(p_phone text, p_full_name text, p_role text, p_verification_status text, p_verification_method text, p_phone_verified boolean)` | `search_path=public, pg_temp` | `false` | `false` | `true` |
| 14 | `validate_booking_status_transition()` | `search_path=public, pg_temp` | `false` | `false` | `true` |
| 15 | `verify_and_consume_otp(p_phone_hash text, p_otp_hash text)` | `search_path=public, pg_temp` | `false` | `false` | `true` |

---

## 5. Complete 120-Table RLS Coverage Matrix (`public` Schema)

All **120** tables have `relrowsecurity = true`. The 4 tables with `0` client policies (`auth_rate_limits`, `consumed_verification_proofs`, `otp_challenges`, `phone_uniqueness_audit`) are **intentionally default-deny** for `anon` and `authenticated` (`REVOKE ALL FROM PUBLIC, anon, authenticated; GRANT ALL TO service_role;`).

| Table | RLS | Policies | Access Class | Table | RLS | Policies | Access Class |
|---|---|---|---|---|---|---|---|
| `abuse_reports` | ON | 2 | Reporter / Admin | `operational_incidents_lifecycle` | ON | 2 | Ops / Admin |
| `analytics_provenance_events` | ON | 1 | Admin / Service | `operational_regions` | ON | 2 | Public Read / Admin Write |
| `audit_chain_checkpoints` | ON | 2 | Auditor / Admin | `opportunity_feedback_reports` | ON | 3 | Participant / Admin |
| `audit_evidence_review_events` | ON | 2 | Auditor / Admin | `otp_challenges` | ON | **0** | **Service-Role Default-Deny** |
| `auth_rate_limits` | ON | **0** | **Service-Role Default-Deny** | `partner_crm_records` | ON | 3 | Admin / Partner Ops |
| `bookings` | ON | 5 | Customer & Worker Tenant | `payment_records_ledger` | ON | 2 | Participant / Immutable |
| `business_categories` | ON | 1 | Public Read | `payment_webhook_events` | ON | 1 | Service / Admin |
| `business_subcategories` | ON | 1 | Public Read | `phone_uniqueness_audit` | ON | **0** | **Service-Role Default-Deny** |
| `class_a_readiness_audits` | ON | 2 | Admin / Governance | `portfolio` | ON | 4 | Public Published / Owner Write |
| `cohort_participants` | ON | 2 | Institution / Worker | `production_dr_execution_log` | ON | 2 | Ops / Admin |
| `cohort_trainee_progress` | ON | 2 | Institution / Worker | `production_release_manifests` | ON | 2 | Ops / Admin |
| `consumed_verification_proofs` | ON | **0** | **Service-Role Default-Deny** | `profile_corrections` | ON | 2 | Owner / Admin |
| `contractor_customer_health` | ON | 2 | Contractor Org / Admin | `profiles` | ON | 5 | **Strict Owner Only (PII)** |
| `contractor_customer_success_events` | ON | 2 | Contractor Org / Admin | `project_crew_assignments` | ON | 2 | Contractor / Worker |
| `contractor_jobs` | ON | 2 | **Phase 03 Closed** (Open Read / Owner Write) | `regional_administrators` | ON | 1 | Admin Only |
| `contractor_organizations` | ON | 3 | Org Owner / Member | `regional_dual_approvals` | ON | 2 | Regional Admin |
| `contractor_projects` | ON | 4 | Org Tenant | `regional_expansion_readiness` | ON | 2 | Governance / Admin |
| `contractor_team_members` | ON | 2 | Org Tenant | `regional_launch_milestones` | ON | 2 | Governance / Admin |
| `contractor_workforce` | ON | 4 | Org / Worker Consent | `regional_launch_transitions` | ON | 2 | Governance / Admin |
| `credential_registry` | ON | 4 | Public Verify / Issuer | `regional_market_evaluations` | ON | 2 | Governance / Admin |
| `crm_contractor_leads` | ON | 1 | Admin / Sales Ops | `regional_network_liquidity_snapshots` | ON | 2 | Governance / Admin |
| `cross_region_project_staffing` | ON | 4 | Org / Worker | `regional_operating_reviews` | ON | 2 | Governance / Admin |
| `custom_localities` | ON | 2 | Public Read / Auth Insert | `regional_operational_incidents` | ON | 1 | Ops / Admin |
| `customer_recent_searches` | ON | 2 | Owner Only | `regional_operational_scorecards` | ON | 2 | Governance / Admin |
| `enterprise_pilot_authorizations` | ON | 2 | Admin / Authorized Org | `regional_service_telemetry` | ON | 1 | Ops / Admin |
| `enterprise_pilot_engagements` | ON | 1 | Admin / Authorized Org | `review_moderation_appeals` | ON | 2 | Author / Admin |
| `enterprise_sync_logs` | ON | 3 | Org / Service | `reviews` | ON | 4 | Public Read / Verified Customer |
| `evidence_attestation_events` | ON | 4 | Auditor / Institution | `service_coverage_areas` | ON | 1 | **Phase 03 Closed** (Public Read) |
| `evidence_registry_records` | ON | 2 | Auditor / Admin | `skills` | ON | 2 | Public Read / Admin Write |
| `external_ecosystem_transactions` | ON | 2 | Service / Admin | `skills_gap_recommendations` | ON | 1 | Worker Owner |
| `financial_gst_ledger` | ON | 2 | Org / Admin | `state_launch_gate_evaluations` | ON | 2 | Governance / Admin |
| `financial_reconciliation_exceptions` | ON | 1 | Finance Admin | `subscription_orders` | ON | 2 | Org Owner / Admin |
| `identity_access_audit_logs` | ON | 1 | Worker Owner / Admin | `supported_languages` | ON | 1 | **Phase 03 Closed** (Public Read) |
| `independent_audit_attestations` | ON | 2 | Auditor / Admin | `sustained_regional_operations_records` | ON | 2 | Governance / Admin |
| `institution_audit_logs` | ON | 2 | Institution / Admin | `tool_financing_pilot_applications` | ON | 2 | Worker Owner / Admin |
| `institution_authorized_signatories` | ON | 2 | Institution Owner | `translation_cache` | ON | 2 | Public Read / Service Write |
| `institutional_blocker_evaluations` | ON | 2 | Governance / Admin | `translation_feedback` | ON | 2 | Author / Admin |
| `institutional_blocker_transition_audit_logs` | ON | 2 | Governance / Admin | `translation_language_capabilities` | ON | 1 | Public Read |
| `institutional_cohorts` | ON | 1 | Institution Tenant | `translation_provider_configs` | ON | 1 | Admin Only |
| `institutional_credentials` | ON | 3 | Issuer / Worker | `user_consents` | ON | 1 | Owner Only |
| `institutional_instrument_reviews` | ON | 2 | Governance / Admin | `user_preferences` | ON | 3 | Owner Only |
| `institutional_onboarding_lifecycle` | ON | 2 | Institution / Admin | `user_translation_preferences` | ON | 2 | Owner Only |
| `institutional_partner_api_keys` | ON | 1 | Institution Owner | `vendor_drafts` | ON | 1 | Owner Only |
| `institutional_ratification_records` | ON | 2 | Governance / Admin | `vendors` | ON | 3 | Public Published / Owner Write |
| `institutions` | ON | 1 | Public Active / Owner | `voice_interaction_logs` | ON | 1 | Owner Only |
| `live_ecosystem_participants` | ON | 2 | Governance / Admin | `w3c_verifiable_credential_registry` | ON | 3 | Public Verify / Issuer |
| `metric_evidence_records` | ON | 2 | Governance / Admin | `work_records` | ON | 4 | Public Verified / Participant |
| `occupations` | ON | 3 | Public Read / Admin Write | `worker_association_events` | ON | 3 | Worker / Org |
| `offline_verification_logs` | ON | 3 | Verifier / Worker | `worker_consent_audit_events` | ON | 2 | Worker Owner / Admin |
| `operational_claim_reconciliations` | ON | 2 | Governance / Admin | `worker_dispute_appeals` | ON | 3 | Worker / Admin |
| `worker_disputes` | ON | 2 | Worker / Admin | `worker_privacy_settings` | ON | 2 | Worker Owner |
| `worker_economic_snapshots` | ON | 2 | Worker Owner / Admin | `worker_profiles` | ON | 10 | Published Public / Owner CRUD |
| `worker_financial_consents` | ON | 3 | Worker Owner | `worker_skills` | ON | 4 | Published Public / Owner Write |
| `worker_identity_access_grants` | ON | 1 | Worker Owner | `worker_support_assignments` | ON | 3 | Worker / Support |
| `worker_identity_exports` | ON | 1 | Worker Owner | `workforce_invitations` | ON | 4 | Contractor & Worker |
| `worker_impact_evaluations` | ON | 2 | Governance / Admin | `workforce_opportunities` | ON | 2 | Open Public / Org Write |
| `worker_impact_replication_studies` | ON | 2 | Governance / Admin | `worker_opportunity_applications` | ON | 2 | Worker / Opportunity Org |
| `worker_outcome_cohorts` | ON | 3 | Institution / Worker | `worker_outcome_milestones` | ON | 2 | Institution / Worker |
| `worker_payment_verification_events` | ON | 2 | Worker / Admin | `worker_payout_confirmations` | ON | 4 | Worker / Payer (Immutable) |
| `worker_payout_dispute_events` | ON | 2 | Worker / Admin | `worker_payout_dispute_records` | ON | 3 | Worker / Admin |
