# KAAMSETU 2.0 — Canonical Database Schema Diagram

**Phase:** Phase 03 — Database Recovery, Migration Reconciliation & RLS  
**Scope:** Canonical identity, OTP & proof anti-replay, worker marketplace profiles, zero-commission bookings, credentials, contractors, institutions, vendors, and regional governance (`120` public tables, `140` foreign keys, `176` unique indexes).

---

## 1. Core Identity, Marketplace, Bookings & Credential ER Diagram

```mermaid
erDiagram
    AUTH_USERS {
        uuid id PK
        text email UK
        text phone UK
        jsonb raw_user_meta_data
    }

    PROFILES {
        uuid id PK,FK
        text full_name
        text email UK "nullable, case-insensitive unique"
        boolean email_verified
        text phone
        text phone_e164 UK "trigger-normalized E.164"
        app_role role "worker|customer|contractor|admin|institution|vendor"
        boolean phone_verified
        text phone_verification_status "not_verified|sandbox_verified|sms_verified"
        text verification_method
        text account_status
    }

    OTP_CHALLENGES {
        uuid id PK
        text phone_hash
        text otp_hash
        text role
        int attempt_count
        boolean consumed
        timestamptz expires_at
    }

    CONSUMED_VERIFICATION_PROOFS {
        text jti PK
        text phone_hash
        timestamptz consumed_at
        timestamptz expires_at
    }

    AUTH_RATE_LIMITS {
        text key PK
        int count
        timestamptz first_attempt_at
        timestamptz last_attempt_at
        timestamptz blocked_until
    }

    OCCUPATIONS {
        uuid id PK
        text name
        text hindi_name
        text slug UK
        int nsqf_level
    }

    SKILLS {
        uuid id PK
        text name
        text slug UK
    }

    WORKER_PROFILES {
        uuid id PK
        uuid user_id UK,FK
        text registry_id UK
        text slug UK
        uuid occupation_id FK
        text category_slug
        text[] subcategories
        text headline
        text city
        text state
        text pincode
        int years_experience
        int kaamscore
        boolean is_published
    }

    WORKER_SKILLS {
        uuid id PK
        uuid worker_profile_id FK
        uuid skill_id FK
    }

    PORTFOLIO {
        uuid id PK
        uuid worker_profile_id FK
        text title
        text image_url
    }

    BOOKINGS {
        uuid id PK
        text booking_reference UK
        uuid customer_id FK
        uuid worker_profile_id FK
        text service_title
        text location_city
        numeric estimated_cost "CHECK > 0"
        numeric final_cost "CHECK >= 0"
        numeric platform_commission_amount "CHECK = 0.00"
        booking_status status "state-machine enforced"
    }

    REVIEWS {
        uuid id PK
        uuid booking_id UK,FK
        uuid worker_profile_id FK
        uuid customer_id FK
        int rating
    }

    WORK_RECORDS {
        uuid id PK
        uuid worker_profile_id FK
        uuid booking_id FK
        text verification_status
    }

    CREDENTIAL_REGISTRY {
        uuid id PK
        uuid worker_profile_id FK
        text registry_code UK
        text signature_hash
        text status
    }

    CONTRACTOR_ORGANIZATIONS {
        uuid id PK
        uuid owner_id FK
        text organization_name
    }

    CONTRACTOR_JOBS {
        uuid id PK
        uuid contractor_id FK
        text title
        text status
    }

    INSTITUTIONS {
        uuid id PK
        uuid admin_user_id FK
        text name
    }

    VENDORS {
        uuid id PK
        uuid user_id UK,FK
        text business_name
        text city
        text state
    }

    AUTH_USERS ||--|| PROFILES : "on_auth_user_created"
    PROFILES ||--o| WORKER_PROFILES : "worker identity"
    PROFILES ||--o| VENDORS : "vendor identity"
    PROFILES ||--o{ CONTRACTOR_ORGANIZATIONS : "owns org"
    PROFILES ||--o{ INSTITUTIONS : "administers"
    OCCUPATIONS ||--o{ WORKER_PROFILES : "primary trade"
    WORKER_PROFILES ||--o{ WORKER_SKILLS : "has skills"
    SKILLS ||--o{ WORKER_SKILLS : "skill taxonomy"
    WORKER_PROFILES ||--o{ PORTFOLIO : "work samples"
    WORKER_PROFILES ||--o{ CREDENTIAL_REGISTRY : "signed credentials"
    AUTH_USERS ||--o{ BOOKINGS : "customer books"
    WORKER_PROFILES ||--o{ BOOKINGS : "artisan fulfills"
    BOOKINGS ||--o| REVIEWS : "verified review"
    BOOKINGS ||--o| WORK_RECORDS : "work history"
    CONTRACTOR_ORGANIZATIONS ||--o{ CONTRACTOR_JOBS : "posts jobs"
```

---

## 2. Database-Enforced Structural & Constitutional Invariants

| Invariant | Enforcement Mechanism | Database Object |
|---|---|---|
| One canonical account per normalized phone across all roles | Trigger auto-normalizes `phone -> phone_e164` + unique partial index | `trg_normalize_profile_identity`, `idx_profiles_phone_e164_unique` |
| Optional nullable email; case-insensitive unique if supplied | Nullable `email` + unique partial index on `lower(email)` | `idx_profiles_email_lower_unique` |
| Zero platform commission on artisan wages (`0.00` permanent) | `CHECK` constraint + immutable trigger + ledger trigger | `chk_bookings_zero_commission`, `validate_booking_status_transition`, `fn_prevent_ledger_clawback_and_commission` |
| No self-booking by worker on own profile | `BEFORE INSERT/UPDATE` trigger checks `worker_profiles.user_id <> NEW.customer_id` | `validate_booking_status_transition` |
| Valid booking lifecycle transitions only | `requested -> confirmed -> in_progress -> completed`; terminal states immutable | `validate_booking_status_transition` |
| Single-use OTP consumption & brute-force lockout | Atomic row lock (`FOR UPDATE`) in `SECURITY DEFINER` RPCs | `verify_and_consume_otp`, `check_and_increment_rate_limit`, `get_rate_limit_status` |
| Cross-container verification-proof anti-replay | Primary-key `ON CONFLICT (jti) DO NOTHING` + expired-row prune | `consume_verification_proof`, `consumed_verification_proofs` |
| No client-side role or verification-flag spoofing | Trigger reverts unauthorized edits from `authenticated` sessions | `prevent_profile_privilege_escalation` |
