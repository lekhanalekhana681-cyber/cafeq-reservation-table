-- ==============================================================================
-- 09_booking_funnel_conversion.sql
-- Business Question: Out of every 100 visitors who start the booking form,
--   how many complete it — and at which exact step do most drop off?
-- SQL Skills: CTE, UNION ALL, LAG() for step-to-step retention rate
-- ==============================================================================

WITH totals AS (
  SELECT
    sum(sessions_started) AS s1_started,
    sum(sessions_selected_type) AS s2_selected_type,
    sum(sessions_selected_slot) AS s3_selected_slot,
    sum(sessions_checkout_started) AS s4_checkout_started,
    sum(sessions_submitted) AS s5_submitted,
    sum(sessions_payment_failed) AS payment_failures
  FROM public.vw_bi_funnel_conversion
  WHERE is_synthetic = true
),
funnel_rows AS (
  SELECT 1 AS step_order, '1. Form Started'     AS funnel_step, s1_started          AS sessions FROM totals
  UNION ALL
  SELECT 2,               '2. Order Type Chosen',                s2_selected_type              FROM totals
  UNION ALL
  SELECT 3,               '3. Date/Time Selected',               s3_selected_slot              FROM totals
  UNION ALL
  SELECT 4,               '4. Checkout Started',                 s4_checkout_started           FROM totals
  UNION ALL
  SELECT 5,               '5. Booking Submitted',                s5_submitted                  FROM totals
)
SELECT
  funnel_step,
  sessions,
  lag(sessions) OVER (ORDER BY step_order) AS prev_step_sessions,
  round(
    sessions::numeric / NULLIF(lag(sessions) OVER (ORDER BY step_order), 0) * 100,
    2
  ) AS step_retention_pct,
  round(
    sessions::numeric / NULLIF(first_value(sessions) OVER (ORDER BY step_order), 0) * 100,
    2
  ) AS overall_conversion_pct,
  (SELECT payment_failures FROM totals) AS total_payment_failures_context
FROM funnel_rows
ORDER BY step_order;
