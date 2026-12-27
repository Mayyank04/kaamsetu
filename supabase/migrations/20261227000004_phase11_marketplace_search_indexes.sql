-- =============================================================================
-- KAAMSETU 2.0 — PHASE 11: MARKETPLACE SEARCH INDEXES & ACTIVE ACCOUNT GUARD
-- =============================================================================
-- Safe, idempotent, non-destructive migration:
-- 1. Hardens public.public_worker_profiles view so suspended/deleted accounts
--    (profiles.account_status != 'active') NEVER appear publicly.
-- 2. Adds partial composite & GIN search indexes on public.worker_profiles and
--    public.profiles to optimize category, city, verification, sorting, and
--    array-based language/subcategory discovery queries.
-- =============================================================================

-- 1. Harden public_worker_profiles view with strict active-account filtering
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
WHERE wp.is_published = true
  AND COALESCE(p.account_status, 'active') = 'active';

GRANT SELECT ON public.public_worker_profiles TO anon, authenticated;

-- 2. Partial composite indexes for published marketplace discovery & sorting
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'worker_profiles' AND column_name = 'category_slug'
  ) THEN
    CREATE INDEX IF NOT EXISTS idx_worker_profiles_pub_cat_city_score
      ON public.worker_profiles (category_slug, city, availability_status, kaamscore DESC)
      WHERE is_published = true;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'worker_profiles' AND column_name = 'phone_verification_status'
  ) THEN
    CREATE INDEX IF NOT EXISTS idx_worker_profiles_pub_phone_score
      ON public.worker_profiles (phone_verification_status, kaamscore DESC)
      WHERE is_published = true;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'worker_profiles' AND column_name = 'subcategories'
  ) THEN
    CREATE INDEX IF NOT EXISTS idx_worker_profiles_pub_subcategories_gin
      ON public.worker_profiles USING GIN (subcategories)
      WHERE is_published = true;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_worker_profiles_pub_city_exp
  ON public.worker_profiles (city, years_experience DESC, kaamscore DESC)
  WHERE is_published = true;

CREATE INDEX IF NOT EXISTS idx_worker_profiles_pub_rate_asc
  ON public.worker_profiles (daily_rate_min ASC NULLS LAST, kaamscore DESC)
  WHERE is_published = true;

CREATE INDEX IF NOT EXISTS idx_worker_profiles_pub_languages_gin
  ON public.worker_profiles USING GIN (languages)
  WHERE is_published = true;

CREATE INDEX IF NOT EXISTS idx_worker_profiles_pub_created_desc
  ON public.worker_profiles (created_at DESC)
  WHERE is_published = true;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'account_status'
  ) THEN
    CREATE INDEX IF NOT EXISTS idx_profiles_account_status_active
      ON public.profiles (id)
      WHERE account_status = 'active';
  END IF;
END $$;
