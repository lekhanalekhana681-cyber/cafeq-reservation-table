# CafeQ — Smart Café Reservation, Pre-Order & Business Intelligence Platform

CafeQ is a full-stack café reservation, pre-order, Kitchen Display System (KDS), and **end-to-end Business Intelligence & Data Analytics platform** built with **React, TypeScript, Vite, Supabase (PostgreSQL), Recharts, SQL, Excel/Power BI CSVs, and Python EDA/Forecasting**.

> [!NOTE]
> **Portfolio Data Disclaimer:** All analytics highlights shown below come from a **deterministic 6-month synthetic demo dataset** (`is_synthetic = true`, `2026-06-23` → `2026-12-22`, `Asia/Kolkata` timezone). Menu item COGS values are **editable synthetic estimates** (`cost_is_estimated = true`), not actual café recipe costs. Real customer transactions stay strictly separated (`is_synthetic = false`).

---

## ✨ What This Project Demonstrates (Data Analyst Portfolio)

- **Relational PostgreSQL Data Warehouse** (`supabase/migrations/20261223000000_bi_data_foundation.sql`): normalized `menu_categories`, `menu_items` (with editable `cost`), `cafe_tables`, `orders`, `order_items` (**price & cost frozen at time of sale**), `booking_status_history`, `booking_form_events`, double-booking prevention, and Row Level Security (`owner`, `manager`, `staff`).
- **10 Power BI-Ready SQL Views** (`supabase/migrations/20261224000000_bi_analytics_views.sql`): standardized in **`Asia/Kolkata`**, flat tabular schemas, `is_synthetic` slicer column, `security_invoker = true`.
- **10 Commented Business Analysis SQL Queries** ([`/sql/`](sql/README.md)): `JOIN`, `CASE`, subqueries, CTEs, `RANK`, `DENSE_RANK`, `LAG`, `LEAD`, `NTILE`, window frames, and warehouse reconciliation.
- **Python EDA & 30-Day Revenue Forecasting** ([`/analytics/`](analytics/README.md)): data quality audit, BCG menu engineering, RFM + K-Means clustering, cohort retention heatmap, and Holt-Winters vs. seasonal baseline holdout backtest (`MAE`/`RMSE`/`MAPE`).
- **6 UTF-8 BOM CSV Exports** (`analytics/data/`): open directly in **Microsoft Excel** (renders `₹` cleanly) and **Power BI Desktop**.
- **Interactive Power BI-Style BI Dashboard** (`/admin?tab=bi`): 6 tabs (**Overview**, **Bookings**, **Revenue**, **Customers**, **Insights**, **Manage & Export**), Recharts visualizations, weekday × hour heatmap, RFM segments, cohort retention matrix, global filters, role-based menu cost editing, and one-click CSV exports.

---

## 🗄️ Database Schema (ER Diagram)

```mermaid
erDiagram
    customers ||--o{ bookings : "places"
    users ||--o{ bookings : "optional login"
    tables ||--o{ cafe_tables : "table type"
    cafe_tables ||--o{ bookings : "assigned (no overlap)"
    bookings ||--|| orders : "1:1 synced"
    bookings ||--o{ booking_status_history : "audit trigger"
    bookings ||--o{ payments : "payment ledger"
    orders ||--o{ order_items : "contains"
    menu_categories ||--o{ menu_items : "categorizes"
    menu_items ||--o{ order_items : "price & cost snapshot"
    users ||--o{ booking_form_events : "optional user"

    customers {
        uuid id PK
        text phone UK
        text name
        int visit_count
        int total_spent
        bool is_synthetic
    }
    menu_categories {
        uuid id PK
        text slug UK
        text name UK
    }
    menu_items {
        uuid id PK
        uuid category_id FK
        text name UK
        numeric price
        numeric cost
        bool cost_is_estimated
    }
    cafe_tables {
        uuid id PK
        text table_code UK
        text table_type_key
        int max_capacity
        text zone
    }
    bookings {
        uuid id PK
        text code UK
        uuid customer_id FK
        uuid cafe_table_id FK
        date date
        text time
        int slot_duration_minutes
        text order_type
        text status
        bool is_synthetic
    }
    orders {
        uuid id PK
        uuid booking_id UK
        bigint subtotal_paise
        bigint cgst_paise
        bigint sgst_paise
        bigint total_paise
        text status
        bool is_synthetic
    }
    order_items {
        uuid id PK
        uuid order_id FK
        uuid menu_item_id FK
        int quantity
        int unit_price_paise
        int unit_cost_paise
        bigint line_total_paise
        bigint line_cost_paise
        bool is_synthetic
    }
    booking_status_history {
        uuid id PK
        uuid booking_id FK
        text old_status
        text new_status
        text changed_by
        timestamptz changed_at
    }
    booking_form_events {
        uuid id PK
        text session_id
        text event_name
        text order_type
        bool is_synthetic
        timestamptz occurred_at
    }
```

---

## 📊 KPI Definitions (Plain English)

All date, month, weekday, and hour reporting uses **`Asia/Kolkata` (IST)**.

| KPI | Formula / Rule | Statuses Included |
|---|---|---|
| **Realized Revenue** | `SUM(total_paise) / 100` | **ONLY** `completed`, `billed` |
| **Net Food Revenue** | `SUM(subtotal_paise) / 100` (before GST & parcel/delivery fees) | **ONLY** `completed`, `billed` |
| **Estimated COGS** | `SUM(quantity × unit_cost_paise) / 100` (frozen at time of sale) | **ONLY** `completed`, `billed` |
| **Estimated Gross Profit** | `Net Food Revenue − Estimated COGS` | **ONLY** `completed`, `billed` |
| **Estimated Gross Margin %** | `(Gross Profit ÷ Net Food Revenue) × 100` | **ONLY** `completed`, `billed` |
| **Average Order Value (AOV)** | `Realized Revenue ÷ Completed Orders` | **ONLY** `completed`, `billed` |
| **Unrealized Lost Value** | `SUM(gross_order_value)` for cancelled & no-show bookings (shown separately — never in revenue) | `cancelled`, `no_show` |
| **Cancellation Rate %** | `(Cancelled Bookings ÷ Total Bookings) × 100` | All bookings in filter |
| **No-Show Rate %** | `(No-Show Bookings ÷ Total Bookings) × 100` | All bookings in filter |
| **Returning Customer %** | `(Customers with ≥ 2 completed visits ÷ Unique customers) × 100` | **ONLY** `completed`, `billed` |
| **MoM Revenue Growth %** | `(This Month − Last Month) ÷ Last Month × 100` (partial months `< 25 days` flagged explicitly) | **ONLY** `completed`, `billed` |
| **Funnel Conversion %** | `(Sessions with booking_submitted ÷ Sessions with form_started) × 100` | `booking_form_events` |
| **RFM Segments** | `NTILE(5)` scores for Recency (lower days = better), Frequency (completed orders), Monetary (total spend INR) | **ONLY** `completed`, `billed` |
| **Cohort Retention %** | `%` of customers acquired in Month `M0` who completed another order in `M1`–`M5` | **ONLY** `completed`, `billed` |

### Verified 6-Month Synthetic Snapshot (`2026-06-23` → `2026-12-22` IST)
Reconciled directly between PostgreSQL `01_revenue_overview_and_kpis.sql` and the React dashboard (`npm.cmd run test:bi-dashboard`):
- **Bookings:** `2,348` total (`2,000` completed/billed, `249` cancelled = `10.60%`, `59` no-show = `2.51%`)
- **Realized Revenue:** `₹13,47,179.50` | **AOV:** `₹673.59` | **Est. Gross Profit:** `₹8,58,262.90` (`68.22%` margin)
- **Returning Customers:** `83.61%` (`54` Champions generated `₹7.67L`; `49` At-Risk customers represent `₹2.07L` historical spend)
- **Monthly Growth (full months):** `2026-07` (`₹1.95L`) → `2026-11` (`₹2.66L`), peaking at `+16.04%` MoM in October (`2026-06` and `2026-12` are partial months)

---

## 🚀 Setup & Running Locally

### 1. App & Automated Verification (Zero Live DB Risk)
```bash
npm install

# Run all BI tests (real PostgreSQL via PGlite — no Docker or live Supabase needed!)
npm run test:bi

# Run existing feature tests
npm test

# Production build
npm run build

# Start Vite dev server
npm run dev
```

*(On Windows PowerShell, use `npm.cmd` / `npx.cmd` if script execution policy blocks `npm.ps1`.)*

### 2. Regenerating Synthetic Demo Data & CSV Exports
```bash
npx tsx scripts/seed-synthetic-bi.ts
```
Generates `supabase/seed_synthetic_bi.sql` (idempotent, `is_synthetic = true`) and 6 UTF-8 BOM CSVs in `analytics/data/`.

### 3. Staging Supabase Setup (Never Run Unverified Changes on Production)
1. Copy `.env.example` to `.env` and fill in your **staging** project's `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (never put `SUPABASE_SERVICE_ROLE_KEY` in `VITE_*` variables).
2. Run the additive migrations in order:
   - `supabase/migrations/20261223000000_bi_data_foundation.sql`
   - `supabase/migrations/20261224000000_bi_analytics_views.sql`
3. *(Optional, staging only)* Run `supabase/seed_synthetic_bi.sql` to load the 6-month synthetic demo dataset. Remove cleanly anytime using the commented `DELETE ... WHERE is_synthetic = true` block at the top of that file.

### 4. Python EDA & 30-Day Forecasting
See [`analytics/README.md`](analytics/README.md):
```bash
cd analytics
python -m venv .venv
pip install -r requirements.txt
python eda_cafeq.py
python forecast_revenue.py
jupyter notebook cafeq_eda_and_forecasting.ipynb
```

### 5. Power BI Desktop & Excel
- **Excel:** Open any file in `analytics/data/*.csv` directly (UTF-8 BOM preserves `₹`). Filter `is_realized_revenue = TRUE` for revenue pivot tables.
- **Power BI:** Connect to your **staging** PostgreSQL `vw_bi_*` views (or import `analytics/data/*.csv`) and add a slicer on `is_synthetic`.

---

## 🖼️ Python EDA & Forecasting Charts (Generated from Synthetic Data)

All 6 charts below are generated directly from `analytics/data/*.csv` (`is_synthetic = true`, `Asia/Kolkata`) via `analytics/eda_cafeq.py` and `analytics/forecast_revenue.py`:

| Monthly Revenue & Est. Profit | Weekday × Hour Heatmap (IST) |
|---|---|
| ![Monthly Revenue & Est. Profit](analytics/outputs/01_monthly_revenue_profit.png) | ![Weekday x Hour Heatmap](analytics/outputs/02_weekday_hour_heatmap.png) |

| Category Profit & Margin (Est. COGS) | RFM Segment Revenue |
|---|---|
| ![Category Profit & Margin](analytics/outputs/03_category_profit_margin.png) | ![RFM Segment Revenue](analytics/outputs/04_rfm_segment_revenue.png) |

| Cohort Retention Matrix | 30-Day Revenue Forecast (80% Interval) |
|---|---|
| ![Cohort Retention](analytics/outputs/05_cohort_retention.png) | ![30-Day Revenue Forecast](analytics/outputs/06_revenue_forecast_30d.png) |

### Forecast Backtest (Last 28-Day Holdout, INR)
| Model | MAE | RMSE | MAPE % |
|---|---:|---:|---:|
| **Weekday-Seasonal Avg (Selected)** | ₹2,355.81 | ₹2,781.29 | **31.21%** |
| Holt-Winters (Add, 7d) | ₹2,730.62 | ₹3,190.75 | 46.98% |
| 7-Day Moving Avg (Baseline) | ₹3,584.24 | ₹4,261.97 | 66.41% |

Projected next 30-day revenue: **₹2,61,952.73** (saved in `analytics/outputs/revenue_forecast_30d.csv`).

### Dashboard Screenshots Checklist (After Connecting Staging Supabase)
| View | Suggested Path | What to Show |
|---|---|---|
| Overview Tab | `docs/screenshots/bi-overview.png` | KPI grid, daily line chart, order type donut, amber synthetic badge |
| Bookings Tab | `docs/screenshots/bi-bookings.png` | Weekday × Hour IST heatmap, funnel conversion, cancel/no-show comparison |
| Revenue Tab | `docs/screenshots/bi-revenue.png` | Monthly revenue/profit combo chart, Menu Engineering BCG table |
| Customers Tab | `docs/screenshots/bi-customers.png` | RFM segments, monthly cohort retention matrix, At-Risk win-back list |
| Insights & Manage | `docs/screenshots/bi-insights.png` | Rule-based insights with recommendations + editable COGS manager |

---

## 🔒 Security & Existing Features
- **Preserved features:** Customer discovery, menu, events, reviews, table reservation, pre-order cart, Razorpay/UPI checkout, Kitchen KDS (`/kitchen`), WiFi access (`/api/wifi`), and all 6 original `/admin` tabs.
- **No secrets in frontend or Git:** `SUPABASE_SERVICE_ROLE_KEY`, payment secrets, and notification keys are strictly server-only.
- **Temporary dev auth notice:** The legacy browser auth (`src/lib/auth.ts`) is retained temporarily for development compatibility and is **not production-secure**. See:
  - [`docs/POWER_BI_AND_EXCEL_GUIDE.md`](docs/POWER_BI_AND_EXCEL_GUIDE.md) — Star schema, copy-paste DAX measures, and Excel Pivot guide.
  - [`docs/SECURITY_NOTES.md`](docs/SECURITY_NOTES.md) — Hardening summary & PGlite vs. Supabase limitations.
  - [`docs/SECURITY_CLEANUP_PLAN.md`](docs/SECURITY_CLEANUP_PLAN.md) — Credential rotation & Supabase Auth migration plan.
  - [`docs/KNOWN_ISSUES.md`](docs/KNOWN_ISSUES.md) — Pre-existing deferred test failures & historical migration notes.
