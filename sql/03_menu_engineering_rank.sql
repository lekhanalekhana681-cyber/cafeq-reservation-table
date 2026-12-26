-- ==============================================================================
-- 03_menu_engineering_rank.sql
-- Business Question: Which menu items drive the most profit and popularity?
--   Classifies items into classic hospitality BCG Menu Engineering quadrants:
--     - Star       : High sales volume AND high profit margin  (promote!)
--     - Plowhorse  : High sales volume, lower margin           (reprice/bundle)
--     - Puzzle     : Low volume, high profit margin            (highlight on menu)
--     - Dog        : Low volume AND low margin                 (consider pruning)
-- SQL Skills: JOIN, CTEs, RANK(), DENSE_RANK(), AVG() OVER(), CASE
-- Note: COGS values are clearly flagged SYNTHETIC ESTIMATES (editable).
-- ==============================================================================

WITH item_perf AS (
  SELECT
    oi.category_name,
    oi.item_name,
    oi.is_veg,
    sum(oi.quantity) AS units_sold,
    round(sum(oi.line_revenue_inr), 2) AS revenue_inr,
    round(sum(oi.line_cost_inr), 2) AS estimated_cost_inr,
    round(sum(oi.line_profit_inr), 2) AS estimated_profit_inr,
    round(
      sum(oi.line_profit_inr) / NULLIF(sum(oi.line_revenue_inr), 0) * 100,
      2
    ) AS gross_margin_pct
  FROM public.vw_bi_order_items_fact oi
  WHERE oi.is_synthetic = true
    AND oi.is_realized_revenue = true
  GROUP BY oi.category_name, oi.item_name, oi.is_veg
),
benchmarks AS (
  SELECT
    avg(units_sold) AS avg_units,
    avg(gross_margin_pct) AS avg_margin_pct
  FROM item_perf
)
SELECT
  -- RANK leaves gaps on ties (1, 1, 3); DENSE_RANK has no gaps (1, 1, 2)
  rank() OVER (ORDER BY p.estimated_profit_inr DESC) AS profit_rank,
  dense_rank() OVER (PARTITION BY p.category_name ORDER BY p.units_sold DESC) AS category_popularity_dense_rank,
  p.category_name,
  p.item_name,
  p.is_veg,
  p.units_sold,
  p.revenue_inr,
  p.estimated_cost_inr,
  p.estimated_profit_inr,
  p.gross_margin_pct,
  CASE
    WHEN p.units_sold >= b.avg_units AND p.gross_margin_pct >= b.avg_margin_pct THEN 'Star'
    WHEN p.units_sold >= b.avg_units AND p.gross_margin_pct <  b.avg_margin_pct THEN 'Plowhorse'
    WHEN p.units_sold <  b.avg_units AND p.gross_margin_pct >= b.avg_margin_pct THEN 'Puzzle'
    ELSE 'Dog'
  END AS menu_quadrant
FROM item_perf p
CROSS JOIN benchmarks b
ORDER BY p.estimated_profit_inr DESC
LIMIT 30;
