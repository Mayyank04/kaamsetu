-- ==============================================================================
-- KAAMSETU 2.0 — PHASE 12: CUSTOMER EXPERIENCE & COMPLETE BOOKING LIFECYCLE
-- ==============================================================================
-- Idempotent migration adding:
--   1. Booking lifecycle columns (idempotency_key, payment_status, rescheduling,
--      completion confirmation timestamps, dispute_status)
--   2. Database-backed idempotency, duplicate prevention & concurrent worker
--      time-slot conflict unique partial indexes
--   3. One-review-per-booking database unique constraint
--   4. User notifications table (`public.user_notifications`) with owner-only RLS
--   5. Booking disputes & support table (`public.booking_disputes`) with
--      participant-only RLS
--   6. Atomic SECURITY DEFINER RPCs (`create_booking_atomic`,
--      `transition_booking_atomic`, `reschedule_booking_atomic`) with strict
--      search_path, service_role-only grants, zero-commission guard, and
--      advisory-lock serialization against concurrent booking races.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. EXTEND public.bookings FOR FULL LIFECYCLE, IDEMPOTENCY & PRICING CLARITY
-- ------------------------------------------------------------------------------
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT,
  ADD COLUMN IF NOT EXISTS payment_status TEXT NOT NULL DEFAULT 'direct_on_completion',
  ADD COLUMN IF NOT EXISTS rescheduled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reschedule_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS reschedule_reason TEXT,
  ADD COLUMN IF NOT EXISTS worker_completed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS customer_confirmed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS dispute_status TEXT NOT NULL DEFAULT 'none';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_bookings_payment_status') THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT chk_bookings_payment_status
      CHECK (payment_status IN (
        'direct_on_completion',
        'pending_settlement',
        'settled_direct',
        'disputed',
        'waived_cancelled'
      ));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_bookings_dispute_status') THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT chk_bookings_dispute_status
      CHECK (dispute_status IN ('none', 'open', 'under_review', 'resolved'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_bookings_reschedule_count_non_negative') THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT chk_bookings_reschedule_count_non_negative
      CHECK (reschedule_count >= 0 AND reschedule_count <= 20);
  END IF;
END $$;

-- Idempotency key uniqueness scoped per customer
CREATE UNIQUE INDEX IF NOT EXISTS uq_bookings_customer_idempotency_key
  ON public.bookings (customer_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- Database-backed active duplicate booking prevention
CREATE UNIQUE INDEX IF NOT EXISTS uq_bookings_active_duplicate
  ON public.bookings (customer_id, worker_profile_id, lower(service_title), scheduled_start)
  WHERE status IN ('requested', 'confirmed', 'in_progress');

-- Database-backed concurrent worker slot conflict guard for accepted/active bookings
CREATE UNIQUE INDEX IF NOT EXISTS uq_bookings_worker_active_slot
  ON public.bookings (worker_profile_id, scheduled_start)
  WHERE status IN ('confirmed', 'in_progress');

-- Fast lookups for customer and worker timelines
CREATE INDEX IF NOT EXISTS idx_bookings_customer_created
  ON public.bookings (customer_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_bookings_worker_schedule
  ON public.bookings (worker_profile_id, status, scheduled_start ASC);

-- ------------------------------------------------------------------------------
-- 2. ONE VERIFIED REVIEW PER COMPLETED BOOKING
-- ------------------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS uq_reviews_booking_id
  ON public.reviews (booking_id);

-- ------------------------------------------------------------------------------
-- 3. USER NOTIFICATIONS TABLE (OWNER-ONLY RLS)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  booking_id UUID REFERENCES public.bookings(id) ON DELETE SET NULL,
  type TEXT NOT NULL CHECK (type IN (
    'booking_requested',
    'booking_accepted',
    'booking_declined',
    'booking_started',
    'booking_completed',
    'booking_rescheduled',
    'booking_cancelled',
    'booking_dispute_opened',
    'review_received',
    'system_notice'
  )),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  action_url TEXT,
  is_read BOOLEAN NOT NULL DEFAULT false,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_notifications_user_unread
  ON public.user_notifications (user_id, is_read, created_at DESC);

ALTER TABLE public.user_notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own notifications" ON public.user_notifications;
CREATE POLICY "Users can view own notifications"
  ON public.user_notifications
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can mark own notifications read" ON public.user_notifications;
CREATE POLICY "Users can mark own notifications read"
  ON public.user_notifications
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Prevent direct client-forged notifications (insert strictly via server/service_role RPC)
DROP POLICY IF EXISTS "Service role inserts notifications" ON public.user_notifications;
CREATE POLICY "Service role inserts notifications"
  ON public.user_notifications
  FOR INSERT
  TO service_role
  WITH CHECK (true);

GRANT SELECT, UPDATE ON public.user_notifications TO authenticated;
GRANT ALL ON public.user_notifications TO service_role;

-- ------------------------------------------------------------------------------
-- 4. BOOKING DISPUTES & SUPPORT INITIATION TABLE (PARTICIPANT-ONLY RLS)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.booking_disputes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  raised_by_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  raised_by_role TEXT NOT NULL CHECK (raised_by_role IN ('customer', 'worker', 'contractor', 'admin')),
  category TEXT NOT NULL CHECK (category IN (
    'no_show',
    'work_quality',
    'pricing_mismatch',
    'safety_conduct',
    'cancellation_dispute',
    'support_help'
  )),
  reason TEXT NOT NULL CHECK (length(trim(reason)) >= 10),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'under_review', 'resolved', 'closed')),
  resolution_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_booking_disputes_booking_created
  ON public.booking_disputes (booking_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_booking_disputes_active_per_raiser
  ON public.booking_disputes (booking_id, raised_by_user_id)
  WHERE status IN ('open', 'under_review');

ALTER TABLE public.booking_disputes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Booking participants can view booking disputes" ON public.booking_disputes;
CREATE POLICY "Booking participants can view booking disputes"
  ON public.booking_disputes
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.bookings b
      LEFT JOIN public.worker_profiles wp ON wp.id = b.worker_profile_id
      WHERE b.id = booking_disputes.booking_id
        AND (b.customer_id = auth.uid() OR wp.user_id = auth.uid())
    )
  );

DROP POLICY IF EXISTS "Booking participants can create booking disputes" ON public.booking_disputes;
CREATE POLICY "Booking participants can create booking disputes"
  ON public.booking_disputes
  FOR INSERT
  TO authenticated
  WITH CHECK (
    raised_by_user_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.bookings b
      LEFT JOIN public.worker_profiles wp ON wp.id = b.worker_profile_id
      WHERE b.id = booking_disputes.booking_id
        AND (b.customer_id = auth.uid() OR wp.user_id = auth.uid())
    )
  );

GRANT SELECT, INSERT ON public.booking_disputes TO authenticated;
GRANT ALL ON public.booking_disputes TO service_role;

-- ------------------------------------------------------------------------------
-- 5. ATOMIC TRANSACTIONAL BOOKING RPCs (SECURITY DEFINER, SERVICE_ROLE ONLY)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_booking_atomic(
  p_customer_id UUID,
  p_worker_profile_id UUID,
  p_service_title TEXT,
  p_description TEXT,
  p_location_address TEXT,
  p_location_city TEXT,
  p_location_pincode TEXT,
  p_scheduled_start TIMESTAMPTZ,
  p_scheduled_end TIMESTAMPTZ,
  p_estimated_cost NUMERIC,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_worker_user_id UUID;
  v_worker_published BOOLEAN;
  v_worker_account_status TEXT;
  v_existing public.bookings%ROWTYPE;
  v_conflict_id UUID;
  v_created public.bookings%ROWTYPE;
  v_slot_end TIMESTAMPTZ;
BEGIN
  -- Serialize concurrent writes per worker_profile_id inside this transaction
  PERFORM pg_advisory_xact_lock(hashtext('booking_worker_' || p_worker_profile_id::text));

  IF p_estimated_cost IS NULL OR p_estimated_cost <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_COST', 'message', 'Estimated cost must be positive.');
  END IF;

  -- Check idempotency key first (scoped to caller)
  IF p_idempotency_key IS NOT NULL AND length(trim(p_idempotency_key)) > 0 THEN
    SELECT * INTO v_existing
    FROM public.bookings
    WHERE customer_id = p_customer_id
      AND idempotency_key = trim(p_idempotency_key)
    LIMIT 1;

    IF FOUND THEN
      IF v_existing.worker_profile_id <> p_worker_profile_id
         OR lower(v_existing.service_title) <> lower(trim(p_service_title)) THEN
        RETURN jsonb_build_object(
          'ok', false,
          'code', 'IDEMPOTENCY_CONFLICT',
          'message', 'This Idempotency-Key was already used for a different booking request.'
        );
      END IF;
      RETURN jsonb_build_object(
        'ok', true,
        'idempotent_replay', true,
        'booking', to_jsonb(v_existing)
      );
    END IF;
  END IF;

  -- Verify target worker exists, is published, and account is active
  SELECT wp.user_id, wp.is_published, COALESCE(p.account_status, 'active')
  INTO v_worker_user_id, v_worker_published, v_worker_account_status
  FROM public.worker_profiles wp
  JOIN public.profiles p ON p.id = wp.user_id
  WHERE wp.id = p_worker_profile_id
  FOR SHARE;

  IF NOT FOUND OR NOT v_worker_published OR v_worker_account_status <> 'active' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'WORKER_UNAVAILABLE',
      'message', 'The selected professional profile is not currently available for booking.'
    );
  END IF;

  IF v_worker_user_id = p_customer_id THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'SELF_BOOKING_FORBIDDEN',
      'message', 'You cannot create a booking for your own worker profile.'
    );
  END IF;

  -- Database-backed duplicate active booking guard
  SELECT * INTO v_existing
  FROM public.bookings
  WHERE customer_id = p_customer_id
    AND worker_profile_id = p_worker_profile_id
    AND lower(service_title) = lower(trim(p_service_title))
    AND scheduled_start = p_scheduled_start
    AND status IN ('requested', 'confirmed', 'in_progress')
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'DUPLICATE_BOOKING',
      'booking_reference', v_existing.booking_reference,
      'message', 'You already sent this exact booking request.'
    );
  END IF;

  -- Overlapping active slot conflict check (2-hour window if scheduled_end is omitted)
  v_slot_end := COALESCE(p_scheduled_end, p_scheduled_start + INTERVAL '2 hours');
  SELECT b.id INTO v_conflict_id
  FROM public.bookings b
  WHERE b.worker_profile_id = p_worker_profile_id
    AND b.status IN ('confirmed', 'in_progress')
    AND b.scheduled_start < v_slot_end
    AND COALESCE(b.scheduled_end, b.scheduled_start + INTERVAL '2 hours') > p_scheduled_start
  LIMIT 1;

  IF v_conflict_id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'WORKER_SLOT_CONFLICT',
      'message', 'This professional is already booked for an overlapping time slot. Please choose another date or time.'
    );
  END IF;

  INSERT INTO public.bookings (
    customer_id,
    worker_profile_id,
    service_title,
    description,
    location_address,
    location_city,
    location_pincode,
    scheduled_start,
    scheduled_end,
    estimated_cost,
    platform_commission_amount,
    payment_status,
    status,
    idempotency_key
  ) VALUES (
    p_customer_id,
    p_worker_profile_id,
    trim(p_service_title),
    NULLIF(trim(COALESCE(p_description, '')), ''),
    trim(p_location_address),
    trim(p_location_city),
    NULLIF(trim(COALESCE(p_location_pincode, '')), ''),
    p_scheduled_start,
    p_scheduled_end,
    p_estimated_cost,
    0.00,
    'direct_on_completion',
    'requested',
    NULLIF(trim(COALESCE(p_idempotency_key, '')), '')
  )
  RETURNING * INTO v_created;

  -- Deliver unread notification to assigned worker
  INSERT INTO public.user_notifications (
    user_id, booking_id, type, title, body, action_url
  ) VALUES (
    v_worker_user_id,
    v_created.id,
    'booking_requested',
    'New service request: ' || v_created.service_title,
    'Reference ' || v_created.booking_reference || ' in ' || v_created.location_city || '. Zero platform commission (₹0.00).',
    '/dashboard'
  );

  RETURN jsonb_build_object(
    'ok', true,
    'idempotent_replay', false,
    'booking', to_jsonb(v_created)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.transition_booking_atomic(
  p_booking_id UUID,
  p_actor_user_id UUID,
  p_actor_role TEXT,
  p_target_status TEXT,
  p_cancellation_reason TEXT DEFAULT NULL,
  p_final_cost NUMERIC DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
  v_worker_user_id UUID;
  v_is_customer BOOLEAN;
  v_is_worker BOOLEAN;
  v_is_admin BOOLEAN;
  v_slot_end TIMESTAMPTZ;
  v_conflict_id UUID;
  v_updated public.bookings%ROWTYPE;
  v_payment_status TEXT;
  v_notify_user_id UUID;
  v_notify_type TEXT;
  v_notify_title TEXT;
  v_notify_body TEXT;
  v_notify_url TEXT;
BEGIN
  -- Lock booking row first to eliminate concurrent status transition races
  SELECT * INTO v_booking
  FROM public.bookings
  WHERE id = p_booking_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Booking record not found.');
  END IF;

  SELECT user_id INTO v_worker_user_id
  FROM public.worker_profiles
  WHERE id = v_booking.worker_profile_id;

  v_is_customer := (v_booking.customer_id = p_actor_user_id);
  v_is_worker := (v_worker_user_id = p_actor_user_id);
  v_is_admin := (p_actor_role = 'admin');

  IF NOT v_is_customer AND NOT v_is_worker AND NOT v_is_admin THEN
    RETURN jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', 'You are not an authorized participant for this booking.');
  END IF;

  IF v_booking.status IN ('completed', 'cancelled') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'TERMINAL_STATE', 'message', 'This booking is already ' || v_booking.status || ' and cannot be changed.');
  END IF;

  -- Role-based transition matrix
  IF p_target_status = 'confirmed' AND NOT (v_is_worker OR v_is_admin) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'FORBIDDEN_ROLE_TRANSITION', 'message', 'Only the assigned worker can accept this booking.');
  END IF;

  IF p_target_status = 'in_progress' AND NOT (v_is_worker OR v_is_admin) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'FORBIDDEN_ROLE_TRANSITION', 'message', 'Only the assigned worker can mark work in progress.');
  END IF;

  IF p_target_status = 'completed' AND v_booking.status = 'confirmed' AND v_is_customer AND NOT (v_is_worker OR v_is_admin) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'FORBIDDEN_ROLE_TRANSITION', 'message', 'Completion can be confirmed by the customer once work is marked in progress by the worker.');
  END IF;

  -- When accepting a booking, acquire per-worker lock and verify no overlapping accepted slot
  IF p_target_status = 'confirmed' THEN
    PERFORM pg_advisory_xact_lock(hashtext('booking_worker_' || v_booking.worker_profile_id::text));
    v_slot_end := COALESCE(v_booking.scheduled_end, v_booking.scheduled_start + INTERVAL '2 hours');
    SELECT b.id INTO v_conflict_id
    FROM public.bookings b
    WHERE b.worker_profile_id = v_booking.worker_profile_id
      AND b.id <> v_booking.id
      AND b.status IN ('confirmed', 'in_progress')
      AND b.scheduled_start < v_slot_end
      AND COALESCE(b.scheduled_end, b.scheduled_start + INTERVAL '2 hours') > v_booking.scheduled_start
    LIMIT 1;

    IF v_conflict_id IS NOT NULL THEN
      RETURN jsonb_build_object(
        'ok', false,
        'code', 'WORKER_SLOT_CONFLICT',
        'message', 'You already have another confirmed or in-progress booking during this time slot.'
      );
    END IF;
  END IF;

  v_payment_status := CASE
    WHEN p_target_status = 'completed' THEN 'settled_direct'
    WHEN p_target_status = 'cancelled' THEN 'waived_cancelled'
    ELSE v_booking.payment_status
  END;

  UPDATE public.bookings
  SET
    status = p_target_status::booking_status,
    cancellation_reason = COALESCE(NULLIF(trim(p_cancellation_reason), ''), cancellation_reason),
    final_cost = CASE
      WHEN p_target_status = 'completed' THEN COALESCE(p_final_cost, final_cost, estimated_cost)
      ELSE final_cost
    END,
    payment_status = v_payment_status,
    worker_completed_at = CASE
      WHEN p_target_status = 'completed' AND (v_is_worker OR v_is_admin) THEN COALESCE(worker_completed_at, now())
      ELSE worker_completed_at
    END,
    customer_confirmed_at = CASE
      WHEN p_target_status = 'completed' AND v_is_customer THEN COALESCE(customer_confirmed_at, now())
      ELSE customer_confirmed_at
    END,
    updated_at = now()
  WHERE id = p_booking_id
  RETURNING * INTO v_updated;

  -- Dispatch unread counterparty notification
  IF v_is_worker THEN
    v_notify_user_id := v_booking.customer_id;
    v_notify_url := '/customer/bookings';
  ELSE
    v_notify_user_id := v_worker_user_id;
    v_notify_url := '/dashboard';
  END IF;

  IF v_notify_user_id IS NOT NULL THEN
    IF p_target_status = 'confirmed' THEN
      v_notify_type := 'booking_accepted';
      v_notify_title := 'Booking accepted: ' || v_booking.service_title;
      v_notify_body := 'Reference ' || v_booking.booking_reference || ' was accepted. Direct contact coordination is now unlocked.';
    ELSIF p_target_status = 'in_progress' THEN
      v_notify_type := 'booking_started';
      v_notify_title := 'Work started: ' || v_booking.service_title;
      v_notify_body := 'The assigned professional has marked booking ' || v_booking.booking_reference || ' in progress.';
    ELSIF p_target_status = 'completed' THEN
      v_notify_type := 'booking_completed';
      v_notify_title := 'Booking completed: ' || v_booking.service_title;
      v_notify_body := 'Booking ' || v_booking.booking_reference || ' is complete (₹0.00 commission).';
    ELSIF p_target_status = 'cancelled' THEN
      v_notify_type := CASE WHEN v_is_worker AND v_booking.status = 'requested' THEN 'booking_declined' ELSE 'booking_cancelled' END;
      v_notify_title := CASE WHEN v_is_worker AND v_booking.status = 'requested' THEN 'Booking declined: ' ELSE 'Booking cancelled: ' END || v_booking.service_title;
      v_notify_body := COALESCE(NULLIF(trim(p_cancellation_reason), ''), 'Booking ' || v_booking.booking_reference || ' was cancelled.');
    END IF;

    IF v_notify_type IS NOT NULL THEN
      INSERT INTO public.user_notifications (user_id, booking_id, type, title, body, action_url)
      VALUES (v_notify_user_id, v_booking.id, v_notify_type, v_notify_title, v_notify_body, v_notify_url);
    END IF;
  END IF;

  RETURN jsonb_build_object('ok', true, 'booking', to_jsonb(v_updated));
END;
$$;

CREATE OR REPLACE FUNCTION public.reschedule_booking_atomic(
  p_booking_id UUID,
  p_actor_user_id UUID,
  p_actor_role TEXT,
  p_new_scheduled_start TIMESTAMPTZ,
  p_new_scheduled_end TIMESTAMPTZ DEFAULT NULL,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
  v_worker_user_id UUID;
  v_slot_end TIMESTAMPTZ;
  v_conflict_id UUID;
  v_updated public.bookings%ROWTYPE;
  v_notify_user_id UUID;
BEGIN
  SELECT * INTO v_booking
  FROM public.bookings
  WHERE id = p_booking_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', 'Booking record not found.');
  END IF;

  SELECT user_id INTO v_worker_user_id
  FROM public.worker_profiles
  WHERE id = v_booking.worker_profile_id;

  IF v_booking.customer_id <> p_actor_user_id
     AND v_worker_user_id <> p_actor_user_id
     AND p_actor_role <> 'admin' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', 'You are not authorized to reschedule this booking.');
  END IF;

  IF v_booking.status NOT IN ('requested', 'confirmed') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_STATE', 'message', 'Only requested or confirmed bookings can be rescheduled.');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('booking_worker_' || v_booking.worker_profile_id::text));
  v_slot_end := COALESCE(p_new_scheduled_end, p_new_scheduled_start + INTERVAL '2 hours');

  SELECT b.id INTO v_conflict_id
  FROM public.bookings b
  WHERE b.worker_profile_id = v_booking.worker_profile_id
    AND b.id <> v_booking.id
    AND b.status IN ('confirmed', 'in_progress')
    AND b.scheduled_start < v_slot_end
    AND COALESCE(b.scheduled_end, b.scheduled_start + INTERVAL '2 hours') > p_new_scheduled_start
  LIMIT 1;

  IF v_conflict_id IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'WORKER_SLOT_CONFLICT', 'message', 'The selected new time conflicts with another confirmed booking.');
  END IF;

  UPDATE public.bookings
  SET
    scheduled_start = p_new_scheduled_start,
    scheduled_end = p_new_scheduled_end,
    rescheduled_at = now(),
    reschedule_count = reschedule_count + 1,
    reschedule_reason = NULLIF(trim(COALESCE(p_reason, '')), ''),
    updated_at = now()
  WHERE id = p_booking_id
  RETURNING * INTO v_updated;

  v_notify_user_id := CASE WHEN p_actor_user_id = v_booking.customer_id THEN v_worker_user_id ELSE v_booking.customer_id END;
  IF v_notify_user_id IS NOT NULL THEN
    INSERT INTO public.user_notifications (user_id, booking_id, type, title, body, action_url)
    VALUES (
      v_notify_user_id,
      v_booking.id,
      'booking_rescheduled',
      'Booking rescheduled: ' || v_booking.service_title,
      'Reference ' || v_booking.booking_reference || ' moved to ' || to_char(p_new_scheduled_start AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC.',
      CASE WHEN v_notify_user_id = v_worker_user_id THEN '/dashboard' ELSE '/customer/bookings' END
    );
  END IF;

  RETURN jsonb_build_object('ok', true, 'booking', to_jsonb(v_updated));
END;
$$;

-- Restrict SECURITY DEFINER RPC execution strictly to service_role
REVOKE ALL ON FUNCTION public.create_booking_atomic(UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, NUMERIC, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_booking_atomic(UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, NUMERIC, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.transition_booking_atomic(UUID, UUID, TEXT, TEXT, TEXT, NUMERIC) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.transition_booking_atomic(UUID, UUID, TEXT, TEXT, TEXT, NUMERIC) TO service_role;

REVOKE ALL ON FUNCTION public.reschedule_booking_atomic(UUID, UUID, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reschedule_booking_atomic(UUID, UUID, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT) TO service_role;
