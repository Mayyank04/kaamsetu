-- ==============================================================================
-- KAAMSETU 2.0 — PHASE 20: PERFORMANCE HOT-PATH COMPOSITE & COVERING INDEXES
-- Migration 60 (Idempotent, Non-Destructive)
-- ==============================================================================
-- Eliminates sequential scans on hot marketplace, institutional cohort,
-- vendor enquiry, notification feed, and commercial billing queries.
-- ==============================================================================

-- 1. Covering composite index for batched institutional cohort metrics (eliminates N+1 scan)
CREATE INDEX IF NOT EXISTS idx_cohort_participants_cohort_metrics
  ON public.cohort_participants (cohort_id, consent_for_institution, training_completed, credential_issued);

-- 2. Institutional assessment queue ordered by institution, status & recency
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'institutional_assessments'
  ) THEN
    CREATE INDEX IF NOT EXISTS idx_institutional_assessments_inst_status_created
      ON public.institutional_assessments (institution_id, status, created_at DESC);
  END IF;
END $$;

-- 3. Vendor enquiry inbox hot path (vendor_id + status + newest first)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'vendor_enquiries'
  ) THEN
    CREATE INDEX IF NOT EXISTS idx_vendor_enquiries_vendor_status_created
      ON public.vendor_enquiries (vendor_id, status, created_at DESC);
  END IF;
END $$;

-- 4. User notification inbox ordered newest-first
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'user_notifications'
  ) THEN
    CREATE INDEX IF NOT EXISTS idx_user_notifications_user_created_desc
      ON public.user_notifications (user_id, created_at DESC);
  END IF;
END $$;

-- 5. Contractor subscription billing history ordered by org + recency
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'subscription_orders'
  ) THEN
    CREATE INDEX IF NOT EXISTS idx_subscription_orders_org_status_created
      ON public.subscription_orders (organization_id, status, created_at DESC);
  END IF;
END $$;

-- 6. Public published worker discovery by city + category + KaamScore DESC
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'worker_profiles' AND column_name = 'category_slug'
  ) THEN
    CREATE INDEX IF NOT EXISTS idx_worker_profiles_pub_city_cat_score
      ON public.worker_profiles (city, category_slug, kaamscore DESC)
      WHERE is_published = TRUE;
  END IF;
END $$;
