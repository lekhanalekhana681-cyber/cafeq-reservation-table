"""
CafeQ 30-Day Revenue & Bookings Forecast
---------------------------------------------------------------------------
Compares three transparent forecasting models on a 28-day holdout period:
  1. 7-Day Moving Average (simple baseline)
  2. Weekday-Seasonal Naive Average (captures Fri-Sun weekend spikes!)
  3. Holt-Winters Exponential Smoothing (additive trend + weekly seasonality)

Reports MAE, RMSE, and MAPE, picks the lowest-MAPE model, generates a
30-day forward forecast, and saves:
  - analytics/outputs/revenue_forecast_30d.csv
  - analytics/outputs/06_revenue_forecast_30d.png

NOTE: Synthetic demo data only (is_synthetic=True). Forecasts illustrate
methodology for portfolio presentation — never guarantee real-world sales.
"""

from pathlib import Path
import warnings
import numpy as np
import pandas as pd
import matplotlib.pyplot as plt
from statsmodels.tsa.holtwinters import ExponentialSmoothing

warnings.filterwarnings("ignore")

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
OUT_DIR = BASE_DIR / "outputs"
OUT_DIR.mkdir(parents=True, exist_ok=True)


def metrics(actual: np.ndarray, pred: np.ndarray):
    mae = float(np.mean(np.abs(actual - pred)))
    rmse = float(np.sqrt(np.mean((actual - pred) ** 2)))
    non_zero = actual > 0
    mape = float(np.mean(np.abs((actual[non_zero] - pred[non_zero]) / actual[non_zero])) * 100) if non_zero.any() else np.nan
    return {"MAE": round(mae, 2), "RMSE": round(rmse, 2), "MAPE_%": round(mape, 2)}


def fit_weekday_seasonal(train: pd.Series, horizon: int) -> pd.Series:
    recent = train.tail(56)  # last 8 weeks to reflect current growth level
    dow_means = recent.groupby(recent.index.dayofweek).mean()
    future_idx = pd.date_range(train.index.max() + pd.Timedelta(days=1), periods=horizon, freq="D")
    return pd.Series([dow_means.get(d.dayofweek, recent.mean()) for d in future_idx], index=future_idx)


def fit_holt_winters(train: pd.Series, horizon: int) -> pd.Series:
    model = ExponentialSmoothing(
        train.astype(float),
        trend="add",
        seasonal="add",
        seasonal_periods=7,
        initialization_method="estimated",
    ).fit(optimized=True)
    fc = model.forecast(horizon)
    return fc.clip(lower=0)


def main():
    daily = pd.read_csv(DATA_DIR / "daily_kpis.csv", parse_dates=["report_date_ist"])
    daily = daily.sort_values("report_date_ist").set_index("report_date_ist")

    # Fill any missing calendar dates with 0 realized revenue
    full_idx = pd.date_range(daily.index.min(), daily.index.max(), freq="D")
    y = daily["revenue_inr"].reindex(full_idx, fill_value=0.0)

    horizon_test = 28
    train, test = y.iloc[:-horizon_test], y.iloc[-horizon_test:]

    ma_pred = pd.Series(np.full(horizon_test, train.tail(7).mean()), index=test.index)
    wk_pred = fit_weekday_seasonal(train, horizon_test)
    hw_pred = fit_holt_winters(train, horizon_test)

    results = {
        "7-Day Moving Avg": metrics(test.values, ma_pred.values),
        "Weekday-Seasonal Avg": metrics(test.values, wk_pred.values),
        "Holt-Winters (Add, 7d)": metrics(test.values, hw_pred.values),
    }

    print("\n=== HOLDOUT BACKTEST (LAST 28 DAYS, INR) ===")
    score_df = pd.DataFrame(results).T.sort_values("MAPE_%")
    print(score_df.to_string())
    best_name = score_df.index[0]
    print(f"\nBest model by lowest MAPE: {best_name}")

    # Refit best model on full history to forecast next 30 days
    horizon_future = 30
    future_idx = pd.date_range(y.index.max() + pd.Timedelta(days=1), periods=horizon_future, freq="D")
    if best_name == "Holt-Winters (Add, 7d)":
        fc = fit_holt_winters(y, horizon_future)
        resid_std = float(np.std(test.values - hw_pred.values))
    elif best_name == "Weekday-Seasonal Avg":
        fc = fit_weekday_seasonal(y, horizon_future)
        resid_std = float(np.std(test.values - wk_pred.values))
    else:
        fc = pd.Series(np.full(horizon_future, y.tail(7).mean()), index=future_idx)
        resid_std = float(np.std(test.values - ma_pred.values))

    out = pd.DataFrame({
        "forecast_date_ist": future_idx.date,
        "weekday": future_idx.strftime("%a"),
        "model_used": best_name,
        "forecast_revenue_inr": np.round(fc.values, 2),
        "lower_80_inr": np.round(np.maximum(0, fc.values - 1.28 * resid_std), 2),
        "upper_80_inr": np.round(fc.values + 1.28 * resid_std, 2),
        "is_synthetic_basis": True,
    })
    out.to_csv(OUT_DIR / "revenue_forecast_30d.csv", index=False, encoding="utf-8-sig")

    plt.figure(figsize=(11, 5))
    recent = y.tail(60)
    plt.plot(recent.index, recent.values, color="#3B2618", linewidth=1.6, label="Actual (Synthetic Demo)")
    plt.plot(out["forecast_date_ist"], out["forecast_revenue_inr"], color="#B86B35", linewidth=2.2, label=f"30d Forecast ({best_name})")
    plt.fill_between(
        pd.to_datetime(out["forecast_date_ist"]),
        out["lower_80_inr"],
        out["upper_80_inr"],
        color="#B86B35",
        alpha=0.18,
        label="80% Prediction Interval",
    )
    plt.title("CafeQ 30-Day Daily Revenue Forecast (Asia/Kolkata, Synthetic Basis)", fontweight="bold")
    plt.ylabel("Daily Realized Revenue (INR)")
    plt.legend()
    plt.tight_layout()
    plt.savefig(OUT_DIR / "06_revenue_forecast_30d.png", dpi=150)
    plt.close()

    print(f"Projected 30-day total revenue: INR {out['forecast_revenue_inr'].sum():,.2f}")
    print(f"✅ Saved forecast CSV & chart to: {OUT_DIR}")


if __name__ == "__main__":
    main()
