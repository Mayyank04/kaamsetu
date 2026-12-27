-- ==============================================================================
-- KAAMSETU PHASE 14: INSTITUTION DASHBOARD & TRUSTED CREDENTIAL VERIFICATION
-- ==============================================================================
-- 1. Hardens public.institutions with anti-spoofing verification trigger & profile fields.
-- 2. Creates public.institution_members (owner, lead_verifier, assessor, auditor)
--    with non-recursive RLS & owner auto-enrollment trigger.
-- 3. Creates public.institutional_assessments & public.assessment_evidence_items
--    with DB-enforced separation of duties (primary_reviewer_id <> secondary_approver_id),
--    real vs simulated_sandbox evidence separation, and strict evidence access RLS.
-- 4. Hardens public.institutional_credentials & public.institution_authorized_signatories
--    fixing cross-institution RLS, adding expires_at, is_simulated, evidence_origin,
--    worker_disclosure_enabled, issued_by_user_id, approved_by_user_id, key_version.
-- 5. Creates immutable public.credential_verification_history audit ledger.
-- 6. Adds atomic transactional RPCs: issue_institutional_credential_atomic and
--    transition_institutional_credential_atomic.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. HARDEN public.institutions
-- ------------------------------------------------------------------------------
ALTER TABLE public.institutions
  ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS city TEXT,
  ADD COLUMN IF NOT EXISTS pincode TEXT,
  ADD COLUMN IF NOT EXISTS accreditation_code TEXT,
  ADD COLUMN IF NOT EXISTS primary_trades TEXT[] DEFAULT ARRAY[]::TEXT[];

CREATE INDEX IF NOT EXISTS idx_institutions_user_id_p14
  ON public.institutions (user_id)
  WHERE user_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.prevent_institution_verification_spoofing()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_role TEXT;
BEGIN
  -- Allow trusted server / service_role / superuser migrations
  IF current_setting('role', true) NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  SELECT p.role::text INTO v_role
  FROM public.profiles p
  WHERE p.id = auth.uid();

  IF v_role = 'admin' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.verification_status IN ('verified')
       OR NEW.partner_status IN ('operational', 'agreement_signed') THEN
      RAISE EXCEPTION 'INSTITUTION_VERIFICATION_SPOOFING_BLOCKED: Institutions cannot self-verify or self-activate operational status.'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.verification_status IS DISTINCT FROM OLD.verification_status
       OR NEW.partner_status IS DISTINCT FROM OLD.partner_status THEN
      RAISE EXCEPTION 'INSTITUTION_VERIFICATION_SPOOFING_BLOCKED: Verification and partner status changes require authorized governance approval.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_institution_verification_spoofing() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_prevent_institution_verification_spoofing ON public.institutions;
CREATE TRIGGER trg_prevent_institution_verification_spoofing
  BEFORE INSERT OR UPDATE ON public.institutions
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_institution_verification_spoofing();

-- ------------------------------------------------------------------------------
-- 2. INSTITUTION MEMBERSHIP & AUTHORIZED VERIFIER ROLES
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.institution_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  member_role TEXT NOT NULL DEFAULT 'assessor'
    CHECK (member_role IN ('owner', 'lead_verifier', 'assessor', 'auditor')),
  designation TEXT,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'revoked')),
  invited_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  UNIQUE (institution_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_inst_members_inst_status
  ON public.institution_members (institution_id, status);
CREATE INDEX IF NOT EXISTS idx_inst_members_user_status
  ON public.institution_members (user_id, status);

-- Backfill owner membership for all existing institutions with a linked owner
INSERT INTO public.institution_members (institution_id, user_id, member_role, designation, status, invited_by)
SELECT i.id, i.user_id, 'owner', 'Institution Administrator', 'active', i.user_id
FROM public.institutions i
WHERE i.user_id IS NOT NULL
ON CONFLICT (institution_id, user_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.ensure_institution_owner_membership()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.user_id IS NOT NULL THEN
    INSERT INTO public.institution_members (
      institution_id, user_id, member_role, designation, status, invited_by
    ) VALUES (
      NEW.id, NEW.user_id, 'owner', 'Institution Administrator', 'active', NEW.user_id
    )
    ON CONFLICT (institution_id, user_id) DO UPDATE
      SET member_role = 'owner',
          status = 'active',
          updated_at = timezone('utc'::text, now());
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.ensure_institution_owner_membership() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_ensure_institution_owner_membership ON public.institutions;
CREATE TRIGGER trg_ensure_institution_owner_membership
  AFTER INSERT OR UPDATE OF user_id ON public.institutions
  FOR EACH ROW
  EXECUTE FUNCTION public.ensure_institution_owner_membership();

ALTER TABLE public.institution_members ENABLE ROW LEVEL SECURITY;

-- Non-recursive SELECT policy (never references public.institutions)
DROP POLICY IF EXISTS "Institution members view own membership records" ON public.institution_members;
CREATE POLICY "Institution members view own membership records"
  ON public.institution_members FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR invited_by = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  );

DROP POLICY IF EXISTS "Institution owners manage memberships" ON public.institution_members;
CREATE POLICY "Institution owners manage memberships"
  ON public.institution_members FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.institutions i
      WHERE i.id = institution_members.institution_id
        AND i.user_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.institutions i
      WHERE i.id = institution_members.institution_id
        AND i.user_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  );

-- Allow owners to update editable profile columns of their own institution
DROP POLICY IF EXISTS "Institution owners can update own institution" ON public.institutions;
CREATE POLICY "Institution owners can update own institution"
  ON public.institutions FOR UPDATE
  TO authenticated
  USING (
    user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  )
  WITH CHECK (
    user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  );

DROP POLICY IF EXISTS "Institution users can register own institution" ON public.institutions;
CREATE POLICY "Institution users can register own institution"
  ON public.institutions FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role IN ('institution', 'admin')
    )
  );

-- ------------------------------------------------------------------------------
-- 3. SKILL ASSESSMENTS & RESTRICTED EVIDENCE VAULT
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.institutional_assessments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  cohort_id UUID REFERENCES public.institutional_cohorts(id) ON DELETE SET NULL,
  worker_profile_id UUID NOT NULL REFERENCES public.worker_profiles(id) ON DELETE CASCADE,
  trade_title TEXT NOT NULL,
  nsqf_level INTEGER NOT NULL DEFAULT 4 CHECK (nsqf_level BETWEEN 1 AND 8),
  assessment_reference TEXT NOT NULL,
  is_sensitive_attestation BOOLEAN NOT NULL DEFAULT false,
  requires_dual_approval BOOLEAN NOT NULL DEFAULT false,
  evidence_origin TEXT NOT NULL DEFAULT 'real'
    CHECK (evidence_origin IN ('real', 'simulated_sandbox')),
  worker_consent_granted BOOLEAN NOT NULL DEFAULT false,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'submitted', 'primary_approved', 'approved', 'rejected', 'credential_issued')),
  score NUMERIC(5,2) CHECK (score IS NULL OR (score >= 0 AND score <= 100)),
  practical_passed BOOLEAN NOT NULL DEFAULT false,
  primary_reviewer_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  primary_reviewed_at TIMESTAMPTZ,
  primary_notes TEXT,
  secondary_approver_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  secondary_approved_at TIMESTAMPTZ,
  secondary_notes TEXT,
  rejection_reason TEXT,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT chk_assessment_dual_approval_distinct
    CHECK (
      secondary_approver_id IS NULL
      OR primary_reviewer_id IS NULL
      OR secondary_approver_id <> primary_reviewer_id
    )
);

CREATE INDEX IF NOT EXISTS idx_inst_assessments_inst_status
  ON public.institutional_assessments (institution_id, status);
CREATE INDEX IF NOT EXISTS idx_inst_assessments_worker
  ON public.institutional_assessments (worker_profile_id);

ALTER TABLE public.institutional_assessments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Institution active members and worker subject view assessments" ON public.institutional_assessments;
CREATE POLICY "Institution active members and worker subject view assessments"
  ON public.institutional_assessments FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.institution_members im
      WHERE im.institution_id = institutional_assessments.institution_id
        AND im.user_id = auth.uid()
        AND im.status = 'active'
    )
    OR EXISTS (
      SELECT 1 FROM public.worker_profiles wp
      WHERE wp.id = institutional_assessments.worker_profile_id
        AND wp.user_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  );

DROP POLICY IF EXISTS "Authorized institution verifiers manage own assessments" ON public.institutional_assessments;
CREATE POLICY "Authorized institution verifiers manage own assessments"
  ON public.institutional_assessments FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.institution_members im
      WHERE im.institution_id = institutional_assessments.institution_id
        AND im.user_id = auth.uid()
        AND im.status = 'active'
        AND im.member_role IN ('owner', 'lead_verifier', 'assessor')
    )
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.institution_members im
      WHERE im.institution_id = institutional_assessments.institution_id
        AND im.user_id = auth.uid()
        AND im.status = 'active'
        AND im.member_role IN ('owner', 'lead_verifier', 'assessor')
    )
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  );

-- Restricted Evidence Artifacts Vault (ZERO public access; strictly owning institution + worker subject)
CREATE TABLE IF NOT EXISTS public.assessment_evidence_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  assessment_id UUID NOT NULL REFERENCES public.institutional_assessments(id) ON DELETE CASCADE,
  institution_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  worker_profile_id UUID NOT NULL REFERENCES public.worker_profiles(id) ON DELETE CASCADE,
  evidence_type TEXT NOT NULL
    CHECK (evidence_type IN (
      'practical_rubric',
      'workshop_photo',
      'video_demonstration',
      'attendance_log',
      'exam_sheet',
      'external_certificate'
    )),
  title TEXT NOT NULL,
  artifact_summary TEXT NOT NULL,
  artifact_url TEXT,
  artifact_sha256 TEXT,
  evidence_origin TEXT NOT NULL DEFAULT 'real'
    CHECK (evidence_origin IN ('real', 'simulated_sandbox')),
  submitted_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  worker_disclosure_allowed BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_assessment_evidence_assessment
  ON public.assessment_evidence_items (assessment_id);
CREATE INDEX IF NOT EXISTS idx_assessment_evidence_inst
  ON public.assessment_evidence_items (institution_id);

ALTER TABLE public.assessment_evidence_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Restricted evidence readable only by owning institution and worker subject" ON public.assessment_evidence_items;
CREATE POLICY "Restricted evidence readable only by owning institution and worker subject"
  ON public.assessment_evidence_items FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.institution_members im
      WHERE im.institution_id = assessment_evidence_items.institution_id
        AND im.user_id = auth.uid()
        AND im.status = 'active'
    )
    OR EXISTS (
      SELECT 1 FROM public.worker_profiles wp
      WHERE wp.id = assessment_evidence_items.worker_profile_id
        AND wp.user_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  );

DROP POLICY IF EXISTS "Authorized institution verifiers submit evidence" ON public.assessment_evidence_items;
CREATE POLICY "Authorized institution verifiers submit evidence"
  ON public.assessment_evidence_items FOR INSERT
  TO authenticated
  WITH CHECK (
    submitted_by = auth.uid()
    AND (
      EXISTS (
        SELECT 1 FROM public.institution_members im
        WHERE im.institution_id = assessment_evidence_items.institution_id
          AND im.user_id = auth.uid()
          AND im.status = 'active'
          AND im.member_role IN ('owner', 'lead_verifier', 'assessor')
      )
      OR EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = auth.uid() AND p.role = 'admin'
      )
    )
  );

-- ------------------------------------------------------------------------------
-- 4. HARDEN public.institutional_credentials & public.institution_authorized_signatories
-- ------------------------------------------------------------------------------
ALTER TABLE public.institutional_credentials
  ALTER COLUMN participant_id DROP NOT NULL;

ALTER TABLE public.institutional_credentials
  ADD COLUMN IF NOT EXISTS assessment_id UUID REFERENCES public.institutional_assessments(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS is_simulated BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS evidence_origin TEXT NOT NULL DEFAULT 'real',
  ADD COLUMN IF NOT EXISTS worker_disclosure_enabled BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS issued_by_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS approved_by_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS key_version TEXT NOT NULL DEFAULT 'v1',
  ADD COLUMN IF NOT EXISTS canonical_payload_hash TEXT,
  ADD COLUMN IF NOT EXISTS signing_algorithm TEXT NOT NULL DEFAULT 'HMAC-SHA256';

ALTER TABLE public.institutional_credentials
  DROP CONSTRAINT IF EXISTS institutional_credentials_evidence_origin_check;

ALTER TABLE public.institutional_credentials
  ADD CONSTRAINT institutional_credentials_evidence_origin_check
  CHECK (evidence_origin IN ('real', 'simulated_sandbox'));

CREATE INDEX IF NOT EXISTS idx_inst_creds_assessment
  ON public.institutional_credentials (assessment_id)
  WHERE assessment_id IS NOT NULL;

-- Fix P0 cross-institution RLS leak on public.institutional_credentials
DROP POLICY IF EXISTS "Public and verifiers can view issued credentials by identifier" ON public.institutional_credentials;
DROP POLICY IF EXISTS "Institutions and admins can manage credentials" ON public.institutional_credentials;
DROP POLICY IF EXISTS "Workers can view all their own credentials" ON public.institutional_credentials;

CREATE POLICY "Public verifiers view consented disclosed active credentials"
  ON public.institutional_credentials FOR SELECT
  USING (
    status IN ('issued', 'active', 'verified')
    AND learner_consent_obtained = true
    AND worker_disclosure_enabled = true
    AND (expires_at IS NULL OR expires_at > timezone('utc'::text, now()))
  );

CREATE POLICY "Workers view and control disclosure on own institutional credentials"
  ON public.institutional_credentials FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.worker_profiles wp
      WHERE wp.id = institutional_credentials.worker_profile_id
        AND wp.user_id = auth.uid()
    )
  );

CREATE POLICY "Institution active members view own organization credentials"
  ON public.institutional_credentials FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.institution_members im
      WHERE im.institution_id = institutional_credentials.institution_id
        AND im.user_id = auth.uid()
        AND im.status = 'active'
    )
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  );

CREATE POLICY "Authorized institution owners and lead verifiers manage own credentials"
  ON public.institutional_credentials FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.institution_members im
      WHERE im.institution_id = institutional_credentials.institution_id
        AND im.user_id = auth.uid()
        AND im.status = 'active'
        AND im.member_role IN ('owner', 'lead_verifier')
    )
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.institution_members im
      WHERE im.institution_id = institutional_credentials.institution_id
        AND im.user_id = auth.uid()
        AND im.status = 'active'
        AND im.member_role IN ('owner', 'lead_verifier')
    )
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  );

-- Fix P0 cross-institution RLS leak on public.institution_authorized_signatories
DROP POLICY IF EXISTS "Institutions and admins manage their signatories" ON public.institution_authorized_signatories;
CREATE POLICY "Institution owners manage own signatories"
  ON public.institution_authorized_signatories FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.institution_members im
      WHERE im.institution_id = institution_authorized_signatories.institution_id
        AND im.user_id = auth.uid()
        AND im.status = 'active'
        AND im.member_role = 'owner'
    )
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.institution_members im
      WHERE im.institution_id = institution_authorized_signatories.institution_id
        AND im.user_id = auth.uid()
        AND im.status = 'active'
        AND im.member_role = 'owner'
    )
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  );

-- ------------------------------------------------------------------------------
-- 5. IMMUTABLE VERIFICATION & ATTESTATION AUDIT HISTORY
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.credential_verification_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  credential_id UUID REFERENCES public.institutional_credentials(id) ON DELETE SET NULL,
  assessment_id UUID REFERENCES public.institutional_assessments(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL CHECK (event_type IN (
    'assessment_created',
    'evidence_submitted',
    'primary_approved',
    'secondary_approved',
    'assessment_rejected',
    'approval_conflict_blocked',
    'credential_issued',
    'credential_verified',
    'credential_suspended',
    'credential_revoked',
    'credential_reactivated',
    'disclosure_toggled',
    'verifier_added',
    'verifier_revoked'
  )),
  actor_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_role TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  is_simulated BOOLEAN NOT NULL DEFAULT false,
  details JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_cred_verif_hist_inst
  ON public.credential_verification_history (institution_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cred_verif_hist_cred
  ON public.credential_verification_history (credential_id)
  WHERE credential_id IS NOT NULL;

ALTER TABLE public.credential_verification_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Institution active members view own verification history" ON public.credential_verification_history;
CREATE POLICY "Institution active members view own verification history"
  ON public.credential_verification_history FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.institution_members im
      WHERE im.institution_id = credential_verification_history.institution_id
        AND im.user_id = auth.uid()
        AND im.status = 'active'
    )
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  );

DROP POLICY IF EXISTS "Authorized institution members append verification history" ON public.credential_verification_history;
CREATE POLICY "Authorized institution members append verification history"
  ON public.credential_verification_history FOR INSERT
  TO authenticated
  WITH CHECK (
    actor_user_id = auth.uid()
    AND (
      EXISTS (
        SELECT 1 FROM public.institution_members im
        WHERE im.institution_id = credential_verification_history.institution_id
          AND im.user_id = auth.uid()
          AND im.status = 'active'
      )
      OR EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = auth.uid() AND p.role = 'admin'
      )
    )
  );

-- ------------------------------------------------------------------------------
-- 6. ATOMIC TRANSACTIONAL CREDENTIAL ISSUANCE & LIFECYCLE RPCs
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.issue_institutional_credential_atomic(
  p_institution_id UUID,
  p_cohort_id UUID,
  p_participant_id UUID,
  p_assessment_id UUID,
  p_worker_profile_id UUID,
  p_credential_identifier TEXT,
  p_trade_title TEXT,
  p_nsqf_level INTEGER,
  p_assessment_reference TEXT,
  p_actor_user_id UUID,
  p_actor_name TEXT,
  p_actor_role TEXT,
  p_approved_by_user_id UUID,
  p_learner_consent_obtained BOOLEAN,
  p_is_simulated BOOLEAN,
  p_evidence_origin TEXT,
  p_expires_at TIMESTAMPTZ,
  p_canonical_payload_hash TEXT,
  p_integrity_signature TEXT,
  p_key_version TEXT,
  p_signing_algorithm TEXT
)
RETURNS public.institutional_credentials
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_assessment public.institutional_assessments%ROWTYPE;
  v_cred public.institutional_credentials%ROWTYPE;
BEGIN
  IF p_learner_consent_obtained IS NOT TRUE THEN
    RAISE EXCEPTION 'WORKER_CONSENT_REQUIRED: Explicit worker consent is required before issuing a credential.'
      USING ERRCODE = '42501';
  END IF;

  IF p_assessment_id IS NOT NULL THEN
    SELECT * INTO v_assessment
    FROM public.institutional_assessments
    WHERE id = p_assessment_id
      AND institution_id = p_institution_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'ASSESSMENT_NOT_FOUND: Assessment does not belong to this institution.'
        USING ERRCODE = 'P0002';
    END IF;

    IF v_assessment.status <> 'approved' THEN
      RAISE EXCEPTION 'ASSESSMENT_NOT_APPROVED: Assessment must be in approved state (current: %).', v_assessment.status
        USING ERRCODE = '23514';
    END IF;

    IF v_assessment.requires_dual_approval AND (
      v_assessment.primary_reviewer_id IS NULL
      OR v_assessment.secondary_approver_id IS NULL
      OR v_assessment.primary_reviewer_id = v_assessment.secondary_approver_id
    ) THEN
      RAISE EXCEPTION 'DUAL_APPROVAL_REQUIRED: Sensitive attestation requires two distinct verifiers.'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  INSERT INTO public.institutional_credentials (
    institution_id,
    cohort_id,
    participant_id,
    assessment_id,
    worker_profile_id,
    credential_identifier,
    trade_title,
    nsqf_level,
    assessment_reference,
    authorized_issuer_name,
    authorized_issuer_role,
    issued_by_user_id,
    approved_by_user_id,
    learner_consent_obtained,
    worker_disclosure_enabled,
    status,
    issued_at,
    expires_at,
    is_simulated,
    evidence_origin,
    schema_version,
    key_version,
    canonical_payload_hash,
    signing_algorithm,
    integrity_signature
  ) VALUES (
    p_institution_id,
    p_cohort_id,
    p_participant_id,
    p_assessment_id,
    p_worker_profile_id,
    p_credential_identifier,
    p_trade_title,
    p_nsqf_level,
    p_assessment_reference,
    p_actor_name,
    p_actor_role,
    p_actor_user_id,
    p_approved_by_user_id,
    p_learner_consent_obtained,
    true,
    'issued',
    timezone('utc'::text, now()),
    p_expires_at,
    p_is_simulated,
    p_evidence_origin,
    '2.1',
    p_key_version,
    p_canonical_payload_hash,
    p_signing_algorithm,
    p_integrity_signature
  )
  RETURNING * INTO v_cred;

  IF p_assessment_id IS NOT NULL THEN
    UPDATE public.institutional_assessments
    SET status = 'credential_issued',
        updated_at = timezone('utc'::text, now())
    WHERE id = p_assessment_id;
  END IF;

  IF p_participant_id IS NOT NULL THEN
    UPDATE public.cohort_participants
    SET credential_issued = true
    WHERE id = p_participant_id;
  END IF;

  INSERT INTO public.credential_verification_history (
    institution_id,
    credential_id,
    assessment_id,
    event_type,
    actor_user_id,
    actor_role,
    actor_name,
    is_simulated,
    details
  ) VALUES (
    p_institution_id,
    v_cred.id,
    p_assessment_id,
    'credential_issued',
    p_actor_user_id,
    p_actor_role,
    p_actor_name,
    p_is_simulated,
    jsonb_build_object(
      'credential_identifier', p_credential_identifier,
      'nsqf_level', p_nsqf_level,
      'evidence_origin', p_evidence_origin,
      'expires_at', p_expires_at
    )
  );

  RETURN v_cred;
END;
$$;

REVOKE ALL ON FUNCTION public.issue_institutional_credential_atomic(
  UUID, UUID, UUID, UUID, UUID, TEXT, TEXT, INTEGER, TEXT, UUID, TEXT, TEXT, UUID, BOOLEAN, BOOLEAN, TEXT, TIMESTAMPTZ, TEXT, TEXT, TEXT, TEXT
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.issue_institutional_credential_atomic(
  UUID, UUID, UUID, UUID, UUID, TEXT, TEXT, INTEGER, TEXT, UUID, TEXT, TEXT, UUID, BOOLEAN, BOOLEAN, TEXT, TIMESTAMPTZ, TEXT, TEXT, TEXT, TEXT
) TO service_role;

CREATE OR REPLACE FUNCTION public.transition_institutional_credential_atomic(
  p_credential_id UUID,
  p_institution_id UUID,
  p_target_status TEXT,
  p_reason TEXT,
  p_actor_user_id UUID,
  p_actor_name TEXT,
  p_actor_role TEXT
)
RETURNS public.institutional_credentials
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_cred public.institutional_credentials%ROWTYPE;
  v_event_type TEXT;
BEGIN
  SELECT * INTO v_cred
  FROM public.institutional_credentials
  WHERE id = p_credential_id
    AND (p_institution_id IS NULL OR institution_id = p_institution_id)
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'CREDENTIAL_NOT_FOUND: Credential not found in this institution.'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_cred.status IN ('revoked', 'expired') THEN
    RAISE EXCEPTION 'TERMINAL_CREDENTIAL_STATE: Cannot modify a % credential.', v_cred.status
      USING ERRCODE = '23514';
  END IF;

  IF p_target_status NOT IN ('active', 'suspended', 'revoked') THEN
    RAISE EXCEPTION 'INVALID_TARGET_STATUS: Unsupported transition status %.', p_target_status
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.institutional_credentials
  SET status = p_target_status,
      revoked_at = CASE WHEN p_target_status = 'revoked' THEN timezone('utc'::text, now()) ELSE revoked_at END,
      revocation_reason = CASE WHEN p_target_status IN ('suspended', 'revoked') THEN p_reason ELSE NULL END,
      updated_at = timezone('utc'::text, now())
  WHERE id = v_cred.id
  RETURNING * INTO v_cred;

  v_event_type := CASE
    WHEN p_target_status = 'revoked' THEN 'credential_revoked'
    WHEN p_target_status = 'suspended' THEN 'credential_suspended'
    ELSE 'credential_reactivated'
  END;

  INSERT INTO public.credential_verification_history (
    institution_id,
    credential_id,
    assessment_id,
    event_type,
    actor_user_id,
    actor_role,
    actor_name,
    is_simulated,
    details
  ) VALUES (
    v_cred.institution_id,
    v_cred.id,
    v_cred.assessment_id,
    v_event_type,
    p_actor_user_id,
    p_actor_role,
    p_actor_name,
    v_cred.is_simulated,
    jsonb_build_object('reason', p_reason, 'target_status', p_target_status)
  );

  RETURN v_cred;
END;
$$;

REVOKE ALL ON FUNCTION public.transition_institutional_credential_atomic(
  UUID, UUID, TEXT, TEXT, UUID, TEXT, TEXT
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.transition_institutional_credential_atomic(
  UUID, UUID, TEXT, TEXT, UUID, TEXT, TEXT
) TO service_role;
