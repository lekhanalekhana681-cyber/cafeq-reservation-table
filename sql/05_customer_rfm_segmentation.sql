-- ==============================================================================
-- 05_customer_rfm_segmentation.sql
-- Business Question: How are our customers distributed across RFM segments
--   (Recency, Frequency, Monetary), and which segment drives the most revenue?
-- SQL Skills: CTE, CASE, aggregate revenue share, JOIN
-- ==============================================================================

WITH rfm AS (
  SELECT *
  FROM public.vw_bi_customer_rfm
  WHERE is_synthetic = true
),
summary AS (
  SELECT
    rfm_segment,
    count(*) AS customer_count,
    round(avg(recency_days), 1) AS avg_recency_days,
    round(avg(frequency_orders), 2) AS avg_orders,
    round(avg(monetary_inr), 2) AS avg_lifetime_spend_inr,
    round(sum(monetary_inr), 2) AS segment_revenue_inr
  FROM rfm
  GROUP BY rfm_segment
)
SELECT
  rank() OVER (ORDER BY segment_revenue_inr DESC) AS revenue_rank,
  rfm_segment,
  customer_count,
  round(customer_count::numeric / NULLIF(sum(customer_count) OVER (), 0) * 100, 2) AS customer_share_pct,
  avg_recency_days,
  avg_orders,
  avg_lifetime_spend_inr,
  segment_revenue_inr,
  round(segment_revenue_inr / NULLIF(sum(segment_revenue_inr) OVER (), 0) * 100, 2) AS revenue_share_pct,
  CASE rfm_segment
    WHEN 'Champions'           THEN 'Reward with VIP perks & early event access'
    WHEN 'Loyal Regulars'      THEN 'Offer loyalty combo / referral incentive'
    WHEN 'Potential Loyalists' THEN 'Nudge with 2nd-visit pre-order discount'
    WHEN 'New Customers'       THEN 'Send warm thank-you & quick repeat coupon'
    WHEN 'At Risk'             THEN 'High priority win-back campaign (SMS/WhatsApp)'
    WHEN 'Hibernating'         THEN 'Low-cost seasonal menu reactivation'
    ELSE 'Monitor and test targeted offers'
  END AS suggested_action
FROM summary
ORDER BY segment_revenue_inr DESC;
