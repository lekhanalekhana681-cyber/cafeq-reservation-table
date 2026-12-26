-- ============================================================================
-- 02_booking_trends_and_peaks.sql
-- Business Questions: When is CafeQ busiest? Which weekdays & hours need
-- more staff, and how well does the kitchen handle peak rush?
-- SQL Skills: date_trunc, EXTRACT, CASE, Window Functions, PERCENTILE_CONT
-- ============================================================================

-- Q2.1: Weekly Booking & Guest Trend
SELECT
  booking_week_start,
  COUNT(*) AS total_bookings,
  COUNT(*) FILTER (WHERE is_valid_order) AS valid_orders,
  SUM(party) FILTER (WHERE is_valid_order) AS total_guests,
  ROUND(SUM(net_revenue), 2) AS weekly_revenue,
  ROUND(
    100.0 * (COUNT(*) - LAG(COUNT(*)) OVER (ORDER BY booking_week_start))
    / NULLIF(LAG(COUNT(*)) OVER (ORDER BY booking_week_start), 0),
    2
  ) AS wow_booking_growth_pct
FROM public.v_bookings_analytics
WHERE is_demo = true
GROUP BY booking_week_start
ORDER BY booking_week_start;


-- Q2.2: Weekday-by-Hour Demand Heatmap Dataset
-- Feeds directly into the Admin Dashboard heatmap & Excel conditional formatting.
SELECT
  booking_dow,
  booking_day_name,
  booking_hour_ist,
  COUNT(*) AS total_bookings,
  COUNT(*) FILTER (WHERE is_valid_order) AS valid_orders,
  ROUND(SUM(net_revenue), 2) AS net_revenue
FROM public.v_bookings_analytics
WHERE is_demo = true
GROUP BY booking_dow, booking_day_name, booking_hour_ist
ORDER BY booking_dow, booking_hour_ist;


-- Q2.3: Weekend vs Weekday Performance Comparison
SELECT
  CASE WHEN is_weekend THEN 'Weekend (Sat-Sun)' ELSE 'Weekday (Mon-Fri)' END AS day_type,
  COUNT(DISTINCT booking_date) AS active_days,
  COUNT(*) AS total_bookings,
  ROUND(COUNT(*)::numeric / NULLIF(COUNT(DISTINCT booking_date), 0), 1) AS avg_bookings_per_day,
  ROUND(SUM(net_revenue) / NULLIF(COUNT(DISTINCT booking_date), 0), 2) AS avg_revenue_per_day,
  ROUND(AVG(party) FILTER (WHERE is_valid_order AND order_type = 'DINE_IN'), 2) AS avg_dinein_party_size
FROM public.v_bookings_analytics
WHERE is_demo = true
GROUP BY is_weekend
ORDER BY avg_bookings_per_day DESC;


-- Q2.4: Kitchen Load & Actual Preparation Time (Median & P90)
-- Why median instead of average? One delayed order skews the average;
-- the median & 90th percentile show what guests *typically* experience.
SELECT
  kitchen_load,
  COUNT(*) FILTER (WHERE actual_prep_minutes IS NOT NULL) AS completed_with_timer,
  ROUND(AVG(actual_prep_minutes), 1) AS avg_prep_mins,
  ROUND(PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY actual_prep_minutes)::numeric, 1) AS median_prep_mins,
  ROUND(PERCENTILE_CONT(0.9) WITHIN GROUP (ORDER BY actual_prep_minutes)::numeric, 1) AS p90_prep_mins
FROM public.v_bookings_analytics
WHERE is_demo = true
  AND actual_prep_minutes IS NOT NULL
GROUP BY kitchen_load
ORDER BY avg_prep_mins;


-- Q2.5: Table Type Popularity (Dine-in only)
SELECT
  COALESCE(seating, table_type, 'Unspecified') AS table_zone,
  COUNT(*) AS total_bookings,
  COUNT(*) FILTER (WHERE is_valid_order) AS valid_orders,
  ROUND(AVG(party), 2) AS avg_party_size,
  ROUND(SUM(net_revenue), 2) AS net_revenue
FROM public.v_bookings_analytics
WHERE is_demo = true
  AND order_type = 'DINE_IN'
GROUP BY 1
ORDER BY total_bookings DESC;
