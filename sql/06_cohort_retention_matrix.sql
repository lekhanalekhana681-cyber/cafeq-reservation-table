-- ==============================================================================
-- 06_cohort_retention_matrix.sql
-- Business Question: When new customers place their first completed order in a
--   given month (cohort), what % come back in Month +1, +2, +3, +4, and +5?
-- SQL Skills: CTE, conditional aggregation (MAX CASE) pivot table
-- ==============================================================================

WITH cohorts AS (
  SELECT
    cohort_label,
    cohort_size,
    month_number,
    retention_pct
  FROM public.vw_bi_monthly_cohorts
  WHERE is_synthetic = true
)
SELECT
  cohort_label,
  max(cohort_size) AS new_customers_acquired,
  max(CASE WHEN month_number = 0 THEN retention_pct END) AS m0_pct,
  max(CASE WHEN month_number = 1 THEN retention_pct END) AS m1_pct,
  max(CASE WHEN month_number = 2 THEN retention_pct END) AS m2_pct,
  max(CASE WHEN month_number = 3 THEN retention_pct END) AS m3_pct,
  max(CASE WHEN month_number = 4 THEN retention_pct END) AS m4_pct,
  max(CASE WHEN month_number = 5 THEN retention_pct END) AS m5_pct
FROM cohorts
GROUP BY cohort_label
ORDER BY cohort_label;
