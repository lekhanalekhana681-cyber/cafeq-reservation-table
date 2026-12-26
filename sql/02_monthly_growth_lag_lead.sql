-- ==============================================================================
-- 02_monthly_growth_lag_lead.sql
-- Business Question: Is CafeQ growing month-over-month (MoM), and how does
--   each month compare with both the previous and following month?
-- SQL Skills: CTEs, LAG(), LEAD(), rolling 3-month AVG window frame
-- Beginner Tip: LAG() looks backward 1 row; LEAD() looks forward 1 row —
--   both let you compare months WITHOUT a messy self-join.
-- ==============================================================================

WITH monthly AS (
  SELECT
    year_month,
    month_start_ist,
    total_bookings,
    completed_bookings,
    revenue_inr,
    gross_profit_inr,
    gross_margin_pct,
    aov_inr,
    new_customers,
    returning_customers,
    returning_customer_pct
  FROM public.vw_bi_monthly_growth
  WHERE is_synthetic = true   -- Switch to false for live real-only reporting
)
SELECT
  year_month,
  total_bookings,
  completed_bookings,
  revenue_inr,
  -- Previous month revenue via LAG
  lag(revenue_inr) OVER (ORDER BY month_start_ist) AS prev_month_revenue_inr,
  -- Month-over-Month % growth
  round(
    (revenue_inr - lag(revenue_inr) OVER (ORDER BY month_start_ist))
    / NULLIF(lag(revenue_inr) OVER (ORDER BY month_start_ist), 0) * 100,
    2
  ) AS mom_growth_pct,
  -- Next month revenue via LEAD (useful to spot post-peak dips)
  lead(revenue_inr) OVER (ORDER BY month_start_ist) AS next_month_revenue_inr,
  -- 3-month rolling average smooths out short-term fluctuations
  round(
    avg(revenue_inr) OVER (
      ORDER BY month_start_ist
      ROWS BETWEEN 2 PRECEDING AND CURRENT ROW
    ),
    2
  ) AS rolling_3m_avg_revenue_inr,
  gross_profit_inr,
  gross_margin_pct,
  aov_inr,
  new_customers,
  returning_customers,
  returning_customer_pct
FROM monthly
ORDER BY month_start_ist;
