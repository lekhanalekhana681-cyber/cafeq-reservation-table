-- ============================================================================
-- 03_menu_and_category_performance.sql
-- Business Questions: Which dishes and categories drive sales? What is the
-- 80/20 Pareto split, veg vs non-veg mix, and which items are slow sellers?
-- SQL Skills: JOIN, RANK(), DENSE_RANK(), Subqueries, Cumulative SUM(), CASE
-- ============================================================================

-- Q3.1: Top 15 Best-Selling Menu Items by Revenue (RANK vs DENSE_RANK)
-- Note: RANK() leaves gaps on ties (1, 2, 2, 4); DENSE_RANK() does not (1, 2, 2, 3).
SELECT
  RANK() OVER (ORDER BY total_revenue DESC) AS rev_rank,
  DENSE_RANK() OVER (ORDER BY units_sold DESC) AS qty_dense_rank,
  item_name,
  clean_category,
  CASE WHEN is_veg THEN 'Veg' ELSE 'Non-Veg' END AS diet_type,
  units_sold,
  orders_count,
  total_revenue,
  avg_selling_price,
  estimated_gross_profit,
  ROUND(100.0 * estimated_gross_profit / NULLIF(total_revenue, 0), 1) AS est_margin_pct
FROM public.v_menu_item_performance
WHERE is_demo = true
ORDER BY total_revenue DESC
LIMIT 15;


-- Q3.2: Clean Category Revenue & Share (JOIN with menu_category_map)
SELECT
  cm.clean_category,
  cm.category_group,
  SUM(p.units_sold) AS units_sold,
  ROUND(SUM(p.total_revenue), 2) AS category_revenue,
  ROUND(
    100.0 * SUM(p.total_revenue) / NULLIF(SUM(SUM(p.total_revenue)) OVER (), 0),
    2
  ) AS revenue_share_pct,
  ROUND(SUM(p.estimated_gross_profit), 2) AS est_gross_profit
FROM public.v_menu_item_performance p
JOIN (
  SELECT DISTINCT clean_category, category_group, sort_order
  FROM public.menu_category_map
) cm ON cm.clean_category = p.clean_category
WHERE p.is_demo = true
GROUP BY cm.clean_category, cm.category_group, cm.sort_order
ORDER BY category_revenue DESC;


-- Q3.3: Menu Pareto Analysis (80/20 Rule)
-- Shows how small a % of dishes generates 80% of total item revenue.
WITH ranked_items AS (
  SELECT
    item_name,
    clean_category,
    total_revenue,
    SUM(total_revenue) OVER () AS grand_total,
    SUM(total_revenue) OVER (ORDER BY total_revenue DESC, item_name) AS running_total
  FROM public.v_menu_item_performance
  WHERE is_demo = true AND total_revenue > 0
)
SELECT
  item_name,
  clean_category,
  total_revenue,
  ROUND(100.0 * running_total / NULLIF(grand_total, 0), 2) AS cumulative_rev_pct,
  CASE
    WHEN 100.0 * (running_total - total_revenue) / NULLIF(grand_total, 0) < 80 THEN 'A - Core Revenue (Top 80%)'
    WHEN 100.0 * (running_total - total_revenue) / NULLIF(grand_total, 0) < 95 THEN 'B - Supporting (80-95%)'
    ELSE 'C - Long Tail (Bottom 5%)'
  END AS abc_tier
FROM ranked_items
ORDER BY total_revenue DESC;


-- Q3.4: Veg vs Non-Veg Sales Comparison
SELECT
  CASE WHEN is_veg THEN 'Vegetarian' ELSE 'Non-Vegetarian' END AS diet_type,
  COUNT(DISTINCT item_name) AS active_items_sold,
  SUM(units_sold) AS total_units_sold,
  ROUND(SUM(total_revenue), 2) AS total_revenue,
  ROUND(100.0 * SUM(total_revenue) / NULLIF(SUM(SUM(total_revenue)) OVER (), 0), 2) AS revenue_share_pct
FROM public.v_menu_item_performance
WHERE is_demo = true
GROUP BY is_veg
ORDER BY total_revenue DESC;


-- Q3.5: Slow-Moving Menu Items (Candidates for Menu Optimization)
-- Uses a subquery to compare each item against the average units sold across the menu.
SELECT
  item_name,
  clean_category,
  units_sold,
  total_revenue,
  (SELECT ROUND(AVG(units_sold), 1) FROM public.v_menu_item_performance WHERE is_demo = true) AS menu_avg_units
FROM public.v_menu_item_performance
WHERE is_demo = true
  AND units_sold < (
    SELECT AVG(units_sold) * 0.4 FROM public.v_menu_item_performance WHERE is_demo = true
  )
ORDER BY units_sold ASC, total_revenue ASC
LIMIT 15;
