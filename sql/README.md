# CafeQ SQL Business Analysis Portfolio (`/sql`)

A curated set of **10 commented PostgreSQL queries** built for real-world café business decisions — and tailored to showcase core **Data Analyst SQL skills** (`JOIN`, `CASE`, subqueries, CTEs, `RANK`, `DENSE_RANK`, `LAG`, `LEAD`, `NTILE`, and window frames).

## Key Rules Enforced in Every Query
- **Timezone:** `Asia/Kolkata` (IST) consistently.
- **Revenue rule:** Only `completed` and `billed` orders count as realized revenue (`cancelled`, `no_show`, `pending`, `pending_payment`, `expired`, and unfulfilled `confirmed` are excluded).
- **Synthetic vs. Real toggle:** Every query filters `is_synthetic = true` for demo exploration — change it to `false` when running against real café orders.
- **Editable synthetic COGS:** Profit/margin queries use `order_items.unit_cost_paise` (frozen at time of sale) and clearly mark costs as **synthetic estimates**.

## Query Index
| File | Business Question | Key SQL Concepts |
|---|---|---|
| [01_revenue_overview_and_kpis.sql](01_revenue_overview_and_kpis.sql) | How much money did we actually earn vs. lose to cancellations/no-shows? | `FILTER`, `CASE`, scalar subqueries |
| [02_monthly_growth_lag_lead.sql](02_monthly_growth_lag_lead.sql) | Is revenue growing month-over-month, and what is the rolling trend? | CTEs, `LAG`, `LEAD`, window frame `ROWS BETWEEN` |
| [03_menu_engineering_rank.sql](03_menu_engineering_rank.sql) | Which dishes are Stars, Plowhorses, Puzzles, or Dogs? | `JOIN`, CTEs, `RANK`, `DENSE_RANK`, `CASE` |
| [04_peak_hours_and_staffing.sql](04_peak_hours_and_staffing.sql) | Which weekday & hour slots need extra baristas/kitchen staff? | `CASE`, `RANK`, window percentage share |
| [05_customer_rfm_segmentation.sql](05_customer_rfm_segmentation.sql) | Who are our Champions, Loyal Regulars, and At-Risk VIPs? | CTEs, `NTILE(5)`, `CASE`, `JOIN` |
| [06_cohort_retention_matrix.sql](06_cohort_retention_matrix.sql) | Do customers acquired in July still return in October–December? | Multi-step CTEs, `CASE` pivot |
| [07_cancellations_noshows_and_deposits.sql](07_cancellations_noshows_and_deposits.sql) | Do prepaid deposits correlate with lower no-show rates? | `CASE`, `FILTER`, correlated subquery |
| [08_preorder_vs_walkin_lift.sql](08_preorder_vs_walkin_lift.sql) | How do pre-order baskets compare to at-table orders & takeaway/delivery? | CTEs, window totals, `CASE` |
| [09_booking_funnel_conversion.sql](09_booking_funnel_conversion.sql) | Where do customers drop off during booking? | CTEs, `UNION ALL`, `LAG` step retention |
| [10_data_quality_and_reconciliation.sql](10_data_quality_and_reconciliation.sql) | Do `orders`, `bookings`, and `order_items` reconcile with zero errors? | `LEFT JOIN`, `HAVING`, data quality checks |
