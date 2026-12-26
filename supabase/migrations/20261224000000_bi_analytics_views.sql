-- ==============================================================================
-- 20261224000000_bi_analytics_views.sql
-- Phase 2: Power BI-Ready Analytics Views (Asia/Kolkata, is_synthetic separated)
--
-- Reporting Rules enforced in EVERY view:
--   1. Timezone: Asia/Kolkata (IST) for all dates, months, weekdays & hours.
--   2. Realized Revenue: ONLY orders with status IN ('completed', 'billed').
--      Strictly EXCLUDES cancelled, no_show, expired, pending_payment, pending,
--      and unfulfilled confirmed orders from revenue, AOV, profit, and RFM.
--   3. Synthetic Separation: Every view exposes `is_synthetic` (boolean) so
--      Power BI slicers, Excel, Python, and SQL can filter real vs. demo data.
--   4. Power BI Ready: Flat tabular columns, INR decimals (no paise math needed),
--      ISO weekday ordering (1 = Mon ... 7 = Sun).
-- ==============================================================================

-- Additive flag so estimated menu item COGS stay clearly distinguished from actual recipe costs
ALTER TABLE public.menu_items
  ADD COLUMN IF NOT EXISTS cost_is_estimated boolean NOT NULL DEFAULT false;

-- ─── 1. Dimension View: Menu & Cost Metadata (editable) ───────────────────────
CREATE OR REPLACE VIEW public.vw_bi_dim_menu_costs AS
SELECT
  m.id AS menu_item_id,
  m.name AS item_name,
  coalesce(mc.name, m.category) AS category_name,
  m.category_id AS menu_category_id,
  round(m.price::numeric, 2) AS current_price_inr,
  round(m.cost::numeric, 2) AS current_cost_inr,
  CASE
    WHEN m.cost IS NOT NULL THEN round((m.price - m.cost)::numeric, 2)
    ELSE NULL
  END AS unit_margin_inr,
  CASE
    WHEN m.cost IS NOT NULL AND m.price > 0
      THEN round(((m.price - m.cost) / m.price * 100)::numeric, 2)
    ELSE NULL
  END AS gross_margin_pct,
  CASE
    WHEN m.cost IS NULL THEN 'missing'
    WHEN m.cost_is_estimated THEN 'synthetic_estimate'
    ELSE 'actual'
  END AS cost_basis,
  coalesce((to_jsonb(m)->>'is_veg')::boolean, true) AS is_veg,
  coalesce((to_jsonb(m)->>'is_alcoholic')::boolean, false) AS is_alcoholic,
  coalesce(m.is_available, true) AS is_available,
  coalesce(m.is_active, true) AS is_active
FROM public.menu_items m
LEFT JOIN public.menu_categories mc ON mc.id = m.category_id;

-- ─── 2. Fact View: Bookings (1 row per booking/reservation, IST) ──────────────
CREATE OR REPLACE VIEW public.vw_bi_bookings_fact AS
WITH order_cogs AS (
  SELECT
    oi.order_id,
    sum(oi.line_total_paise) AS items_revenue_paise,
    sum(oi.line_cost_paise) AS items_cost_paise,
    sum(oi.quantity) AS total_units
  FROM public.order_items oi
  GROUP BY oi.order_id
)
SELECT
  b.id AS booking_id,
  b.code AS booking_code,
  b.customer_id,
  b.cafe_table_id,
  ct.table_code,
  coalesce(ct.table_type_key, b.table_type, 'standard') AS table_type_key,
  coalesce(ct.zone, 'indoor') AS table_zone,
  b.date AS reservation_date_ist,
  date_trunc('month', b.date::timestamp)::date AS month_start_ist,
  to_char(b.date, 'YYYY-MM') AS year_month,
  extract(isodow FROM b.date)::int AS weekday_num,            -- 1=Mon .. 7=Sun
  trim(to_char(b.date, 'Dy')) AS weekday_short,
  CASE
    WHEN b.time ~ '^\d{1,2}:\d{2}' THEN (regexp_match(b.time, '^(\d{1,2}):'))[1]::int
    ELSE extract(hour FROM (coalesce(o.ordered_at, b.created_at) AT TIME ZONE 'Asia/Kolkata'))::int
  END AS slot_hour_ist,
  (coalesce(o.ordered_at, b.created_at) AT TIME ZONE 'Asia/Kolkata')::date AS booked_date_ist,
  extract(hour FROM (coalesce(o.ordered_at, b.created_at) AT TIME ZONE 'Asia/Kolkata'))::int AS booked_hour_ist,
  b.order_type::text AS order_type,
  coalesce(b.status, 'pending') AS booking_status,
  coalesce(b.payment_state, 'UNPAID') AS payment_state,
  coalesce(b.payment_method, 'pay_on_arrival') AS payment_method,
  (coalesce(b.status, '') IN ('completed', 'billed')) AS is_realized_revenue,
  (coalesce(b.status, '') = 'cancelled') AS is_cancelled,
  (coalesce(b.status, '') = 'no_show') AS is_no_show,
  (coalesce(b.status, '') IN ('pending', 'pending_payment')) AS is_pending,
  coalesce(b.has_preorder, false) AS has_preorder,
  coalesce(b.is_peak_hour, false) AS is_peak_hour,
  b.party AS party_size,
  coalesce(oc.total_units, 0)::int AS total_item_units,
  -- Financials (realized only for completed/billed; gross_order_value shown separately for audit)
  round(coalesce(o.total_paise, b.total_amount_paise, round(coalesce(b.total, 0) * 100))::numeric / 100.0, 2) AS gross_order_value_inr,
  CASE WHEN coalesce(b.status, '') IN ('completed', 'billed')
    THEN round(coalesce(o.total_paise, b.total_amount_paise, round(coalesce(b.total, 0) * 100))::numeric / 100.0, 2)
    ELSE 0::numeric(12,2)
  END AS revenue_inr,
  CASE WHEN coalesce(b.status, '') IN ('completed', 'billed')
    THEN round(coalesce(o.subtotal_paise, oc.items_revenue_paise, 0)::numeric / 100.0, 2)
    ELSE 0::numeric(12,2)
  END AS net_food_revenue_inr,
  CASE WHEN coalesce(b.status, '') IN ('completed', 'billed')
    THEN round((coalesce(o.cgst_paise, 0) + coalesce(o.sgst_paise, 0))::numeric / 100.0, 2)
    ELSE 0::numeric(12,2)
  END AS tax_inr,
  CASE WHEN coalesce(b.status, '') IN ('completed', 'billed') AND oc.items_cost_paise IS NOT NULL
    THEN round(oc.items_cost_paise::numeric / 100.0, 2)
    ELSE 0::numeric(12,2)
  END AS cogs_inr,
  CASE WHEN coalesce(b.status, '') IN ('completed', 'billed') AND oc.items_cost_paise IS NOT NULL
    THEN round((coalesce(o.subtotal_paise, oc.items_revenue_paise, 0) - oc.items_cost_paise)::numeric / 100.0, 2)
    ELSE 0::numeric(12,2)
  END AS gross_profit_inr,
  -- Lead time in hours (scheduled arrival minus when booked)
  CASE
    WHEN b.order_type::text = 'DINE_IN' AND b.time ~ '^\d{1,2}:\d{2}' THEN
      round(GREATEST(
        extract(epoch FROM (
          ((b.date + make_time((regexp_match(b.time, '^(\d{1,2}):(\d{2})'))[1]::int,
                               (regexp_match(b.time, '^(\d{1,2}):(\d{2})'))[2]::int, 0)) AT TIME ZONE 'Asia/Kolkata')
          - coalesce(o.ordered_at, b.created_at)
        )) / 3600.0,
        0
      )::numeric, 2)
    ELSE NULL
  END AS lead_time_hours,
  coalesce(b.is_synthetic, false) AS is_synthetic
FROM public.bookings b
LEFT JOIN public.orders o ON o.booking_id = b.id
LEFT JOIN public.cafe_tables ct ON ct.id = b.cafe_table_id
LEFT JOIN order_cogs oc ON oc.order_id = o.id;

-- ─── 3. Fact View: Order Items (price & cost AT TIME OF SALE, IST) ───────────
CREATE OR REPLACE VIEW public.vw_bi_order_items_fact AS
SELECT
  oi.id AS order_item_id,
  oi.order_id,
  o.booking_id,
  o.booking_code,
  o.customer_id,
  b.date AS order_date_ist,
  date_trunc('month', b.date::timestamp)::date AS month_start_ist,
  to_char(b.date, 'YYYY-MM') AS year_month,
  extract(isodow FROM b.date)::int AS weekday_num,
  trim(to_char(b.date, 'Dy')) AS weekday_short,
  o.order_type::text AS order_type,
  o.status AS order_status,
  (o.status IN ('completed', 'billed')) AS is_realized_revenue,
  oi.menu_item_id,
  oi.item_name_at_sale AS item_name,
  coalesce(mc.name, oi.category_name_at_sale, 'Uncategorized') AS category_name,
  oi.is_veg,
  oi.fulfillment,
  oi.quantity,
  round(oi.unit_price_paise::numeric / 100.0, 2) AS unit_price_inr,
  CASE WHEN oi.unit_cost_paise IS NOT NULL
    THEN round(oi.unit_cost_paise::numeric / 100.0, 2) ELSE NULL
  END AS unit_cost_inr,
  CASE WHEN o.status IN ('completed', 'billed')
    THEN round(oi.line_total_paise::numeric / 100.0, 2) ELSE 0::numeric(12,2)
  END AS line_revenue_inr,
  CASE WHEN o.status IN ('completed', 'billed') AND oi.line_cost_paise IS NOT NULL
    THEN round(oi.line_cost_paise::numeric / 100.0, 2) ELSE 0::numeric(12,2)
  END AS line_cost_inr,
  CASE WHEN o.status IN ('completed', 'billed') AND oi.line_cost_paise IS NOT NULL
    THEN round((oi.line_total_paise - oi.line_cost_paise)::numeric / 100.0, 2) ELSE 0::numeric(12,2)
  END AS line_profit_inr,
  coalesce(oi.is_synthetic, false) AS is_synthetic
FROM public.order_items oi
JOIN public.orders o ON o.id = oi.order_id
JOIN public.bookings b ON b.id = o.booking_id
LEFT JOIN public.menu_categories mc ON mc.id = oi.menu_category_id;

-- ─── 4. Daily KPI Summary View (Power BI Line Charts & Forecasting Base) ──────
CREATE OR REPLACE VIEW public.vw_bi_daily_kpis AS
WITH first_orders AS (
  SELECT
    customer_id,
    is_synthetic,
    min(reservation_date_ist) AS first_completed_date
  FROM public.vw_bi_bookings_fact
  WHERE is_realized_revenue AND customer_id IS NOT NULL
  GROUP BY customer_id, is_synthetic
)
SELECT
  f.reservation_date_ist AS report_date_ist,
  f.year_month,
  f.weekday_num,
  f.weekday_short,
  f.is_synthetic,
  count(*)::int AS total_bookings,
  count(*) FILTER (WHERE f.is_realized_revenue)::int AS completed_bookings,
  count(*) FILTER (WHERE f.booking_status = 'confirmed')::int AS confirmed_bookings,
  count(*) FILTER (WHERE f.is_pending)::int AS pending_bookings,
  count(*) FILTER (WHERE f.is_cancelled)::int AS cancelled_bookings,
  count(*) FILTER (WHERE f.is_no_show)::int AS no_show_bookings,
  round(sum(f.revenue_inr)::numeric, 2) AS revenue_inr,
  round(sum(f.net_food_revenue_inr)::numeric, 2) AS net_food_revenue_inr,
  round(sum(f.tax_inr)::numeric, 2) AS tax_inr,
  round(sum(f.cogs_inr)::numeric, 2) AS cogs_inr,
  round(sum(f.gross_profit_inr)::numeric, 2) AS gross_profit_inr,
  CASE WHEN sum(f.net_food_revenue_inr) > 0
    THEN round((sum(f.gross_profit_inr) / sum(f.net_food_revenue_inr) * 100)::numeric, 2)
    ELSE 0::numeric(6,2)
  END AS gross_margin_pct,
  CASE WHEN count(*) FILTER (WHERE f.is_realized_revenue) > 0
    THEN round((sum(f.revenue_inr) / count(*) FILTER (WHERE f.is_realized_revenue))::numeric, 2)
    ELSE 0::numeric(10,2)
  END AS aov_inr,
  CASE WHEN count(*) > 0
    THEN round((count(*) FILTER (WHERE f.is_cancelled)::numeric / count(*) * 100), 2)
    ELSE 0::numeric(6,2)
  END AS cancellation_rate_pct,
  CASE WHEN count(*) > 0
    THEN round((count(*) FILTER (WHERE f.is_no_show)::numeric / count(*) * 100), 2)
    ELSE 0::numeric(6,2)
  END AS no_show_rate_pct,
  CASE WHEN count(*) FILTER (WHERE f.is_realized_revenue) > 0
    THEN round((count(*) FILTER (WHERE f.is_realized_revenue AND f.has_preorder)::numeric /
                count(*) FILTER (WHERE f.is_realized_revenue) * 100), 2)
    ELSE 0::numeric(6,2)
  END AS preorder_share_pct,
  count(DISTINCT f.customer_id) FILTER (WHERE f.is_realized_revenue)::int AS unique_customers,
  count(DISTINCT f.customer_id) FILTER (
    WHERE f.is_realized_revenue AND fo.first_completed_date < f.reservation_date_ist
  )::int AS returning_customers,
  coalesce(sum(f.party_size) FILTER (WHERE f.is_realized_revenue), 0)::int AS total_guests_served
FROM public.vw_bi_bookings_fact f
LEFT JOIN first_orders fo
  ON fo.customer_id = f.customer_id AND fo.is_synthetic = f.is_synthetic
GROUP BY f.reservation_date_ist, f.year_month, f.weekday_num, f.weekday_short, f.is_synthetic
ORDER BY f.reservation_date_ist, f.is_synthetic;

-- ─── 5. Monthly Growth View (with LAG MoM revenue & booking growth) ───────────
CREATE OR REPLACE VIEW public.vw_bi_monthly_growth AS
WITH first_orders AS (
  SELECT
    customer_id,
    is_synthetic,
    date_trunc('month', min(reservation_date_ist)::timestamp)::date AS cohort_month
  FROM public.vw_bi_bookings_fact
  WHERE is_realized_revenue AND customer_id IS NOT NULL
  GROUP BY customer_id, is_synthetic
),
monthly AS (
  SELECT
    f.month_start_ist,
    f.year_month,
    f.is_synthetic,
    count(*)::int AS total_bookings,
    count(*) FILTER (WHERE f.is_realized_revenue)::int AS completed_bookings,
    count(*) FILTER (WHERE f.is_cancelled)::int AS cancelled_bookings,
    count(*) FILTER (WHERE f.is_no_show)::int AS no_show_bookings,
    round(sum(f.revenue_inr)::numeric, 2) AS revenue_inr,
    round(sum(f.net_food_revenue_inr)::numeric, 2) AS net_food_revenue_inr,
    round(sum(f.cogs_inr)::numeric, 2) AS cogs_inr,
    round(sum(f.gross_profit_inr)::numeric, 2) AS gross_profit_inr,
    count(DISTINCT f.customer_id) FILTER (WHERE f.is_realized_revenue)::int AS unique_customers,
    count(DISTINCT f.customer_id) FILTER (
      WHERE f.is_realized_revenue AND fo.cohort_month = f.month_start_ist
    )::int AS new_customers,
    count(DISTINCT f.customer_id) FILTER (
      WHERE f.is_realized_revenue AND fo.cohort_month < f.month_start_ist
    )::int AS returning_customers
  FROM public.vw_bi_bookings_fact f
  LEFT JOIN first_orders fo
    ON fo.customer_id = f.customer_id AND fo.is_synthetic = f.is_synthetic
  GROUP BY f.month_start_ist, f.year_month, f.is_synthetic
)
SELECT
  m.month_start_ist,
  m.year_month,
  m.is_synthetic,
  m.total_bookings,
  m.completed_bookings,
  m.cancelled_bookings,
  m.no_show_bookings,
  m.revenue_inr,
  lag(m.revenue_inr) OVER (PARTITION BY m.is_synthetic ORDER BY m.month_start_ist) AS prev_month_revenue_inr,
  CASE
    WHEN lag(m.revenue_inr) OVER (PARTITION BY m.is_synthetic ORDER BY m.month_start_ist) > 0 THEN
      round((
        (m.revenue_inr - lag(m.revenue_inr) OVER (PARTITION BY m.is_synthetic ORDER BY m.month_start_ist))
        / lag(m.revenue_inr) OVER (PARTITION BY m.is_synthetic ORDER BY m.month_start_ist) * 100
      )::numeric, 2)
    ELSE NULL
  END AS mom_revenue_growth_pct,
  m.net_food_revenue_inr,
  m.cogs_inr,
  m.gross_profit_inr,
  CASE WHEN m.net_food_revenue_inr > 0
    THEN round((m.gross_profit_inr / m.net_food_revenue_inr * 100)::numeric, 2) ELSE 0::numeric(6,2)
  END AS gross_margin_pct,
  CASE WHEN m.completed_bookings > 0
    THEN round((m.revenue_inr / m.completed_bookings)::numeric, 2) ELSE 0::numeric(10,2)
  END AS aov_inr,
  m.unique_customers,
  m.new_customers,
  m.returning_customers,
  CASE WHEN m.unique_customers > 0
    THEN round((m.returning_customers::numeric / m.unique_customers * 100), 2) ELSE 0::numeric(6,2)
  END AS returning_customer_pct,
  CASE WHEN m.total_bookings > 0
    THEN round((m.cancelled_bookings::numeric / m.total_bookings * 100), 2) ELSE 0::numeric(6,2)
  END AS cancellation_rate_pct,
  CASE WHEN m.total_bookings > 0
    THEN round((m.no_show_bookings::numeric / m.total_bookings * 100), 2) ELSE 0::numeric(6,2)
  END AS no_show_rate_pct
FROM monthly m
ORDER BY m.month_start_ist, m.is_synthetic;

-- ─── 6. Weekday × Hour IST Heatmap View ───────────────────────────────────────
CREATE OR REPLACE VIEW public.vw_bi_hourly_heatmap AS
SELECT
  weekday_num,
  weekday_short,
  slot_hour_ist AS hour_ist,
  is_synthetic,
  count(*)::int AS total_bookings,
  count(*) FILTER (WHERE is_realized_revenue)::int AS completed_bookings,
  count(*) FILTER (WHERE is_cancelled)::int AS cancelled_bookings,
  count(*) FILTER (WHERE is_no_show)::int AS no_show_bookings,
  round(sum(revenue_inr)::numeric, 2) AS revenue_inr,
  coalesce(sum(party_size) FILTER (WHERE is_realized_revenue), 0)::int AS guests_served
FROM public.vw_bi_bookings_fact
GROUP BY weekday_num, weekday_short, slot_hour_ist, is_synthetic
ORDER BY is_synthetic, weekday_num, slot_hour_ist;

-- ─── 7. Revenue & Margin by Category / Item View ──────────────────────────────
CREATE OR REPLACE VIEW public.vw_bi_revenue_by_category AS
WITH item_totals AS (
  SELECT
    is_synthetic,
    category_name,
    item_name,
    is_veg,
    sum(quantity)::int AS units_sold,
    round(sum(line_revenue_inr)::numeric, 2) AS revenue_inr,
    round(sum(line_cost_inr)::numeric, 2) AS cost_inr,
    round(sum(line_profit_inr)::numeric, 2) AS gross_profit_inr
  FROM public.vw_bi_order_items_fact
  WHERE is_realized_revenue
  GROUP BY is_synthetic, category_name, item_name, is_veg
)
SELECT
  t.is_synthetic,
  t.category_name,
  t.item_name,
  t.is_veg,
  t.units_sold,
  t.revenue_inr,
  t.cost_inr,
  t.gross_profit_inr,
  CASE WHEN t.revenue_inr > 0
    THEN round((t.gross_profit_inr / t.revenue_inr * 100)::numeric, 2) ELSE 0::numeric(6,2)
  END AS gross_margin_pct,
  CASE WHEN t.units_sold > 0
    THEN round((t.revenue_inr / t.units_sold)::numeric, 2) ELSE 0::numeric(10,2)
  END AS avg_price_inr,
  CASE WHEN sum(t.revenue_inr) OVER (PARTITION BY t.is_synthetic) > 0
    THEN round((t.revenue_inr / sum(t.revenue_inr) OVER (PARTITION BY t.is_synthetic) * 100)::numeric, 2)
    ELSE 0::numeric(6,2)
  END AS revenue_share_pct,
  rank() OVER (PARTITION BY t.is_synthetic ORDER BY t.revenue_inr DESC)::int AS revenue_rank
FROM item_totals t
ORDER BY t.is_synthetic, t.revenue_inr DESC;

-- ─── 8. Customer RFM Segmentation View ────────────────────────────────────────
-- Uses max(reservation_date_ist) per synthetic flag as reference date so historical
-- demo datasets don't drift stale over time.
CREATE OR REPLACE VIEW public.vw_bi_customer_rfm AS
WITH ref_dates AS (
  SELECT is_synthetic, max(reservation_date_ist) AS as_of_date
  FROM public.vw_bi_bookings_fact
  WHERE is_realized_revenue
  GROUP BY is_synthetic
),
cust_agg AS (
  SELECT
    f.customer_id,
    f.is_synthetic,
    min(f.reservation_date_ist) AS first_visit_ist,
    max(f.reservation_date_ist) AS last_visit_ist,
    count(*)::int AS frequency_orders,
    round(sum(f.revenue_inr)::numeric, 2) AS monetary_inr,
    round(avg(f.revenue_inr)::numeric, 2) AS avg_order_value_inr
  FROM public.vw_bi_bookings_fact f
  WHERE f.is_realized_revenue AND f.customer_id IS NOT NULL
  GROUP BY f.customer_id, f.is_synthetic
),
scored AS (
  SELECT
    ca.*,
    c.name AS customer_name,
    c.phone AS customer_phone,
    r.as_of_date,
    (r.as_of_date - ca.last_visit_ist)::int AS recency_days,
    -- Lower recency_days is better -> invert NTILE ordering
    ntile(5) OVER (PARTITION BY ca.is_synthetic ORDER BY (r.as_of_date - ca.last_visit_ist) DESC)::int AS r_score,
    ntile(5) OVER (PARTITION BY ca.is_synthetic ORDER BY ca.frequency_orders ASC, ca.monetary_inr ASC)::int AS f_score,
    ntile(5) OVER (PARTITION BY ca.is_synthetic ORDER BY ca.monetary_inr ASC)::int AS m_score
  FROM cust_agg ca
  JOIN public.customers c ON c.id = ca.customer_id
  JOIN ref_dates r ON r.is_synthetic = ca.is_synthetic
)
SELECT
  customer_id,
  customer_name,
  customer_phone,
  is_synthetic,
  as_of_date,
  first_visit_ist,
  last_visit_ist,
  recency_days,
  frequency_orders,
  monetary_inr,
  avg_order_value_inr,
  r_score,
  f_score,
  m_score,
  (r_score::text || f_score::text || m_score::text) AS rfm_code,
  CASE
    WHEN r_score >= 4 AND f_score >= 4 AND m_score >= 4 THEN 'Champions'
    WHEN f_score >= 4 AND r_score >= 3 THEN 'Loyal Regulars'
    WHEN r_score >= 4 AND f_score = 1 THEN 'New Customers'
    WHEN r_score >= 3 AND f_score >= 2 THEN 'Potential Loyalists'
    WHEN r_score <= 2 AND f_score >= 3 THEN 'At Risk'
    WHEN r_score <= 2 AND f_score <= 2 THEN 'Hibernating'
    ELSE 'Needs Attention'
  END AS rfm_segment
FROM scored;

-- ─── 9. Monthly Cohort Retention View ─────────────────────────────────────────
CREATE OR REPLACE VIEW public.vw_bi_monthly_cohorts AS
WITH cust_months AS (
  SELECT DISTINCT
    customer_id,
    is_synthetic,
    month_start_ist AS activity_month
  FROM public.vw_bi_bookings_fact
  WHERE is_realized_revenue AND customer_id IS NOT NULL
),
cohorts AS (
  SELECT
    customer_id,
    is_synthetic,
    min(activity_month) AS cohort_month
  FROM cust_months
  GROUP BY customer_id, is_synthetic
),
cohort_sizes AS (
  SELECT cohort_month, is_synthetic, count(*)::int AS cohort_size
  FROM cohorts
  GROUP BY cohort_month, is_synthetic
)
SELECT
  c.cohort_month,
  to_char(c.cohort_month, 'YYYY-MM') AS cohort_label,
  c.is_synthetic,
  cs.cohort_size,
  (
    (extract(year FROM cm.activity_month)::int - extract(year FROM c.cohort_month)::int) * 12
    + (extract(month FROM cm.activity_month)::int - extract(month FROM c.cohort_month)::int)
  )::int AS month_number,
  count(DISTINCT cm.customer_id)::int AS active_customers,
  round((count(DISTINCT cm.customer_id)::numeric / cs.cohort_size * 100), 2) AS retention_pct
FROM cohorts c
JOIN cust_months cm
  ON cm.customer_id = c.customer_id AND cm.is_synthetic = c.is_synthetic
JOIN cohort_sizes cs
  ON cs.cohort_month = c.cohort_month AND cs.is_synthetic = c.is_synthetic
GROUP BY c.cohort_month, c.is_synthetic, cs.cohort_size, month_number
ORDER BY c.is_synthetic, c.cohort_month, month_number;

-- ─── 10. Booking Funnel Conversion View (IST) ─────────────────────────────────
CREATE OR REPLACE VIEW public.vw_bi_funnel_conversion AS
WITH sess AS (
  SELECT
    (occurred_at AT TIME ZONE 'Asia/Kolkata')::date AS event_date_ist,
    is_synthetic,
    session_id,
    bool_or(event_name = 'form_started') AS started,
    bool_or(event_name = 'order_type_selected') AS selected_type,
    bool_or(event_name = 'slot_selected') AS selected_slot,
    bool_or(event_name = 'preorder_added') AS added_preorder,
    bool_or(event_name = 'checkout_started') AS started_checkout,
    bool_or(event_name = 'payment_failed') AS had_payment_failure,
    bool_or(event_name = 'booking_submitted') AS submitted
  FROM public.booking_form_events
  GROUP BY (occurred_at AT TIME ZONE 'Asia/Kolkata')::date, is_synthetic, session_id
)
SELECT
  event_date_ist,
  to_char(event_date_ist, 'YYYY-MM') AS year_month,
  is_synthetic,
  count(*) FILTER (WHERE started)::int AS sessions_started,
  count(*) FILTER (WHERE selected_type)::int AS sessions_selected_type,
  count(*) FILTER (WHERE selected_slot)::int AS sessions_selected_slot,
  count(*) FILTER (WHERE added_preorder)::int AS sessions_added_preorder,
  count(*) FILTER (WHERE started_checkout)::int AS sessions_checkout_started,
  count(*) FILTER (WHERE had_payment_failure)::int AS sessions_payment_failed,
  count(*) FILTER (WHERE submitted)::int AS sessions_submitted,
  CASE WHEN count(*) FILTER (WHERE started) > 0
    THEN round((count(*) FILTER (WHERE submitted)::numeric / count(*) FILTER (WHERE started) * 100), 2)
    ELSE 0::numeric(6,2)
  END AS conversion_rate_pct
FROM sess
GROUP BY event_date_ist, is_synthetic
ORDER BY event_date_ist, is_synthetic;

-- Respect caller RLS on PostgreSQL 15+ (Supabase uses PG 15+)
DO $$
DECLARE
  v_name text;
BEGIN
  IF current_setting('server_version_num')::int >= 150000 THEN
    FOREACH v_name IN ARRAY ARRAY[
      'vw_bi_dim_menu_costs',
      'vw_bi_bookings_fact',
      'vw_bi_order_items_fact',
      'vw_bi_daily_kpis',
      'vw_bi_monthly_growth',
      'vw_bi_hourly_heatmap',
      'vw_bi_revenue_by_category',
      'vw_bi_customer_rfm',
      'vw_bi_monthly_cohorts',
      'vw_bi_funnel_conversion'
    ]
    LOOP
      EXECUTE format('ALTER VIEW public.%I SET (security_invoker = true)', v_name);
    END LOOP;
  END IF;
END$$;

-- Grants for authenticated staff/managers/owners & service_role (NOT anon)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT SELECT ON
      public.vw_bi_dim_menu_costs,
      public.vw_bi_bookings_fact,
      public.vw_bi_order_items_fact,
      public.vw_bi_daily_kpis,
      public.vw_bi_monthly_growth,
      public.vw_bi_hourly_heatmap,
      public.vw_bi_revenue_by_category,
      public.vw_bi_customer_rfm,
      public.vw_bi_monthly_cohorts,
      public.vw_bi_funnel_conversion
    TO authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT SELECT ON
      public.vw_bi_dim_menu_costs,
      public.vw_bi_bookings_fact,
      public.vw_bi_order_items_fact,
      public.vw_bi_daily_kpis,
      public.vw_bi_monthly_growth,
      public.vw_bi_hourly_heatmap,
      public.vw_bi_revenue_by_category,
      public.vw_bi_customer_rfm,
      public.vw_bi_monthly_cohorts,
      public.vw_bi_funnel_conversion
    TO service_role;
  END IF;
END$$;
