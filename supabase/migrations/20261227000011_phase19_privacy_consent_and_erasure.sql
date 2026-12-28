-- ==============================================================================
-- KAAMSETU 2.0 — PHASE 19: PRIVACY ENGINEERING, CONSENT LEDGER & DATA RIGHTS
-- Migration 59 (Idempotent & Schema-Reconciled across Legacy + Empty DBs)
-- ==============================================================================
-- Delivers:
--   1. Reconciles public.user_consents across legacy (Phase 39/40) and fresh DBs,
--      adding explicit action ('granted' | 'withdrawn'), source_surface, ip_hash,
--      strict owner + admin RLS, and append-only immutability trigger.
--   2. public.privacy_data_requests table tracking self-service data exports,
--      consent withdrawals, and account deletion requests with owner + admin RLS.
--   3. Tightens overly permissive worker_privacy_settings SELECT USING (true) policy.
-- ==============================================================================

-- 1. Reconcile & harden public.user_consents
CREATE TABLE IF NOT EXISTS public.user_consents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  consent_type TEXT NOT NULL DEFAULT 'terms_and_privacy_core',
  consent_version TEXT NOT NULL DEFAULT '2026.12-phase19',
  consent_purpose TEXT NOT NULL DEFAULT 'workforce_identity_registration',
  granted BOOLEAN NOT NULL DEFAULT TRUE,
  action TEXT NOT NULL DEFAULT 'granted' CHECK (action IN ('granted', 'withdrawn')),
  source_surface TEXT NOT NULL DEFAULT 'registration',
  granted_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  withdrawn_at TIMESTAMPTZ,
  ip_hash TEXT,
  context_metadata JSONB DEFAULT '{}'::jsonb
);

DO $$
BEGIN
  -- Relax legacy NOT NULL on phone_hash if present from pre-Phase-40 schema
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'user_consents'
      AND column_name = 'phone_hash' AND is_nullable = 'NO'
  ) THEN
    ALTER TABLE public.user_consents ALTER COLUMN phone_hash DROP NOT NULL;
    ALTER TABLE public.user_consents ALTER COLUMN phone_hash SET DEFAULT '';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'user_consents' AND column_name = 'consent_type'
  ) THEN
    ALTER TABLE public.user_consents
      ADD COLUMN consent_type TEXT NOT NULL DEFAULT 'terms_and_privacy_core';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'user_consents' AND column_name = 'consent_version'
  ) THEN
    ALTER TABLE public.user_consents
      ADD COLUMN consent_version TEXT NOT NULL DEFAULT '2026.12-phase19';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'user_consents' AND column_name = 'consent_purpose'
  ) THEN
    ALTER TABLE public.user_consents
      ADD COLUMN consent_purpose TEXT NOT NULL DEFAULT 'workforce_identity_registration';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'user_consents' AND column_name = 'granted'
  ) THEN
    ALTER TABLE public.user_consents
      ADD COLUMN granted BOOLEAN NOT NULL DEFAULT TRUE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'user_consents' AND column_name = 'granted_at'
  ) THEN
    ALTER TABLE public.user_consents
      ADD COLUMN granted_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now());
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'user_consents' AND column_name = 'context_metadata'
  ) THEN
    ALTER TABLE public.user_consents
      ADD COLUMN context_metadata JSONB DEFAULT '{}'::jsonb;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'user_consents' AND column_name = 'action'
  ) THEN
    ALTER TABLE public.user_consents
      ADD COLUMN action TEXT NOT NULL DEFAULT 'granted'
      CHECK (action IN ('granted', 'withdrawn'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'user_consents' AND column_name = 'source_surface'
  ) THEN
    ALTER TABLE public.user_consents
      ADD COLUMN source_surface TEXT NOT NULL DEFAULT 'registration';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'user_consents' AND column_name = 'withdrawn_at'
  ) THEN
    ALTER TABLE public.user_consents
      ADD COLUMN withdrawn_at TIMESTAMPTZ;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'user_consents' AND column_name = 'ip_hash'
  ) THEN
    ALTER TABLE public.user_consents
      ADD COLUMN ip_hash TEXT;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_user_consents_user_type_time
  ON public.user_consents (user_id, consent_type, granted_at DESC);

ALTER TABLE public.user_consents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.user_consents FROM PUBLIC, anon;
GRANT SELECT, INSERT ON TABLE public.user_consents TO authenticated;
GRANT ALL ON TABLE public.user_consents TO service_role;

DROP POLICY IF EXISTS "Users can read own consent history" ON public.user_consents;
CREATE POLICY "Users can read own consent history"
  ON public.user_consents FOR SELECT
  TO authenticated
  USING (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  );

DROP POLICY IF EXISTS "Users can append own consent decisions" ON public.user_consents;
CREATE POLICY "Users can append own consent decisions"
  ON public.user_consents FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  );

-- Enforce append-only consent audit log (UPDATE / DELETE blocked for audit integrity)
CREATE OR REPLACE FUNCTION public.fn_prevent_user_consent_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'user_consents is append-only; record a new withdrawn event instead of mutating or deleting historical consent proofs';
END;
$$;

REVOKE ALL ON FUNCTION public.fn_prevent_user_consent_mutation() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_prevent_user_consent_mutation() TO service_role;

DROP TRIGGER IF EXISTS trg_user_consents_immutable ON public.user_consents;
CREATE TRIGGER trg_user_consents_immutable
  BEFORE UPDATE OR DELETE ON public.user_consents
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_prevent_user_consent_mutation();

-- 2. Self-service privacy data requests (portable exports & erasure requests)
CREATE TABLE IF NOT EXISTS public.privacy_data_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  request_type TEXT NOT NULL CHECK (request_type IN ('data_export', 'account_deletion', 'consent_withdrawal')),
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('requested', 'processing', 'completed', 'rejected')),
  export_format TEXT CHECK (export_format IS NULL OR export_format IN ('json', 'csv', 'html')),
  export_sha256 TEXT,
  retention_basis TEXT,
  reason TEXT,
  summary_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_privacy_data_requests_user_time
  ON public.privacy_data_requests (user_id, requested_at DESC);

ALTER TABLE public.privacy_data_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.privacy_data_requests FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON TABLE public.privacy_data_requests TO authenticated;
GRANT ALL ON TABLE public.privacy_data_requests TO service_role;

DROP POLICY IF EXISTS "Users can view own privacy requests" ON public.privacy_data_requests;
CREATE POLICY "Users can view own privacy requests"
  ON public.privacy_data_requests FOR SELECT
  TO authenticated
  USING (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  );

DROP POLICY IF EXISTS "Users can create own privacy requests" ON public.privacy_data_requests;
CREATE POLICY "Users can create own privacy requests"
  ON public.privacy_data_requests FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  );

DROP POLICY IF EXISTS "Admins can update privacy request status" ON public.privacy_data_requests;
CREATE POLICY "Admins can update privacy request status"
  ON public.privacy_data_requests FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  );

-- 3. Tighten overly permissive verifier read policy on worker_privacy_settings
-- Previously USING (true) exposed every worker's privacy config to any authenticated user.
DROP POLICY IF EXISTS "Verifiers can read worker privacy settings for active grants" ON public.worker_privacy_settings;
DROP POLICY IF EXISTS "Owner and admins can read worker privacy settings" ON public.worker_privacy_settings;
CREATE POLICY "Owner and admins can read worker privacy settings"
  ON public.worker_privacy_settings FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.worker_profiles wp
      WHERE wp.id = worker_privacy_settings.worker_profile_id
        AND wp.user_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  );
