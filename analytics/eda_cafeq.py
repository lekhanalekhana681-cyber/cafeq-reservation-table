"""
CafeQ Exploratory Data Analysis (EDA)
---------------------------------------------------------------------------
Reads the 6-month synthetic CSV exports from analytics/data/ (Asia/Kolkata),
enforces realized-revenue filtering (completed/billed ONLY), performs data
quality checks, and exports publication-ready charts + summary CSVs into
analytics/outputs/.

NOTE: Every dataset in analytics/data/ is synthetic demo data (is_synthetic=True).
Menu COGS values are synthetic estimates, not actual recipe costs.
"""

from pathlib import Path
import numpy as np
import pandas as pd
import matplotlib.pyplot as plt
import seaborn as sns
from sklearn.preprocessing import StandardScaler
from sklearn.cluster import KMeans

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
OUT_DIR = BASE_DIR / "outputs"
OUT_DIR.mkdir(parents=True, exist_ok=True)

# Match CafeQ warm espresso/clay/sage aesthetic
sns.set_theme(style="whitegrid")
ESPRESSO = "#3B2618"
CLAY = "#B86B35"
SAGE = "#6E8565"
CREAM = "#F8F3EC"
MUTED_RED = "#B24C4C"


def load_data():
    bookings = pd.read_csv(DATA_DIR / "bookings.csv", parse_dates=["reservation_date_ist"])
    items = pd.read_csv(DATA_DIR / "order_items.csv", parse_dates=["order_date_ist"])
    funnel = pd.read_csv(DATA_DIR / "funnel_events.csv")
    menu_costs = pd.read_csv(DATA_DIR / "menu_costs_estimated.csv")
    return bookings, items, funnel, menu_costs


def print_data_quality(bookings: pd.DataFrame, items: pd.DataFrame):
    print("\n=== 1. DATA QUALITY AUDIT ===")
    print(f"Bookings rows: {len(bookings):,} | Date range: {bookings['reservation_date_ist'].min().date()} -> {bookings['reservation_date_ist'].max().date()} (IST)")
    print(f"Order items rows: {len(items):,} | Synthetic rows %: {bookings['is_synthetic'].mean() * 100:.1f}%")
    print(f"Duplicate booking codes: {bookings['booking_code'].duplicated().sum()}")
    print(f"Missing customer_id: {bookings['customer_id'].isna().sum()}")
    print("Status breakdown:")
    print(bookings["booking_status"].value_counts().to_string())


def headline_kpis(bookings: pd.DataFrame, funnel: pd.DataFrame):
    print("\n=== 2. HEADLINE KPIs (SYNTHETIC DEMO DATA, IST) ===")
    realized = bookings[bookings["is_realized_revenue"] == True]
    total_rev = realized["revenue_inr"].sum()
    net_food = realized["net_food_revenue_inr"].sum()
    gross_profit = realized["gross_profit_inr"].sum()
    aov = total_rev / len(realized) if len(realized) else 0
    cancel_rate = (bookings["booking_status"] == "cancelled").mean() * 100
    noshow_rate = (bookings["booking_status"] == "no_show").mean() * 100
    lost_val = bookings[bookings["booking_status"].isin(["cancelled", "no_show"])]["gross_order_value_inr"].sum()

    visits = realized.groupby("customer_id").size()
    repeat_pct = (visits >= 2).mean() * 100 if len(visits) else 0

    started = funnel[funnel["event_name"] == "form_started"]["session_id"].nunique()
    submitted = funnel[funnel["event_name"] == "booking_submitted"]["session_id"].nunique()
    conv_pct = submitted / started * 100 if started else 0

    print(f"Realized Revenue (completed/billed only): INR {total_rev:,.2f}")
    print(f"Estimated Gross Profit (synthetic COGS):  INR {gross_profit:,.2f} ({gross_profit / net_food * 100:.1f}% margin)")
    print(f"Average Order Value (AOV):                INR {aov:,.2f}")
    print(f"Cancellation Rate: {cancel_rate:.2f}% | No-Show Rate: {noshow_rate:.2f}%")
    print(f"Unrealized Value (cancel + no-show):      INR {lost_val:,.2f}")
    print(f"Returning Customer Rate:                  {repeat_pct:.1f}%")
    print(f"Booking Form Conversion:                  {conv_pct:.1f}% ({submitted:,}/{started:,} sessions)")


def plot_monthly_revenue(bookings: pd.DataFrame):
    realized = bookings[bookings["is_realized_revenue"] == True].copy()
    realized["year_month"] = realized["reservation_date_ist"].dt.to_period("M").astype(str)
    monthly = realized.groupby("year_month", as_index=False).agg(
        revenue_inr=("revenue_inr", "sum"),
        profit_inr=("gross_profit_inr", "sum"),
        orders=("booking_code", "count"),
    )
    monthly["mom_growth_pct"] = monthly["revenue_inr"].pct_change() * 100
    monthly.to_csv(OUT_DIR / "monthly_revenue_summary.csv", index=False, encoding="utf-8-sig")

    fig, ax1 = plt.subplots(figsize=(9, 4.8))
    ax1.bar(monthly["year_month"], monthly["revenue_inr"] / 1000, color=CLAY, alpha=0.88, label="Revenue (₹k)")
    ax1.plot(monthly["year_month"], monthly["profit_inr"] / 1000, color=ESPRESSO, marker="o", linewidth=2.2, label="Est. Gross Profit (₹k)")
    ax1.set_title("CafeQ Monthly Realized Revenue & Est. Profit (Synthetic Data, IST)", fontweight="bold", color=ESPRESSO)
    ax1.set_ylabel("INR (Thousands)")
    ax1.legend()
    plt.tight_layout()
    plt.savefig(OUT_DIR / "01_monthly_revenue_profit.png", dpi=150)
    plt.close()


def plot_heatmap(bookings: pd.DataFrame):
    realized = bookings[bookings["is_realized_revenue"] == True]
    pivot = realized.pivot_table(
        index="weekday_num", columns="slot_hour_ist", values="booking_code", aggfunc="count", fill_value=0
    )
    pivot.index = pivot.index.map({1: "Mon", 2: "Tue", 3: "Wed", 4: "Thu", 5: "Fri", 6: "Sat", 7: "Sun"})

    plt.figure(figsize=(11, 4.5))
    sns.heatmap(pivot, annot=True, fmt="d", cmap="YlOrBr", cbar_kws={"label": "Completed Orders"})
    plt.title("CafeQ Demand Heatmap — Weekday × Hour (Asia/Kolkata, Synthetic)", fontweight="bold", color=ESPRESSO)
    plt.xlabel("Hour of Day (IST)")
    plt.ylabel("")
    plt.tight_layout()
    plt.savefig(OUT_DIR / "02_weekday_hour_heatmap.png", dpi=150)
    plt.close()


def plot_category_profit(items: pd.DataFrame):
    realized = items[items["is_realized_revenue"] == True]
    cat = realized.groupby("category_name", as_index=False).agg(
        units=("quantity", "sum"),
        revenue=("line_revenue_inr", "sum"),
        profit=("line_profit_inr", "sum"),
    )
    cat["margin_pct"] = (cat["profit"] / cat["revenue"]) * 100
    cat = cat.sort_values("profit", ascending=True)
    cat.to_csv(OUT_DIR / "category_profit_summary.csv", index=False, encoding="utf-8-sig")

    plt.figure(figsize=(9.5, 5.8))
    plt.barh(cat["category_name"], cat["profit"] / 1000, color=SAGE)
    for i, (_, row) in enumerate(cat.iterrows()):
        plt.text(row["profit"] / 1000 + 0.5, i, f"₹{row['profit']/1000:.1f}k ({row['margin_pct']:.0f}%)", va="center", fontsize=8)
    plt.title("Estimated Gross Profit by Category (Synthetic COGS Estimates)", fontweight="bold", color=ESPRESSO)
    plt.xlabel("Estimated Gross Profit (₹ Thousands)")
    plt.tight_layout()
    plt.savefig(OUT_DIR / "03_category_profit_margin.png", dpi=150)
    plt.close()


def rfm_and_kmeans(bookings: pd.DataFrame):
    realized = bookings[(bookings["is_realized_revenue"] == True) & bookings["customer_id"].notna()]
    as_of = realized["reservation_date_ist"].max()
    rfm = realized.groupby("customer_id", as_index=False).agg(
        last_visit=("reservation_date_ist", "max"),
        frequency=("booking_code", "count"),
        monetary=("revenue_inr", "sum"),
    )
    rfm["recency_days"] = (as_of - rfm["last_visit"]).dt.days

    # Rule-based 1-5 scores
    rfm["r_score"] = pd.qcut(rfm["recency_days"].rank(method="first"), 5, labels=[5, 4, 3, 2, 1]).astype(int)
    rfm["f_score"] = pd.qcut(rfm["frequency"].rank(method="first"), 5, labels=[1, 2, 3, 4, 5]).astype(int)
    rfm["m_score"] = pd.qcut(rfm["monetary"].rank(method="first"), 5, labels=[1, 2, 3, 4, 5]).astype(int)

    def label_seg(row):
        if row.r_score >= 4 and row.f_score >= 4 and row.m_score >= 4:
            return "Champions"
        if row.f_score >= 4 and row.r_score >= 3:
            return "Loyal Regulars"
        if row.r_score >= 4 and row.f_score == 1:
            return "New Customers"
        if row.r_score >= 3 and row.f_score >= 2:
            return "Potential Loyalists"
        if row.r_score <= 2 and row.f_score >= 3:
            return "At Risk"
        if row.r_score <= 2 and row.f_score <= 2:
            return "Hibernating"
        return "Needs Attention"

    rfm["rfm_segment"] = rfm.apply(label_seg, axis=1)

    # K-Means clustering comparison (4 clusters on scaled R, F, M)
    scaler = StandardScaler()
    scaled = scaler.fit_transform(rfm[["recency_days", "frequency", "monetary"]])
    km = KMeans(n_clusters=4, random_state=42, n_init=10)
    rfm["kmeans_cluster"] = km.fit_predict(scaled)
    rfm.to_csv(OUT_DIR / "customer_rfm_segments.csv", index=False, encoding="utf-8-sig")

    seg = rfm.groupby("rfm_segment", as_index=False)["monetary"].sum().sort_values("monetary", ascending=False)
    plt.figure(figsize=(8.8, 4.6))
    plt.bar(seg["rfm_segment"], seg["monetary"] / 1000, color=[ESPRESSO, CLAY, SAGE, "#8D7B68", MUTED_RED, "#A69B8D", "#C8A97E"][:len(seg)])
    plt.xticks(rotation=25, ha="right")
    plt.ylabel("Realized Revenue (₹ Thousands)")
    plt.title("Revenue Contribution by RFM Customer Segment (Synthetic Data)", fontweight="bold", color=ESPRESSO)
    plt.tight_layout()
    plt.savefig(OUT_DIR / "04_rfm_segment_revenue.png", dpi=150)
    plt.close()

    print("\n=== 3. RFM SEGMENT SUMMARY ===")
    print(rfm.groupby("rfm_segment").agg(customers=("customer_id", "count"), avg_spend=("monetary", "mean"), total_rev=("monetary", "sum")).round(1).sort_values("total_rev", ascending=False).to_string())


def plot_cohorts(bookings: pd.DataFrame):
    realized = bookings[(bookings["is_realized_revenue"] == True) & bookings["customer_id"].notna()].copy()
    realized["order_month"] = realized["reservation_date_ist"].dt.to_period("M")
    first_month = realized.groupby("customer_id")["order_month"].min().rename("cohort_month")
    realized = realized.join(first_month, on="customer_id")
    realized["month_number"] = (realized["order_month"] - realized["cohort_month"]).apply(lambda p: p.n)

    cohort_counts = realized.groupby(["cohort_month", "month_number"])["customer_id"].nunique().unstack(fill_value=0)
    cohort_sizes = cohort_counts[0]
    retention = cohort_counts.divide(cohort_sizes, axis=0) * 100
    retention.round(1).to_csv(OUT_DIR / "cohort_retention_matrix.csv", encoding="utf-8-sig")

    plt.figure(figsize=(8.5, 4.5))
    sns.heatmap(retention, annot=True, fmt=".0f", cmap="Greens", vmin=0, vmax=100, cbar_kws={"label": "Retention %"})
    plt.title("Monthly Customer Cohort Retention % (Synthetic Data, IST)", fontweight="bold", color=ESPRESSO)
    plt.xlabel("Months Since First Completed Order")
    plt.ylabel("Acquisition Cohort")
    plt.tight_layout()
    plt.savefig(OUT_DIR / "05_cohort_retention.png", dpi=150)
    plt.close()


def main():
    bookings, items, funnel, _ = load_data()
    print_data_quality(bookings, items)
    headline_kpis(bookings, funnel)
    plot_monthly_revenue(bookings)
    plot_heatmap(bookings)
    plot_category_profit(items)
    rfm_and_kmeans(bookings)
    plot_cohorts(bookings)
    print(f"\n✅ Saved all EDA charts & CSV summaries to: {OUT_DIR}")


if __name__ == "__main__":
    main()
