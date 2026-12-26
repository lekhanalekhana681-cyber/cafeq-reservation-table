-- ==============================================================================
-- 01_revenue_overview_and_kpis.sql
-- Business Question: What is our headline performance over the last 6 months,
--   and how much potential revenue was lost to cancellations and no-shows?
-- SQL Skills: Conditional aggregation (FILTER / CASE), scalar subqueries, CTE
-- Data Rule: Toggle is_synthetic = true (demo) vs false (real).
--            Realized revenue counts ONLY status IN ('completed', 'billed').
-- ==============================================================================

WITH params AS (
  SELECT true AS use_synthetic   -- Change to false to report ONLY real customer orders
),
base AS (
  SELECT f.*
  FROM public.vw_bi_bookings_fact f
  JOIN params p ON f.is_synthetic = p.use_synthetic
)
SELECT
  min(reservation_date_ist) AS period_start_ist,
  max(reservation_date_ist) AS period_end_ist,
  count(*) AS total_bookings,
  count(*) FILTER (WHERE is_realized_revenue) AS completed_bookings,
  count(*) FILTER (WHERE is_cancelled) AS cancelled_bookings,
  count(*) FILTER (WHERE is_no_show) AS no_show_bookings,
  -- Realized revenue (NEVER includes cancelled, no_show, pending, expired)
  round(sum(revenue_inr), 2) AS realized_revenue_inr,
  round(sum(net_food_revenue_inr), 2) AS net_food_revenue_inr,
  round(sum(cogs_inr), 2) AS estimated_cogs_inr,
  round(sum(gross_profit_inr), 2) AS estimated_gross_profit_inr,
  round(
    sum(gross_profit_inr) / NULLIF(sum(net_food_revenue_inr), 0) * 100,
    2
  ) AS estimated_gross_margin_pct,
  -- Average Order Value (only over completed/billed orders)
  round(
    sum(revenue_inr) / NULLIF(count(*) FILTER (WHERE is_realized_revenue), 0),
    2
  ) AS aov_inr,
  -- Unrealized / lost order value from cancellations & no-shows (for context only)
  round(
    sum(CASE WHEN is_cancelled OR is_no_show THEN gross_order_value_inr ELSE 0 END),
    2
  ) AS unrealized_lost_value_inr,
  -- Operational rates (%)
  round(count(*) FILTER (WHERE is_cancelled)::numeric / NULLIF(count(*), 0) * 100, 2) AS cancellation_rate_pct,
  round(count(*) FILTER (WHERE is_no_show)::numeric / NULLIF(count(*), 0) * 100, 2) AS no_show_rate_pct,
  -- Returning customer share (customers with 2+ completed visits) via subquery
  (
    SELECT round(
      count(*) FILTER (WHERE visits >= 2)::numeric / NULLIF(count(*), 0) * 100,
      2
    )
    FROM (
      SELECT customer_id, count(*) AS visits
      FROM base
      WHERE is_realized_revenue AND customer_id IS NOT NULL
      GROUP BY customer_id
    ) c_visits
  ) AS returning_customer_pct
FROM base;
