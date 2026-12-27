-- ==============================================================================
-- KAAMSETU 2.0 — PHASE 13: CONTRACTOR DASHBOARD & WORKFORCE ECOSYSTEM
-- ==============================================================================
-- Idempotent reconciliation migration delivering:
--   1. Reconciles & extends `public.contractor_team_members` with canonical
--      `member_role`, `status` (`active` | `revoked`), `invited_by`, `updated_at`,
--      non-recursive RLS policies, and automatic owner membership backfill/trigger
--   2. Extends `public.contractor_projects` (description, staffing_requirements,
--      cancelled lifecycle state)
--   3. Extends `public.workforce_invitations` (revoked status, revoked_at,
--      revoked_by)
--   4. Database trigger `prevent_contractor_subscription_spoofing` blocking
--      authenticated clients from directly elevating subscription_tier or
--      max_roster_workers without server-verified billing capture
--   5. Scoped team-aware RLS across contractor organizations, workforce,
--      and projects (active members only; revoked members lose access immediately)
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. RECONCILE & EXTEND public.contractor_team_members
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.contractor_team_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.contractor_organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'supervisor',
  permissions JSONB NOT NULL DEFAULT '{"can_invite_workers": true, "can_assign_projects": true, "can_view_billing": false}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  UNIQUE (organization_id, user_id)
);

ALTER TABLE public.contractor_team_members
  ADD COLUMN IF NOT EXISTS member_role TEXT NOT NULL DEFAULT 'supervisor',
  ADD COLUMN IF NOT EXISTS invited_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now());

-- Reconcile role & status CHECK constraints to allow both canonical and legacy labels cleanly
DO $$
DECLARE
  v_con RECORD;
BEGIN
  FOR v_con IN
    SELECT conname, pg_get_constraintdef(oid) AS def
    FROM pg_constraint
    WHERE conrelid = 'public.contractor_team_members'::regclass
      AND contype = 'c'
  LOOP
    IF v_con.def ILIKE '%role%' OR v_con.def ILIKE '%status%' THEN
      EXECUTE format('ALTER TABLE public.contractor_team_members DROP CONSTRAINT %I', v_con.conname);
    END IF;
  END LOOP;

  ALTER TABLE public.contractor_team_members
    ADD CONSTRAINT chk_contractor_team_role
    CHECK (role IN ('owner', 'manager', 'supervisor', 'viewer', 'project_supervisor', 'site_thekedaar', 'finance_admin'));

  ALTER TABLE public.contractor_team_members
    ADD CONSTRAINT chk_contractor_team_member_role
    CHECK (member_role IN ('owner', 'manager', 'supervisor', 'viewer'));

  ALTER TABLE public.contractor_team_members
    ADD CONSTRAINT chk_contractor_team_status
    CHECK (status IN ('active', 'revoked'));
END $$;

ALTER TABLE public.contractor_team_members
  ALTER COLUMN role SET DEFAULT 'supervisor';

CREATE INDEX IF NOT EXISTS idx_contractor_team_org_status
  ON public.contractor_team_members (organization_id, status);

CREATE INDEX IF NOT EXISTS idx_contractor_team_user_active
  ON public.contractor_team_members (user_id, status)
  WHERE status = 'active';

-- Backfill existing organization owners as active 'owner' team members
INSERT INTO public.contractor_team_members (organization_id, user_id, role, member_role, invited_by, status)
SELECT id, owner_id, 'owner', 'owner', owner_id, 'active'
FROM public.contractor_organizations
ON CONFLICT (organization_id, user_id) DO NOTHING;

-- Auto-enroll owner membership whenever a new contractor organization is created
CREATE OR REPLACE FUNCTION public.ensure_contractor_owner_membership()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.contractor_team_members (organization_id, user_id, role, member_role, invited_by, status)
  VALUES (NEW.id, NEW.owner_id, 'owner', 'owner', NEW.owner_id, 'active')
  ON CONFLICT (organization_id, user_id)
  DO UPDATE SET role = 'owner', member_role = 'owner', status = 'active', updated_at = timezone('utc'::text, now());
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.ensure_contractor_owner_membership() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ensure_contractor_owner_membership() TO service_role;

DROP TRIGGER IF EXISTS trg_ensure_contractor_owner_membership ON public.contractor_organizations;
CREATE TRIGGER trg_ensure_contractor_owner_membership
  AFTER INSERT ON public.contractor_organizations
  FOR EACH ROW
  EXECUTE FUNCTION public.ensure_contractor_owner_membership();

-- ------------------------------------------------------------------------------
-- 2. EXTEND contractor_projects & workforce_invitations
-- ------------------------------------------------------------------------------
ALTER TABLE public.contractor_projects
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS staffing_requirements JSONB NOT NULL DEFAULT '[]'::jsonb;

DO $$
DECLARE
  v_conname TEXT;
BEGIN
  SELECT conname INTO v_conname
  FROM pg_constraint
  WHERE conrelid = 'public.contractor_projects'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) ILIKE '%status%';
  IF v_conname IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.contractor_projects DROP CONSTRAINT %I', v_conname);
  END IF;
  ALTER TABLE public.contractor_projects
    ADD CONSTRAINT chk_contractor_projects_status
    CHECK (status IN ('planning', 'in_progress', 'on_hold', 'completed', 'cancelled'));
END $$;

ALTER TABLE public.workforce_invitations
  ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS revoked_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL;

DO $$
DECLARE
  v_conname TEXT;
BEGIN
  SELECT conname INTO v_conname
  FROM pg_constraint
  WHERE conrelid = 'public.workforce_invitations'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) ILIKE '%status%';
  IF v_conname IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.workforce_invitations DROP CONSTRAINT %I', v_conname);
  END IF;
  ALTER TABLE public.workforce_invitations
    ADD CONSTRAINT chk_workforce_invitations_status
    CHECK (status IN ('pending', 'accepted', 'rejected', 'cancelled', 'revoked', 'expired'));
END $$;

CREATE INDEX IF NOT EXISTS idx_workforce_invitations_org_status_expires
  ON public.workforce_invitations (organization_id, status, expires_at DESC);

-- ------------------------------------------------------------------------------
-- 3. PREVENT UNAUTHORIZED SELF-UPGRADE OF PAID SUBSCRIPTION ENTITLEMENTS
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prevent_contractor_subscription_spoofing()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF current_user <> 'service_role' AND COALESCE(auth.role(), '') <> 'service_role' THEN
    IF NEW.subscription_tier IS DISTINCT FROM OLD.subscription_tier
       OR NEW.subscription_status IS DISTINCT FROM OLD.subscription_status
       OR NEW.max_roster_workers IS DISTINCT FROM OLD.max_roster_workers
       OR NEW.subscription_expires_at IS DISTINCT FROM OLD.subscription_expires_at THEN
      RAISE EXCEPTION 'SUBSCRIPTION_ENTITLEMENT_PROTECTED: Paid subscription tier and quota changes require server-verified billing capture.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_contractor_subscription_spoofing() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prevent_contractor_subscription_spoofing() TO service_role;

DROP TRIGGER IF EXISTS trg_prevent_contractor_subscription_spoofing ON public.contractor_organizations;
CREATE TRIGGER trg_prevent_contractor_subscription_spoofing
  BEFORE UPDATE ON public.contractor_organizations
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_contractor_subscription_spoofing();

-- ------------------------------------------------------------------------------
-- 4. NON-RECURSIVE MULTI-TENANT RLS FOR TEAM MEMBERS & CONTRACTOR RESOURCES
-- ------------------------------------------------------------------------------
ALTER TABLE public.contractor_team_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Contractor team members can view own organization team" ON public.contractor_team_members;
DROP POLICY IF EXISTS "Contractor organization owner can manage team members" ON public.contractor_team_members;
DROP POLICY IF EXISTS "Contractor members can view own org team" ON public.contractor_team_members;
DROP POLICY IF EXISTS "Organization owners manage team members" ON public.contractor_team_members;

CREATE POLICY "Contractor members can view own org team"
  ON public.contractor_team_members
  FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR invited_by = auth.uid()
  );

CREATE POLICY "Organization owners manage team members"
  ON public.contractor_team_members
  FOR INSERT
  TO authenticated
  WITH CHECK (
    invited_by = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.contractor_organizations org
      WHERE org.id = contractor_team_members.organization_id
        AND org.owner_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Organization owners update team members" ON public.contractor_team_members;
CREATE POLICY "Organization owners update team members"
  ON public.contractor_team_members
  FOR UPDATE
  TO authenticated
  USING (invited_by = auth.uid())
  WITH CHECK (invited_by = auth.uid());

DROP POLICY IF EXISTS "Organization owners delete team members" ON public.contractor_team_members;
CREATE POLICY "Organization owners delete team members"
  ON public.contractor_team_members
  FOR DELETE
  TO authenticated
  USING (invited_by = auth.uid());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.contractor_team_members TO authenticated;
GRANT ALL ON public.contractor_team_members TO service_role;

-- Scoped org visibility for owners & active team members
DROP POLICY IF EXISTS "Contractors can view their own organization" ON public.contractor_organizations;
CREATE POLICY "Contractors can view their own organization"
  ON public.contractor_organizations
  FOR SELECT
  TO authenticated
  USING (
    owner_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.contractor_team_members tm
      WHERE tm.organization_id = contractor_organizations.id
        AND tm.user_id = auth.uid()
        AND tm.status = 'active'
    )
  );

-- Scoped workforce visibility for owners, active team members & self-sovereign worker
DROP POLICY IF EXISTS "Contractors can view their own workforce" ON public.contractor_workforce;
CREATE POLICY "Contractors can view their own workforce"
  ON public.contractor_workforce
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.contractor_organizations org
      WHERE org.id = contractor_workforce.organization_id
        AND org.owner_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.contractor_team_members tm
      WHERE tm.organization_id = contractor_workforce.organization_id
        AND tm.user_id = auth.uid()
        AND tm.status = 'active'
    )
    OR EXISTS (
      SELECT 1 FROM public.worker_profiles wp
      WHERE wp.id = contractor_workforce.worker_profile_id
        AND wp.user_id = auth.uid()
    )
  );

-- Scoped project visibility for owners & active team members
DROP POLICY IF EXISTS "Contractors can view their own projects" ON public.contractor_projects;
CREATE POLICY "Contractors can view their own projects"
  ON public.contractor_projects
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.contractor_organizations org
      WHERE org.id = contractor_projects.organization_id
        AND org.owner_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.contractor_team_members tm
      WHERE tm.organization_id = contractor_projects.organization_id
        AND tm.user_id = auth.uid()
        AND tm.status = 'active'
    )
  );
