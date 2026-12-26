-- ============================================================================
-- 06_kpi_verification.sql
-- Purpose: Single-row Executive KPI Scorecard.
-- Use this to cross-check EVERY card on the CafeQ Admin Analytics Dashboard
-- against PostgreSQL so you can prove 100% accuracy in your portfolio!
-- ============================================================================

WITH base AS (
  SELECT *
  FROM public.v_bookings_analytics
  WHERE is_demo = true -- Change to `false` for real orders only
),
customers_summary AS (
  SELECT
    COUNT(*) AS unique_customers,
    COUNT(*) FILTER (WHERE is_repeat_customer) AS repeat_customers
  FROM public.v_customer_rfm
  WHERE is_demo = true
)
SELECT
  MIN(b.booking_date) AS period_start,
  MAX(b.booking_date) AS period_end,
  COUNT(*) AS total_bookings,
  COUNT(*) FILTER (WHERE b.is_valid_order) AS valid_orders,
  COUNT(*) FILTER (WHERE b.status = 'cancelled') AS cancelled_orders,
  COUNT(*) FILTER (WHERE b.status = 'no_show') AS no_show_orders,
  ROUND(COALESCE(SUM(b.net_revenue), 0), 2) AS net_revenue_inr,
  ROUND(
    CASE WHEN COUNT(*) FILTER (WHERE b.is_valid_order) > 0
      THEN SUM(b.net_revenue) / COUNT(*) FILTER (WHERE b.is_valid_order)
      ELSE 0
    END, 2
  ) AS avg_order_value_inr,
  ROUND(100.0 * COUNT(*) FILTER (WHERE b.is_valid_order) / NULLIF(COUNT(*), 0), 1) AS order_completion_rate_pct,
  ROUND(100.0 * COUNT(*) FILTER (WHERE b.status = 'cancelled') / NULLIF(COUNT(*), 0), 1) AS cancellation_rate_pct,
  ROUND(100.0 * COUNT(*) FILTER (WHERE b.status = 'no_show') / NULLIF(COUNT(*), 0), 1) AS no_show_rate_pct,
  cs.unique_customers,
  cs.repeat_customers,
  ROUND(100.0 * cs.repeat_customers / NULLIF(cs.unique_customers, 0), 1) AS repeat_customer_rate_pct,
  ROUND(COALESCE(SUM(b.gross_order_total) FILTER (WHERE b.status IN ('cancelled', 'no_show')), 0), 2) AS est_lost_revenue_inr
FROM base b
CROSS JOIN customers_summary cs
GROUP BY cs.unique_customers, cs.repeat_customers;
