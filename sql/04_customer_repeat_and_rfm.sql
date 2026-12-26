-- ============================================================================
-- 04_customer_repeat_and_rfm.sql
-- Business Questions: How many customers come back? Who are our VIPs,
-- who is drifting away, and how often do repeat guests visit?
-- SQL Skills: CTEs, CASE, LAG(), LEAD(), Subqueries, Cohort Retention
-- ============================================================================

-- Q4.1: RFM Segment Summary (from v_customer_rfm)
SELECT
  rfm_segment,
  COUNT(*) AS customers_count,
  ROUND(100.0 * COUNT(*) / NULLIF(SUM(COUNT(*)) OVER (), 0), 2) AS customer_share_pct,
  ROUND(AVG(recency_days), 1) AS avg_recency_days,
  ROUND(AVG(frequency), 2) AS avg_orders_per_customer,
  ROUND(SUM(monetary_value), 2) AS total_segment_revenue,
  ROUND(100.0 * SUM(monetary_value) / NULLIF(SUM(SUM(monetary_value)) OVER (), 0), 2) AS revenue_share_pct
FROM public.v_customer_rfm
WHERE is_demo = true
GROUP BY rfm_segment
ORDER BY total_segment_revenue DESC;


-- Q4.2: Repeat vs One-Time Customers Revenue Contribution
SELECT
  CASE WHEN is_repeat_customer THEN 'Repeat Customer (2+ orders)' ELSE 'One-Time Customer (1 order)' END AS customer_type,
  COUNT(*) AS customers_count,
  ROUND(100.0 * COUNT(*) / NULLIF(SUM(COUNT(*)) OVER (), 0), 2) AS customer_share_pct,
  ROUND(SUM(monetary_value), 2) AS total_revenue,
  ROUND(100.0 * SUM(monetary_value) / NULLIF(SUM(SUM(monetary_value)) OVER (), 0), 2) AS revenue_share_pct,
  ROUND(AVG(avg_order_value), 2) AS avg_order_value
FROM public.v_customer_rfm
WHERE is_demo = true
GROUP BY is_repeat_customer
ORDER BY total_revenue DESC;


-- Q4.3: Average Days Between Repeat Visits (using LAG and LEAD!)
WITH ordered_visits AS (
  SELECT
    customer_key,
    booking_date,
    LAG(booking_date) OVER (PARTITION BY customer_key ORDER BY booking_date, code) AS prev_visit_date,
    LEAD(booking_date) OVER (PARTITION BY customer_key ORDER BY booking_date, code) AS next_visit_date
  FROM public.v_bookings_analytics
  WHERE is_demo = true
    AND is_valid_order
    AND customer_key IS NOT NULL
)
SELECT
  COUNT(*) AS repeat_visit_gaps,
  ROUND(AVG(booking_date - prev_visit_date), 1) AS avg_days_between_visits,
  MIN(booking_date - prev_visit_date) AS shortest_gap_days,
  MAX(booking_date - prev_visit_date) AS longest_gap_days
FROM ordered_visits
WHERE prev_visit_date IS NOT NULL;


-- Q4.4: High-Value Customers Above Average Lifetime Spend (Subquery)
SELECT
  customer_name,
  customer_phone,
  rfm_segment,
  frequency AS total_orders,
  recency_days,
  monetary_value AS lifetime_spend
FROM public.v_customer_rfm
WHERE is_demo = true
  AND monetary_value > (
    SELECT AVG(monetary_value) * 2
    FROM public.v_customer_rfm
    WHERE is_demo = true
  )
ORDER BY monetary_value DESC
LIMIT 15;


-- Q4.5: Monthly Cohort Retention Matrix
-- Shows: Out of customers acquired in month X, what % came back in month X+1, X+2, ...?
WITH first_order AS (
  SELECT
    customer_key,
    date_trunc('month', MIN(booking_date))::date AS cohort_month
  FROM public.v_bookings_analytics
  WHERE is_demo = true
    AND is_valid_order
    AND customer_key IS NOT NULL
  GROUP BY customer_key
),
customer_activity AS (
  SELECT DISTINCT
    v.customer_key,
    f.cohort_month,
    (
      (EXTRACT(YEAR FROM v.booking_date) - EXTRACT(YEAR FROM f.cohort_month)) * 12
      + (EXTRACT(MONTH FROM v.booking_date) - EXTRACT(MONTH FROM f.cohort_month))
    )::int AS months_since_first
  FROM public.v_bookings_analytics v
  JOIN first_order f ON f.customer_key = v.customer_key
  WHERE v.is_demo = true
    AND v.is_valid_order
),
cohort_sizes AS (
  SELECT cohort_month, COUNT(DISTINCT customer_key) AS cohort_size
  FROM first_order
  GROUP BY cohort_month
)
SELECT
  to_char(ca.cohort_month, 'YYYY-MM') AS cohort_month,
  cs.cohort_size,
  ca.months_since_first,
  COUNT(DISTINCT ca.customer_key) AS active_customers,
  ROUND(100.0 * COUNT(DISTINCT ca.customer_key) / NULLIF(cs.cohort_size, 0), 1) AS retention_pct
FROM customer_activity ca
JOIN cohort_sizes cs ON cs.cohort_month = ca.cohort_month
GROUP BY ca.cohort_month, cs.cohort_size, ca.months_since_first
ORDER BY ca.cohort_month, ca.months_since_first;
