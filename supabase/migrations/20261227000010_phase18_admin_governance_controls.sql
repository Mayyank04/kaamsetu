-- ==============================================================================
-- KAAMSETU 2.0 — PHASE 18: ADMINISTRATION, SUPPORT & OPERATIONAL GOVERNANCE
-- ==============================================================================
-- Idempotent migration delivering:
--   1. Tamper-evident append-only `public.admin_governance_audit_logs` with
--      database-enforced mandatory reason (>= 10 chars), SHA-256 chain digest,
--      UPDATE/DELETE blocking trigger, and admin-only read RLS
--   2. Database-backed `public.platform_feature_flags` with high-impact
--      dual-approval metadata and safe default pilot seeds
--   3. Generalized `public.admin_dual_approval_requests` with database-enforced
--      distinct-approver CHECK (`secondary_admin_id <> primary_admin_id`)
--   4. Hardened `public.abuse_reports` moderation columns + admin RLS policy
--   5. Distinct-approver CHECK constraint on `public.regional_dual_approvals`
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. APPEND-ONLY TAMPER-EVIDENT ADMIN GOVERNANCE AUDIT LOGS
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_governance_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  actor_role TEXT NOT NULL DEFAULT 'admin',
  mfa_verified BOOLEAN NOT NULL DEFAULT false,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  reason TEXT NOT NULL CHECK (char_length(trim(reason)) >= 10),
  previous_state JSONB,
  new_state JSONB,
  dual_approval_id UUID,
  redacted_export_meta JSONB,
  prev_entry_digest TEXT,
  entry_digest TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_created
  ON public.admin_governance_audit_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_audit_action
  ON public.admin_governance_audit_logs (action, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_audit_target
  ON public.admin_governance_audit_logs (target_type, target_id);

CREATE INDEX IF NOT EXISTS idx_admin_audit_actor
  ON public.admin_governance_audit_logs (actor_user_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.fn_prevent_admin_audit_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'ADMIN_AUDIT_IMMUTABLE: admin_governance_audit_logs is append-only and cannot be modified or deleted.'
    USING ERRCODE = 'P0021';
END;
$$;

REVOKE ALL ON FUNCTION public.fn_prevent_admin_audit_mutation() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_prevent_admin_audit_mutation() TO service_role;

DROP TRIGGER IF EXISTS trg_prevent_admin_audit_mutation ON public.admin_governance_audit_logs;
CREATE TRIGGER trg_prevent_admin_audit_mutation
  BEFORE UPDATE OR DELETE ON public.admin_governance_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_prevent_admin_audit_mutation();

ALTER TABLE public.admin_governance_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins read admin governance audit logs" ON public.admin_governance_audit_logs;
CREATE POLICY "Admins read admin governance audit logs"
  ON public.admin_governance_audit_logs
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  );

-- ------------------------------------------------------------------------------
-- 2. PLATFORM FEATURE FLAGS
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_feature_flags (
  flag_key TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL CHECK (
    category IN ('rollout', 'trust_safety', 'payments', 'ai_voice', 'marketplace', 'operations')
  ),
  is_enabled BOOLEAN NOT NULL DEFAULT false,
  requires_dual_approval BOOLEAN NOT NULL DEFAULT false,
  rollout_scope TEXT NOT NULL DEFAULT 'pilot_guwahati_shillong',
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  last_change_reason TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

INSERT INTO public.platform_feature_flags (
  flag_key, display_name, description, category, is_enabled, requires_dual_approval, rollout_scope
) VALUES
  (
    'voice_onboarding',
    'Voice-First Worker Onboarding',
    'Allows workers to dictate skills and trade details in supported Indian languages with mandatory manual confirmation.',
    'ai_voice',
    true,
    false,
    'pilot_guwahati_shillong'
  ),
  (
    'multilingual_translation',
    'Multilingual Translation Workspace',
    'Enables server-side multilingual text translation and verified audio pronunciation.',
    'ai_voice',
    true,
    false,
    'pilot_guwahati_shillong'
  ),
  (
    'direct_customer_booking',
    'Direct Customer Service Bookings',
    'Permits authenticated customers to request and schedule service bookings inside authorized rollout zones.',
    'marketplace',
    true,
    false,
    'pilot_guwahati_shillong'
  ),
  (
    'offline_qr_verification',
    'Public QR Skill Card Verification',
    'Enables public cryptographic signature validation on worker Registry IDs and QR skill cards.',
    'trust_safety',
    true,
    false,
    'pilot_guwahati_shillong'
  ),
  (
    'contractor_workforce_invitations',
    'Two-Sided Contractor Workforce Invitations',
    'Allows verified contractor organizations to invite consented workers into project rosters.',
    'marketplace',
    true,
    false,
    'pilot_guwahati_shillong'
  ),
  (
    'live_payment_gateway_activation',
    'Live Commercial Billing Gateway',
    'High-impact control: activates live Razorpay billing beyond sandbox mode. Requires dual admin approval and live credentials.',
    'payments',
    false,
    true,
    'restricted_owner_gate'
  ),
  (
    'regional_expansion_beyond_pilot',
    'Regional Expansion Beyond Guwahati & Shillong',
    'High-impact control: expands dispatch outside Class B controlled pilot zones. Requires dual admin approval and signed MoUs.',
    'rollout',
    false,
    true,
    'restricted_owner_gate'
  ),
  (
    'emergency_registration_freeze',
    'Emergency New Registration Freeze',
    'High-impact incident containment control pausing new account signups during active security incidents.',
    'operations',
    false,
    true,
    'global_containment'
  )
ON CONFLICT (flag_key) DO NOTHING;

ALTER TABLE public.platform_feature_flags ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage platform feature flags" ON public.platform_feature_flags;
CREATE POLICY "Admins manage platform feature flags"
  ON public.platform_feature_flags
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
-- 3. GENERALIZED DUAL-APPROVAL REQUESTS FOR HIGH-IMPACT OPERATIONS
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_dual_approval_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  operation_type TEXT NOT NULL CHECK (
    operation_type IN (
      'regional_activation',
      'regional_suspension',
      'regional_expansion',
      'feature_flag_critical_change',
      'account_permanent_deletion',
      'bulk_credential_revocation',
      'live_payment_policy_change'
    )
  ),
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  proposed_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  reason TEXT NOT NULL CHECK (char_length(trim(reason)) >= 10),
  primary_admin_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  primary_approved_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  secondary_admin_id UUID REFERENCES public.profiles(id) ON DELETE RESTRICT,
  secondary_approved_at TIMESTAMPTZ,
  secondary_decision_reason TEXT,
  status TEXT NOT NULL DEFAULT 'pending_secondary' CHECK (
    status IN ('pending_secondary', 'approved', 'rejected', 'expired', 'executed')
  ),
  executed_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (timezone('utc'::text, now()) + interval '48 hours'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT chk_admin_dual_distinct_approvers
    CHECK (secondary_admin_id IS NULL OR secondary_admin_id <> primary_admin_id)
);

CREATE INDEX IF NOT EXISTS idx_admin_dual_status_created
  ON public.admin_dual_approval_requests (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_dual_target
  ON public.admin_dual_approval_requests (target_type, target_id);

ALTER TABLE public.admin_dual_approval_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage dual approval requests" ON public.admin_dual_approval_requests;
CREATE POLICY "Admins manage dual approval requests"
  ON public.admin_dual_approval_requests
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
-- 4. HARDEN ABUSE REPORTS & REGIONAL DUAL APPROVALS
-- ------------------------------------------------------------------------------
ALTER TABLE public.abuse_reports
  ADD COLUMN IF NOT EXISTS resolution_reason TEXT,
  ADD COLUMN IF NOT EXISTS moderator_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now());

DROP POLICY IF EXISTS "Admins manage all abuse reports" ON public.abuse_reports;
CREATE POLICY "Admins manage all abuse reports"
  ON public.abuse_reports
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

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.regional_dual_approvals'::regclass
      AND conname = 'chk_regional_dual_distinct_approvers'
  ) THEN
    ALTER TABLE public.regional_dual_approvals
      ADD CONSTRAINT chk_regional_dual_distinct_approvers
      CHECK (secondary_approver_id IS NULL OR secondary_approver_id <> primary_approver_id);
  END IF;
END $$;
