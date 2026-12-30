# KAAMSETU 2.0 — Phase 24.1 RLS Security Matrix

**Phase:** Phase 24.1
**Evidence Status:** `VERIFIED` (Live Disposable PostgreSQL Local + Remote CI `ubuntu-26.04`)
**Catalog Totals:** `138 / 138` `public.*` tables with RLS enabled (`0` disabled) · `303` public policies · `8` `storage.objects` policies · `0` `SECURITY DEFINER` functions missing `search_path` · `0` `SECURITY DEFINER` functions executable by `anon`/`PUBLIC`

---

## Live PostgreSQL Enforcement Matrix (Tests `T1–T20` & Phase 21 Integration)

| Resource / Domain | Anonymous (`anon`) | Authenticated Owner | Cross-User / Cross-Tenant | Service Role | Verification Test |
|---|---|---|---|---|---|
| `public.profiles` (PII: phone, email, role) | **DENIED (`0` rows)** | **SELECT own row; privilege escalation blocked by trigger** | **DENIED (`0` rows)** | Full | `T3`, `T10` |
| `public.worker_profiles` (published vs draft) | **Published only (`1/2`)** | Full on own profile | **Draft hidden; cross-UPDATE `0` rows** | Full | `T4` |
| `public.bookings` | **DENIED** | Participant only (`customer` or assigned `worker`) | **DENIED (`0` rows)** | Atomic RPCs | `T5`, `T13` |
| `public.user_notifications` & `booking_disputes` | **DENIED** | Own notifications / participant disputes only | **DENIED** | Insert notifications | `T13` |
| `storage.objects` (`portfolio-images`, `worker-avatars`) | Public read where allowed; write denied | Own user-ID folder upload allowed | **Cross-folder upload DENIED** | Full | `T6` |
| `public.otp_challenges` & `consumed_verification_proofs` | **DENIED** | **DENIED** (RPCs revoked from `anon`/`authenticated`) | **DENIED** | Atomic RPCs (`verify_and_consume_otp`, `consume_verification_proof`) | `T5`, `T7`, `T8` |
| `public.user_sessions` & `user_mfa_factors` | **DENIED** | Own sessions only; `user_mfa_factors` **DENIED** to clients | **DENIED** | Full + `revoke_user_sessions` | `T12` |
| `public.contractor_organizations` & `contractor_team_members` | **DENIED** | Own org active members; self-upgrade trigger blocked | **Cross-org isolated (`1:1`); revoked member denied** | Full | `T14` |
| `public.institutions` & assessments | **DENIED** | Authorized verifier in own institution; dual-approval DB CHECK | **Cross-institution isolated; anti-spoofing trigger** | Atomic RPCs | `T15` |
| `public.vendors` & `vendor_enquiries` | Public published vendor only | Own vendor profile & enquiries; DB `vendor` role check | **Cross-vendor enquiry RLS isolated** | Atomic RPCs | `T16` |
| Financial ledgers & `financial_audit_events` | **DENIED** | Own org read-only; append-only audit immutable | **Cross-org isolated** | Integer-paise checks + `worker_commission_paise = 0` | `T9`, `T17` |
| `admin_governance_audit_logs`, dual approvals, feature flags | **DENIED** | Append-only audit; mandatory reason; distinct dual approvers | **Non-admin denied** | Full | `T18` |
| `user_consents`, `privacy_data_requests`, `worker_privacy_settings` | **DENIED** | Append-only consents; owner-only privacy requests & settings | **Cross-user isolated** | Full | `T19` |
| `service_coverage_areas` & `supported_languages` | **Read-only (`DELETE` denied)** | Read-only | Read-only | Full | `T5` |
