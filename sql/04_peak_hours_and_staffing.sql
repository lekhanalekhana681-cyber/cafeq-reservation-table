-- ==============================================================================
-- 04_peak_hours_and_staffing.sql
-- Business Question: Which day-of-week & hour (IST) slots are busiest so we
--   can plan barista & kitchen shift staffing intelligently?
-- SQL Skills: CASE, RANK(), window SUM() for revenue share
-- ==============================================================================

WITH slots AS (
  SELECT
    weekday_num,
    weekday_short,
    hour_ist,
    total_bookings,
    completed_bookings,
    cancelled_bookings,
    no_show_bookings,
    revenue_inr,
    guests_served,
    CASE
      WHEN hour_ist BETWEEN 9  AND 11 THEN 'Morning Coffee'
      WHEN hour_ist BETWEEN 12 AND 15 THEN 'Lunch Rush'
      WHEN hour_ist BETWEEN 16 AND 17 THEN 'Afternoon Lull'
      WHEN hour_ist BETWEEN 18 AND 21 THEN 'Evening Peak'
      ELSE 'Late Night'
    END AS daypart_ist
  FROM public.vw_bi_hourly_heatmap
  WHERE is_synthetic = true
)
SELECT
  rank() OVER (ORDER BY completed_bookings DESC, revenue_inr DESC) AS busy_slot_rank,
  weekday_short,
  lpad(hour_ist::text, 2, '0') || ':00 IST' AS hour_label_ist,
  daypart_ist,
  completed_bookings,
  guests_served,
  revenue_inr,
  round(revenue_inr / NULLIF(sum(revenue_inr) OVER (), 0) * 100, 2) AS share_of_total_revenue_pct,
  cancelled_bookings,
  no_show_bookings
FROM slots
ORDER BY busy_slot_rank
LIMIT 20;
