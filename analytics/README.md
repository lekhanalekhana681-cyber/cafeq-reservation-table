# CafeQ Python EDA & Forecasting (`/analytics`)

This folder contains the **Python Exploratory Data Analysis (EDA)** and **30-day revenue/bookings forecasting** workflow for your Data Analyst portfolio.

## Option A — Run in Google Colab (No Local Setup Needed)
1. Go to [Google Colab](https://colab.research.google.com/) and upload `analytics/cafeq_eda_and_forecast.ipynb`.
2. In the left sidebar **Files** panel, create a folder named `data` and upload:
   - `analytics/data/demo_bookings.csv`
   - `analytics/data/demo_order_items.csv`
   - `analytics/data/demo_menu_items.csv`
3. Click **Runtime → Run all**.

## Option B — Run Locally (Windows / macOS / Linux)
> **Note:** Python was not detected in PATH on the setup machine. Install Python 3.11+ from [python.org](https://www.python.org/downloads/) (check **"Add Python to PATH"** on Windows).

```powershell
cd c:\cafeq\cafeq-reservation-table\analytics
pip install -r requirements.txt
python cafeq_eda_and_forecast.py
```

All outputs are saved to `analytics/outputs/`:
- `01_daily_revenue_trend.png`
- `02_weekday_hour_heatmap.png`
- `03_top_items_and_categories.png`
- `04_customer_rfm_segments.png`
- `05_cancellations_noshows.png`
- `06_30day_forecast.png`
- `forecast_next_30_days.csv` (Excel-ready)
- `eda_summary.md`

## Using Real Café Data
Export `cafeq_bookings.csv` and `cafeq_order_items.csv` from **CafeQ Admin → Analytics** (with Data Source set to **Real Only**), place them in `analytics/data/`, and update the file paths at the top of `cafeq_eda_and_forecast.py`.
