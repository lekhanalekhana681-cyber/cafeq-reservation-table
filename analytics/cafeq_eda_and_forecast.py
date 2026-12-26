"""
CafeQ — Exploratory Data Analysis (EDA) & 30-Day Forecasting
============================================================
Portfolio script for a BCA Data Analyst project.

What this script does:
  1. Loads CafeQ CSV data from analytics/data/ (works with both the 6-month
     synthetic demo CSVs AND real CSVs exported from the Admin Analytics tab).
  2. Performs data quality checks (missing values, duplicates, valid orders, IQR outliers).
  3. Cleans overlapping menu categories (14 -> 10 clean groups, matching SQL).
  4. Generates 6 presentation-ready charts into analytics/outputs/:
       - 01_daily_revenue_trend.png
       - 02_weekday_hour_heatmap.png
       - 03_top_items_and_categories.png
       - 04_customer_rfm_segments.png
       - 05_cancellations_noshows.png
       - 06_30day_forecast.png
  5. Compares two explainable time-series baselines on a 30-day holdout test set:
       - Model A: Naive 7-day moving average
       - Model B: Linear trend x Day-of-week seasonality index
     Reports honest MAE, RMSE, and MAPE (%) and saves a 30-day forecast CSV.

How to run:
  pip install -r analytics/requirements.txt
  python analytics/cafeq_eda_and_forecast.py
"""

from pathlib import Path
import numpy as np
import pandas as pd
import matplotlib.pyplot as plt
import seaborn as sns
from sklearn.metrics import mean_absolute_error, root_mean_squared_error

# ─── Configuration ────────────────────────────────────────────────────────────
BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
OUTPUT_DIR = BASE_DIR / "outputs"
OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

BOOKINGS_CSV = DATA_DIR / "demo_bookings.csv"
ITEMS_CSV = DATA_DIR / "demo_order_items.csv"
MENU_CSV = DATA_DIR / "demo_menu_items.csv"

INVALID_STATUSES = {"cancelled", "no_show", "expired", "pending_payment"}
HOLDOUT_DAYS = 30
FORECAST_DAYS = 30

# Matches public.menu_category_map in Supabase and MENU_CATEGORY_MAP in TypeScript
MENU_CATEGORY_MAP = {
    "Hot Beverages": "Hot Beverages",
    "Coffee & Drinks": "Hot Beverages",
    "Cold Beverages": "Cold Beverages",
    "Mocktails": "Mocktails",
    "Cocktails (18+)": "Cocktails (18+)",
    "Momos (6 pcs)": "Momos",
    "Starters & Snacks": "Starters & Snacks",
    "Bites & Sides": "Starters & Snacks",
    "Burgers & Sandwiches": "Burgers & Sandwiches",
    "Pizza & Pasta": "Pizza & Pasta",
    "Artisanal Mains": "Mains & Bowls",
    "Fresh & Bowls": "Mains & Bowls",
    "Desserts": "Desserts & Bakery",
    "Bakery & Desserts": "Desserts & Bakery",
}

DAY_ORDER = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

# Clean visual theme (CafeQ warm amber on clean dark/light readable style)
sns.set_theme(style="whitegrid")
AMBER = "#D97706"
EMERALD = "#059669"
BLUE = "#2563EB"
ROSE = "#E11D48"
SLATE = "#475569"


def load_data() -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """Load bookings, flattened order items, and menu catalog CSVs."""
    bookings = pd.read_csv(BOOKINGS_CSV)
    items = pd.read_csv(ITEMS_CSV)
    menu = pd.read_csv(MENU_CSV) if MENU_CSV.exists() else pd.DataFrame()

    bookings["date"] = pd.to_datetime(bookings["date"])
    bookings["total"] = pd.to_numeric(bookings["total"], errors="coerce").fillna(0.0)
    bookings["party"] = pd.to_numeric(bookings["party"], errors="coerce").fillna(1).astype(int)
    bookings["hour"] = bookings["time"].astype(str).str.split(":").str[0].astype(int)
    bookings["day_name"] = bookings["date"].dt.day_name().str[:3]
    bookings["is_valid_order"] = ~bookings["status"].str.lower().isin(INVALID_STATUSES)
    bookings["net_revenue"] = np.where(bookings["is_valid_order"], bookings["total"], 0.0)

    # Normalize customer phone to last 10 digits for repeat-purchase / RFM analysis
    bookings["customer_key"] = (
        bookings["customer_phone"].astype(str).str.replace(r"\D", "", regex=True).str[-10:]
    )

    items["date"] = pd.to_datetime(items["date"])
    items["qty"] = pd.to_numeric(items["qty"], errors="coerce").fillna(1).astype(int)
    items["unit_price_at_sale"] = pd.to_numeric(items["unit_price_at_sale"], errors="coerce").fillna(0.0)
    items["line_revenue"] = pd.to_numeric(items["line_revenue"], errors="coerce").fillna(0.0)
    items["clean_category"] = items["category"].map(MENU_CATEGORY_MAP).fillna(items["category"])
    items["is_valid_line"] = (
        ~items["booking_status"].str.lower().isin(INVALID_STATUSES)
        & (items["item_status"].astype(str).str.upper() != "CANCELLED")
    )

    return bookings, items, menu


def run_data_quality_audit(bookings: pd.DataFrame, items: pd.DataFrame) -> dict:
    """Check duplicates, nulls, and IQR outliers on valid order totals."""
    dup_codes = int(bookings["code"].duplicated().sum())
    missing_phone = int(bookings["customer_phone"].isna().sum())
    valid_totals = bookings.loc[bookings["is_valid_order"], "total"]

    q1, q3 = valid_totals.quantile([0.25, 0.75])
    iqr = q3 - q1
    upper_fence = q3 + 1.5 * iqr
    outliers = int((valid_totals > upper_fence).sum())

    audit = {
        "rows_bookings": len(bookings),
        "rows_items": len(items),
        "date_min": bookings["date"].min().strftime("%Y-%m-%d"),
        "date_max": bookings["date"].max().strftime("%Y-%m-%d"),
        "duplicate_codes": dup_codes,
        "missing_phones": missing_phone,
        "iqr_upper_fence": round(float(upper_fence), 2),
        "high_value_outliers": outliers,
        "is_demo_rows": int(bookings["is_demo"].astype(str).str.lower().eq("true").sum()),
    }
    print("\n=== DATA QUALITY AUDIT ===")
    for k, v in audit.items():
        print(f"  {k}: {v}")
    return audit


def plot_daily_revenue(bookings: pd.DataFrame) -> pd.DataFrame:
    """Build daily series & plot daily revenue with 7-day and 30-day rolling averages."""
    daily = (
        bookings.groupby("date", as_index=False)
        .agg(
            total_bookings=("code", "count"),
            valid_orders=("is_valid_order", "sum"),
            net_revenue=("net_revenue", "sum"),
        )
        .sort_values("date")
    )
    # Reindex to fill any zero-order days so rolling averages are exact
    full_range = pd.date_range(daily["date"].min(), daily["date"].max(), freq="D")
    daily = daily.set_index("date").reindex(full_range, fill_value=0).reset_index()
    daily = daily.rename(columns={"index": "date"})
    daily["ma_7d"] = daily["net_revenue"].rolling(7, min_periods=1).mean()
    daily["ma_30d"] = daily["net_revenue"].rolling(30, min_periods=1).mean()

    fig, ax = plt.subplots(figsize=(12, 5))
    ax.plot(daily["date"], daily["net_revenue"], color="#FCD34D", alpha=0.65, linewidth=1, label="Daily Net Revenue")
    ax.plot(daily["date"], daily["ma_7d"], color=AMBER, linewidth=2.2, label="7-Day Moving Avg")
    ax.plot(daily["date"], daily["ma_30d"], color=BLUE, linewidth=2.2, linestyle="--", label="30-Day Trend")
    ax.set_title("CafeQ Daily Net Revenue (Valid Orders, INR) — 6 Months", fontsize=13, fontweight="bold")
    ax.set_ylabel("Net Revenue (INR)")
    ax.set_xlabel("Date")
    ax.legend(frameon=True)
    fig.tight_layout()
    fig.savefig(OUTPUT_DIR / "01_daily_revenue_trend.png", dpi=150)
    plt.close(fig)
    return daily


def plot_weekday_hour_heatmap(bookings: pd.DataFrame) -> None:
    """Seaborn heatmap showing peak booking demand by weekday x hour (IST)."""
    pivot = (
        bookings.pivot_table(index="day_name", columns="hour", values="code", aggfunc="count", fill_value=0)
        .reindex(DAY_ORDER)
    )
    fig, ax = plt.subplots(figsize=(12, 4.8))
    sns.heatmap(pivot, annot=True, fmt="d", cmap="YlOrBr", linewidths=0.5, ax=ax, cbar_kws={"label": "Bookings"})
    ax.set_title("CafeQ Peak Demand Heatmap (Weekday × Hour IST)", fontsize=13, fontweight="bold")
    ax.set_xlabel("Hour of Day (IST)")
    ax.set_ylabel("Day of Week")
    fig.tight_layout()
    fig.savefig(OUTPUT_DIR / "02_weekday_hour_heatmap.png", dpi=150)
    plt.close(fig)


def plot_top_items_and_categories(items: pd.DataFrame, menu: pd.DataFrame) -> None:
    """Side-by-side Top 10 items by revenue & clean category share (plus Pareto summary)."""
    valid_items = items[items["is_valid_line"]].copy()
    if not menu.empty and "estimated_cost_price" in menu.columns:
        valid_items = valid_items.merge(
            menu[["id", "estimated_cost_price"]], left_on="item_id", right_on="id", how="left"
        )
        valid_items["est_profit"] = valid_items["line_revenue"] - (
            valid_items["qty"] * valid_items["estimated_cost_price"].fillna(0)
        )

    top_items = (
        valid_items.groupby("item_name", as_index=False)["line_revenue"]
        .sum()
        .sort_values("line_revenue", ascending=False)
        .head(10)
        .sort_values("line_revenue", ascending=True)
    )
    cat_rev = (
        valid_items.groupby("clean_category", as_index=False)["line_revenue"]
        .sum()
        .sort_values("line_revenue", ascending=True)
    )

    fig, axes = plt.subplots(1, 2, figsize=(14, 5.5))
    axes[0].barh(top_items["item_name"], top_items["line_revenue"], color=AMBER)
    axes[0].set_title("Top 10 Menu Items by Revenue (INR)", fontweight="bold")
    axes[0].set_xlabel("Revenue (INR)")

    axes[1].barh(cat_rev["clean_category"], cat_rev["line_revenue"], color=BLUE)
    axes[1].set_title("Revenue by Clean Category (10 Groups)", fontweight="bold")
    axes[1].set_xlabel("Revenue (INR)")

    fig.tight_layout()
    fig.savefig(OUTPUT_DIR / "03_top_items_and_categories.png", dpi=150)
    plt.close(fig)


def build_and_plot_rfm(bookings: pd.DataFrame) -> pd.DataFrame:
    """Compute Recency, Frequency, Monetary segmentation (matching SQL v_customer_rfm)."""
    valid = bookings[bookings["is_valid_order"] & (bookings["customer_key"].str.len() > 0)]
    as_of = valid["date"].max()

    rfm = valid.groupby("customer_key", as_index=False).agg(
        customer_name=("customer_name", "last"),
        last_order=("date", "max"),
        frequency=("code", "count"),
        monetary=("net_revenue", "sum"),
    )
    rfm["recency_days"] = (as_of - rfm["last_order"]).dt.days

    def segment(row):
        f, r = row["frequency"], row["recency_days"]
        if f >= 5 and r <= 21:
            return "Champions"
        if f >= 3 and r <= 45:
            return "Loyal"
        if f == 2 and r <= 45:
            return "Potential Loyalist"
        if f == 1 and r <= 30:
            return "New"
        if f >= 2 and 45 < r <= 90:
            return "At Risk"
        if r > 90:
            return "Lost"
        return "Hibernating"

    rfm["segment"] = rfm.apply(segment, axis=1)
    seg_summary = (
        rfm.groupby("segment", as_index=False)
        .agg(customers=("customer_key", "count"), revenue=("monetary", "sum"))
        .sort_values("revenue", ascending=False)
    )

    fig, axes = plt.subplots(1, 2, figsize=(13, 4.8))
    sns.barplot(data=seg_summary, x="segment", y="customers", color=BLUE, ax=axes[0])
    axes[0].set_title("Customers per RFM Segment", fontweight="bold")
    axes[0].tick_params(axis="x", rotation=30)

    sns.barplot(data=seg_summary, x="segment", y="revenue", color=AMBER, ax=axes[1])
    axes[1].set_title("Revenue per RFM Segment (INR)", fontweight="bold")
    axes[1].tick_params(axis="x", rotation=30)

    fig.tight_layout()
    fig.savefig(OUTPUT_DIR / "04_customer_rfm_segments.png", dpi=150)
    plt.close(fig)
    return rfm


def plot_cancellations_and_noshows(bookings: pd.DataFrame) -> pd.DataFrame:
    """Compare Prepaid vs Pay at Cafe drop-off rates + top cancellation reasons."""
    df = bookings.copy()
    df["payment_group"] = np.where(
        df["payment_method"] == "pay_on_arrival",
        "Pay at Cafe\n(Unpaid)",
        "Prepaid\n(Online / UPI)",
    )
    commit = df.groupby("payment_group", as_index=False).agg(
        total=("code", "count"),
        cancelled=("status", lambda s: (s == "cancelled").sum()),
        no_show=("status", lambda s: (s == "no_show").sum()),
    )
    commit["cancel_pct"] = 100 * commit["cancelled"] / commit["total"]
    commit["no_show_pct"] = 100 * commit["no_show"] / commit["total"]

    reasons = (
        df[df["status"] == "cancelled"]["cancellation_reason"]
        .fillna("Not specified")
        .replace("", "Not specified")
        .value_counts()
        .reset_index()
    )
    reasons.columns = ["reason", "count"]

    fig, axes = plt.subplots(1, 2, figsize=(13, 4.8))
    x = np.arange(len(commit))
    width = 0.35
    axes[0].bar(x - width / 2, commit["cancel_pct"], width, label="Cancelled %", color=ROSE)
    axes[0].bar(x + width / 2, commit["no_show_pct"], width, label="No-show %", color=AMBER)
    axes[0].set_xticks(x)
    axes[0].set_xticklabels(commit["payment_group"])
    axes[0].set_ylabel("Rate (%)")
    axes[0].set_title("Drop-Off Rate: Prepaid vs Pay at Cafe\n(Correlation only, not proven causation)", fontweight="bold")
    axes[0].legend()

    sns.barplot(data=reasons.sort_values("count"), y="reason", x="count", color=ROSE, ax=axes[1])
    axes[1].set_title("Top Cancellation Reasons", fontweight="bold")
    axes[1].set_xlabel("Cancelled Bookings")

    fig.tight_layout()
    fig.savefig(OUTPUT_DIR / "05_cancellations_noshows.png", dpi=150)
    plt.close(fig)
    return commit


def mape_pct(y_true: np.ndarray, y_pred: np.ndarray) -> float:
    """Mean Absolute Percentage Error (ignoring zero days safely)."""
    mask = y_true > 0
    if not mask.any():
        return 0.0
    return float(np.mean(np.abs((y_true[mask] - y_pred[mask]) / y_true[mask])) * 100.0)


def fit_seasonal_trend(train_df: pd.DataFrame, target_col: str, future_dates: pd.DatetimeIndex) -> np.ndarray:
    """
    Explainable Model B: Linear trend x Day-of-week multiplicative seasonality.
    Easy to explain in an interview and captures both growth + weekend spikes!
    """
    t = np.arange(len(train_df))
    y = train_df[target_col].values.astype(float)
    slope, intercept = np.polyfit(t, y, 1)
    trend_train = np.maximum(1.0, intercept + slope * t)

    # Multiplicative day-of-week seasonal index
    dow_train = train_df["date"].dt.dayofweek.values
    ratios = y / trend_train
    seasonal_idx = {}
    for d in range(7):
        vals = ratios[dow_train == d]
        seasonal_idx[d] = float(np.mean(vals)) if len(vals) > 0 else 1.0

    # Normalize so average index = 1.0
    avg_idx = np.mean(list(seasonal_idx.values()))
    seasonal_idx = {k: v / avg_idx for k, v in seasonal_idx.items()}

    t_future = np.arange(len(train_df), len(train_df) + len(future_dates))
    trend_future = np.maximum(0.0, intercept + slope * t_future)
    season_future = np.array([seasonal_idx[d] for d in future_dates.dayofweek])
    return np.maximum(0.0, trend_future * season_future)


def run_forecasting(daily: pd.DataFrame) -> dict:
    """Evaluate 2 baselines on last 30 days, pick the winner, forecast next 30 days."""
    train = daily.iloc[:-HOLDOUT_DAYS].copy()
    test = daily.iloc[-HOLDOUT_DAYS:].copy()
    y_test = test["net_revenue"].values

    # Model A: Naive 7-day moving average
    naive_pred = np.full(len(test), train["net_revenue"].tail(7).mean())
    mae_a = mean_absolute_error(y_test, naive_pred)
    rmse_a = root_mean_squared_error(y_test, naive_pred)
    mape_a = mape_pct(y_test, naive_pred)

    # Model B: Linear trend x Day-of-week seasonality
    seas_pred = fit_seasonal_trend(train, "net_revenue", pd.DatetimeIndex(test["date"]))
    mae_b = mean_absolute_error(y_test, seas_pred)
    rmse_b = root_mean_squared_error(y_test, seas_pred)
    mape_b = mape_pct(y_test, seas_pred)

    winner = "Seasonal Trend" if mae_b <= mae_a else "Naive 7d MA"

    # Re-fit on full 180 days to forecast next 30 days
    future_dates = pd.date_range(daily["date"].max() + pd.Timedelta(days=1), periods=FORECAST_DAYS, freq="D")
    rev_forecast = fit_seasonal_trend(daily, "net_revenue", future_dates)
    ord_forecast = fit_seasonal_trend(daily, "valid_orders", future_dates)

    # Simple +/- 1 MAE prediction band from holdout test errors
    band = mae_b if winner == "Seasonal Trend" else mae_a
    forecast_df = pd.DataFrame({
        "date": future_dates.strftime("%Y-%m-%d"),
        "day_name": future_dates.day_name().str[:3],
        "forecast_revenue_inr": np.round(rev_forecast, 2),
        "revenue_low_inr": np.round(np.maximum(0, rev_forecast - band), 2),
        "revenue_high_inr": np.round(rev_forecast + band, 2),
        "forecast_valid_orders": np.round(ord_forecast, 1),
    })
    forecast_df.to_csv(OUTPUT_DIR / "forecast_next_30_days.csv", index=False)

    # Plot holdout vs forecast
    fig, ax = plt.subplots(figsize=(12, 5))
    ax.plot(daily["date"].tail(75), daily["net_revenue"].tail(75), color=SLATE, alpha=0.6, label="Actual Revenue")
    ax.plot(test["date"], seas_pred, color=BLUE, linestyle="--", linewidth=2, label=f"Holdout Seasonal Pred (MAPE {mape_b:.1f}%)")
    ax.plot(future_dates, rev_forecast, color=EMERALD, linewidth=2.3, label="Next 30-Day Forecast")
    ax.fill_between(
        future_dates,
        np.maximum(0, rev_forecast - band),
        rev_forecast + band,
        color=EMERALD,
        alpha=0.15,
        label=f"±1 MAE Band (±₹{band:,.0f})",
    )
    ax.set_title("CafeQ Revenue Forecast — Holdout Validation & Next 30 Days", fontsize=13, fontweight="bold")
    ax.set_ylabel("Daily Net Revenue (INR)")
    ax.set_xlabel("Date")
    ax.legend(frameon=True)
    fig.tight_layout()
    fig.savefig(OUTPUT_DIR / "06_30day_forecast.png", dpi=150)
    plt.close(fig)

    metrics = {
        "naive_mae": round(float(mae_a), 2),
        "naive_rmse": round(float(rmse_a), 2),
        "naive_mape_pct": round(float(mape_a), 2),
        "seasonal_mae": round(float(mae_b), 2),
        "seasonal_rmse": round(float(rmse_b), 2),
        "seasonal_mape_pct": round(float(mape_b), 2),
        "winner": winner,
        "forecast_30d_total_inr": round(float(rev_forecast.sum()), 2),
        "forecast_30d_orders": round(float(ord_forecast.sum()), 1),
    }
    print("\n=== FORECAST HOLDOUT EVALUATION (Last 30 Days) ===")
    for k, v in metrics.items():
        print(f"  {k}: {v}")
    return metrics


def write_summary(audit: dict, bookings: pd.DataFrame, rfm: pd.DataFrame, commit: pd.DataFrame, fc: dict) -> None:
    """Save a crisp Markdown report you can paste straight into your README / presentation."""
    valid = bookings[bookings["is_valid_order"]]
    net_rev = float(valid["net_revenue"].sum())
    aov = net_rev / len(valid) if len(valid) else 0
    repeat_pct = 100.0 * (rfm["frequency"] >= 2).mean() if len(rfm) else 0

    lines = [
        "# CafeQ Python EDA & Forecasting Summary",
        "",
        "> **Note:** If generated from `demo_bookings.csv`, these metrics represent **synthetic demo data**.",
        "",
        f"- **Date Range:** `{audit['date_min']}` → `{audit['date_max']}` ({audit['rows_bookings']} bookings, {audit['rows_items']} line items)",
        f"- **Net Revenue (valid orders):** ₹{net_rev:,.2f}",
        f"- **Average Order Value (AOV):** ₹{aov:,.2f}",
        f"- **Unique Customers / Repeat Rate:** {len(rfm)} customers ({repeat_pct:.1f}% repeat)",
        f"- **Data Quality:** {audit['duplicate_codes']} duplicate codes, {audit['missing_phones']} missing phones, {audit['high_value_outliers']} IQR high-value outliers (>₹{audit['iqr_upper_fence']:,.2f})",
        "",
        "## Holdout Forecast Comparison (Last 30 Days)",
        "| Model | MAE (INR) | RMSE (INR) | MAPE (%) |",
        "|---|---:|---:|---:|",
        f"| Naive 7-Day Moving Average | ₹{fc['naive_mae']:,.2f} | ₹{fc['naive_rmse']:,.2f} | {fc['naive_mape_pct']:.2f}% |",
        f"| Linear Trend × Day-of-Week Seasonality | ₹{fc['seasonal_mae']:,.2f} | ₹{fc['seasonal_rmse']:,.2f} | {fc['seasonal_mape_pct']:.2f}% |",
        "",
        f"**Selected model:** {fc['winner']} — projecting **₹{fc['forecast_30d_total_inr']:,.2f}** across **~{fc['forecast_30d_orders']:.0f} valid orders** over the next 30 days.",
        "",
        "## Generated Artifacts",
        "- `01_daily_revenue_trend.png`",
        "- `02_weekday_hour_heatmap.png`",
        "- `03_top_items_and_categories.png`",
        "- `04_customer_rfm_segments.png`",
        "- `05_cancellations_noshows.png`",
        "- `06_30day_forecast.png`",
        "- `forecast_next_30_days.csv`",
        "",
        "## Limitations",
        "- Forecasts assume no sudden holidays, festivals, pricing changes, or supply disruptions.",
        "- Prepaid vs Pay at Cafe drop-off comparison shows **correlation**, not proven causation.",
    ]
    (OUTPUT_DIR / "eda_summary.md").write_text("\n".join(lines), encoding="utf-8")


def main() -> None:
    print("☕ Running CafeQ Python EDA & Forecasting...")
    bookings, items, menu = load_data()
    audit = run_data_quality_audit(bookings, items)
    daily = plot_daily_revenue(bookings)
    plot_weekday_hour_heatmap(bookings)
    plot_top_items_and_categories(items, menu)
    rfm = build_and_plot_rfm(bookings)
    commit = plot_cancellations_and_noshows(bookings)
    fc = run_forecasting(daily)
    write_summary(audit, bookings, rfm, commit, fc)
    print(f"\n✅ Done! All charts, forecast CSV, and summary saved to: {OUTPUT_DIR}")


if __name__ == "__main__":
    main()
