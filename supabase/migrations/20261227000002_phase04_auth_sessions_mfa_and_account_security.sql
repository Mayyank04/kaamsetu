-- ==============================================================================
-- KAAMSETU 2.0 — PROJECT RENAISSANCE PHASE 04
-- Migration 50: Tracked Sessions, RFC 6238 TOTP MFA, Recovery Codes,
-- Verified Email Changes & Account Suspension/Deletion Enforcement
--
-- Non-destructive & idempotent. Safe on both empty databases and existing schemas.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. EXTEND public.profiles WITH ACCOUNT LIFECYCLE & MFA STATUS COLUMNS
-- ------------------------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS suspended_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_profiles_mfa_role
  ON public.profiles (role, mfa_enabled);

-- Extend anti-privilege-escalation trigger to also lock mfa_enabled, suspended_at, deleted_at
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
    NEW.account_status IS DISTINCT FROM OLD.account_status OR
    NEW.mfa_enabled IS DISTINCT FROM OLD.mfa_enabled OR
    NEW.suspended_at IS DISTINCT FROM OLD.suspended_at OR
    NEW.deleted_at IS DISTINCT FROM OLD.deleted_at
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
      NEW.mfa_enabled := OLD.mfa_enabled;
      NEW.suspended_at := OLD.suspended_at;
      NEW.deleted_at := OLD.deleted_at;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- ------------------------------------------------------------------------------
-- 2. SERVER-SIDE TRACKED SESSIONS & DEVICE MANAGEMENT (public.user_sessions)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  device_label TEXT NOT NULL DEFAULT 'Web Browser',
  user_agent_hash TEXT,
  ip_masked TEXT,
  mfa_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  revoked_reason TEXT
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_user_active
  ON public.user_sessions (user_id, revoked_at, expires_at);

ALTER TABLE public.user_sessions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.user_sessions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.user_sessions TO authenticated;
GRANT ALL ON TABLE public.user_sessions TO service_role;

DROP POLICY IF EXISTS "user_sessions_select_own" ON public.user_sessions;
CREATE POLICY "user_sessions_select_own"
  ON public.user_sessions FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- Atomic session revocation RPC (single device, all other devices, or global logout)
DROP FUNCTION IF EXISTS public.revoke_user_sessions(UUID, UUID, TEXT);
CREATE OR REPLACE FUNCTION public.revoke_user_sessions(
  p_user_id UUID,
  p_except_session_id UUID DEFAULT NULL,
  p_reason TEXT DEFAULT 'user_logout'
)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_revoked_count INT;
BEGIN
  UPDATE public.user_sessions
  SET revoked_at = now(),
      revoked_reason = COALESCE(NULLIF(btrim(p_reason), ''), 'user_logout')
  WHERE user_id = p_user_id
    AND revoked_at IS NULL
    AND (p_except_session_id IS NULL OR id <> p_except_session_id);

  GET DIAGNOSTICS v_revoked_count = ROW_COUNT;
  RETURN v_revoked_count;
END;
$$;

REVOKE ALL ON FUNCTION public.revoke_user_sessions(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_user_sessions(UUID, UUID, TEXT) TO service_role;

-- ------------------------------------------------------------------------------
-- 3. RFC 6238 TOTP MFA FACTORS (ENCRYPTED AT REST, SERVICE-ROLE ONLY)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_mfa_factors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  factor_type TEXT NOT NULL DEFAULT 'totp' CHECK (factor_type = 'totp'),
  encrypted_secret TEXT NOT NULL,
  is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  last_verified_step BIGINT,
  enrolled_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  verified_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.user_mfa_factors ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.user_mfa_factors FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.user_mfa_factors TO service_role;

-- ------------------------------------------------------------------------------
-- 4. SINGLE-USE SALTED-HASHED MFA RECOVERY CODES (SERVICE-ROLE ONLY)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_mfa_recovery_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  code_salt TEXT NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_mfa_recovery_codes_user_unused
  ON public.user_mfa_recovery_codes (user_id)
  WHERE used_at IS NULL;

ALTER TABLE public.user_mfa_recovery_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.user_mfa_recovery_codes FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.user_mfa_recovery_codes TO service_role;

-- ------------------------------------------------------------------------------
-- 5. VERIFIED EMAIL CHANGE REQUESTS (SERVICE-ROLE ONLY)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.email_change_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  new_email TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  attempts INT NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_email_change_requests_user_active
  ON public.email_change_requests (user_id, created_at DESC)
  WHERE consumed_at IS NULL;

ALTER TABLE public.email_change_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.email_change_requests FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.email_change_requests TO service_role;

-- ------------------------------------------------------------------------------
-- 6. RE-ASSERT UNIVERSAL SECURITY DEFINER HARDENING ACROSS PUBLIC SCHEMA
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  fn RECORD;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef = true
  LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path = public, pg_temp;', fn.sig);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated;', fn.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role;', fn.sig);
  END LOOP;
END $$;
