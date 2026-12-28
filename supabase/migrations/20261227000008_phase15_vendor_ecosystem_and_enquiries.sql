-- ============================================================================
-- KAAMSETU — PHASE 15: VENDOR & SMALL-BUSINESS ECOSYSTEM HARDENING
-- Migration: 20261227000008_phase15_vendor_ecosystem_and_enquiries.sql
-- Invariants:
--   1. Authoritative vendor role enforced strictly via public.profiles.role = 'vendor'
--   2. platform_commission_amount = 0.00 permanently on vendors and vendor_enquiries
--   3. Cross-vendor data isolation & verification anti-spoofing enforced at DB level
--   4. Strictly forward-only and idempotent
-- ============================================================================

-- 1. EXTEND public.vendors WITH AUTHORITATIVE BUSINESS, PRIVACY, SERVICE-AREA & NOTIFICATION COLUMNS
ALTER TABLE public.vendors
  ADD COLUMN IF NOT EXISTS slug TEXT,
  ADD COLUMN IF NOT EXISTS availability TEXT NOT NULL DEFAULT 'open_today',
  ADD COLUMN IF NOT EXISTS years_in_business INT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS license_number TEXT,
  ADD COLUMN IF NOT EXISTS email TEXT,
  ADD COLUMN IF NOT EXISTS supported_customer_languages JSONB NOT NULL DEFAULT '["en"]'::jsonb,
  ADD COLUMN IF NOT EXISTS service_areas JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS allow_direct_contact BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS show_phone_publicly BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS show_address_publicly BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS notification_preferences JSONB NOT NULL DEFAULT '{"newEnquiries":true,"bookingUpdates":true,"verificationUpdates":true,"dailySummary":false,"preferredChannel":"in_app"}'::jsonb,
  ADD COLUMN IF NOT EXISTS platform_commission_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00;

-- Ensure availability, years_in_business, zero commission, stall_type, and contact_preference checks are reconciled
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_vendors_availability_valid'
  ) THEN
    ALTER TABLE public.vendors
      ADD CONSTRAINT chk_vendors_availability_valid
      CHECK (availability IN ('open_today', 'closed_today', 'by_appointment', 'temporarily_paused'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_vendors_years_range'
  ) THEN
    ALTER TABLE public.vendors
      ADD CONSTRAINT chk_vendors_years_range
      CHECK (years_in_business >= 0 AND years_in_business <= 80);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_vendors_zero_commission'
  ) THEN
    ALTER TABLE public.vendors
      ADD CONSTRAINT chk_vendors_zero_commission
      CHECK (platform_commission_amount = 0.00);
  END IF;
END $$;

-- Reconcile legacy stall_type and contact_preference checks so onboarding & dashboard values align
ALTER TABLE public.vendors DROP CONSTRAINT IF EXISTS vendors_stall_type_check;
ALTER TABLE public.vendors
  ADD CONSTRAINT vendors_stall_type_check
  CHECK (stall_type IN ('mobile_cart', 'fixed_stall', 'home_workshop', 'street_kiosk', 'kiosk', 'retail_shop', 'other'));

ALTER TABLE public.vendors DROP CONSTRAINT IF EXISTS vendors_contact_preference_check;
ALTER TABLE public.vendors
  ADD CONSTRAINT vendors_contact_preference_check
  CHECK (contact_preference IN ('phone', 'whatsapp', 'in_person', 'message'));

-- Backfill unique slug for any pre-existing vendor rows
UPDATE public.vendors
SET slug = lower(regexp_replace(coalesce(business_name, 'vendor'), '[^a-zA-Z0-9]+', '-', 'g')) || '-' || left(id::text, 8)
WHERE slug IS NULL OR btrim(slug) = '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_vendors_slug_unique
  ON public.vendors (slug)
  WHERE slug IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_vendors_published_city
  ON public.vendors (is_published, is_draft, city, state);

-- 2. ANTI-SPOOFING TRIGGER ON public.vendors.verification_status
-- Authenticated and anonymous callers can NEVER self-assign verified status.
CREATE OR REPLACE FUNCTION public.prevent_vendor_verification_spoofing()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- Allow superuser / service_role / governance RPCs to update verification status
  IF current_setting('role', true) NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.verification_status IS NOT NULL AND NEW.verification_status <> 'self_declared' THEN
      RAISE EXCEPTION 'VENDOR_VERIFICATION_SPOOFING_BLOCKED: verification_status cannot be self-assigned'
        USING ERRCODE = '42501';
    END IF;
    NEW.verification_status := 'self_declared';
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.verification_status IS DISTINCT FROM OLD.verification_status THEN
      RAISE EXCEPTION 'VENDOR_VERIFICATION_SPOOFING_BLOCKED: verification_status requires governance authority'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_vendor_verification_spoofing() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_prevent_vendor_verification_spoofing ON public.vendors;
CREATE TRIGGER trg_prevent_vendor_verification_spoofing
  BEFORE INSERT OR UPDATE ON public.vendors
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_vendor_verification_spoofing();

-- 3. HARDENED RLS ON public.vendors (PRIVATE OWNER READ + AUTHORITATIVE DB ROLE CHECK)
ALTER TABLE public.vendors ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read published vendors" ON public.vendors;
CREATE POLICY "Public read published vendors"
  ON public.vendors FOR SELECT
  USING (is_published = true AND COALESCE(is_draft, false) = false);

DROP POLICY IF EXISTS "Vendors read own profile" ON public.vendors;
CREATE POLICY "Vendors read own profile"
  ON public.vendors FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Vendors manage own profile (insert)" ON public.vendors;
DROP POLICY IF EXISTS "Vendors insert own profile" ON public.vendors;
CREATE POLICY "Vendors insert own profile"
  ON public.vendors FOR INSERT
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role IN ('vendor', 'admin')
    )
  );

DROP POLICY IF EXISTS "Vendors manage own profile (update)" ON public.vendors;
DROP POLICY IF EXISTS "Vendors update own profile" ON public.vendors;
CREATE POLICY "Vendors update own profile"
  ON public.vendors FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Admins manage all vendors" ON public.vendors;
CREATE POLICY "Admins manage all vendors"
  ON public.vendors FOR ALL
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role = 'admin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role = 'admin'
    )
  );

-- 4. SECURE VENDOR MEDIA ASSETS TABLE (TRACKS MAGIC-BYTE VERIFIED STOREFRONT/WORKSHOP PHOTOS)
CREATE TABLE IF NOT EXISTS public.vendor_media_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id UUID NOT NULL REFERENCES public.vendors(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'storefront' CHECK (kind IN ('storefront', 'workshop', 'catalog', 'logo')),
  storage_bucket TEXT NOT NULL DEFAULT 'portfolio-images',
  storage_path TEXT NOT NULL,
  public_url TEXT NOT NULL,
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  byte_size INT NOT NULL CHECK (byte_size > 0 AND byte_size <= 5242880),
  sha256_digest TEXT NOT NULL,
  caption TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_vendor_media_assets_vendor_id
  ON public.vendor_media_assets (vendor_id, created_at DESC);

ALTER TABLE public.vendor_media_assets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read published vendor media" ON public.vendor_media_assets;
CREATE POLICY "Public read published vendor media"
  ON public.vendor_media_assets FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.vendors v
      WHERE v.id = vendor_id
        AND v.is_published = true
        AND COALESCE(v.is_draft, false) = false
    )
  );

DROP POLICY IF EXISTS "Vendors manage own media assets" ON public.vendor_media_assets;
CREATE POLICY "Vendors manage own media assets"
  ON public.vendor_media_assets FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1
      FROM public.vendors v
      WHERE v.id = vendor_id
        AND v.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Admins manage all vendor media" ON public.vendor_media_assets;
CREATE POLICY "Admins manage all vendor media"
  ON public.vendor_media_assets FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  );

-- 5. VENDOR CUSTOMER ENQUIRIES & SERVICE BOOKING REQUESTS (NON-ECOMMERCE, 0% COMMISSION)
CREATE TABLE IF NOT EXISTS public.vendor_enquiries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  enquiry_reference TEXT UNIQUE NOT NULL,
  vendor_id UUID NOT NULL REFERENCES public.vendors(id) ON DELETE CASCADE,
  customer_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  customer_name TEXT NOT NULL,
  customer_phone TEXT,
  enquiry_type TEXT NOT NULL DEFAULT 'service_booking'
    CHECK (enquiry_type IN ('service_booking', 'quote_request', 'availability_check', 'callback_request')),
  service_or_item_name TEXT NOT NULL,
  message TEXT NOT NULL,
  requested_date TIMESTAMPTZ,
  location_address TEXT,
  location_city TEXT NOT NULL,
  location_pincode TEXT NOT NULL,
  estimated_amount NUMERIC(10, 2) CHECK (estimated_amount IS NULL OR estimated_amount >= 0),
  platform_commission_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00
    CHECK (platform_commission_amount = 0.00),
  status TEXT NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'accepted', 'scheduled', 'completed', 'declined', 'cancelled')),
  vendor_response_note TEXT,
  idempotency_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_vendor_enquiries_vendor_status
  ON public.vendor_enquiries (vendor_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_vendor_enquiries_customer
  ON public.vendor_enquiries (customer_user_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_vendor_enquiries_idempotency
  ON public.vendor_enquiries (customer_user_id, vendor_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

ALTER TABLE public.vendor_enquiries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owning vendor reads own enquiries" ON public.vendor_enquiries;
CREATE POLICY "Owning vendor reads own enquiries"
  ON public.vendor_enquiries FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.vendors v
      WHERE v.id = vendor_id
        AND v.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Owning vendor updates own enquiries" ON public.vendor_enquiries;
CREATE POLICY "Owning vendor updates own enquiries"
  ON public.vendor_enquiries FOR UPDATE
  USING (
    EXISTS (
      SELECT 1
      FROM public.vendors v
      WHERE v.id = vendor_id
        AND v.user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.vendors v
      WHERE v.id = vendor_id
        AND v.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Customer reads own vendor enquiries" ON public.vendor_enquiries;
CREATE POLICY "Customer reads own vendor enquiries"
  ON public.vendor_enquiries FOR SELECT
  USING (auth.uid() = customer_user_id);

DROP POLICY IF EXISTS "Customer creates enquiry for published vendor" ON public.vendor_enquiries;
CREATE POLICY "Customer creates enquiry for published vendor"
  ON public.vendor_enquiries FOR INSERT
  WITH CHECK (
    auth.uid() = customer_user_id
    AND EXISTS (
      SELECT 1
      FROM public.vendors v
      WHERE v.id = vendor_id
        AND v.is_published = true
        AND COALESCE(v.is_draft, false) = false
        AND v.user_id <> auth.uid()
    )
  );

DROP POLICY IF EXISTS "Customer cancels own vendor enquiry" ON public.vendor_enquiries;
CREATE POLICY "Customer cancels own vendor enquiry"
  ON public.vendor_enquiries FOR UPDATE
  USING (auth.uid() = customer_user_id)
  WITH CHECK (auth.uid() = customer_user_id AND status = 'cancelled');

DROP POLICY IF EXISTS "Admins manage all vendor enquiries" ON public.vendor_enquiries;
CREATE POLICY "Admins manage all vendor enquiries"
  ON public.vendor_enquiries FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  );

-- 6. ATOMIC VENDOR ENQUIRY TRANSITION RPC (SERVER-SIDE STATE MACHINE)
CREATE OR REPLACE FUNCTION public.transition_vendor_enquiry_atomic(
  p_enquiry_id UUID,
  p_actor_user_id UUID,
  p_actor_role TEXT,
  p_next_status TEXT,
  p_response_note TEXT DEFAULT NULL
)
RETURNS public.vendor_enquiries
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.vendor_enquiries;
  v_vendor_owner UUID;
BEGIN
  SELECT * INTO v_row
  FROM public.vendor_enquiries
  WHERE id = p_enquiry_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'VENDOR_ENQUIRY_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  SELECT user_id INTO v_vendor_owner
  FROM public.vendors
  WHERE id = v_row.vendor_id;

  -- Authorization check
  IF p_actor_role = 'admin' THEN
    NULL;
  ELSIF p_actor_role = 'vendor' AND v_vendor_owner = p_actor_user_id THEN
    IF p_next_status = 'cancelled' THEN
      RAISE EXCEPTION 'VENDOR_CANNOT_CANCEL_USE_DECLINE' USING ERRCODE = '42501';
    END IF;
  ELSIF v_row.customer_user_id = p_actor_user_id THEN
    IF p_next_status <> 'cancelled' THEN
      RAISE EXCEPTION 'CUSTOMER_ONLY_CANCEL_ALLOWED' USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'FORBIDDEN_VENDOR_ENQUIRY_ACTOR' USING ERRCODE = '42501';
  END IF;

  -- Terminal state guard
  IF v_row.status IN ('completed', 'declined', 'cancelled') THEN
    RAISE EXCEPTION 'TERMINAL_ENQUIRY_STATE: Enquiry is already %', v_row.status USING ERRCODE = '22023';
  END IF;

  -- Valid state transitions
  IF v_row.status = 'new' AND p_next_status NOT IN ('accepted', 'declined', 'cancelled') THEN
    RAISE EXCEPTION 'INVALID_ENQUIRY_TRANSITION: % -> %', v_row.status, p_next_status USING ERRCODE = '22023';
  ELSIF v_row.status = 'accepted' AND p_next_status NOT IN ('scheduled', 'completed', 'cancelled') THEN
    RAISE EXCEPTION 'INVALID_ENQUIRY_TRANSITION: % -> %', v_row.status, p_next_status USING ERRCODE = '22023';
  ELSIF v_row.status = 'scheduled' AND p_next_status NOT IN ('completed', 'cancelled') THEN
    RAISE EXCEPTION 'INVALID_ENQUIRY_TRANSITION: % -> %', v_row.status, p_next_status USING ERRCODE = '22023';
  END IF;

  UPDATE public.vendor_enquiries
  SET
    status = p_next_status,
    vendor_response_note = COALESCE(NULLIF(btrim(p_response_note), ''), vendor_response_note),
    updated_at = NOW()
  WHERE id = p_enquiry_id
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.transition_vendor_enquiry_atomic(UUID, UUID, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.transition_vendor_enquiry_atomic(UUID, UUID, TEXT, TEXT, TEXT) TO service_role;

COMMENT ON TABLE public.vendor_enquiries IS 'Local service enquiries and booking requests for KAAMSETU vendors. Permanent platform_commission_amount = 0.00.';
