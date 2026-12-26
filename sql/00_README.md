# CafeQ Business SQL Portfolio (`/sql`)

A collection of well-commented **PostgreSQL (Supabase)** queries answering real café business questions using the analytics views built in Phase 1 (`supabase/migrations/20261224000000_analytics_foundation.sql`).

> **How to run these queries:**
> Open **Supabase → SQL Editor**, paste any single query (or the whole file), and click **Run**.
> Every query filters `WHERE is_demo = true` by default so you can explore the 6-month portfolio dataset cleanly. Switch to `WHERE is_demo = false` for real café orders only, or remove the filter to view both.

| File | Business Area | SQL Techniques Used |
|---|---|---|
| [01_revenue_and_sales.sql](./01_revenue_and_sales.sql) | Net revenue, AOV, MoM growth, rolling averages, order types & payment mix | `CTE`, `LAG()`, `LEAD()`, Window frames, `CASE`, `FILTER` |
| [02_booking_trends_and_peaks.sql](./02_booking_trends_and_peaks.sql) | Daily/weekly/monthly trends, weekday × hour heatmap, peak vs off-peak, prep time | `date_trunc`, `EXTRACT`, `CASE`, `PERCENTILE_CONT` |
| [03_menu_and_category_performance.sql](./03_menu_and_category_performance.sql) | Top items, category share, Pareto 80/20, veg/non-veg, slow sellers, gross margin | `JOIN`, `RANK()`, `DENSE_RANK()`, Subqueries, Cumulative Window `SUM` |
| [04_customer_repeat_and_rfm.sql](./04_customer_repeat_and_rfm.sql) | Repeat buyers, gap between visits, RFM segments, monthly cohort retention | `CTE`, `LAG()`, `LEAD()`, `CASE`, Correlated/Scalar Subquery |
| [05_cancellations_and_noshows.sql](./05_cancellations_and_noshows.sql) | Cancel & no-show rates by payment/channel/hour, lost revenue, top reasons | `FILTER`, `RANK()`, `CASE`, Subquery comparison vs average |
| [06_kpi_verification.sql](./06_kpi_verification.sql) | Single executive KPI scorecard used to verify the React dashboard numbers | `CTE`, `FILTER`, `COALESCE`, `NULLIF` |
