-- ============================================================================
-- 01_revenue_and_sales.sql
-- Business Questions: How much is CafeQ earning, is revenue growing month
-- over month, and which order types & payment methods drive sales?
-- SQL Skills: CTEs, LAG(), LEAD(), Rolling Window Average, CASE, FILTER
-- Timezone: Asia/Kolkata (IST) — handled by v_bookings_analytics
-- ============================================================================

-- Q1.1: Monthly Revenue, Orders, AOV, and Month-over-Month (MoM) Growth
-- Uses LAG() to compare each month to the previous month, and LEAD() to
-- preview the next month's revenue for trend direction.
WITH monthly_sales AS (
  SELECT
    booking_month,
    COUNT(*) AS total_bookings,
    COUNT(*) FILTER (WHERE is_valid_order) AS valid_orders,
    ROUND(SUM(net_revenue), 2) AS net_revenue,
    ROUND(
      CASE WHEN COUNT(*) FILTER (WHERE is_valid_order) > 0
        THEN SUM(net_revenue) / COUNT(*) FILTER (WHERE is_valid_order)
        ELSE 0
      END, 2
    ) AS avg_order_value,
    SUM(delivery_fee) FILTER (WHERE is_valid_order) AS delivery_fees,
    SUM(packaging_charge) FILTER (WHERE is_valid_order) AS parcel_charges
  FROM public.v_bookings_analytics
  WHERE is_demo = true -- Change to `false` for real orders only
  GROUP BY booking_month
)
SELECT
  booking_month,
  total_bookings,
  valid_orders,
  net_revenue,
  avg_order_value,
  LAG(net_revenue) OVER (ORDER BY booking_month) AS prev_month_revenue,
  LEAD(net_revenue) OVER (ORDER BY booking_month) AS next_month_revenue,
  ROUND(
    100.0 * (net_revenue - LAG(net_revenue) OVER (ORDER BY booking_month))
    / NULLIF(LAG(net_revenue) OVER (ORDER BY booking_month), 0),
    2
  ) AS mom_growth_pct,
  CASE
    WHEN LAG(net_revenue) OVER (ORDER BY booking_month) IS NULL THEN 'Baseline Month'
    WHEN net_revenue > LAG(net_revenue) OVER (ORDER BY booking_month) THEN 'Growing'
    WHEN net_revenue < LAG(net_revenue) OVER (ORDER BY booking_month) THEN 'Declining'
    ELSE 'Flat'
  END AS trend_direction
FROM monthly_sales
ORDER BY booking_month;


-- Q1.2: Daily Revenue with 7-Day Rolling Moving Average
-- Why? Daily sales bounce up and down (weekends vs weekdays). A 7-day moving
-- average smooths out the weekday pattern so you can see the true trend.
SELECT
  booking_date,
  total_bookings,
  valid_orders,
  net_revenue,
  ROUND(
    AVG(net_revenue) OVER (
      ORDER BY booking_date
      ROWS BETWEEN 6 PRECEDING AND CURRENT ROW
    ), 2
  ) AS rolling_7d_avg_revenue
FROM public.v_daily_booking_metrics
WHERE is_demo = true
ORDER BY booking_date;


-- Q1.3: Revenue Breakdown by Order Type (Dine-in vs Takeaway vs Delivery)
SELECT
  order_type,
  COUNT(*) AS total_bookings,
  COUNT(*) FILTER (WHERE is_valid_order) AS valid_orders,
  ROUND(SUM(net_revenue), 2) AS net_revenue,
  ROUND(
    100.0 * SUM(net_revenue) / NULLIF(SUM(SUM(net_revenue)) OVER (), 0),
    2
  ) AS revenue_share_pct,
  ROUND(
    CASE WHEN COUNT(*) FILTER (WHERE is_valid_order) > 0
      THEN SUM(net_revenue) / COUNT(*) FILTER (WHERE is_valid_order)
      ELSE 0
    END, 2
  ) AS avg_order_value
FROM public.v_bookings_analytics
WHERE is_demo = true
GROUP BY order_type
ORDER BY net_revenue DESC;


-- Q1.4: Payment Method Mix (Grouping Online vs UPI QR vs Pay at Café)
SELECT
  CASE
    WHEN payment_method IN ('online_razorpay', 'upi_razorpay') THEN 'Online (Razorpay)'
    WHEN payment_method = 'upi_prepay' THEN 'UPI QR Direct'
    WHEN payment_method = 'pay_on_arrival' THEN 'Pay at Cafe / Cash'
    ELSE COALESCE(payment_method, 'Unknown')
  END AS payment_group,
  COUNT(*) AS total_bookings,
  COUNT(*) FILTER (WHERE is_valid_order) AS valid_orders,
  ROUND(SUM(net_revenue), 2) AS net_revenue,
  ROUND(100.0 * COUNT(*) / NULLIF(SUM(COUNT(*)) OVER (), 0), 2) AS booking_share_pct,
  ROUND(100.0 * COUNT(*) FILTER (WHERE status IN ('cancelled', 'no_show')) / NULLIF(COUNT(*), 0), 2) AS dropoff_rate_pct
FROM public.v_bookings_analytics
WHERE is_demo = true
GROUP BY 1
ORDER BY total_bookings DESC;
