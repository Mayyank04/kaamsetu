-- ============================================================================
-- KAAMSETU 2.0 — PHASE 09 MIGRATION
-- Unified Registration, Persistent Onboarding Drafts & Role Onboarding State
-- ============================================================================
-- Safe, additive, idempotent migration (never drops or truncates existing data).

-- 1. Track explicit onboarding completion & privacy preferences on public.profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS onboarding_completed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS privacy_preferences JSONB NOT NULL DEFAULT '{}'::jsonb;

-- 2. Ensure institutions owner linkage and onboarding columns exist before backfill
ALTER TABLE public.institutions
  ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS accreditation_code TEXT,
  ADD COLUMN IF NOT EXISTS city TEXT,
  ADD COLUMN IF NOT EXISTS pincode TEXT,
  ADD COLUMN IF NOT EXISTS primary_trades TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

CREATE INDEX IF NOT EXISTS idx_institutions_user_id
  ON public.institutions (user_id)
  WHERE user_id IS NOT NULL;

-- 3. Backfill onboarding_completed_at for existing accounts that already have role records
UPDATE public.profiles p
SET onboarding_completed_at = COALESCE(p.onboarding_completed_at, p.updated_at, NOW())
WHERE p.onboarding_completed_at IS NULL
  AND (
    p.role = 'admin'
    OR EXISTS (SELECT 1 FROM public.worker_profiles wp WHERE wp.user_id = p.id)
    OR EXISTS (SELECT 1 FROM public.contractor_organizations co WHERE co.owner_id = p.id)
    OR EXISTS (SELECT 1 FROM public.institutions inst WHERE inst.user_id = p.id)
  );

DO $$
BEGIN
  IF to_regclass('public.vendors') IS NOT NULL THEN
    UPDATE public.profiles p
    SET onboarding_completed_at = COALESCE(p.onboarding_completed_at, p.updated_at, NOW())
    WHERE p.onboarding_completed_at IS NULL
      AND EXISTS (SELECT 1 FROM public.vendors v WHERE v.user_id = p.id);
  END IF;
END $$;

-- 4. Unified per-user persistent onboarding drafts (resumable across refresh/device/logout)
CREATE TABLE IF NOT EXISTS public.user_onboarding_drafts (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('worker', 'vendor', 'contractor', 'customer', 'institution', 'admin')),
  workflow_style TEXT NOT NULL DEFAULT 'role_guided',
  language TEXT NOT NULL DEFAULT 'en',
  current_step INTEGER NOT NULL DEFAULT 1 CHECK (current_step >= 1 AND current_step <= 12),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_onboarding_drafts_updated_at
  ON public.user_onboarding_drafts (updated_at DESC);

ALTER TABLE public.user_onboarding_drafts ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'user_onboarding_drafts'
      AND policyname = 'Users manage own onboarding draft'
  ) THEN
    CREATE POLICY "Users manage own onboarding draft"
      ON public.user_onboarding_drafts
      FOR ALL
      USING (auth.uid() = user_id)
      WITH CHECK (auth.uid() = user_id);
  END IF;
END $$;
