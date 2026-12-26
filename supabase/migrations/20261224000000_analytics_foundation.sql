-- ============================================================================
-- 20261224000000_analytics_foundation.sql
-- Phase 1: Non-destructive Data Foundation for CafeQ Data Analytics Portfolio
--
-- Goals (in plain language):
--   1. Never drop tables or delete existing cafe data.
--   2. Mark synthetic portfolio demo data with `is_demo = true` so it never
--      mixes silently with real customer orders.
--   3. Add optional `cost_price` to `menu_items` so profit margin can be
--      calculated when ingredient cost is known.
--   4. Group the 14 overlapping menu categories into clean analytics groups
--      via `menu_category_map` (leaving the live website menu untouched).
--   5. Record every booking status change in `booking_status_history`.
--   6. Create reusable, Asia/Kolkata (IST) analytics SQL views for dashboards,
--      SQL portfolio queries, and Excel/Python exports.
-- ============================================================================

-- ─── 1. Additive columns on existing tables ──────────────────────────────────
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;

ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;

ALTER TABLE public.menu_items
  ADD COLUMN IF NOT EXISTS cost_price numeric(10,2);

ALTER TABLE public.menu_items
  DROP CONSTRAINT IF EXISTS menu_items_cost_price_check;
ALTER TABLE public.menu_items
  ADD CONSTRAINT menu_items_cost_price_check
  CHECK (cost_price IS NULL OR cost_price >= 0);

-- Helpful analytics indexes (fast filtering by date, status, order type, demo flag)
CREATE INDEX IF NOT EXISTS idx_bookings_date_status
  ON public.bookings (date, status);
CREATE INDEX IF NOT EXISTS idx_bookings_is_demo_date
  ON public.bookings (is_demo, date);
CREATE INDEX IF NOT EXISTS idx_bookings_created_at
  ON public.bookings (created_at);
CREATE INDEX IF NOT EXISTS idx_customers_is_demo
  ON public.customers (is_demo);

-- ─── 2. Clean Menu Category Mapping Table ────────────────────────────────────
-- Maps the 14 raw categories in `menu_items` into 10 cleaner analytics groups
-- without modifying the customer-facing menu tabs.
CREATE TABLE IF NOT EXISTS public.menu_category_map (
  raw_category text PRIMARY KEY,
  clean_category text NOT NULL,
  category_group text NOT NULL, -- 'Beverages' | 'Food' | 'Desserts & Bakery' | 'Alcoholic'
  sort_order integer NOT NULL DEFAULT 99,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.menu_category_map (raw_category, clean_category, category_group, sort_order) VALUES
  ('Hot Beverages',        'Hot Beverages',        'Beverages',         1),
  ('Coffee & Drinks',      'Hot Beverages',        'Beverages',         1),
  ('Cold Beverages',       'Cold Beverages',       'Beverages',         2),
  ('Mocktails',            'Mocktails',            'Beverages',         3),
  ('Cocktails (18+)',      'Cocktails (18+)',      'Alcoholic',         4),
  ('Momos (6 pcs)',        'Momos',                'Food',              5),
  ('Starters & Snacks',    'Starters & Snacks',    'Food',              6),
  ('Bites & Sides',        'Starters & Snacks',    'Food',              6),
  ('Burgers & Sandwiches', 'Burgers & Sandwiches', 'Food',              7),
  ('Pizza & Pasta',        'Pizza & Pasta',        'Food',              8),
  ('Artisanal Mains',      'Mains & Bowls',        'Food',              9),
  ('Fresh & Bowls',        'Mains & Bowls',        'Food',              9),
  ('Desserts',             'Desserts & Bakery',    'Desserts & Bakery', 10),
  ('Bakery & Desserts',    'Desserts & Bakery',    'Desserts & Bakery', 10)
ON CONFLICT (raw_category) DO UPDATE SET
  clean_category = EXCLUDED.clean_category,
  category_group = EXCLUDED.category_group,
  sort_order     = EXCLUDED.sort_order;

GRANT SELECT ON public.menu_category_map TO anon, authenticated;
GRANT ALL ON public.menu_category_map TO service_role;

ALTER TABLE public.menu_category_map ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Category map is readable by everyone" ON public.menu_category_map;
CREATE POLICY "Category map is readable by everyone"
  ON public.menu_category_map
  FOR SELECT
  TO anon, authenticated
  USING (true);

-- ─── 3. Booking Status History Audit Table ───────────────────────────────────
-- Captures every status transition automatically going forward so analysts can
-- track conversion funnels, cancellations, and time-in-status.
CREATE TABLE IF NOT EXISTS public.booking_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  booking_code text NOT NULL,
  from_status text,
  to_status text NOT NULL,
  reason text,
  changed_by text NOT NULL DEFAULT 'system',
  is_demo boolean NOT NULL DEFAULT false,
  changed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_booking_status_history_booking
  ON public.booking_status_history (booking_id, changed_at);
CREATE INDEX IF NOT EXISTS idx_booking_status_history_to_status
  ON public.booking_status_history (to_status, changed_at);

-- Keep history immutable from public callers; only DB trigger / service_role writes
REVOKE ALL ON public.booking_status_history FROM anon, authenticated;
GRANT SELECT ON public.booking_status_history TO authenticated;
GRANT ALL ON public.booking_status_history TO service_role;

ALTER TABLE public.booking_status_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can read status history" ON public.booking_status_history;
CREATE POLICY "Authenticated users can read status history"
  ON public.booking_status_history
  FOR SELECT
  TO authenticated
  USING (true);

CREATE OR REPLACE FUNCTION public.log_booking_status_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.booking_status_history
      (booking_id, booking_code, from_status, to_status, reason, changed_by, is_demo, changed_at)
    VALUES
      (NEW.id, NEW.code, NULL, coalesce(NEW.status, 'pending'), NULL,
       coalesce(nullif(current_user, ''), 'system'), coalesce(NEW.is_demo, false), coalesce(NEW.created_at, now()));
    RETURN NEW;
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO public.booking_status_history
      (booking_id, booking_code, from_status, to_status, reason, changed_by, is_demo, changed_at)
    VALUES
      (NEW.id, NEW.code, OLD.status, NEW.status,
       CASE WHEN NEW.status = 'cancelled' THEN NEW.cancellation_reason
            WHEN NEW.status = 'no_show' THEN coalesce(NEW.forfeit_reason, 'Marked as no-show')
            ELSE NULL END,
       coalesce(nullif(NEW.cancelled_by, ''), nullif(current_user, ''), 'system'),
       coalesce(NEW.is_demo, false),
       now());
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_log_booking_status_change ON public.bookings;
CREATE TRIGGER trg_log_booking_status_change
  AFTER INSERT OR UPDATE OF status ON public.bookings
  FOR EACH ROW
  EXECUTE FUNCTION public.log_booking_status_change();

-- ─── 4. Reusable Analytics Views (Asia/Kolkata / IST) ────────────────────────
-- Note: `security_invoker = true` ensures Postgres 15+ views always respect
-- the calling user's Row Level Security rules instead of bypassing them.

-- 4a. Clean booking-level fact view
CREATE OR REPLACE VIEW public.v_bookings_analytics
WITH (security_invoker = true) AS
SELECT
  b.id,
  b.code,
  b.date AS booking_date,
  b.time AS booking_time_slot,
  -- Build a proper IST hour (0..23) safely from booking time slot (fallback to created_at in IST)
  CASE
    WHEN b.time ~ '^\s*\d{1,2}:' THEN LEAST(23, GREATEST(0, split_part(btrim(b.time), ':', 1)::int))
    ELSE EXTRACT(HOUR FROM (coalesce(b.created_at, now()) AT TIME ZONE 'Asia/Kolkata'))::int
  END AS booking_hour_ist,
  EXTRACT(DOW FROM b.date)::int AS booking_dow, -- 0 = Sun ... 6 = Sat
  to_char(b.date, 'Dy') AS booking_day_name,
  (EXTRACT(DOW FROM b.date)::int IN (0, 6)) AS is_weekend,
  to_char(b.date, 'YYYY-MM') AS booking_month,
  date_trunc('week', b.date::timestamp)::date AS booking_week_start,
  coalesce(b.created_at, b.date::timestamptz) AT TIME ZONE 'Asia/Kolkata' AS created_at_ist,
  b.party,
  b.table_type,
  b.seating,
  coalesce(b.order_type::text, 'DINE_IN') AS order_type,
  coalesce(b.has_preorder, false) AS has_preorder,
  coalesce(b.is_peak_hour, false) AS is_peak_hour,
  coalesce(b.kitchen_load, 'normal') AS kitchen_load,
  b.occasion,
  b.status,
  coalesce(b.kitchen_status, 'new') AS kitchen_status,
  b.cancellation_reason,
  b.cancelled_by,
  b.payment_method,
  b.payment_status,
  b.payment_state,
  -- Valid order = not cancelled, no-show, expired, or abandoned pending_payment
  (coalesce(b.status, 'confirmed') NOT IN ('cancelled', 'no_show', 'expired', 'pending_payment')) AS is_valid_order,
  -- Revenue only counts valid orders; keeps GST/fees transparent
  coalesce(b.total, 0)::numeric(10,2) AS gross_order_total,
  CASE
    WHEN coalesce(b.status, 'confirmed') NOT IN ('cancelled', 'no_show', 'expired', 'pending_payment')
      THEN coalesce(b.total, 0)::numeric(10,2)
    ELSE 0::numeric(10,2)
  END AS net_revenue,
  coalesce(b.delivery_fee, 0)::numeric(10,2) AS delivery_fee,
  coalesce(b.packaging_charge, 0)::numeric(10,2) AS packaging_charge,
  -- Normalized 10-digit customer key for repeat-purchase / RFM analysis
  NULLIF(right(regexp_replace(coalesce(b.phone, ''), '\D', '', 'g'), 10), '') AS customer_key,
  b.name AS customer_name,
  b.phone AS customer_phone,
  b.customer_email,
  CASE
    WHEN jsonb_typeof(b.items) = 'array' THEN jsonb_array_length(b.items)
    ELSE 0
  END AS distinct_items_count,
  b.accepted_at,
  b.ready_at,
  b.completed_at,
  CASE
    WHEN b.accepted_at IS NOT NULL AND b.ready_at IS NOT NULL AND b.ready_at >= b.accepted_at
      THEN round(EXTRACT(EPOCH FROM (b.ready_at - b.accepted_at)) / 60.0, 1)
    ELSE NULL
  END AS actual_prep_minutes,
  coalesce(b.is_demo, false) AS is_demo
FROM public.bookings b;

-- 4b. Flattened order-items view (unnests bookings.items JSONB into proper SQL rows)
CREATE OR REPLACE VIEW public.v_order_items_flat
WITH (security_invoker = true) AS
SELECT
  b.id AS booking_id,
  b.code AS booking_code,
  b.booking_date,
  b.booking_month,
  b.order_type,
  b.status AS booking_status,
  b.is_valid_order,
  b.customer_key,
  b.is_demo,
  ord::int AS line_number,
  item->>'id' AS menu_item_key,
  coalesce(item->>'name', mi.name, 'Unknown Item') AS item_name,
  coalesce(item->>'category', mi.category, 'Uncategorized') AS raw_category,
  coalesce(cm.clean_category, item->>'category', mi.category, 'Uncategorized') AS clean_category,
  coalesce(cm.category_group, 'Other') AS category_group,
  coalesce((item->>'isVeg')::boolean, mi.is_veg, true) AS is_veg,
  coalesce(item->>'fulfillment', 'pre_ordered') AS fulfillment,
  coalesce(item->>'status', 'PENDING') AS item_status,
  CASE
    WHEN (item->>'qty') ~ '^\d+$' THEN GREATEST(1, (item->>'qty')::int)
    ELSE 1
  END AS qty,
  -- Always preserve historical price at time of sale from the booking snapshot
  coalesce(
    CASE WHEN (item->>'price') ~ '^\d+(\.\d+)?$' THEN (item->>'price')::numeric(10,2) END,
    mi.price::numeric(10,2),
    0::numeric(10,2)
  ) AS unit_price_at_sale,
  mi.cost_price AS unit_cost_price,
  -- Line revenue counts only valid orders and non-cancelled line items
  CASE
    WHEN b.is_valid_order AND coalesce(item->>'status', 'PENDING') <> 'CANCELLED' THEN
      (CASE WHEN (item->>'qty') ~ '^\d+$' THEN GREATEST(1, (item->>'qty')::int) ELSE 1 END)
      * coalesce(
          CASE WHEN (item->>'price') ~ '^\d+(\.\d+)?$' THEN (item->>'price')::numeric(10,2) END,
          mi.price::numeric(10,2),
          0::numeric(10,2)
        )
    ELSE 0::numeric(10,2)
  END AS line_revenue,
  CASE
    WHEN b.is_valid_order AND coalesce(item->>'status', 'PENDING') <> 'CANCELLED' AND mi.cost_price IS NOT NULL THEN
      (CASE WHEN (item->>'qty') ~ '^\d+$' THEN GREATEST(1, (item->>'qty')::int) ELSE 1 END) * mi.cost_price
    ELSE NULL
  END AS line_cost
FROM public.v_bookings_analytics b
JOIN public.bookings raw_b ON raw_b.id = b.id
CROSS JOIN LATERAL jsonb_array_elements(
  CASE WHEN jsonb_typeof(raw_b.items) = 'array' THEN raw_b.items ELSE '[]'::jsonb END
) WITH ORDINALITY AS t(item, ord)
LEFT JOIN public.menu_items mi
  ON mi.id::text = item->>'id' OR lower(mi.name) = lower(item->>'name')
LEFT JOIN public.menu_category_map cm
  ON cm.raw_category = coalesce(item->>'category', mi.category);

-- 4c. Daily bookings & revenue KPI summary
CREATE OR REPLACE VIEW public.v_daily_booking_metrics
WITH (security_invoker = true) AS
SELECT
  booking_date,
  is_demo,
  count(*) AS total_bookings,
  count(*) FILTER (WHERE is_valid_order) AS valid_orders,
  count(*) FILTER (WHERE status = 'cancelled') AS cancelled_orders,
  count(*) FILTER (WHERE status = 'no_show') AS no_show_orders,
  count(*) FILTER (WHERE status = 'expired') AS expired_orders,
  coalesce(sum(party) FILTER (WHERE is_valid_order), 0) AS total_guests,
  coalesce(sum(net_revenue), 0)::numeric(12,2) AS net_revenue,
  round(
    CASE WHEN count(*) FILTER (WHERE is_valid_order) > 0
      THEN sum(net_revenue) / count(*) FILTER (WHERE is_valid_order)
      ELSE 0
    END, 2
  ) AS avg_order_value,
  round(100.0 * count(*) FILTER (WHERE status = 'cancelled') / NULLIF(count(*), 0), 2) AS cancellation_rate_pct,
  round(100.0 * count(*) FILTER (WHERE status = 'no_show') / NULLIF(count(*), 0), 2) AS no_show_rate_pct
FROM public.v_bookings_analytics
GROUP BY booking_date, is_demo
ORDER BY booking_date DESC, is_demo;

-- 4d. Menu item performance view
CREATE OR REPLACE VIEW public.v_menu_item_performance
WITH (security_invoker = true) AS
SELECT
  is_demo,
  item_name,
  clean_category,
  category_group,
  is_veg,
  count(DISTINCT booking_id) FILTER (WHERE is_valid_order AND item_status <> 'CANCELLED') AS orders_count,
  coalesce(sum(qty) FILTER (WHERE is_valid_order AND item_status <> 'CANCELLED'), 0) AS units_sold,
  coalesce(sum(line_revenue), 0)::numeric(12,2) AS total_revenue,
  round(avg(unit_price_at_sale) FILTER (WHERE is_valid_order AND item_status <> 'CANCELLED'), 2) AS avg_selling_price,
  coalesce(sum(qty) FILTER (WHERE item_status = 'CANCELLED'), 0) AS units_cancelled,
  CASE
    WHEN sum(line_cost) IS NOT NULL THEN (sum(line_revenue) - sum(line_cost))::numeric(12,2)
    ELSE NULL
  END AS estimated_gross_profit
FROM public.v_order_items_flat
GROUP BY is_demo, item_name, clean_category, category_group, is_veg;

-- 4e. Customer RFM (Recency, Frequency, Monetary) view
-- Computed relative to the latest booking date in each dataset (real vs demo)
-- so demo data snapshots stay meaningful even if opened weeks later.
CREATE OR REPLACE VIEW public.v_customer_rfm
WITH (security_invoker = true) AS
WITH valid_orders AS (
  SELECT *
  FROM public.v_bookings_analytics
  WHERE is_valid_order AND customer_key IS NOT NULL
),
dataset_anchor AS (
  SELECT is_demo, max(booking_date) AS as_of_date
  FROM valid_orders
  GROUP BY is_demo
),
cust_agg AS (
  SELECT
    v.is_demo,
    v.customer_key,
    max(v.customer_name) AS customer_name,
    max(v.customer_phone) AS customer_phone,
    max(v.customer_email) AS customer_email,
    min(v.booking_date) AS first_order_date,
    max(v.booking_date) AS last_order_date,
    count(*) AS frequency,
    coalesce(sum(v.net_revenue), 0)::numeric(12,2) AS monetary_value,
    round(avg(v.net_revenue), 2) AS avg_order_value,
    (da.as_of_date - max(v.booking_date))::int AS recency_days
  FROM valid_orders v
  JOIN dataset_anchor da ON da.is_demo = v.is_demo
  GROUP BY v.is_demo, v.customer_key, da.as_of_date
)
SELECT
  *,
  (frequency >= 2) AS is_repeat_customer,
  CASE
    WHEN frequency >= 5 AND recency_days <= 21 THEN 'Champions'
    WHEN frequency >= 3 AND recency_days <= 45 THEN 'Loyal'
    WHEN frequency = 2 AND recency_days <= 45 THEN 'Potential Loyalist'
    WHEN frequency = 1 AND recency_days <= 30 THEN 'New'
    WHEN frequency >= 2 AND recency_days > 45 AND recency_days <= 90 THEN 'At Risk'
    WHEN recency_days > 90 THEN 'Lost'
    ELSE 'Hibernating'
  END AS rfm_segment
FROM cust_agg;

GRANT SELECT ON public.v_bookings_analytics TO anon, authenticated, service_role;
GRANT SELECT ON public.v_order_items_flat TO anon, authenticated, service_role;
GRANT SELECT ON public.v_daily_booking_metrics TO anon, authenticated, service_role;
GRANT SELECT ON public.v_menu_item_performance TO anon, authenticated, service_role;
GRANT SELECT ON public.v_customer_rfm TO anon, authenticated, service_role;
