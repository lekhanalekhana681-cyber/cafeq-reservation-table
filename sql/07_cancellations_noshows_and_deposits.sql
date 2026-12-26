-- ==============================================================================
-- 07_cancellations_noshows_and_deposits.sql
-- Business Question: How do cancellation and no-show rates differ between
--   prepaid/online orders vs. pay-at-café bookings? (Correlation, NOT proof
--   of causation — test with an A/B deposit policy before assuming cause.)
-- SQL Skills: CASE, FILTER, correlated subquery comparison against overall avg
-- ==============================================================================

WITH base AS (
  SELECT *
  FROM public.vw_bi_bookings_fact
  WHERE is_synthetic = true
    AND order_type = 'DINE_IN'
),
grouped AS (
  SELECT
    CASE
      WHEN payment_method = 'pay_on_arrival' THEN 'Pay at Cafe (No Prepay)'
      ELSE 'Online / UPI Prepaid'
    END AS payment_group,
    CASE WHEN weekday_num IN (5, 6, 7) AND slot_hour_ist >= 18 THEN 'Weekend Evening' ELSE 'Other Slots' END AS time_band,
    count(*) AS total_bookings,
    count(*) FILTER (WHERE is_realized_revenue) AS completed_bookings,
    count(*) FILTER (WHERE is_cancelled) AS cancelled_bookings,
    count(*) FILTER (WHERE is_no_show) AS no_show_bookings,
    round(sum(CASE WHEN is_cancelled OR is_no_show THEN gross_order_value_inr ELSE 0 END), 2) AS unrealized_value_inr
  FROM base
  GROUP BY 1, 2
)
SELECT
  payment_group,
  time_band,
  total_bookings,
  completed_bookings,
  cancelled_bookings,
  no_show_bookings,
  round(cancelled_bookings::numeric / NULLIF(total_bookings, 0) * 100, 2) AS cancellation_rate_pct,
  round(no_show_bookings::numeric / NULLIF(total_bookings, 0) * 100, 2) AS no_show_rate_pct,
  -- Compare each row against the overall average no-show rate via scalar subquery
  round(
    (no_show_bookings::numeric / NULLIF(total_bookings, 0) * 100)
    - (SELECT count(*) FILTER (WHERE is_no_show)::numeric / NULLIF(count(*), 0) * 100 FROM base),
    2
  ) AS no_show_vs_avg_pp,
  unrealized_value_inr
FROM grouped
ORDER BY payment_group, time_band;
