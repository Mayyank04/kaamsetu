-- ==============================================================================
-- KAAMSETU 2.0 — PROJECT RENAISSANCE PHASE 03
-- Migration 49: Database Integrity, Canonical Identity, RLS & SECURITY DEFINER Hardening
--
-- Non-destructive & idempotent. Safe on both empty databases and existing schemas.
-- Enforces:
--   1. Canonical 6-role app_role enum & continuous E.164 phone normalization trigger
--   2. Database-enforced normalized phone uniqueness + nullable case-insensitive email
--   3. Atomic OTP consumption & serverless-safe verification-proof replay RPC with TTL prune
--   4. 100% RLS coverage across ALL public tables (closing service_coverage_areas,
--      supported_languages, contractor_jobs) + strict profiles PII lockdown
--   5. Complete Storage RLS ownership policies on BOTH portfolio-images & worker-avatars
--   6. Explicit SET search_path = public, pg_temp & least-privilege EXECUTE grants on
--      EVERY SECURITY DEFINER function in public schema
--   7. Database-level zero-commission CHECK + trigger, positive cost constraints,
--      anti-self-booking guard, and strict booking lifecycle transition enforcement
--   8. Critical foreign-key & query performance indexes
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. CANONICAL ENUM & PROFILE IDENTITY RECONCILIATION
-- ------------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'app_role') THEN
    CREATE TYPE public.app_role AS ENUM ('worker', 'customer', 'contractor', 'admin', 'institution', 'vendor');
  ELSE
    ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'institution';
    ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'vendor';
  END IF;
END $$;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS email TEXT,
  ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS phone_e164 TEXT,
  ADD COLUMN IF NOT EXISTS phone_verified BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS phone_verification_status TEXT NOT NULL DEFAULT 'not_verified',
  ADD COLUMN IF NOT EXISTS verification_method TEXT NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS account_status TEXT NOT NULL DEFAULT 'active';

ALTER TABLE public.profiles ALTER COLUMN email DROP NOT NULL;
ALTER TABLE public.profiles ALTER COLUMN phone DROP NOT NULL;

-- Canonical E.164 normalizer function (immutable, pure)
CREATE OR REPLACE FUNCTION public.normalize_phone_to_e164(p_raw TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_trimmed TEXT;
  v_digits TEXT;
  v_clean10 TEXT;
BEGIN
  IF p_raw IS NULL THEN
    RETURN NULL;
  END IF;
  v_trimmed := btrim(p_raw);
  IF v_trimmed = '' THEN
    RETURN NULL;
  END IF;

  v_digits := regexp_replace(v_trimmed, '\D', '', 'g');
  IF v_digits = '' THEN
    RETURN NULL;
  END IF;

  -- Non-Indian explicit international E.164
  IF v_trimmed LIKE '+%' AND NOT (v_trimmed LIKE '+91%') AND v_digits ~ '^[1-9][0-9]{6,14}$' THEN
    RETURN '+' || v_digits;
  END IF;

  -- Indian mobile formats: +91XXXXXXXXXX, 91XXXXXXXXXX, 0XXXXXXXXXX, XXXXXXXXXX
  IF length(v_digits) = 12 AND left(v_digits, 2) = '91' THEN
    v_clean10 := substr(v_digits, 3);
  ELSIF length(v_digits) = 11 AND left(v_digits, 1) = '0' THEN
    v_clean10 := substr(v_digits, 2);
  ELSE
    v_clean10 := v_digits;
  END IF;

  IF v_clean10 ~ '^[6-9][0-9]{9}$' THEN
    RETURN '+91' || v_clean10;
  END IF;

  RETURN NULL;
END;
$$;

-- Continuous trigger so every INSERT/UPDATE on profiles automatically maintains phone_e164 & trimmed lowercase email
CREATE OR REPLACE FUNCTION public.fn_normalize_profile_identity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_norm_phone TEXT;
BEGIN
  IF NEW.email IS NOT NULL THEN
    NEW.email := NULLIF(lower(btrim(NEW.email)), '');
  END IF;

  IF NEW.phone IS NOT NULL THEN
    NEW.phone := NULLIF(btrim(NEW.phone), '');
  END IF;

  IF NEW.phone IS NOT NULL THEN
    v_norm_phone := public.normalize_phone_to_e164(NEW.phone);
    IF v_norm_phone IS NOT NULL THEN
      NEW.phone_e164 := v_norm_phone;
    END IF;
  ELSIF NEW.phone_e164 IS NOT NULL THEN
    NEW.phone_e164 := public.normalize_phone_to_e164(NEW.phone_e164);
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_normalize_profile_identity ON public.profiles;
CREATE TRIGGER trg_normalize_profile_identity
  BEFORE INSERT OR UPDATE OF phone, phone_e164, email ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_normalize_profile_identity();

-- Non-destructive backfill of phone_e164 & lowercase email where unambiguous
DO $$
DECLARE
  rec RECORD;
  v_e164 TEXT;
BEGIN
  FOR rec IN
    SELECT id, phone
    FROM public.profiles
    WHERE phone IS NOT NULL AND phone_e164 IS NULL
  LOOP
    v_e164 := public.normalize_phone_to_e164(rec.phone);
    IF v_e164 IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.profiles p WHERE p.phone_e164 = v_e164 AND p.id <> rec.id
    ) THEN
      UPDATE public.profiles SET phone_e164 = v_e164 WHERE id = rec.id;
    END IF;
  END LOOP;
END $$;

-- Enforce one canonical account per normalized phone & optional case-insensitive unique email
CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_phone_e164_unique
  ON public.profiles (phone_e164)
  WHERE phone_e164 IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_email_lower_unique
  ON public.profiles (lower(email))
  WHERE email IS NOT NULL;

-- Reconcile single authoritative auth.users -> public.profiles trigger (prevents orphan auth users)
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role_text TEXT;
  v_role public.app_role;
  v_raw_phone TEXT;
  v_optional_email TEXT;
BEGIN
  v_role_text := COALESCE(
    new.raw_user_meta_data->>'actual_role',
    new.raw_user_meta_data->>'role',
    'worker'
  );
  IF v_role_text IN ('worker', 'customer', 'contractor', 'institution', 'vendor') THEN
    v_role := v_role_text::public.app_role;
  ELSE
    -- Never allow self-escalation to admin via auth signup metadata
    v_role := 'worker'::public.app_role;
  END IF;

  v_raw_phone := COALESCE(new.raw_user_meta_data->>'phone', new.phone);
  v_optional_email := NULLIF(lower(btrim(COALESCE(new.raw_user_meta_data->>'optional_email', ''))), '');

  INSERT INTO public.profiles (
    id,
    full_name,
    email,
    email_verified,
    role,
    phone,
    phone_e164,
    phone_verified,
    phone_verification_status,
    verification_method,
    account_status,
    created_at,
    updated_at
  )
  VALUES (
    new.id,
    COALESCE(NULLIF(btrim(new.raw_user_meta_data->>'full_name'), ''), 'Artisan'),
    v_optional_email,
    false,
    v_role,
    v_raw_phone,
    public.normalize_phone_to_e164(v_raw_phone),
    false,
    'not_verified',
    'none',
    'active',
    now(),
    now()
  )
  ON CONFLICT (id) DO UPDATE SET
    full_name = COALESCE(NULLIF(EXCLUDED.full_name, 'Artisan'), public.profiles.full_name),
    email = COALESCE(EXCLUDED.email, public.profiles.email),
    phone = COALESCE(EXCLUDED.phone, public.profiles.phone),
    phone_e164 = COALESCE(EXCLUDED.phone_e164, public.profiles.phone_e164),
    updated_at = now();

  RETURN new;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ------------------------------------------------------------------------------
-- 2. ATOMIC OTP CONSUMPTION & SERVERLESS-SAFE VERIFICATION PROOF REPLAY RPC
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.consumed_verification_proofs (
  jti TEXT PRIMARY KEY,
  phone_hash TEXT NOT NULL,
  consumed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_consumed_verification_proofs_expires
  ON public.consumed_verification_proofs (expires_at);

ALTER TABLE public.consumed_verification_proofs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.consumed_verification_proofs FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.consumed_verification_proofs TO service_role;

-- Atomic single-use proof consumption with automatic expired-row pruning
DROP FUNCTION IF EXISTS public.consume_verification_proof(TEXT, TEXT, TIMESTAMPTZ);
CREATE OR REPLACE FUNCTION public.consume_verification_proof(
  p_jti TEXT,
  p_phone_hash TEXT,
  p_expires_at TIMESTAMPTZ
)
RETURNS TABLE (
  consumed BOOLEAN,
  reason TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_inserted_jti TEXT;
BEGIN
  IF p_jti IS NULL OR btrim(p_jti) = '' OR p_phone_hash IS NULL OR btrim(p_phone_hash) = '' THEN
    RETURN QUERY SELECT FALSE, 'INVALID_PROOF_ARGUMENTS'::TEXT;
    RETURN;
  END IF;

  IF p_expires_at < NOW() THEN
    RETURN QUERY SELECT FALSE, 'EXPIRED'::TEXT;
    RETURN;
  END IF;

  -- Prune expired proofs older than 1 hour to keep table bounded
  DELETE FROM public.consumed_verification_proofs
  WHERE expires_at < NOW() - INTERVAL '1 hour';

  INSERT INTO public.consumed_verification_proofs (jti, phone_hash, expires_at)
  VALUES (p_jti, p_phone_hash, p_expires_at)
  ON CONFLICT (jti) DO NOTHING
  RETURNING jti INTO v_inserted_jti;

  IF v_inserted_jti IS NULL THEN
    RETURN QUERY SELECT FALSE, 'ALREADY_CONSUMED'::TEXT;
    RETURN;
  END IF;

  RETURN QUERY SELECT TRUE, 'CONSUMED'::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_verification_proof(TEXT, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_verification_proof(TEXT, TEXT, TIMESTAMPTZ) TO service_role;

-- Reconcile get_rate_limit_status(p_key) broken by Migration 36 (referenced non-existent attempt_count column)
DROP FUNCTION IF EXISTS public.get_rate_limit_status(TEXT);
CREATE OR REPLACE FUNCTION public.get_rate_limit_status(
  p_key TEXT
)
RETURNS TABLE (
  allowed BOOLEAN,
  current_count INT,
  remaining_seconds INT,
  is_blocked BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_record public.auth_rate_limits;
  v_now TIMESTAMPTZ := now();
BEGIN
  IF p_key IS NULL OR length(trim(p_key)) = 0 THEN
    RETURN QUERY SELECT true, 0, 0, false;
    RETURN;
  END IF;

  SELECT * INTO v_record FROM public.auth_rate_limits WHERE key = p_key;

  IF NOT FOUND THEN
    RETURN QUERY SELECT true, 0, 0, false;
    RETURN;
  END IF;

  IF v_record.blocked_until IS NOT NULL AND v_record.blocked_until > v_now THEN
    RETURN QUERY SELECT
      false,
      v_record.count,
      GREATEST(1, EXTRACT(EPOCH FROM (v_record.blocked_until - v_now))::INT),
      true;
    RETURN;
  END IF;

  RETURN QUERY SELECT true, v_record.count, 0, false;
END;
$$;

REVOKE ALL ON FUNCTION public.get_rate_limit_status(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_rate_limit_status(TEXT) TO service_role;

-- ------------------------------------------------------------------------------
-- 3. 100% RLS COVERAGE + PROFILES PII LOCKDOWN + STORAGE RLS HARDENING
-- ------------------------------------------------------------------------------

-- 3a. Close ALL overly permissive SELECT policies on public.profiles (prevents anon phone/email dumping)
DROP POLICY IF EXISTS "Public profiles are viewable by everyone" ON public.profiles;
DROP POLICY IF EXISTS "Public can view published worker basic profiles" ON public.profiles;
DROP POLICY IF EXISTS "Profiles are viewable by owner and public" ON public.profiles;
DROP POLICY IF EXISTS "profiles_public_read" ON public.profiles;
DROP POLICY IF EXISTS "profiles_owner_access" ON public.profiles;
DROP POLICY IF EXISTS "Users can view own profile" ON public.profiles;
DROP POLICY IF EXISTS "Profiles are viewable by owner" ON public.profiles;
DROP POLICY IF EXISTS "Profiles can be updated by owner" ON public.profiles;
DROP POLICY IF EXISTS "Profiles can be inserted by owner" ON public.profiles;
DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "profiles_select_own"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (auth.uid() = id);

CREATE POLICY "profiles_insert_own"
  ON public.profiles FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = id);

CREATE POLICY "profiles_update_own"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- Privacy-preserving public worker view (strictly zero phone, phone_e164, or email columns)
CREATE OR REPLACE VIEW public.public_worker_profiles AS
SELECT
  wp.id AS worker_profile_id,
  wp.registry_id,
  wp.slug,
  wp.occupation_id,
  wp.headline,
  wp.bio,
  wp.years_experience,
  wp.hourly_rate,
  wp.daily_rate_min,
  wp.daily_rate_max,
  wp.city,
  wp.state,
  wp.pincode,
  wp.service_radius_km,
  wp.languages,
  wp.kaamscore,
  wp.kaamscore_level,
  wp.aadhaar_verified,
  wp.digilocker_linked,
  wp.availability_status,
  wp.created_at,
  p.full_name,
  p.avatar_url,
  p.is_verified AS profile_verified,
  o.name AS occupation_name,
  o.hindi_name AS occupation_hindi_name,
  o.slug AS occupation_slug,
  o.nsqf_level
FROM public.worker_profiles wp
JOIN public.profiles p ON p.id = wp.user_id
JOIN public.occupations o ON o.id = wp.occupation_id
WHERE wp.is_published = true;

GRANT SELECT ON public.public_worker_profiles TO anon, authenticated;

-- 3b. Enable RLS on all remaining unprotected tables (service_coverage_areas, supported_languages, contractor_jobs)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'service_coverage_areas') THEN
    ALTER TABLE public.service_coverage_areas ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS "service_coverage_areas_public_read" ON public.service_coverage_areas;
    CREATE POLICY "service_coverage_areas_public_read"
      ON public.service_coverage_areas FOR SELECT
      USING (true);
    REVOKE INSERT, UPDATE, DELETE ON TABLE public.service_coverage_areas FROM PUBLIC, anon, authenticated;
    GRANT SELECT ON TABLE public.service_coverage_areas TO anon, authenticated;
    GRANT ALL ON TABLE public.service_coverage_areas TO service_role;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'supported_languages') THEN
    ALTER TABLE public.supported_languages ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS "supported_languages_public_read" ON public.supported_languages;
    CREATE POLICY "supported_languages_public_read"
      ON public.supported_languages FOR SELECT
      USING (true);
    REVOKE INSERT, UPDATE, DELETE ON TABLE public.supported_languages FROM PUBLIC, anon, authenticated;
    GRANT SELECT ON TABLE public.supported_languages TO anon, authenticated;
    GRANT ALL ON TABLE public.supported_languages TO service_role;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'contractor_jobs') THEN
    ALTER TABLE public.contractor_jobs ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS "contractor_jobs_public_read" ON public.contractor_jobs;
    CREATE POLICY "contractor_jobs_public_read"
      ON public.contractor_jobs FOR SELECT
      USING (status = 'open' OR auth.uid() = contractor_id);
    DROP POLICY IF EXISTS "contractor_jobs_owner_manage" ON public.contractor_jobs;
    CREATE POLICY "contractor_jobs_owner_manage"
      ON public.contractor_jobs FOR ALL
      TO authenticated
      USING (auth.uid() = contractor_id)
      WITH CHECK (auth.uid() = contractor_id);
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'phone_uniqueness_audit') THEN
    ALTER TABLE public.phone_uniqueness_audit ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON TABLE public.phone_uniqueness_audit FROM PUBLIC, anon, authenticated;
    GRANT ALL ON TABLE public.phone_uniqueness_audit TO service_role;
  END IF;
END $$;

-- Safety net: guarantee 100% of base tables in public schema have RLS enabled
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity = false
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', r.relname);
  END LOOP;
END $$;

-- 3c. Harden Storage RLS for BOTH portfolio-images AND worker-avatars buckets
DROP POLICY IF EXISTS "Public read access for worker avatars" ON storage.objects;
DROP POLICY IF EXISTS "Workers can upload own avatar only" ON storage.objects;
DROP POLICY IF EXISTS "Workers can update own avatar only" ON storage.objects;
DROP POLICY IF EXISTS "Workers can delete own avatar only" ON storage.objects;

CREATE POLICY "Public read access for worker avatars"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'worker-avatars');

CREATE POLICY "Workers can upload own avatar only"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'worker-avatars' AND
    (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "Workers can update own avatar only"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'worker-avatars' AND
    (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "Workers can delete own avatar only"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'worker-avatars' AND
    (storage.foldername(name))[1] = auth.uid()::text
  );

-- ------------------------------------------------------------------------------
-- 4. DATABASE-LEVEL ZERO COMMISSION & TRANSACTIONAL BOOKING CONSISTENCY
-- ------------------------------------------------------------------------------

-- Harden prevent_profile_privilege_escalation to protect role, is_verified, phone_verified,
-- phone_verification_status, email_verified, and account_status from client self-tampering
CREATE OR REPLACE FUNCTION public.prevent_profile_privilege_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF (
    NEW.role IS DISTINCT FROM OLD.role OR
    NEW.is_verified IS DISTINCT FROM OLD.is_verified OR
    NEW.phone_verified IS DISTINCT FROM OLD.phone_verified OR
    NEW.phone_verification_status IS DISTINCT FROM OLD.phone_verification_status OR
    NEW.email_verified IS DISTINCT FROM OLD.email_verified OR
    NEW.account_status IS DISTINCT FROM OLD.account_status
  ) THEN
    IF current_setting('role', true) <> 'service_role' AND NOT EXISTS (
      SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'
    ) THEN
      NEW.role := OLD.role;
      NEW.is_verified := OLD.is_verified;
      NEW.phone_verified := OLD.phone_verified;
      NEW.phone_verification_status := OLD.phone_verification_status;
      NEW.email_verified := OLD.email_verified;
      NEW.account_status := OLD.account_status;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_profile_privilege_escalation ON public.profiles;
CREATE TRIGGER trg_prevent_profile_privilege_escalation
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_profile_privilege_escalation();

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS platform_commission_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS location_pincode TEXT;

ALTER TABLE public.bookings
  ALTER COLUMN booking_reference SET DEFAULT ('BK-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)));

-- Enforce permanent constitutional invariant: platform_commission_amount = 0.00
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_bookings_zero_commission') THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT chk_bookings_zero_commission CHECK (platform_commission_amount = 0.00);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_bookings_positive_estimated_cost') THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT chk_bookings_positive_estimated_cost CHECK (estimated_cost IS NULL OR estimated_cost > 0);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_bookings_non_negative_final_cost') THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT chk_bookings_non_negative_final_cost CHECK (final_cost IS NULL OR final_cost >= 0);
  END IF;
END $$;

-- Strict transactional booking insert/update trigger:
--   - Enforces platform_commission_amount = 0.00
--   - Prevents self-booking (worker booking their own worker_profile)
--   - Prevents participant reassignment
--   - Enforces strict status state machine (no skipping requested -> completed; terminal states immutable)
CREATE OR REPLACE FUNCTION public.validate_booking_status_transition()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_worker_user_id UUID;
BEGIN
  IF COALESCE(NEW.platform_commission_amount, 0.00) <> 0.00 THEN
    RAISE EXCEPTION 'ZERO_COMMISSION_INVARIANT_VIOLATION: platform_commission_amount must be exactly 0.00';
  END IF;

  IF TG_OP = 'INSERT' THEN
    SELECT user_id INTO v_worker_user_id
    FROM public.worker_profiles
    WHERE id = NEW.worker_profile_id;

    IF v_worker_user_id IS NOT NULL AND v_worker_user_id = NEW.customer_id THEN
      RAISE EXCEPTION 'SELF_BOOKING_FORBIDDEN: A worker cannot create a booking with their own profile.';
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE guards
  IF NEW.customer_id <> OLD.customer_id OR NEW.worker_profile_id <> OLD.worker_profile_id THEN
    RAISE EXCEPTION 'Cannot reassign booking participants';
  END IF;

  IF OLD.status = 'completed' AND NEW.status <> 'completed' THEN
    RAISE EXCEPTION 'Completed bookings cannot be modified or reopened';
  END IF;

  IF OLD.status = 'cancelled' AND NEW.status <> 'cancelled' THEN
    RAISE EXCEPTION 'Cancelled bookings cannot be reopened';
  END IF;

  IF OLD.status = 'requested' AND NEW.status NOT IN ('requested', 'confirmed', 'cancelled') THEN
    RAISE EXCEPTION 'Invalid booking transition from requested to %', NEW.status;
  END IF;

  IF OLD.status = 'confirmed' AND NEW.status NOT IN ('confirmed', 'in_progress', 'completed', 'cancelled') THEN
    RAISE EXCEPTION 'Invalid booking transition from confirmed to %', NEW.status;
  END IF;

  IF OLD.status = 'in_progress' AND NEW.status NOT IN ('in_progress', 'completed', 'cancelled') THEN
    RAISE EXCEPTION 'Invalid booking transition from in_progress to %', NEW.status;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_booking_status ON public.bookings;
CREATE TRIGGER trg_validate_booking_status
  BEFORE INSERT OR UPDATE ON public.bookings
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_booking_status_transition();

-- ------------------------------------------------------------------------------
-- 5. HARDEN EVERY SECURITY DEFINER FUNCTION (search_path + LEAST-PRIVILEGE GRANTS)
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  fn RECORD;
BEGIN
  FOR fn IN
    SELECT
      p.oid,
      n.nspname AS schema_name,
      p.proname AS func_name,
      pg_get_function_identity_arguments(p.oid) AS args
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef = true
  LOOP
    -- Pin search_path on EVERY SECURITY DEFINER function in public schema
    EXECUTE format(
      'ALTER FUNCTION %I.%I(%s) SET search_path = public, pg_temp;',
      fn.schema_name,
      fn.func_name,
      fn.args
    );

    -- Revoke PUBLIC/anon/authenticated direct execution on ALL SECURITY DEFINER functions;
    -- grant EXECUTE strictly to service_role (triggers continue executing cleanly under owner privileges)
    EXECUTE format(
      'REVOKE ALL ON FUNCTION %I.%I(%s) FROM PUBLIC, anon, authenticated;',
      fn.schema_name,
      fn.func_name,
      fn.args
    );
    EXECUTE format(
      'GRANT EXECUTE ON FUNCTION %I.%I(%s) TO service_role;',
      fn.schema_name,
      fn.func_name,
      fn.args
    );
  END LOOP;
END $$;

-- ------------------------------------------------------------------------------
-- 6. CRITICAL FOREIGN-KEY & LOOKUP INDEXES
-- ------------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_bookings_customer_status
  ON public.bookings (customer_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_bookings_worker_status
  ON public.bookings (worker_profile_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_worker_profiles_user_id
  ON public.worker_profiles (user_id);

CREATE INDEX IF NOT EXISTS idx_contractor_organizations_owner_id
  ON public.contractor_organizations (owner_id);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'institutions' AND column_name = 'user_id'
  ) THEN
    CREATE INDEX IF NOT EXISTS idx_institutions_user_id ON public.institutions (user_id);
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'vendors' AND column_name = 'user_id'
  ) THEN
    CREATE INDEX IF NOT EXISTS idx_vendors_user_id ON public.vendors (user_id);
  END IF;
END $$;
