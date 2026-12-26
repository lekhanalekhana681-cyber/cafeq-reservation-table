-- ============================================================================
-- 05_cancellations_and_noshows.sql
-- Business Questions: Why are bookings cancelled or missed? Which payment
-- methods or time slots have higher drop-off, and how much revenue is lost?
-- SQL Skills: FILTER, RANK(), CASE, Subquery comparison against overall avg
-- ============================================================================

-- Q5.1: Monthly Cancellation & No-Show Rates + Estimated Revenue Lost
SELECT
  booking_month,
  COUNT(*) AS total_bookings,
  COUNT(*) FILTER (WHERE status = 'cancelled') AS cancelled_orders,
  COUNT(*) FILTER (WHERE status = 'no_show') AS no_show_orders,
  ROUND(100.0 * COUNT(*) FILTER (WHERE status = 'cancelled') / NULLIF(COUNT(*), 0), 2) AS cancellation_rate_pct,
  ROUND(100.0 * COUNT(*) FILTER (WHERE status = 'no_show') / NULLIF(COUNT(*), 0), 2) AS no_show_rate_pct,
  ROUND(SUM(gross_order_total) FILTER (WHERE status IN ('cancelled', 'no_show')), 2) AS est_revenue_lost
FROM public.v_bookings_analytics
WHERE is_demo = true
GROUP BY booking_month
ORDER BY booking_month;


-- Q5.2: Drop-Off Rate by Payment Method (Prepaid vs Pay at Cafe)
-- Helps answer: "Does requiring online payment correlate with fewer no-shows?"
-- Note: Correlation does NOT prove causation by itself!
SELECT
  CASE
    WHEN payment_method IN ('online_razorpay', 'upi_razorpay', 'upi_prepay') THEN 'Prepaid (Online / UPI)'
    ELSE 'Pay at Cafe (Unpaid)'
  END AS payment_commitment,
  COUNT(*) AS total_bookings,
  COUNT(*) FILTER (WHERE status = 'cancelled') AS cancelled_count,
  COUNT(*) FILTER (WHERE status = 'no_show') AS no_show_count,
  ROUND(100.0 * COUNT(*) FILTER (WHERE status = 'cancelled') / NULLIF(COUNT(*), 0), 2) AS cancellation_rate_pct,
  ROUND(100.0 * COUNT(*) FILTER (WHERE status = 'no_show') / NULLIF(COUNT(*), 0), 2) AS no_show_rate_pct,
  ROUND(SUM(gross_order_total) FILTER (WHERE status IN ('cancelled', 'no_show')), 2) AS est_revenue_lost
FROM public.v_bookings_analytics
WHERE is_demo = true
GROUP BY 1
ORDER BY no_show_rate_pct DESC;


-- Q5.3: Top Cancellation Reasons Ranked
SELECT
  RANK() OVER (ORDER BY COUNT(*) DESC) AS reason_rank,
  COALESCE(NULLIF(BTRIM(cancellation_reason), ''), 'Not specified') AS reason,
  COUNT(*) AS cancellations,
  ROUND(100.0 * COUNT(*) / NULLIF(SUM(COUNT(*)) OVER (), 0), 2) AS share_of_cancels_pct,
  ROUND(SUM(gross_order_total), 2) AS est_revenue_lost
FROM public.v_bookings_analytics
WHERE is_demo = true
  AND status = 'cancelled'
GROUP BY 2
ORDER BY cancellations DESC;


-- Q5.4: Cancellation Rate by Hour vs Overall Average (Subquery)
WITH hourly_drops AS (
  SELECT
    booking_hour_ist,
    COUNT(*) AS total_bookings,
    ROUND(100.0 * COUNT(*) FILTER (WHERE status IN ('cancelled', 'no_show')) / NULLIF(COUNT(*), 0), 2) AS dropoff_rate_pct
  FROM public.v_bookings_analytics
  WHERE is_demo = true
  GROUP BY booking_hour_ist
  HAVING COUNT(*) >= 10 -- Avoid noisy small samples
)
SELECT
  booking_hour_ist,
  total_bookings,
  dropoff_rate_pct,
  (
    SELECT ROUND(100.0 * COUNT(*) FILTER (WHERE status IN ('cancelled', 'no_show')) / NULLIF(COUNT(*), 0), 2)
    FROM public.v_bookings_analytics
    WHERE is_demo = true
  ) AS overall_avg_dropoff_pct,
  CASE
    WHEN dropoff_rate_pct > (
      SELECT 100.0 * COUNT(*) FILTER (WHERE status IN ('cancelled', 'no_show')) / NULLIF(COUNT(*), 0)
      FROM public.v_bookings_analytics
      WHERE is_demo = true
    ) THEN 'Above Average'
    ELSE 'Below / At Average'
  END AS vs_average
FROM hourly_drops
ORDER BY dropoff_rate_pct DESC;
