-- ==============================================================================
-- 20261223000000_bi_data_foundation.sql
-- Phase 1: Business Intelligence Data Foundation (ADDITIVE & NON-DESTRUCTIVE)
--
-- Goals:
--   1. Preserve ALL existing tables, columns, rows, triggers, and booking flows.
--      NO DROP TABLE, NO DELETE, NO TRUNCATE.
--   2. Normalize analytics entities:
--        - menu_categories       (lookup table linked from menu_items)
--        - menu_items.cost       (COGS for gross profit & margin analysis)
--        - cafe_tables           (physical tables like W-01, B-01 for bookings)
--        - orders                (1 row per order, synced from bookings)
--        - order_items           (line items with price & cost AT TIME OF SALE)
--        - booking_status_history(automatic audit trail of every status change)
--        - booking_form_events   (booking funnel events for conversion analysis)
--   3. Add is_synthetic flag so 6 months of demo data stays cleanly separated
--      from real customer transactions.
--   4. Add double-booking prevention (partial unique index + time overlap check).
--   5. Enable RLS on EVERY table with owner / manager / staff role helpers.
--
-- Compatibility: Runs cleanly on both Supabase PostgreSQL and local PGlite.
-- ==============================================================================

-- ─── 0. Shared utility functions ──────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.bi_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- Normalize an Indian phone number to its last 10 digits (NULL if < 10 digits).
CREATE OR REPLACE FUNCTION public.bi_normalize_phone(_phone text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN length(regexp_replace(coalesce(_phone, ''), '\D', '', 'g')) >= 10
      THEN right(regexp_replace(coalesce(_phone, ''), '\D', '', 'g'), 10)
    ELSE NULL
  END;
$$;

-- Safe slug generator for menu categories (e.g. "Hot Beverages" -> "hot-beverages").
CREATE OR REPLACE FUNCTION public.bi_slugify(_text text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT trim(both '-' FROM regexp_replace(lower(coalesce(_text, '')), '[^a-z0-9]+', '-', 'g'));
$$;

-- ─── 1. Role-Based Access Control (RBAC) helpers ──────────────────────────────
-- Supports Supabase Auth JWT claims (request.jwt.claims -> app_metadata.role or role)
-- AND looks up public.users.role when auth.uid() is present.
-- Legacy role mapping preserves backward compatibility:
--   owner   -> inherits manager + staff + admin
--   admin   -> treated as owner/manager
--   manager -> inherits staff
--   kitchen -> treated as staff
-- NOTE: While the frontend temporarily uses localStorage auth (not Supabase Auth),
-- request.jwt.claims has no app role, so role checks return FALSE for anon callers.
CREATE OR REPLACE FUNCTION public.bi_current_role()
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_claims jsonb;
  v_claim_role text;
  v_uid uuid;
  v_db_role text;
BEGIN
  BEGIN
    v_claims := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  EXCEPTION WHEN OTHERS THEN
    v_claims := NULL;
  END;

  IF v_claims IS NOT NULL THEN
    -- Prefer app_metadata.role (server-controlled in Supabase Auth)
    v_claim_role := lower(btrim(coalesce(
      v_claims #>> '{app_metadata,role}',
      v_claims ->> 'cafe_role',
      ''
    )));
    IF v_claim_role IN ('owner', 'manager', 'staff', 'admin', 'kitchen', 'customer', 'user') THEN
      RETURN v_claim_role;
    END IF;

    -- Fallback: look up role from public.users by JWT sub (UUID)
    BEGIN
      v_uid := nullif(v_claims ->> 'sub', '')::uuid;
    EXCEPTION WHEN OTHERS THEN
      v_uid := NULL;
    END;

    IF v_uid IS NOT NULL THEN
      SELECT lower(btrim(u.role)) INTO v_db_role
      FROM public.users u
      WHERE u.id = v_uid AND coalesce(u.is_disabled, false) = false
      LIMIT 1;
      IF v_db_role IS NOT NULL THEN
        RETURN v_db_role;
      END IF;
    END IF;
  END IF;

  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.bi_has_role(_allowed text[])
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT CASE
    WHEN current_user = 'service_role' THEN true
    ELSE EXISTS (
      SELECT 1
      FROM (SELECT public.bi_current_role() AS r) cur
      WHERE cur.r IS NOT NULL
        AND (
          cur.r = ANY(_allowed)
          OR (cur.r = 'owner')
          OR (cur.r = 'admin' AND ('owner' = ANY(_allowed) OR 'manager' = ANY(_allowed) OR 'staff' = ANY(_allowed)))
          OR (cur.r = 'manager' AND 'staff' = ANY(_allowed))
          OR (cur.r = 'kitchen' AND 'staff' = ANY(_allowed))
        )
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.bi_is_owner()
RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT public.bi_has_role(ARRAY['owner']); $$;

CREATE OR REPLACE FUNCTION public.bi_is_manager_or_above()
RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT public.bi_has_role(ARRAY['owner', 'manager']); $$;

CREATE OR REPLACE FUNCTION public.bi_is_staff_or_above()
RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT public.bi_has_role(ARRAY['owner', 'manager', 'staff']); $$;

-- ─── 2. Extend public.users with BI role values & soft-disable hygiene ────────
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS is_disabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.users'::regclass AND conname = 'users_role_valid_check'
  ) THEN
    ALTER TABLE public.users
      ADD CONSTRAINT users_role_valid_check
      CHECK (lower(role) IN ('user', 'customer', 'staff', 'kitchen', 'manager', 'admin', 'owner'));
  END IF;
END$$;

DROP TRIGGER IF EXISTS trg_users_updated_at ON public.users;
CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.bi_set_updated_at();

-- ─── 3. Extend public.customers (synthetic flag + timestamps) ─────────────────
ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS is_synthetic boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_customers_is_synthetic ON public.customers(is_synthetic);
CREATE INDEX IF NOT EXISTS idx_customers_last_visited ON public.customers(last_visited_at DESC);

DROP TRIGGER IF EXISTS trg_customers_updated_at ON public.customers;
CREATE TRIGGER trg_customers_updated_at
  BEFORE UPDATE ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.bi_set_updated_at();

-- ─── 4. Menu Categories + Menu Items Cost & Category FK ───────────────────────
CREATE TABLE IF NOT EXISTS public.menu_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL UNIQUE,
  display_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_menu_categories_active_order
  ON public.menu_categories(is_active, display_order);

DROP TRIGGER IF EXISTS trg_menu_categories_updated_at ON public.menu_categories;
CREATE TRIGGER trg_menu_categories_updated_at
  BEFORE UPDATE ON public.menu_categories
  FOR EACH ROW EXECUTE FUNCTION public.bi_set_updated_at();

-- Seed the 14 existing CafeQ categories idempotently
INSERT INTO public.menu_categories (slug, name, display_order) VALUES
  ('hot-beverages',        'Hot Beverages',        1),
  ('cold-beverages',       'Cold Beverages',       2),
  ('mocktails',            'Mocktails',            3),
  ('cocktails-18',         'Cocktails (18+)',      4),
  ('momos-6-pcs',          'Momos (6 pcs)',        5),
  ('starters-snacks',      'Starters & Snacks',    6),
  ('burgers-sandwiches',   'Burgers & Sandwiches', 7),
  ('pizza-pasta',          'Pizza & Pasta',        8),
  ('desserts',             'Desserts',             9),
  ('coffee-drinks',        'Coffee & Drinks',      10),
  ('bakery-desserts',      'Bakery & Desserts',    11),
  ('artisanal-mains',      'Artisanal Mains',      12),
  ('bites-sides',          'Bites & Sides',        13),
  ('fresh-bowls',          'Fresh & Bowls',        14)
ON CONFLICT (slug) DO NOTHING;

-- Extend menu_items with normalized category_id, COGS cost, active flag, updated_at
ALTER TABLE public.menu_items
  ADD COLUMN IF NOT EXISTS category_id uuid REFERENCES public.menu_categories(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS cost numeric(10,2),
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.menu_items'::regclass AND conname = 'menu_items_cost_non_negative'
  ) THEN
    ALTER TABLE public.menu_items
      ADD CONSTRAINT menu_items_cost_non_negative
      CHECK (cost IS NULL OR cost >= 0);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.menu_items'::regclass AND conname = 'menu_items_price_non_negative'
  ) THEN
    ALTER TABLE public.menu_items
      ADD CONSTRAINT menu_items_price_non_negative
      CHECK (price >= 0);
  END IF;
END$$;

-- Create any missing categories found in existing menu_items rows, then link category_id
INSERT INTO public.menu_categories (slug, name, display_order)
SELECT DISTINCT public.bi_slugify(m.category), btrim(m.category), 99
FROM public.menu_items m
WHERE nullif(btrim(m.category), '') IS NOT NULL
  AND public.bi_slugify(m.category) <> ''
ON CONFLICT (slug) DO NOTHING;

UPDATE public.menu_items m
SET category_id = mc.id
FROM public.menu_categories mc
WHERE m.category_id IS NULL
  AND lower(btrim(m.category)) = lower(btrim(mc.name));

CREATE INDEX IF NOT EXISTS idx_menu_items_category_id ON public.menu_items(category_id);
CREATE INDEX IF NOT EXISTS idx_menu_items_is_active ON public.menu_items(is_active);

DROP TRIGGER IF EXISTS trg_menu_items_updated_at ON public.menu_items;
CREATE TRIGGER trg_menu_items_updated_at
  BEFORE UPDATE ON public.menu_items
  FOR EACH ROW EXECUTE FUNCTION public.bi_set_updated_at();

-- Keep menu_items.category_id synced when menu items are inserted or recategorized
CREATE OR REPLACE FUNCTION public.bi_sync_menu_item_category()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_slug text;
  v_cat_id uuid;
BEGIN
  IF NEW.category_id IS NULL AND nullif(btrim(NEW.category), '') IS NOT NULL THEN
    v_slug := public.bi_slugify(NEW.category);
    SELECT id INTO v_cat_id FROM public.menu_categories
      WHERE slug = v_slug OR lower(name) = lower(btrim(NEW.category)) LIMIT 1;
    IF v_cat_id IS NULL AND v_slug <> '' THEN
      INSERT INTO public.menu_categories (slug, name, display_order)
      VALUES (v_slug, btrim(NEW.category), 99)
      ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
      RETURNING id INTO v_cat_id;
    END IF;
    NEW.category_id := v_cat_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_menu_items_sync_category ON public.menu_items;
CREATE TRIGGER trg_menu_items_sync_category
  BEFORE INSERT OR UPDATE OF category, category_id ON public.menu_items
  FOR EACH ROW EXECUTE FUNCTION public.bi_sync_menu_item_category();

-- ─── 5. Physical Café Tables (links to table types in public.tables) ──────────
CREATE TABLE IF NOT EXISTS public.cafe_tables (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  table_code text NOT NULL UNIQUE,           -- e.g. W-01, B-01, G-01, C-01, E-01
  table_type_id uuid REFERENCES public.tables(id) ON DELETE SET NULL,
  table_type_key text NOT NULL,              -- window | booth | courtyard | communal | counter
  label text NOT NULL,
  min_capacity integer NOT NULL CHECK (min_capacity >= 1),
  max_capacity integer NOT NULL CHECK (max_capacity >= min_capacity),
  zone text NOT NULL DEFAULT 'indoor' CHECK (zone IN ('indoor', 'outdoor', 'bar', 'communal')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cafe_tables_type_active
  ON public.cafe_tables(table_type_key, is_active);

DROP TRIGGER IF EXISTS trg_cafe_tables_updated_at ON public.cafe_tables;
CREATE TRIGGER trg_cafe_tables_updated_at
  BEFORE UPDATE ON public.cafe_tables
  FOR EACH ROW EXECUTE FUNCTION public.bi_set_updated_at();

-- Seed 25 physical tables matching src/data/menu.ts tableTypes (idempotent)
INSERT INTO public.cafe_tables (table_code, table_type_key, label, min_capacity, max_capacity, zone) VALUES
  ('W-01', 'window',    'Window 2-Top 1',       1, 2, 'indoor'),
  ('W-02', 'window',    'Window 2-Top 2',       1, 2, 'indoor'),
  ('W-03', 'window',    'Window 2-Top 3',       1, 2, 'indoor'),
  ('W-04', 'window',    'Window 2-Top 4',       1, 2, 'indoor'),
  ('W-05', 'window',    'Window 2-Top 5',       1, 2, 'indoor'),
  ('B-01', 'booth',     'Cozy Booth 1',         2, 4, 'indoor'),
  ('B-02', 'booth',     'Cozy Booth 2',         2, 4, 'indoor'),
  ('B-03', 'booth',     'Cozy Booth 3',         2, 4, 'indoor'),
  ('B-04', 'booth',     'Cozy Booth 4',         2, 4, 'indoor'),
  ('G-01', 'courtyard', 'Garden Courtyard 1',   2, 6, 'outdoor'),
  ('G-02', 'courtyard', 'Garden Courtyard 2',   2, 6, 'outdoor'),
  ('G-03', 'courtyard', 'Garden Courtyard 3',   2, 6, 'outdoor'),
  ('G-04', 'courtyard', 'Garden Courtyard 4',   2, 6, 'outdoor'),
  ('C-01', 'communal',  'Communal Table 1',     1, 8, 'communal'),
  ('C-02', 'communal',  'Communal Table 2',     1, 8, 'communal'),
  ('C-03', 'communal',  'Communal Table 3',     1, 8, 'communal'),
  ('C-04', 'communal',  'Communal Table 4',     1, 8, 'communal'),
  ('C-05', 'communal',  'Communal Table 5',     1, 8, 'communal'),
  ('C-06', 'communal',  'Communal Table 6',     1, 8, 'communal'),
  ('E-01', 'counter',   'Espresso Bar Stool 1', 1, 2, 'bar'),
  ('E-02', 'counter',   'Espresso Bar Stool 2', 1, 2, 'bar'),
  ('E-03', 'counter',   'Espresso Bar Stool 3', 1, 2, 'bar'),
  ('E-04', 'counter',   'Espresso Bar Stool 4', 1, 2, 'bar'),
  ('E-05', 'counter',   'Espresso Bar Stool 5', 1, 2, 'bar'),
  ('E-06', 'counter',   'Espresso Bar Stool 6', 1, 2, 'bar')
ON CONFLICT (table_code) DO NOTHING;

-- Link cafe_tables.table_type_id where public.tables already contains matching rows
UPDATE public.cafe_tables ct
SET table_type_id = t.id
FROM public.tables t
WHERE ct.table_type_id IS NULL
  AND lower(btrim(t.type)) = lower(ct.table_type_key);

-- ─── 6. Extend public.bookings (customer FK, table FK, slot duration, synthetic flag)
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS cafe_table_id uuid REFERENCES public.cafe_tables(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS slot_duration_minutes integer NOT NULL DEFAULT 90,
  ADD COLUMN IF NOT EXISTS is_synthetic boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.bookings'::regclass AND conname = 'bookings_slot_duration_check'
  ) THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT bookings_slot_duration_check
      CHECK (slot_duration_minutes BETWEEN 30 AND 480);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.bookings'::regclass AND conname = 'bookings_party_positive_check'
  ) THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT bookings_party_positive_check
      CHECK (party BETWEEN 1 AND 50);
  END IF;
END$$;

CREATE INDEX IF NOT EXISTS idx_bookings_customer_id ON public.bookings(customer_id);
CREATE INDEX IF NOT EXISTS idx_bookings_cafe_table_id ON public.bookings(cafe_table_id);
CREATE INDEX IF NOT EXISTS idx_bookings_is_synthetic_date ON public.bookings(is_synthetic, date);
CREATE INDEX IF NOT EXISTS idx_bookings_created_at ON public.bookings(created_at DESC);

DROP TRIGGER IF EXISTS trg_bookings_updated_at ON public.bookings;
CREATE TRIGGER trg_bookings_updated_at
  BEFORE UPDATE ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.bi_set_updated_at();

-- Backfill customer_id from public.customers using normalized 10-digit phone
UPDATE public.bookings b
SET customer_id = c.id
FROM public.customers c
WHERE b.customer_id IS NULL
  AND public.bi_normalize_phone(b.phone) IS NOT NULL
  AND public.bi_normalize_phone(b.phone) = public.bi_normalize_phone(c.phone);

-- Backfill cafe_table_id when table_number matches a physical table_code (e.g. "W-01")
UPDATE public.bookings b
SET cafe_table_id = ct.id
FROM public.cafe_tables ct
WHERE b.cafe_table_id IS NULL
  AND upper(btrim(coalesce(b.table_number, ''))) = upper(ct.table_code);

-- Extend events & payments with is_synthetic (if payments exists)
ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS is_synthetic boolean NOT NULL DEFAULT false;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'payments') THEN
    ALTER TABLE public.payments
      ADD COLUMN IF NOT EXISTS is_synthetic boolean NOT NULL DEFAULT false;
    CREATE INDEX IF NOT EXISTS idx_payments_is_synthetic ON public.payments(is_synthetic);
  END IF;
END$$;

-- ─── 7. Double-Booking Prevention (2 layers, zero extra extensions required) ──
-- Layer 1: Partial unique index prevents exact duplicate active slot on same table
CREATE UNIQUE INDEX IF NOT EXISTS uniq_bookings_active_table_slot
  ON public.bookings (cafe_table_id, date, time)
  WHERE order_type = 'DINE_IN'
    AND cafe_table_id IS NOT NULL
    AND status IN ('pending', 'pending_payment', 'confirmed');

-- Layer 2: Trigger resolves customer_id / cafe_table_id AND blocks overlapping time windows
CREATE OR REPLACE FUNCTION public.bi_prevent_double_booking()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_norm_phone text;
  v_new_start integer;
  v_new_end integer;
  v_conflict_code text;
  v_match text[];
BEGIN
  -- Auto-link cafe_table_id if caller sent table_number matching a physical table_code (e.g. "W-01")
  IF NEW.cafe_table_id IS NULL AND nullif(btrim(coalesce(NEW.table_number, '')), '') IS NOT NULL THEN
    SELECT id INTO NEW.cafe_table_id
    FROM public.cafe_tables
    WHERE upper(table_code) = upper(btrim(NEW.table_number))
    LIMIT 1;
  END IF;

  -- Auto-link customer_id if customer already exists by normalized phone
  IF NEW.customer_id IS NULL THEN
    v_norm_phone := public.bi_normalize_phone(coalesce(NEW.customer_phone, NEW.phone));
    IF v_norm_phone IS NOT NULL THEN
      SELECT id INTO NEW.customer_id
      FROM public.customers
      WHERE public.bi_normalize_phone(phone) = v_norm_phone
      LIMIT 1;
    END IF;
  END IF;

  -- Only enforce overlap checks for active DINE_IN bookings tied to a physical table
  IF NEW.order_type::text <> 'DINE_IN'
     OR NEW.cafe_table_id IS NULL
     OR NEW.status NOT IN ('pending', 'pending_payment', 'confirmed') THEN
    RETURN NEW;
  END IF;

  -- Parse HH:MM start time into minutes since midnight
  v_match := regexp_match(coalesce(NEW.time, ''), '^(\d{1,2}):(\d{2})');
  IF v_match IS NULL THEN
    RETURN NEW;
  END IF;

  v_new_start := (v_match[1]::int * 60) + v_match[2]::int;
  v_new_end   := v_new_start + coalesce(NEW.slot_duration_minutes, 90);

  SELECT b.code INTO v_conflict_code
  FROM public.bookings b
  WHERE b.id IS DISTINCT FROM NEW.id
    AND b.order_type::text = 'DINE_IN'
    AND b.cafe_table_id = NEW.cafe_table_id
    AND b.date = NEW.date
    AND b.status IN ('pending', 'pending_payment', 'confirmed')
    AND regexp_match(coalesce(b.time, ''), '^(\d{1,2}):(\d{2})') IS NOT NULL
    AND (
      v_new_start < (
        ((regexp_match(b.time, '^(\d{1,2}):(\d{2})'))[1]::int * 60)
        + (regexp_match(b.time, '^(\d{1,2}):(\d{2})'))[2]::int
        + coalesce(b.slot_duration_minutes, 90)
      )
      AND v_new_end > (
        ((regexp_match(b.time, '^(\d{1,2}):(\d{2})'))[1]::int * 60)
        + (regexp_match(b.time, '^(\d{1,2}):(\d{2})'))[2]::int
      )
    )
  LIMIT 1;

  IF v_conflict_code IS NOT NULL THEN
    RAISE EXCEPTION 'This table is already reserved for an overlapping time slot (booking %). Please pick another time or table.', v_conflict_code
      USING ERRCODE = '23514', HINT = 'DOUBLE_BOOKING_CONFLICT';
  END IF;

  RETURN NEW;
END;
$$;

-- Named "trg_z_bi_..." so it runs AFTER trg_enforce_order_type_rules, trg_order_status_flow,
-- and trg_prepare_preorder_payment (when order_type, table_number and status are normalized).
DROP TRIGGER IF EXISTS trg_bi_prevent_double_booking ON public.bookings;
DROP TRIGGER IF EXISTS trg_z_bi_prevent_double_booking ON public.bookings;
CREATE TRIGGER trg_z_bi_prevent_double_booking
  BEFORE INSERT OR UPDATE OF cafe_table_id, table_number, date, time, slot_duration_minutes, status, order_type
  ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.bi_prevent_double_booking();

-- ─── 8. Booking Status History (automatic audit trail) ────────────────────────
CREATE TABLE IF NOT EXISTS public.booking_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  booking_code text NOT NULL,
  old_status text,
  new_status text NOT NULL,
  changed_by text NOT NULL DEFAULT 'system',
  source text NOT NULL DEFAULT 'db_trigger',
  reason text,
  is_synthetic boolean NOT NULL DEFAULT false,
  changed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_booking_status_history_booking_id
  ON public.booking_status_history(booking_id, changed_at DESC);
CREATE INDEX IF NOT EXISTS idx_booking_status_history_new_status
  ON public.booking_status_history(new_status, changed_at DESC);
CREATE INDEX IF NOT EXISTS idx_booking_status_history_synthetic
  ON public.booking_status_history(is_synthetic);

CREATE OR REPLACE FUNCTION public.bi_log_booking_status_history()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor text;
BEGIN
  IF TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status THEN
    v_actor := coalesce(
      nullif(public.bi_current_role(), ''),
      nullif(NEW.cancelled_by, ''),
      current_user::text
    );
    INSERT INTO public.booking_status_history (
      booking_id, booking_code, old_status, new_status,
      changed_by, source, reason, is_synthetic, changed_at
    ) VALUES (
      NEW.id,
      NEW.code,
      CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE OLD.status END,
      coalesce(NEW.status, 'pending'),
      v_actor,
      'db_trigger',
      CASE WHEN NEW.status = 'cancelled' THEN NEW.cancellation_reason
           WHEN NEW.status = 'no_show'   THEN coalesce(NEW.forfeit_reason, 'Marked as no-show')
           ELSE NULL END,
      coalesce(NEW.is_synthetic, false),
      now()
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_bi_log_booking_status_history ON public.bookings;
CREATE TRIGGER trg_bi_log_booking_status_history
  AFTER INSERT OR UPDATE OF status ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.bi_log_booking_status_history();

-- ─── 9. Normalized Orders & Order Items (price & cost AT TIME OF SALE) ────────
CREATE TABLE IF NOT EXISTS public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL UNIQUE REFERENCES public.bookings(id) ON DELETE CASCADE,
  booking_code text NOT NULL UNIQUE,
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  order_type public.order_type_enum NOT NULL DEFAULT 'DINE_IN',
  status text NOT NULL DEFAULT 'pending',
  payment_state text NOT NULL DEFAULT 'UNPAID',
  subtotal_paise bigint NOT NULL DEFAULT 0 CHECK (subtotal_paise >= 0),
  cgst_paise bigint NOT NULL DEFAULT 0 CHECK (cgst_paise >= 0),
  sgst_paise bigint NOT NULL DEFAULT 0 CHECK (sgst_paise >= 0),
  packaging_charge_paise bigint NOT NULL DEFAULT 0 CHECK (packaging_charge_paise >= 0),
  delivery_fee_paise bigint NOT NULL DEFAULT 0 CHECK (delivery_fee_paise >= 0),
  total_paise bigint NOT NULL DEFAULT 0 CHECK (total_paise >= 0),
  is_synthetic boolean NOT NULL DEFAULT false,
  ordered_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_orders_status_ordered_at ON public.orders(status, ordered_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_customer_id ON public.orders(customer_id);
CREATE INDEX IF NOT EXISTS idx_orders_order_type ON public.orders(order_type);
CREATE INDEX IF NOT EXISTS idx_orders_is_synthetic ON public.orders(is_synthetic, ordered_at DESC);

DROP TRIGGER IF EXISTS trg_orders_updated_at ON public.orders;
CREATE TRIGGER trg_orders_updated_at
  BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.bi_set_updated_at();

CREATE TABLE IF NOT EXISTS public.order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  menu_item_id uuid REFERENCES public.menu_items(id) ON DELETE SET NULL,
  menu_category_id uuid REFERENCES public.menu_categories(id) ON DELETE SET NULL,
  item_name_at_sale text NOT NULL,
  category_name_at_sale text,
  quantity integer NOT NULL CHECK (quantity > 0 AND quantity <= 100),
  unit_price_paise integer NOT NULL CHECK (unit_price_paise >= 0),
  unit_cost_paise integer CHECK (unit_cost_paise IS NULL OR unit_cost_paise >= 0),
  line_total_paise bigint GENERATED ALWAYS AS (quantity::bigint * unit_price_paise) STORED,
  line_cost_paise bigint GENERATED ALWAYS AS (
    CASE WHEN unit_cost_paise IS NULL THEN NULL ELSE quantity::bigint * unit_cost_paise END
  ) STORED,
  fulfillment text NOT NULL DEFAULT 'pre_ordered',
  kitchen_status text NOT NULL DEFAULT 'PENDING',
  is_veg boolean,
  is_synthetic boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON public.order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_menu_item_id ON public.order_items(menu_item_id);
CREATE INDEX IF NOT EXISTS idx_order_items_menu_category_id ON public.order_items(menu_category_id);
CREATE INDEX IF NOT EXISTS idx_order_items_is_synthetic ON public.order_items(is_synthetic);

-- Helper function: sync one booking row into public.orders (+ snapshot order_items once)
CREATE OR REPLACE FUNCTION public.bi_sync_single_booking_to_orders(b public.bookings)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order_id uuid;
  v_subtotal bigint := 0;
  v_cgst bigint := 0;
  v_sgst bigint := 0;
  v_pack bigint := round(coalesce(b.packaging_charge, 0) * 100)::bigint;
  v_deliv bigint := round(coalesce(b.delivery_fee, 0) * 100)::bigint;
  v_total bigint := 0;
  v_has_items boolean := jsonb_typeof(b.items) = 'array' AND jsonb_array_length(b.items) > 0;
  v_existing_items int := 0;
  e jsonb;
  v_qty int;
  v_menu record;
  v_unit_price_paise int;
  v_unit_cost_paise int;
  v_item_name text;
  v_cat_name text;
BEGIN
  -- Compute subtotal using frozen menu price at insert time if we are creating items for the first time
  SELECT id INTO v_order_id FROM public.orders WHERE booking_id = b.id;

  IF v_order_id IS NOT NULL THEN
    SELECT count(*) INTO v_existing_items FROM public.order_items WHERE order_id = v_order_id;
  END IF;

  IF v_order_id IS NOT NULL AND v_existing_items > 0 THEN
    -- Preserve historical prices/costs! Only sync status, payment_state, customer, completed_at.
    UPDATE public.orders SET
      customer_id   = coalesce(b.customer_id, customer_id),
      order_type    = b.order_type,
      status        = coalesce(b.status, status),
      payment_state = coalesce(b.payment_state, payment_state),
      is_synthetic  = coalesce(b.is_synthetic, is_synthetic),
      completed_at  = CASE
        WHEN b.status IN ('completed', 'billed') THEN coalesce(b.completed_at, completed_at, now())
        ELSE completed_at
      END
    WHERE id = v_order_id;
    RETURN;
  END IF;

  -- Estimate subtotal from items JSONB (or fall back to booking total)
  IF v_has_items THEN
    FOR e IN SELECT value FROM jsonb_array_elements(b.items) LOOP
      v_qty := CASE WHEN (e->>'qty') ~ '^\d+$' THEN GREATEST(LEAST((e->>'qty')::int, 100), 1) ELSE 1 END;
      v_unit_price_paise := NULL;
      IF (e->>'price') ~ '^\d+(\.\d+)?$' THEN
        v_unit_price_paise := round((e->>'price')::numeric * 100)::int;
      END IF;
      IF v_unit_price_paise IS NULL THEN
        SELECT round(m.price * 100)::int INTO v_unit_price_paise
        FROM public.menu_items m
        WHERE m.id::text = e->>'id' OR lower(m.name) = lower(coalesce(e->>'name', ''))
        ORDER BY (m.id::text = e->>'id') DESC LIMIT 1;
      END IF;
      v_subtotal := v_subtotal + (v_qty::bigint * coalesce(v_unit_price_paise, 0));
    END LOOP;
    v_cgst := round(v_subtotal * 0.025)::bigint;
    v_sgst := round(v_subtotal * 0.025)::bigint;
  END IF;

  v_total := CASE
    WHEN coalesce(b.total_amount_paise, 0) > 0 THEN b.total_amount_paise::bigint
    WHEN coalesce(b.total, 0) > 0 THEN round(b.total * 100)::bigint
    ELSE v_subtotal + v_cgst + v_sgst + v_pack + v_deliv
  END;

  INSERT INTO public.orders (
    booking_id, booking_code, customer_id, order_type, status, payment_state,
    subtotal_paise, cgst_paise, sgst_paise, packaging_charge_paise, delivery_fee_paise,
    total_paise, is_synthetic, ordered_at, completed_at
  ) VALUES (
    b.id, b.code, b.customer_id, b.order_type, coalesce(b.status, 'pending'),
    coalesce(b.payment_state, 'UNPAID'),
    v_subtotal, v_cgst, v_sgst, v_pack, v_deliv,
    v_total, coalesce(b.is_synthetic, false),
    coalesce(b.created_at, now()),
    CASE WHEN b.status IN ('completed', 'billed') THEN coalesce(b.completed_at, now()) ELSE NULL END
  )
  ON CONFLICT (booking_id) DO UPDATE SET
    customer_id   = coalesce(EXCLUDED.customer_id, public.orders.customer_id),
    order_type    = EXCLUDED.order_type,
    status        = EXCLUDED.status,
    payment_state = EXCLUDED.payment_state,
    subtotal_paise = CASE WHEN public.orders.subtotal_paise = 0 THEN EXCLUDED.subtotal_paise ELSE public.orders.subtotal_paise END,
    cgst_paise     = CASE WHEN public.orders.cgst_paise = 0 THEN EXCLUDED.cgst_paise ELSE public.orders.cgst_paise END,
    sgst_paise     = CASE WHEN public.orders.sgst_paise = 0 THEN EXCLUDED.sgst_paise ELSE public.orders.sgst_paise END,
    total_paise    = CASE WHEN EXCLUDED.total_paise > 0 THEN EXCLUDED.total_paise ELSE public.orders.total_paise END,
    is_synthetic   = EXCLUDED.is_synthetic,
    completed_at   = coalesce(EXCLUDED.completed_at, public.orders.completed_at)
  RETURNING id INTO v_order_id;

  -- Snapshot order items once (captures unit_price_paise & unit_cost_paise AT TIME OF SALE)
  IF v_has_items AND v_existing_items = 0 THEN
    FOR e IN SELECT value FROM jsonb_array_elements(b.items) LOOP
      v_qty := CASE WHEN (e->>'qty') ~ '^\d+$' THEN GREATEST(LEAST((e->>'qty')::int, 100), 1) ELSE 1 END;
      v_item_name := coalesce(nullif(btrim(e->>'name'), ''), 'Menu Item');
      v_menu := NULL;

      SELECT m.id, m.category_id, m.category, m.price, m.cost,
             coalesce((to_jsonb(m)->>'is_veg')::boolean, NULL) AS is_veg
        INTO v_menu
      FROM public.menu_items m
      WHERE m.id::text = e->>'id' OR lower(m.name) = lower(v_item_name)
      ORDER BY (m.id::text = e->>'id') DESC
      LIMIT 1;

      -- Price at time of sale: prefer authoritative menu_items.price, fall back to JSONB price
      IF v_menu.id IS NOT NULL THEN
        v_unit_price_paise := round(v_menu.price * 100)::int;
        v_unit_cost_paise  := CASE WHEN v_menu.cost IS NOT NULL THEN round(v_menu.cost * 100)::int ELSE NULL END;
        v_cat_name         := coalesce(nullif(btrim(e->>'category'), ''), v_menu.category);
      ELSE
        v_unit_price_paise := CASE WHEN (e->>'price') ~ '^\d+(\.\d+)?$' THEN round((e->>'price')::numeric * 100)::int ELSE 0 END;
        v_unit_cost_paise  := NULL;
        v_cat_name         := nullif(btrim(e->>'category'), '');
      END IF;

      INSERT INTO public.order_items (
        order_id, menu_item_id, menu_category_id, item_name_at_sale, category_name_at_sale,
        quantity, unit_price_paise, unit_cost_paise, fulfillment, kitchen_status, is_veg, is_synthetic
      ) VALUES (
        v_order_id,
        v_menu.id,
        v_menu.category_id,
        v_item_name,
        v_cat_name,
        v_qty,
        v_unit_price_paise,
        v_unit_cost_paise,
        coalesce(e->>'fulfillment', 'pre_ordered'),
        coalesce(e->>'status', 'PENDING'),
        v_menu.is_veg,
        coalesce(b.is_synthetic, false)
      );
    END LOOP;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.bi_trg_sync_booking_to_orders()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.bi_sync_single_booking_to_orders(NEW);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_bi_sync_booking_to_orders ON public.bookings;
CREATE TRIGGER trg_bi_sync_booking_to_orders
  AFTER INSERT OR UPDATE OF status, payment_state, total_amount_paise, total, customer_id, order_type, completed_at, is_synthetic
  ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.bi_trg_sync_booking_to_orders();

-- Non-destructive backfill of any existing bookings into orders, order_items & status history
DO $$
DECLARE
  r public.bookings%ROWTYPE;
BEGIN
  FOR r IN SELECT * FROM public.bookings LOOP
    PERFORM public.bi_sync_single_booking_to_orders(r);

    IF NOT EXISTS (SELECT 1 FROM public.booking_status_history h WHERE h.booking_id = r.id) THEN
      INSERT INTO public.booking_status_history (
        booking_id, booking_code, old_status, new_status,
        changed_by, source, reason, is_synthetic, changed_at
      ) VALUES (
        r.id, r.code, NULL, coalesce(r.status, 'pending'),
        'backfill', 'phase1_migration', NULL, coalesce(r.is_synthetic, false),
        coalesce(r.created_at, now())
      );
    END IF;
  END LOOP;
END$$;

-- ─── 10. Booking Form Events (Funnel & Conversion Tracking) ───────────────────
CREATE TABLE IF NOT EXISTS public.booking_form_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id text NOT NULL,
  event_name text NOT NULL CHECK (event_name IN (
    'form_started',
    'order_type_selected',
    'slot_selected',
    'table_selected',
    'preorder_added',
    'checkout_started',
    'payment_failed',
    'booking_submitted',
    'form_abandoned'
  )),
  order_type text,
  booking_code text,
  user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  step_number integer CHECK (step_number IS NULL OR step_number BETWEEN 1 AND 10),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_synthetic boolean NOT NULL DEFAULT false,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_booking_form_events_name_time
  ON public.booking_form_events(event_name, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_booking_form_events_session
  ON public.booking_form_events(session_id, occurred_at);
CREATE INDEX IF NOT EXISTS idx_booking_form_events_synthetic
  ON public.booking_form_events(is_synthetic, occurred_at DESC);

-- ─── 11. Enable RLS on EVERY table + Role-Based Policies ──────────────────────
-- NOTE: Existing open policies on bookings/customers/users/receipts/notification_*
-- are intentionally NOT dropped here to avoid breaking the temporary legacy local
-- login flow. See docs/SECURITY_NOTES.md for the exact Supabase Auth migration path.

DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'users', 'customers', 'tables', 'cafe_tables', 'menu_categories', 'menu_items',
    'bookings', 'booking_items', 'booking_status_history', 'orders', 'order_items',
    'booking_form_events', 'events', 'cafe_settings', 'receipts',
    'notification_logs', 'notification_preferences',
    'payments', 'payment_refunds', 'payment_webhook_events', 'payment_audit_log',
    'wifi_settings'
  ]
  LOOP
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = tbl) THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    END IF;
  END LOOP;
END$$;

-- Grants for new tables (safe across Supabase and PGlite)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    GRANT SELECT ON public.menu_categories, public.cafe_tables TO anon, authenticated;
    GRANT INSERT ON public.booking_form_events TO anon, authenticated;
    GRANT SELECT ON public.orders, public.order_items, public.booking_status_history, public.booking_form_events TO authenticated;
    GRANT INSERT, UPDATE, DELETE ON public.menu_categories, public.cafe_tables TO authenticated;
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'menu_items') THEN
      GRANT INSERT, UPDATE, DELETE ON public.menu_items TO authenticated;
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'tables') THEN
      GRANT INSERT, UPDATE, DELETE ON public.tables TO authenticated;
    END IF;
    GRANT INSERT, UPDATE ON public.orders, public.order_items TO authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT ALL ON public.menu_categories, public.cafe_tables, public.orders, public.order_items,
      public.booking_status_history, public.booking_form_events TO service_role;
  END IF;
END$$;

-- Public catalog tables: anyone can read; manager/owner can write
DROP POLICY IF EXISTS "menu_categories_public_read" ON public.menu_categories;
CREATE POLICY "menu_categories_public_read" ON public.menu_categories
  FOR SELECT TO anon, authenticated USING (is_active = true OR public.bi_is_staff_or_above());

DROP POLICY IF EXISTS "menu_categories_manager_write" ON public.menu_categories;
CREATE POLICY "menu_categories_manager_write" ON public.menu_categories
  FOR ALL TO authenticated
  USING (public.bi_is_manager_or_above())
  WITH CHECK (public.bi_is_manager_or_above());

DROP POLICY IF EXISTS "cafe_tables_public_read" ON public.cafe_tables;
CREATE POLICY "cafe_tables_public_read" ON public.cafe_tables
  FOR SELECT TO anon, authenticated USING (is_active = true OR public.bi_is_staff_or_above());

DROP POLICY IF EXISTS "cafe_tables_manager_write" ON public.cafe_tables;
CREATE POLICY "cafe_tables_manager_write" ON public.cafe_tables
  FOR ALL TO authenticated
  USING (public.bi_is_manager_or_above())
  WITH CHECK (public.bi_is_manager_or_above());

-- Previously unprotected tables: tables, menu_items, booking_items
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'tables') THEN
    DROP POLICY IF EXISTS "tables_public_read" ON public.tables;
    CREATE POLICY "tables_public_read" ON public.tables
      FOR SELECT TO anon, authenticated USING (true);
    DROP POLICY IF EXISTS "tables_manager_write" ON public.tables;
    CREATE POLICY "tables_manager_write" ON public.tables
      FOR ALL TO authenticated
      USING (public.bi_is_manager_or_above())
      WITH CHECK (public.bi_is_manager_or_above());
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'menu_items') THEN
    DROP POLICY IF EXISTS "menu_items_public_read" ON public.menu_items;
    CREATE POLICY "menu_items_public_read" ON public.menu_items
      FOR SELECT TO anon, authenticated USING (true);
    DROP POLICY IF EXISTS "menu_items_manager_write" ON public.menu_items;
    CREATE POLICY "menu_items_manager_write" ON public.menu_items
      FOR ALL TO authenticated
      USING (public.bi_is_manager_or_above())
      WITH CHECK (public.bi_is_manager_or_above());
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'booking_items') THEN
    DROP POLICY IF EXISTS "booking_items_staff_read" ON public.booking_items;
    CREATE POLICY "booking_items_staff_read" ON public.booking_items
      FOR SELECT TO authenticated USING (public.bi_is_staff_or_above());
    DROP POLICY IF EXISTS "booking_items_manager_write" ON public.booking_items;
    CREATE POLICY "booking_items_manager_write" ON public.booking_items
      FOR ALL TO authenticated
      USING (public.bi_is_manager_or_above())
      WITH CHECK (public.bi_is_manager_or_above());
  END IF;
END$$;

-- Normalized BI tables: staff+ can read; manager/owner can update; triggers insert safely as SECURITY DEFINER
DROP POLICY IF EXISTS "orders_staff_read" ON public.orders;
CREATE POLICY "orders_staff_read" ON public.orders
  FOR SELECT TO authenticated USING (public.bi_is_staff_or_above());

DROP POLICY IF EXISTS "orders_manager_write" ON public.orders;
CREATE POLICY "orders_manager_write" ON public.orders
  FOR ALL TO authenticated
  USING (public.bi_is_manager_or_above())
  WITH CHECK (public.bi_is_manager_or_above());

DROP POLICY IF EXISTS "order_items_staff_read" ON public.order_items;
CREATE POLICY "order_items_staff_read" ON public.order_items
  FOR SELECT TO authenticated USING (public.bi_is_staff_or_above());

DROP POLICY IF EXISTS "order_items_manager_write" ON public.order_items;
CREATE POLICY "order_items_manager_write" ON public.order_items
  FOR ALL TO authenticated
  USING (public.bi_is_manager_or_above())
  WITH CHECK (public.bi_is_manager_or_above());

DROP POLICY IF EXISTS "booking_status_history_staff_read" ON public.booking_status_history;
CREATE POLICY "booking_status_history_staff_read" ON public.booking_status_history
  FOR SELECT TO authenticated USING (public.bi_is_staff_or_above());

-- Booking form events: anyone can log anonymous funnel events; only staff+ can read analytics
DROP POLICY IF EXISTS "booking_form_events_public_insert" ON public.booking_form_events;
CREATE POLICY "booking_form_events_public_insert" ON public.booking_form_events
  FOR INSERT TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "booking_form_events_staff_read" ON public.booking_form_events;
CREATE POLICY "booking_form_events_staff_read" ON public.booking_form_events
  FOR SELECT TO authenticated USING (public.bi_is_staff_or_above());

-- Re-confirm owner/manager/staff function execution permissions
REVOKE ALL ON FUNCTION public.bi_current_role() FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    GRANT EXECUTE ON FUNCTION public.bi_current_role(), public.bi_has_role(text[]),
      public.bi_is_owner(), public.bi_is_manager_or_above(), public.bi_is_staff_or_above(),
      public.bi_normalize_phone(text), public.bi_slugify(text)
    TO anon, authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.bi_current_role(), public.bi_has_role(text[]),
      public.bi_is_owner(), public.bi_is_manager_or_above(), public.bi_is_staff_or_above(),
      public.bi_normalize_phone(text), public.bi_slugify(text)
    TO service_role;
  END IF;
END$$;
