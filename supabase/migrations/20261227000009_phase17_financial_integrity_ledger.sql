-- ==============================================================================
-- KAAMSETU 2.0 — PHASE 17: PAYMENTS, BILLING & FINANCIAL INTEGRITY
-- ==============================================================================
-- Idempotent migration delivering:
--   1. Exact integer minor-unit (paise, 1 INR = 100 paise) columns, CHECK
--      constraints, idempotency_key & gateway_payment_id uniqueness, test/live
--      segregation, and order state-machine transition trigger on
--      `public.subscription_orders`
--   2. Signature-verification, test-mode, and composite gateway+event uniqueness
--      on `public.payment_webhook_events`
--   3. Minor-unit paise parity, SAC 998313 metadata, order linkage, and
--      test/live segregation on `public.financial_gst_ledger`
--   4. Expanded reconciliation exception types, minor-unit amount_paise, and
--      strict Admin/service_role RLS on `public.financial_reconciliation_exceptions`
--   5. Immutable append-only `public.financial_audit_events` table with
--      permanent worker_commission_paise = 0 CHECK, update/delete blocking
--      trigger, and org-scoped/admin RLS
--   6. Hardened `SET search_path = public, pg_temp` + zero-commission column
--      enforcement on `public.worker_payout_confirmations` and financial triggers
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. SUBSCRIPTION ORDERS: MINOR-UNIT PAISE, IDEMPOTENCY, TEST/LIVE & STATE GUARD
-- ------------------------------------------------------------------------------
ALTER TABLE public.subscription_orders
  ADD COLUMN IF NOT EXISTS base_amount_paise BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS gst_amount_paise BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cgst_paise BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS sgst_paise BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS igst_paise BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_amount_paise BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS refunded_amount_paise BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS is_test_mode BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS transaction_mode TEXT NOT NULL DEFAULT 'sandbox',
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT,
  ADD COLUMN IF NOT EXISTS invoice_number TEXT,
  ADD COLUMN IF NOT EXISTS credit_note_number TEXT,
  ADD COLUMN IF NOT EXISTS contractor_state_code TEXT NOT NULL DEFAULT '18',
  ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS refunded_at TIMESTAMPTZ;

-- Backfill existing rows cleanly into integer minor units and explicit test/live modes
UPDATE public.subscription_orders
SET
  base_amount_paise = ROUND(COALESCE(base_amount, 0) * 100)::BIGINT,
  gst_amount_paise = ROUND(COALESCE(gst_amount, 0) * 100)::BIGINT,
  total_amount_paise = ROUND(COALESCE(base_amount, 0) * 100)::BIGINT + ROUND(COALESCE(gst_amount, 0) * 100)::BIGINT,
  cgst_paise = (ROUND(COALESCE(gst_amount, 0) * 100)::BIGINT / 2),
  sgst_paise = ROUND(COALESCE(gst_amount, 0) * 100)::BIGINT - (ROUND(COALESCE(gst_amount, 0) * 100)::BIGINT / 2),
  igst_paise = 0,
  is_test_mode = (payment_gateway = 'sandbox'),
  transaction_mode = CASE WHEN payment_gateway = 'sandbox' THEN 'sandbox' ELSE 'live' END
WHERE total_amount_paise = 0 AND COALESCE(total_amount, 0) > 0;

-- Reconcile status CHECK to include 'partially_refunded' and enforce financial invariants
DO $$
DECLARE
  v_con RECORD;
BEGIN
  FOR v_con IN
    SELECT conname, pg_get_constraintdef(oid) AS def
    FROM pg_constraint
    WHERE conrelid = 'public.subscription_orders'::regclass
      AND contype = 'c'
  LOOP
    IF v_con.def ILIKE '%status%'
       OR v_con.conname IN (
         'chk_sub_orders_status',
         'chk_sub_orders_currency_inr',
         'chk_sub_orders_transaction_mode',
         'chk_sub_orders_test_mode_consistency',
         'chk_sub_orders_paise_non_negative',
         'chk_sub_orders_paise_sum',
         'chk_sub_orders_gst_split',
         'chk_sub_orders_refund_bound',
         'chk_sub_orders_rupee_non_negative'
       ) THEN
      EXECUTE format('ALTER TABLE public.subscription_orders DROP CONSTRAINT %I', v_con.conname);
    END IF;
  END LOOP;

  ALTER TABLE public.subscription_orders
    ADD CONSTRAINT chk_sub_orders_status
    CHECK (status IN ('created', 'pending', 'authorized', 'captured', 'failed', 'refunded', 'partially_refunded'));

  ALTER TABLE public.subscription_orders
    ADD CONSTRAINT chk_sub_orders_currency_inr
    CHECK (currency = 'INR');

  ALTER TABLE public.subscription_orders
    ADD CONSTRAINT chk_sub_orders_transaction_mode
    CHECK (transaction_mode IN ('sandbox', 'razorpay_test', 'live'));

  ALTER TABLE public.subscription_orders
    ADD CONSTRAINT chk_sub_orders_test_mode_consistency
    CHECK (
      (transaction_mode = 'live' AND is_test_mode = false)
      OR (transaction_mode IN ('sandbox', 'razorpay_test') AND is_test_mode = true)
    );

  ALTER TABLE public.subscription_orders
    ADD CONSTRAINT chk_sub_orders_paise_non_negative
    CHECK (
      base_amount_paise >= 0
      AND gst_amount_paise >= 0
      AND cgst_paise >= 0
      AND sgst_paise >= 0
      AND igst_paise >= 0
      AND total_amount_paise >= 0
      AND refunded_amount_paise >= 0
    );

  ALTER TABLE public.subscription_orders
    ADD CONSTRAINT chk_sub_orders_paise_sum
    CHECK (total_amount_paise = base_amount_paise + gst_amount_paise);

  ALTER TABLE public.subscription_orders
    ADD CONSTRAINT chk_sub_orders_gst_split
    CHECK (cgst_paise + sgst_paise + igst_paise = gst_amount_paise);

  ALTER TABLE public.subscription_orders
    ADD CONSTRAINT chk_sub_orders_refund_bound
    CHECK (refunded_amount_paise <= total_amount_paise);

  ALTER TABLE public.subscription_orders
    ADD CONSTRAINT chk_sub_orders_rupee_non_negative
    CHECK (base_amount >= 0 AND gst_amount >= 0 AND total_amount >= 0);
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_subscription_orders_org_idempotency
  ON public.subscription_orders (organization_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_subscription_orders_gateway_payment_id
  ON public.subscription_orders (gateway_payment_id)
  WHERE gateway_payment_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_subscription_orders_invoice_number
  ON public.subscription_orders (invoice_number)
  WHERE invoice_number IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_subscription_orders_mode_status
  ON public.subscription_orders (is_test_mode, status, created_at DESC);

-- State-machine & immutability trigger on subscription_orders
CREATE OR REPLACE FUNCTION public.fn_enforce_subscription_order_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_allowed BOOLEAN := false;
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- Preserve compatibility for legacy rupee-only inserts by deriving exact integer paise
    IF NEW.total_amount_paise = 0 AND NEW.base_amount_paise = 0 AND NEW.gst_amount_paise = 0 AND NEW.total_amount > 0 THEN
      NEW.base_amount_paise := ROUND(NEW.base_amount * 100)::BIGINT;
      NEW.gst_amount_paise := ROUND(NEW.gst_amount * 100)::BIGINT;
      NEW.total_amount_paise := NEW.base_amount_paise + NEW.gst_amount_paise;
      IF COALESCE(NEW.contractor_state_code, '18') = '18' THEN
        NEW.cgst_paise := (NEW.gst_amount_paise / 2);
        NEW.sgst_paise := NEW.gst_amount_paise - NEW.cgst_paise;
        NEW.igst_paise := 0;
      ELSE
        NEW.cgst_paise := 0;
        NEW.sgst_paise := 0;
        NEW.igst_paise := NEW.gst_amount_paise;
      END IF;
    END IF;

    -- Keep legacy transaction_mode consistent with payment_gateway if left at default
    IF NEW.payment_gateway <> 'sandbox' AND NEW.transaction_mode = 'sandbox' AND NEW.is_test_mode = false THEN
      NEW.transaction_mode := 'live';
    END IF;

    RETURN NEW;
  END IF;

  -- UPDATE: immutable commercial core fields
  IF NEW.organization_id IS DISTINCT FROM OLD.organization_id
     OR NEW.order_reference IS DISTINCT FROM OLD.order_reference
     OR NEW.base_amount_paise IS DISTINCT FROM OLD.base_amount_paise
     OR NEW.gst_amount_paise IS DISTINCT FROM OLD.gst_amount_paise
     OR NEW.total_amount_paise IS DISTINCT FROM OLD.total_amount_paise
     OR NEW.is_test_mode IS DISTINCT FROM OLD.is_test_mode
     OR NEW.transaction_mode IS DISTINCT FROM OLD.transaction_mode THEN
    RAISE EXCEPTION 'ORDER_IMMUTABLE_FIELDS: Commercial amounts, organization, order reference, and transaction mode cannot be altered after order creation.'
      USING ERRCODE = 'P0010';
  END IF;

  -- Prevent tampering with an already bound gateway_payment_id
  IF OLD.gateway_payment_id IS NOT NULL
     AND NEW.gateway_payment_id IS DISTINCT FROM OLD.gateway_payment_id THEN
    RAISE EXCEPTION 'GATEWAY_PAYMENT_ID_IMMUTABLE: Captured gateway payment reference cannot be overwritten.'
      USING ERRCODE = 'P0011';
  END IF;

  -- Enforce strict order status transition state machine
  IF NEW.status = OLD.status THEN
    v_allowed := true;
  ELSIF OLD.status = 'created' AND NEW.status IN ('pending', 'authorized', 'captured', 'failed') THEN
    v_allowed := true;
  ELSIF OLD.status = 'pending' AND NEW.status IN ('authorized', 'captured', 'failed') THEN
    v_allowed := true;
  ELSIF OLD.status = 'authorized' AND NEW.status IN ('captured', 'failed') THEN
    v_allowed := true;
  ELSIF OLD.status = 'captured' AND NEW.status IN ('partially_refunded', 'refunded') THEN
    v_allowed := true;
  ELSIF OLD.status = 'partially_refunded' AND NEW.status IN ('refunded') THEN
    v_allowed := true;
  END IF;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'INVALID_ORDER_STATE_TRANSITION: Transition from % to % is prohibited.', OLD.status, NEW.status
      USING ERRCODE = 'P0012';
  END IF;

  -- Refund accounting invariants
  IF NEW.refunded_amount_paise < OLD.refunded_amount_paise THEN
    RAISE EXCEPTION 'REFUND_CLAWBACK_BLOCKED: refunded_amount_paise cannot decrease.'
      USING ERRCODE = 'P0013';
  END IF;

  IF NEW.status = 'refunded' THEN
    IF NEW.refunded_amount_paise = 0 THEN
      NEW.refunded_amount_paise := NEW.total_amount_paise;
    ELSIF NEW.refunded_amount_paise <> NEW.total_amount_paise THEN
      RAISE EXCEPTION 'FULL_REFUND_AMOUNT_MISMATCH: Full refund status requires refunded_amount_paise (%) to equal total_amount_paise (%).', NEW.refunded_amount_paise, NEW.total_amount_paise
        USING ERRCODE = 'P0014';
    END IF;
    NEW.refunded_at := COALESCE(NEW.refunded_at, timezone('utc'::text, now()));
  ELSIF NEW.status = 'partially_refunded' THEN
    IF NEW.refunded_amount_paise <= 0 OR NEW.refunded_amount_paise >= NEW.total_amount_paise THEN
      RAISE EXCEPTION 'PARTIAL_REFUND_AMOUNT_INVALID: Partial refund requires 0 < refunded_amount_paise < total_amount_paise.'
        USING ERRCODE = 'P0015';
    END IF;
    NEW.refunded_at := COALESCE(NEW.refunded_at, timezone('utc'::text, now()));
  END IF;

  IF NEW.status = 'captured' AND NEW.verified_at IS NULL THEN
    NEW.verified_at := timezone('utc'::text, now());
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_enforce_subscription_order_integrity() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_enforce_subscription_order_integrity() TO service_role;

DROP TRIGGER IF EXISTS trg_enforce_subscription_order_integrity ON public.subscription_orders;
CREATE TRIGGER trg_enforce_subscription_order_integrity
  BEFORE INSERT OR UPDATE ON public.subscription_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_enforce_subscription_order_integrity();

-- ------------------------------------------------------------------------------
-- 2. PAYMENT WEBHOOK EVENTS: SIGNATURE METADATA & COMPOSITE UNIQUENESS
-- ------------------------------------------------------------------------------
ALTER TABLE public.payment_webhook_events
  ADD COLUMN IF NOT EXISTS gateway_signature_verified BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_test_mode BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS order_reference TEXT,
  ADD COLUMN IF NOT EXISTS event_timestamp TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS received_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now());

CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_webhook_gateway_event
  ON public.payment_webhook_events (payment_gateway, event_id);

CREATE INDEX IF NOT EXISTS idx_payment_webhooks_order_ref
  ON public.payment_webhook_events (order_reference)
  WHERE order_reference IS NOT NULL;

-- ------------------------------------------------------------------------------
-- 3. FINANCIAL GST LEDGER: MINOR UNITS, ORDER LINKAGE & TEST/LIVE SEGREGATION
-- ------------------------------------------------------------------------------
ALTER TABLE public.financial_gst_ledger
  ADD COLUMN IF NOT EXISTS order_reference TEXT,
  ADD COLUMN IF NOT EXISTS taxable_amount_paise BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cgst_paise BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS sgst_paise BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS igst_paise BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_tax_paise BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS grand_total_paise BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS is_test_mode BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS credit_note_number TEXT,
  ADD COLUMN IF NOT EXISTS sac_code TEXT NOT NULL DEFAULT '998313';

UPDATE public.financial_gst_ledger
SET
  taxable_amount_paise = ROUND(taxable_amount * 100)::BIGINT,
  cgst_paise = ROUND(cgst_amount * 100)::BIGINT,
  sgst_paise = ROUND(sgst_amount * 100)::BIGINT,
  igst_paise = ROUND(igst_amount * 100)::BIGINT,
  total_tax_paise = ROUND(cgst_amount * 100)::BIGINT + ROUND(sgst_amount * 100)::BIGINT + ROUND(igst_amount * 100)::BIGINT,
  grand_total_paise = ROUND(taxable_amount * 100)::BIGINT + ROUND(cgst_amount * 100)::BIGINT + ROUND(sgst_amount * 100)::BIGINT + ROUND(igst_amount * 100)::BIGINT
WHERE grand_total_paise = 0 AND grand_total > 0;

CREATE OR REPLACE FUNCTION public.fn_sync_gst_ledger_paise()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.grand_total_paise = 0 AND NEW.taxable_amount_paise = 0 AND NEW.grand_total > 0 THEN
    NEW.taxable_amount_paise := ROUND(NEW.taxable_amount * 100)::BIGINT;
    NEW.cgst_paise := ROUND(NEW.cgst_amount * 100)::BIGINT;
    NEW.sgst_paise := ROUND(NEW.sgst_amount * 100)::BIGINT;
    NEW.igst_paise := ROUND(NEW.igst_amount * 100)::BIGINT;
    NEW.total_tax_paise := NEW.cgst_paise + NEW.sgst_paise + NEW.igst_paise;
    NEW.grand_total_paise := NEW.taxable_amount_paise + NEW.total_tax_paise;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_sync_gst_ledger_paise() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_sync_gst_ledger_paise() TO service_role;

DROP TRIGGER IF EXISTS trg_sync_gst_ledger_paise ON public.financial_gst_ledger;
CREATE TRIGGER trg_sync_gst_ledger_paise
  BEFORE INSERT ON public.financial_gst_ledger
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_sync_gst_ledger_paise();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.financial_gst_ledger'::regclass
      AND conname = 'chk_gst_ledger_paise_sum'
  ) THEN
    ALTER TABLE public.financial_gst_ledger
      ADD CONSTRAINT chk_gst_ledger_paise_sum
      CHECK (
        taxable_amount_paise >= 0
        AND cgst_paise >= 0
        AND sgst_paise >= 0
        AND igst_paise >= 0
        AND total_tax_paise = cgst_paise + sgst_paise + igst_paise
        AND grand_total_paise = taxable_amount_paise + total_tax_paise
      );
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_gst_ledger_order_ref
  ON public.financial_gst_ledger (order_reference)
  WHERE order_reference IS NOT NULL;

-- ------------------------------------------------------------------------------
-- 4. FINANCIAL RECONCILIATION EXCEPTIONS HARDENING
-- ------------------------------------------------------------------------------
ALTER TABLE public.financial_reconciliation_exceptions
  ADD COLUMN IF NOT EXISTS order_reference TEXT,
  ADD COLUMN IF NOT EXISTS amount_paise BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS is_test_mode BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

DO $$
DECLARE
  v_conname TEXT;
BEGIN
  SELECT conname INTO v_conname
  FROM pg_constraint
  WHERE conrelid = 'public.financial_reconciliation_exceptions'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) ILIKE '%exception_type%';
  IF v_conname IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.financial_reconciliation_exceptions DROP CONSTRAINT %I', v_conname);
  END IF;

  ALTER TABLE public.financial_reconciliation_exceptions
    ADD CONSTRAINT fin_rec_exception_type_check
    CHECK (
      exception_type IN (
        'refund',
        'chargeback',
        'duplicate_webhook_attempt',
        'disputed_tax',
        'unreconciled_gateway_difference',
        'gateway_fee_mismatch',
        'amount_mismatch',
        'currency_mismatch',
        'orphaned_gateway_payment',
        'worker_commission_violation'
      )
    );
END $$;

ALTER TABLE public.financial_reconciliation_exceptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage financial reconciliation exceptions" ON public.financial_reconciliation_exceptions;
CREATE POLICY "Admins manage financial reconciliation exceptions"
  ON public.financial_reconciliation_exceptions
  FOR ALL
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

-- ------------------------------------------------------------------------------
-- 5. IMMUTABLE APPEND-ONLY FINANCIAL AUDIT EVENTS
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.financial_audit_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES public.contractor_organizations(id) ON DELETE SET NULL,
  actor_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_role TEXT NOT NULL DEFAULT 'system',
  event_type TEXT NOT NULL CHECK (
    event_type IN (
      'order_created',
      'payment_pending',
      'payment_authorized',
      'payment_captured',
      'payment_failed',
      'payment_verification_rejected',
      'webhook_received',
      'webhook_duplicate_ignored',
      'webhook_rejected',
      'refund_initiated',
      'refund_processed',
      'partial_refund_processed',
      'subscription_activated',
      'subscription_renewed',
      'subscription_cancelled',
      'subscription_revoked_refund',
      'invoice_generated',
      'reconciliation_run',
      'exception_opened',
      'exception_resolved',
      'worker_payout_recorded',
      'commission_violation_blocked'
    )
  ),
  order_reference TEXT,
  invoice_number TEXT,
  gateway TEXT,
  gateway_reference TEXT,
  amount_paise BIGINT NOT NULL DEFAULT 0 CHECK (amount_paise >= 0),
  worker_commission_paise BIGINT NOT NULL DEFAULT 0 CHECK (worker_commission_paise = 0),
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  is_test_mode BOOLEAN NOT NULL DEFAULT true,
  summary TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_fin_audit_org_created
  ON public.financial_audit_events (organization_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_fin_audit_order_ref
  ON public.financial_audit_events (order_reference)
  WHERE order_reference IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_fin_audit_mode_type
  ON public.financial_audit_events (is_test_mode, event_type, created_at DESC);

CREATE OR REPLACE FUNCTION public.fn_prevent_financial_audit_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'FINANCIAL_AUDIT_IMMUTABLE: financial_audit_events is append-only and cannot be modified or deleted.'
    USING ERRCODE = 'P0020';
END;
$$;

REVOKE ALL ON FUNCTION public.fn_prevent_financial_audit_mutation() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_prevent_financial_audit_mutation() TO service_role;

DROP TRIGGER IF EXISTS trg_prevent_financial_audit_mutation ON public.financial_audit_events;
CREATE TRIGGER trg_prevent_financial_audit_mutation
  BEFORE UPDATE OR DELETE ON public.financial_audit_events
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_prevent_financial_audit_mutation();

ALTER TABLE public.financial_audit_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins read all financial audit events" ON public.financial_audit_events;
CREATE POLICY "Admins read all financial audit events"
  ON public.financial_audit_events
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  );

DROP POLICY IF EXISTS "Contractor owners and managers read own financial audit events" ON public.financial_audit_events;
CREATE POLICY "Contractor owners and managers read own financial audit events"
  ON public.financial_audit_events
  FOR SELECT
  TO authenticated
  USING (
    organization_id IS NOT NULL
    AND (
      EXISTS (
        SELECT 1 FROM public.contractor_organizations org
        WHERE org.id = financial_audit_events.organization_id
          AND org.owner_id = auth.uid()
      )
      OR EXISTS (
        SELECT 1 FROM public.contractor_team_members tm
        WHERE tm.organization_id = financial_audit_events.organization_id
          AND tm.user_id = auth.uid()
          AND tm.status = 'active'
          AND tm.member_role IN ('owner', 'manager')
      )
    )
  );

-- ------------------------------------------------------------------------------
-- 6. HARDEN EXISTING WORKER WAGE & PAYOUT ZERO-COMMISSION TRIGGERS
-- ------------------------------------------------------------------------------
ALTER TABLE public.worker_payout_confirmations
  ADD COLUMN IF NOT EXISTS platform_commission_amount NUMERIC(10,2) NOT NULL DEFAULT 0.00;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.worker_payout_confirmations'::regclass
      AND conname = 'chk_worker_payout_zero_commission'
  ) THEN
    ALTER TABLE public.worker_payout_confirmations
      ADD CONSTRAINT chk_worker_payout_zero_commission
      CHECK (platform_commission_amount = 0.00);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.fn_prevent_ledger_clawback_and_commission()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.platform_commission_amount IS NOT NULL AND NEW.platform_commission_amount <> 0.00 THEN
    RAISE EXCEPTION 'CONSTITUTIONAL INVARIANT VIOLATION: platform_commission_amount = 0.00 is permanently immutable on worker wages (Attempted: %)', NEW.platform_commission_amount
      USING ERRCODE = 'P0001';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.amount_paid < OLD.amount_paid THEN
      RAISE EXCEPTION 'WAGE CLAWBACK VIOLATION: Retrospective reduction of paid worker wages from % to % is prohibited by platform constitutional invariants', OLD.amount_paid, NEW.amount_paid
        USING ERRCODE = 'P0002';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_prevent_ledger_clawback_and_commission() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_prevent_ledger_clawback_and_commission() TO service_role;

CREATE OR REPLACE FUNCTION public.fn_prevent_payout_tampering()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.platform_commission_amount IS NOT NULL AND NEW.platform_commission_amount <> 0.00 THEN
    RAISE EXCEPTION 'CONSTITUTIONAL INVARIANT VIOLATION: platform_commission_amount on worker payouts must be 0.00 permanently (Attempted: %)', NEW.platform_commission_amount
      USING ERRCODE = 'P0001';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.worker_confirmation_status = 'confirmed_received' AND NEW.actual_payout_amount <> OLD.actual_payout_amount THEN
      RAISE EXCEPTION 'PAYOUT TAMPERING VIOLATION: Confirmed and finalized worker payout amount cannot be altered from % to %', OLD.actual_payout_amount, NEW.actual_payout_amount
        USING ERRCODE = 'P0003';
    END IF;
  END IF;

  IF NEW.actual_payout_amount < 0.00 THEN
    RAISE EXCEPTION 'INVALID PAYOUT AMOUNT: actual_payout_amount must be non-negative (Attempted: %)', NEW.actual_payout_amount
      USING ERRCODE = 'P0004';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_prevent_payout_tampering() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_prevent_payout_tampering() TO service_role;
