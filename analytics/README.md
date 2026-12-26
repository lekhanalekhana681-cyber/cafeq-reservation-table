# CafeQ Python EDA, Forecasting & Power BI Toolkit (`/analytics`)

This folder turns CafeQ's exported café data (`analytics/data/*.csv`) into a complete **Data Analyst portfolio pipeline**: Exploratory Data Analysis (EDA), customer RFM segmentation, cohort retention, 30-day revenue forecasting, and Power BI / Excel datasets.

> [!NOTE]
> All data inside `analytics/data/` is **synthetic demo data** (`is_synthetic = true`) covering 6 months (`2026-06-23` to `2026-12-22`, `Asia/Kolkata` timezone). Menu item COGS values are **editable synthetic estimates**, not actual café recipe costs.

---

## 1. Quick Start (After Installing Python 3.11+)
On Windows, install Python from https://www.python.org/downloads/ (check **"Add python.exe to PATH"**), then run:

```powershell
cd c:\cafeq-bi\analytics
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt

# Run full Exploratory Data Analysis (saves charts + insights summary to outputs/)
python eda_cafeq.py

# Run 30-day Revenue & Bookings Forecast with backtesting (MAPE/MAE/RMSE)
python forecast_revenue.py

# Launch interactive Jupyter Notebook
jupyter notebook cafeq_eda_and_forecasting.ipynb
```

## 2. Regenerating the Synthetic CSVs
From `c:\cafeq-bi`:
```powershell
npx.cmd tsx scripts/seed-synthetic-bi.ts
```

## 3. Opening in Excel & Power BI
- **Microsoft Excel:** Double-click any CSV in `analytics/data/` (saved with UTF-8 BOM so the `₹` symbol renders properly). Insert Pivot Tables on `bookings.csv` and `order_items.csv` — filter `is_realized_revenue = TRUE` for revenue charts!
- **Power BI Desktop:**
  - **Option A (Offline / Portfolio Demo):** *Get Data → Text/CSV* and load `analytics/data/*.csv` (or connect to a folder).
  - **Option B (Live Staging DB):** *Get Data → PostgreSQL database*, connect to your **staging** Supabase host (never commit passwords!), and import the `vw_bi_*` views created by `20261224000000_bi_analytics_views.sql`. Add a slicer on `is_synthetic` to toggle demo vs. real data in 1 click.

## 4. Files in This Folder
- `eda_cafeq.py` — Data quality check, KPI summary, weekday × hour heatmap, category profit/margin chart, RFM & K-Means clustering comparison, cohort retention matrix, cancellation vs. payment-method analysis.
- `forecast_revenue.py` — Compares 7-day moving average, weekday-seasonal baseline, and Holt-Winters Exponential Smoothing on a 28-day holdout test, then forecasts the next 30 days.
- `cafeq_eda_and_forecasting.ipynb` — Presentation-ready Jupyter notebook combining all charts and plain-English business takeaways.
- `data/*.csv` — 6 UTF-8 BOM CSV exports (regenerated deterministically).
