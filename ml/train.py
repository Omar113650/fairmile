"""Cleans the Kaggle data, compares three regression models and saves the best one for the API.

Run from the project root:  python ml/train.py
Writes backend/artifacts/{model.joblib, meta.json, listings.parquet} and ml/REPORT.md.
"""
import json
import sys
import time
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.base import clone
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestRegressor
from sklearn.impute import SimpleImputer
from sklearn.inspection import permutation_importance
from sklearn.linear_model import LinearRegression
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import KFold, RandomizedSearchCV, cross_val_predict, train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler, TargetEncoder
from xgboost import XGBRegressor

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from app.features import FEATURES, LABELS, NUMERIC, ONE_HOT, TARGET_ENCODED, clean_raw, make_features  # noqa: E402

ART = ROOT / "backend" / "artifacts"
SEED = 42


def preprocessor():
    return ColumnTransformer([
        ("te", TargetEncoder(target_type="continuous", cv=KFold(5, shuffle=True, random_state=SEED)), TARGET_ENCODED),
        ("oh", OneHotEncoder(handle_unknown="infrequent_if_exist", min_frequency=20, sparse_output=False), ONE_HOT),
        ("num", Pipeline([("imp", SimpleImputer(strategy="median")), ("sc", StandardScaler())]), NUMERIC),
    ])


def pipe(model):
    return Pipeline([("pre", preprocessor()), ("model", model)])


def dollars(y_log_true, y_log_pred):
    t, p = np.expm1(y_log_true), np.expm1(y_log_pred)
    return {
        "mae": float(mean_absolute_error(t, p)),
        "rmse": float(np.sqrt(mean_squared_error(t, p))),
        "r2": float(r2_score(t, p)),
        "r2_log": float(r2_score(y_log_true, y_log_pred)),
        "median_pct_error": float(np.median(np.abs(p - t) / t) * 100),
    }


def main():
    t0 = time.time()
    raw = pd.read_csv(ROOT / "data" / "car_price_prediction.csv")
    cars, clean_log = clean_raw(raw)
    X, y = make_features(cars)[FEATURES], np.log1p(cars["price"])
    X_tr, X_te, y_tr, y_te = train_test_split(X, y, test_size=0.2, random_state=SEED)
    print("clean rows", len(cars), clean_log)

    candidates = {
        "Linear Regression": pipe(LinearRegression()),
        "Random Forest": pipe(RandomForestRegressor(n_estimators=400, min_samples_leaf=2, max_features=0.5, n_jobs=-1, random_state=SEED)),
        "XGBoost": pipe(XGBRegressor(n_estimators=600, learning_rate=0.05, max_depth=6, tree_method="hist", n_jobs=-1, random_state=SEED)),
    }
    results, fitted = [], {}
    for name, p in candidates.items():
        p.fit(X_tr, y_tr)
        fitted[name] = p
        results.append({"model": name, **dollars(y_te, p.predict(X_te))})
        print(name, results[-1], f"{time.time() - t0:.0f}s")

    search = RandomizedSearchCV(
        pipe(XGBRegressor(tree_method="hist", n_jobs=-1, random_state=SEED)),
        {
            "model__n_estimators": [400, 700, 1000, 1400],
            "model__learning_rate": [0.02, 0.03, 0.05, 0.08],
            "model__max_depth": [5, 6, 8, 10],
            "model__min_child_weight": [1, 3, 5, 8],
            "model__subsample": [0.7, 0.85, 1.0],
            "model__colsample_bytree": [0.5, 0.7, 0.9],
            "model__reg_lambda": [1, 3, 10],
        },
        n_iter=24, cv=3, scoring="neg_mean_absolute_error", random_state=SEED, n_jobs=1,
    )
    search.fit(X_tr, y_tr)
    best = search.best_estimator_
    pred_te = best.predict(X_te)
    results.append({"model": "XGBoost (tuned)", **dollars(y_te, pred_te)})
    print("tuned", results[-1], search.best_params_, f"{time.time() - t0:.0f}s")
    # The winner is the model that is best on most of MAE, RMSE and R²; MAE breaks a tie.
    wins = {r["model"]: 0 for r in results}
    for metric, better in [("mae", min), ("rmse", min), ("r2", max)]:
        wins[better(results, key=lambda r: r[metric])["model"]] += 1
    winner = max(results, key=lambda r: (wins[r["model"]], -r["mae"]))
    final = best if winner["model"] == "XGBoost (tuned)" else fitted[winner["model"]]

    # The fair range is the middle 60% of the model's test errors, in log space.
    resid = y_te.values - pred_te
    q_low, q_high = np.quantile(resid, [0.2, 0.8])

    test_cars = cars.loc[X_te.index]
    errors = test_cars.assign(predicted=np.expm1(pred_te))
    errors["abs_error"] = (errors["predicted"] - errors["price"]).abs()
    biggest = errors.nlargest(10, "abs_error")[["make", "model", "year", "mileage", "price", "predicted", "abs_error"]]

    imp = permutation_importance(final, X_te, y_te, n_repeats=5, random_state=SEED, scoring="r2", n_jobs=1)
    grouped = {}
    for col, v in zip(X_te.columns, imp.importances_mean):
        grouped[LABELS[col]] = grouped.get(LABELS[col], 0) + float(v)
    importance = sorted(({"feature": k, "importance": v} for k, v in grouped.items()), key=lambda d: -d["importance"])

    # Every listing gets a fair value from a model that never saw it, so deal ratings are honest.
    oof = np.expm1(cross_val_predict(clone(final), X, y, cv=5, n_jobs=1))
    listings = cars.assign(fair_value=oof.round(-1))
    ratio = listings["price"] / listings["fair_value"]
    listings["deal"] = np.where(ratio < np.exp(q_low), "great", np.where(ratio > np.exp(q_high), "high", "fair"))
    listings["deal_ratio"] = ratio

    final = clone(final).fit(X, y)
    ART.mkdir(parents=True, exist_ok=True)
    joblib.dump(final, ART / "model.joblib")
    listings.to_parquet(ART / "listings.parquet", index=False)
    meta = {
        "trained_at": time.strftime("%Y-%m-%d %H:%M"),
        "winner": winner["model"],
        "results": results,
        "best_params": {k.replace("model__", ""): v for k, v in search.best_params_.items()},
        "range_log_quantiles": [float(q_low), float(q_high)],
        "importance": importance,
        "clean_log": clean_log,
        "train_rows": int(len(X_tr)), "test_rows": int(len(X_te)),
        "biggest_errors": biggest.round(0).to_dict(orient="records"),
        "deal_counts": listings["deal"].value_counts().to_dict(),
    }
    (ART / "meta.json").write_text(json.dumps(meta, indent=2, default=float))
    write_report(meta)
    print("done", f"{time.time() - t0:.0f}s", meta["deal_counts"])


def write_report(meta):
    lines = ["# Model report", "", f"Trained {meta['trained_at']} on {meta['train_rows']:,} cars, tested on {meta['test_rows']:,} cars it never saw.", "",
             "## Cleaning", ""]
    c = meta["clean_log"]
    lines += [f"- Raw rows: {c['raw_rows']:,}",
              f"- Removed {c['raw_rows'] - c['after_duplicates']:,} duplicate listings (same car posted under different IDs)",
              f"- Removed {c['price_below_min']:,} prices under $500 and {c['price_above_max']:,} over $150,000",
              f"- Removed {c['year_below_min']:,} cars older than 1985",
              f"- Mileage of 0 km treated as missing: {c['mileage_missing']:,} cars",
              f"- Rows used: {c['clean_rows']:,}", "",
              "## Results (test set, US dollars)", "", "| Model | MAE | RMSE | R² | Median % error |", "|---|---|---|---|---|"]
    for r in meta["results"]:
        lines.append(f"| {r['model']} | ${r['mae']:,.0f} | ${r['rmse']:,.0f} | {r['r2']:.3f} | {r['median_pct_error']:.1f}% |")
    lines += ["", f"Used by the app: **{meta['winner']}**", "", "Best parameters: `" + json.dumps(meta["best_params"]) + "`", "",
              "## What matters most (permutation importance, drop in R²)", ""]
    lines += [f"- {d['feature']}: {d['importance']:.3f}" for d in meta["importance"]]
    lines += ["", "## Biggest errors", "", "| Car | Mileage | Price | Predicted |", "|---|---|---|---|"]
    for e in meta["biggest_errors"]:
        km = "—" if pd.isna(e["mileage"]) else f"{e['mileage']:,.0f} km"
        lines.append(f"| {e['year']:.0f} {e['make']} {e['model']} | {km} | ${e['price']:,.0f} | ${e['predicted']:,.0f} |")
    (ROOT / "ml" / "REPORT.md").write_text("\n".join(lines) + "\n", encoding="utf8")


if __name__ == "__main__":
    main()
