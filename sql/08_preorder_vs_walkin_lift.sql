-- ==============================================================================
-- 08_preorder_vs_walkin_lift.sql
-- Business Question: How do revenue, AOV, and order share compare across
--   DINE_IN (pre-order vs. at-table), TAKEAWAY, and DELIVERY?
-- SQL Skills: CTE, CASE, window SUM() OVER(), RANK()
-- ==============================================================================

WITH realized AS (
  SELECT
    order_type,
    CASE
      WHEN order_type = 'DINE_IN' AND has_preorder THEN 'DINE_IN (Pre-order)'
      WHEN order_type = 'DINE_IN' THEN 'DINE_IN (Order at Table)'
      ELSE order_type
    END AS channel_segment,
    revenue_inr,
    gross_profit_inr,
    net_food_revenue_inr,
    party_size,
    total_item_units
  FROM public.vw_bi_bookings_fact
  WHERE is_synthetic = true
    AND is_realized_revenue = true
)
SELECT
  rank() OVER (ORDER BY sum(revenue_inr) DESC) AS revenue_rank,
  channel_segment,
  count(*) AS completed_orders,
  round(count(*)::numeric / NULLIF(sum(count(*)) OVER (), 0) * 100, 2) AS order_share_pct,
  round(sum(revenue_inr), 2) AS revenue_inr,
  round(sum(revenue_inr) / NULLIF(sum(sum(revenue_inr)) OVER (), 0) * 100, 2) AS revenue_share_pct,
  round(avg(revenue_inr), 2) AS aov_inr,
  round(avg(total_item_units), 2) AS avg_items_per_order,
  round(sum(gross_profit_inr) / NULLIF(sum(net_food_revenue_inr), 0) * 100, 2) AS estimated_gross_margin_pct
FROM realized
GROUP BY channel_segment
ORDER BY revenue_inr DESC;
