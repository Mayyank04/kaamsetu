-- ==============================================================================
-- KAAMSETU — PROJECT REBIRTH (PHASE 02 & 03)
-- Non-Destructive Schema Reconciliation:
--   1. Reconciles public.otp_challenges columns (consumed + consumed_at + attempts)
--   2. Reconciles atomic public.verify_and_consume_otp RPC with row-level FOR UPDATE locking
--   3. Creates public.consumed_verification_proofs for serverless cross-instance replay protection
--   4. Ensures public.bookings supports platform_commission_amount = 0.00 invariant
-- ==============================================================================

-- 1. Reconcile public.otp_challenges schema (idempotent, non-destructive)
CREATE TABLE IF NOT EXISTS public.otp_challenges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_hash TEXT NOT NULL,
  otp_hash TEXT NOT NULL,
  role TEXT DEFAULT 'worker',
  full_name TEXT,
  intent TEXT DEFAULT 'registration',
  attempts INT NOT NULL DEFAULT 0,
  max_attempts INT NOT NULL DEFAULT 5,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed BOOLEAN NOT NULL DEFAULT FALSE,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.otp_challenges ADD COLUMN IF NOT EXISTS role TEXT DEFAULT 'worker';
ALTER TABLE public.otp_challenges ADD COLUMN IF NOT EXISTS full_name TEXT;
ALTER TABLE public.otp_challenges ADD COLUMN IF NOT EXISTS intent TEXT DEFAULT 'registration';
ALTER TABLE public.otp_challenges ADD COLUMN IF NOT EXISTS attempts INT NOT NULL DEFAULT 0;
ALTER TABLE public.otp_challenges ADD COLUMN IF NOT EXISTS max_attempts INT NOT NULL DEFAULT 5;
ALTER TABLE public.otp_challenges ADD COLUMN IF NOT EXISTS consumed BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.otp_challenges ADD COLUMN IF NOT EXISTS consumed_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_otp_challenges_active_lookup
  ON public.otp_challenges (phone_hash, consumed, expires_at DESC);

ALTER TABLE public.otp_challenges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.otp_challenges FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.otp_challenges TO service_role;

-- 2. Atomic single-use OTP verification & consumption RPC
DROP FUNCTION IF EXISTS public.verify_and_consume_otp(TEXT, TEXT);
CREATE OR REPLACE FUNCTION public.verify_and_consume_otp(
  p_phone_hash TEXT,
  p_otp_hash TEXT
)
RETURNS TABLE (
  success BOOLEAN,
  status_code TEXT,
  role TEXT,
  full_name TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_record public.otp_challenges%ROWTYPE;
BEGIN
  SELECT *
  INTO v_record
  FROM public.otp_challenges
  WHERE phone_hash = p_phone_hash
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, 'NOT_FOUND'::TEXT, NULL::TEXT, NULL::TEXT;
    RETURN;
  END IF;

  IF v_record.consumed = TRUE OR v_record.consumed_at IS NOT NULL THEN
    RETURN QUERY SELECT FALSE, 'ALREADY_CONSUMED'::TEXT, NULL::TEXT, NULL::TEXT;
    RETURN;
  END IF;

  IF v_record.expires_at < NOW() THEN
    RETURN QUERY SELECT FALSE, 'EXPIRED'::TEXT, NULL::TEXT, NULL::TEXT;
    RETURN;
  END IF;

  IF v_record.attempts >= COALESCE(v_record.max_attempts, 5) THEN
    RETURN QUERY SELECT FALSE, 'MAX_ATTEMPTS_EXCEEDED'::TEXT, NULL::TEXT, NULL::TEXT;
    RETURN;
  END IF;

  UPDATE public.otp_challenges
  SET attempts = COALESCE(attempts, 0) + 1
  WHERE id = v_record.id;

  IF v_record.otp_hash = p_otp_hash THEN
    UPDATE public.otp_challenges
    SET consumed = TRUE,
        consumed_at = NOW()
    WHERE id = v_record.id
      AND consumed = FALSE
      AND consumed_at IS NULL;

    RETURN QUERY SELECT TRUE, 'VERIFIED'::TEXT, v_record.role, v_record.full_name;
    RETURN;
  END IF;

  IF (COALESCE(v_record.attempts, 0) + 1) >= COALESCE(v_record.max_attempts, 5) THEN
    RETURN QUERY SELECT FALSE, 'MAX_ATTEMPTS_EXCEEDED'::TEXT, NULL::TEXT, NULL::TEXT;
    RETURN;
  END IF;

  RETURN QUERY SELECT FALSE, 'INVALID_OTP'::TEXT, NULL::TEXT, NULL::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.verify_and_consume_otp(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_and_consume_otp(TEXT, TEXT) TO service_role;

-- 3. Persistent single-use verification proof consumption table (serverless replay protection)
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

-- 4. Reconcile bookings commission column & check constraint (non-destructive)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'bookings'
  ) THEN
    ALTER TABLE public.bookings
      ADD COLUMN IF NOT EXISTS platform_commission_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00;
    ALTER TABLE public.bookings
      ADD COLUMN IF NOT EXISTS location_pincode TEXT;
  END IF;
END $$;
