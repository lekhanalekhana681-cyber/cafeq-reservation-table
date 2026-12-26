# CafeQ Power BI Desktop & Excel Portfolio Guide

Build an interactive, recruiter-ready **Power BI** report or **Excel** workbook in ~20 minutes using the 6 UTF-8 BOM CSV files already exported in `analytics/data/` (or directly from your **staging** Supabase `vw_bi_*` SQL views).

> [!NOTE]
> All files in `analytics/data/` contain **synthetic demo data** (`is_synthetic = TRUE`, `Asia/Kolkata` timezone). Always display a visible **"Synthetic Demo Data"** label on report headers and include an `is_synthetic` slicer so real orders stay separable.

---

## 1. Power BI Data Model (Star Schema)

### Import Data
1. Open **Power BI Desktop** → **Get Data → Text/CSV**.
2. Import these files from `c:\cafeq-bi\analytics\data\`:
   - `bookings.csv` *(Fact table — 2,348 rows)*
   - `order_items.csv` *(Fact table — 6,783 rows)*
   - `customers.csv` *(Dimension — 280 rows)*
   - `menu_costs_estimated.csv` *(Dimension — 84 rows)*
   - `funnel_events.csv` *(Fact table — 16,393 rows)*
   - `daily_kpis.csv` *(Optional summary / forecasting base)*

### Create a Date Table (DAX)
In **Modeling → New table**:
```dax
DimDate =
VAR MinD = MIN(bookings[reservation_date_ist])
VAR MaxD = MAX(bookings[reservation_date_ist])
RETURN
ADDCOLUMNS(
    CALENDAR(MinD, MaxD),
    "YearMonth", FORMAT([Date], "YYYY-MM"),
    "WeekdayNum", WEEKDAY([Date], 2),        -- 1=Mon .. 7=Sun
    "Weekday", FORMAT([Date], "ddd"),
    "IsWeekend", IF(WEEKDAY([Date], 2) >= 5, "Fri-Sun", "Mon-Thu")
)
```
*Mark `DimDate` as Date Table (`[Date]`).*

### Relationships (Model View)
- `DimDate[Date]` (1) → (*) `bookings[reservation_date_ist]`
- `DimDate[Date]` (1) → (*) `order_items[order_date_ist]`
- `customers[customer_id]` (1) → (*) `bookings[customer_id]`
- `menu_costs_estimated[item_name]` (1) → (*) `order_items[item_name]`
- `bookings[booking_code]` (1) → (*) `order_items[booking_code]` *(optional; set cross-filter to Single to avoid ambiguity)*

---

## 2. Copy-Paste DAX Measures (`_Measures` Table)

Create an empty table (`Home → Enter Data`, name it `_Measures`), then add these measures:

```dax
Total Bookings = COUNTROWS(bookings)

Completed Orders =
CALCULATE(
    COUNTROWS(bookings),
    bookings[booking_status] IN {"completed", "billed"}
)

Realized Revenue =
CALCULATE(
    SUM(bookings[revenue_inr]),
    bookings[booking_status] IN {"completed", "billed"}
)

Net Food Revenue =
CALCULATE(
    SUM(bookings[net_food_revenue_inr]),
    bookings[booking_status] IN {"completed", "billed"}
)

Est. COGS =
CALCULATE(
    SUM(bookings[cogs_inr]),
    bookings[booking_status] IN {"completed", "billed"}
)

Est. Gross Profit = [Net Food Revenue] - [Est. COGS]

Est. Gross Margin % =
DIVIDE([Est. Gross Profit], [Net Food Revenue], 0)

AOV (INR) =
DIVIDE([Realized Revenue], [Completed Orders], 0)

Cancellation Rate % =
DIVIDE(
    CALCULATE(COUNTROWS(bookings), bookings[booking_status] = "cancelled"),
    [Total Bookings],
    0
)

No-Show Rate % =
DIVIDE(
    CALCULATE(COUNTROWS(bookings), bookings[booking_status] = "no_show"),
    [Total Bookings],
    0
)

Unrealized Lost Value =
CALCULATE(
    SUM(bookings[gross_order_value_inr]),
    bookings[booking_status] IN {"cancelled", "no_show"}
)

MoM Revenue Growth % =
VAR PrevMonth =
    CALCULATE([Realized Revenue], DATEADD(DimDate[Date], -1, MONTH))
RETURN
    DIVIDE([Realized Revenue] - PrevMonth, PrevMonth)

Returning Customer % =
VAR CustVisits =
    SUMMARIZE(
        FILTER(bookings, bookings[booking_status] IN {"completed", "billed"}),
        bookings[customer_id],
        "Visits", COUNTROWS(bookings)
    )
VAR RepeatCount = COUNTROWS(FILTER(CustVisits, [Visits] >= 2))
VAR UniqueCount = COUNTROWS(CustVisits)
RETURN
    DIVIDE(RepeatCount, UniqueCount, 0)

Funnel Conversion % =
VAR Started =
    CALCULATE(DISTINCTCOUNT(funnel_events[session_id]), funnel_events[event_name] = "form_started")
VAR Submitted =
    CALCULATE(DISTINCTCOUNT(funnel_events[session_id]), funnel_events[event_name] = "booking_submitted")
RETURN
    DIVIDE(Submitted, Started, 0)
```

---

## 3. Recommended 4-Page Power BI Layout
Theme colors (match CafeQ web app):
- Espresso `#3B2618` · Clay `#B86B35` · Sage `#6E8565` · Cream `#F8F3EC` · Rust `#B24C4C`

1. **Page 1 — Executive Overview**
   - Top row KPI cards: `Realized Revenue`, `Completed Orders`, `AOV (INR)`, `Est. Gross Margin %`, `Returning Customer %`, `Funnel Conversion %`.
   - Line chart: `DimDate[Date]` vs `Realized Revenue` & `Est. Gross Profit`.
   - Donut: `order_type` vs `Realized Revenue`.
   - Bar chart: top 8 `category_name` vs `line_revenue_inr`.
   - Slicers: `DimDate[YearMonth]`, `booking_status`, `category_name`, **`is_synthetic`**.
2. **Page 2 — Bookings & Demand Heatmap**
   - **Matrix visual:** Rows = `DimDate[Weekday]`, Columns = `bookings[slot_hour_ist]`, Values = `Completed Orders`, with **Conditional Formatting (Background Color)** from Cream → Clay → Espresso.
   - Funnel visual: `funnel_events[event_name]` vs distinct `session_id`.
   - Clustered column: `payment_method` vs `Cancellation Rate %` & `No-Show Rate %`.
3. **Page 3 — Menu Engineering & Profitability**
   - **Scatter chart:** X = `units_sold` (`SUM(order_items[quantity])`), Y = `Est. Gross Margin %`, Size = `line_profit_inr`, Legend = `category_name`.
   - Table with conditional data bars for top 25 profitable dishes.
4. **Page 4 — Customer Retention & RFM**
   - Import `analytics/outputs/customer_rfm_segments.csv` and `cohort_retention_matrix.csv` (already computed by Python!).
   - Horizontal bar: `rfm_segment` vs revenue contribution.
   - Matrix: Cohort retention (`M0`–`M5`) with green gradient formatting.

---

## 4. Quick Excel Pivot Dashboard (5 Minutes)
1. Double-click `analytics/data/bookings.csv` (UTF-8 BOM ensures `₹` renders correctly).
2. Select all → **Insert → PivotTable** (new sheet).
3. Drag `is_realized_revenue` to **Filters** and select **`TRUE`** for revenue pivots.
4. Build 3 Pivots on one dashboard sheet:
   - **Monthly Revenue & Orders:** Rows = `reservation_date_ist` (grouped by Months), Values = `revenue_inr`, `booking_code` (Count).
   - **Peak Slot Heatmap:** Rows = `weekday_num`, Columns = `slot_hour_ist`, Values = `booking_code` (Count) → **Home → Conditional Formatting → Color Scales**.
   - **Channel Split:** Rows = `order_type`, Values = `revenue_inr` (Show Values As: `% of Column Total`).
5. Add **Slicers** (`booking_status`, `order_type`, `is_synthetic`) and connect them to all 3 PivotTables (**Report Connections**).

---

## 5. Connecting Power BI Directly to Staging Supabase (Optional)
1. In your **staging** Supabase project: **Project Settings → Database → Connection string** (URI / Host).
2. Power BI Desktop → **Get Data → PostgreSQL database** → enter host & database `postgres`.
3. Select the 10 `vw_bi_*` views (never commit database passwords into Git!).
4. Add a page-level slicer on **`is_synthetic`**.
