"""Loads the trained model and listings once, and answers the questions the API asks of them."""
import json
from collections import Counter, defaultdict
from pathlib import Path
from statistics import median

import numpy as np
import pandas as pd
import xgboost as xgb

import joblib

from .features import FEATURES, LABELS, ONE_HOT, make_features

ART = Path(__file__).resolve().parents[1] / "artifacts"
IMG_PREFIX = "/api/static/cars/"
SUSPICIOUS_RATIO = 0.4
MILEAGE_BANDS = [(0, 50_000, "0–50k"), (50_000, 100_000, "50–100k"), (100_000, 150_000, "100–150k"),
                 (150_000, 200_000, "150–200k"), (200_000, 300_000, "200–300k"), (300_000, 10**9, "300k+")]


class Store:
    def __init__(self):
        self.model = joblib.load(ART / "model.joblib")
        self.meta = json.loads((ART / "meta.json").read_text())
        images_path = ART / "images.json"
        raw = json.loads(images_path.read_text(encoding="utf8")) if images_path.exists() else {}
        # images.json maps "Make | Model" to a list of photos (older files held a single photo).
        self.images = {k: v if isinstance(v, list) else [v] for k, v in raw.items() if v}
        cars = pd.read_parquet(ART / "listings.parquet")
        cars["make_model"] = cars["make"] + " | " + cars["model"]
        cars["title"] = cars["year"].astype(str) + " " + cars["make"] + " " + cars["model"]
        cars["search"] = (cars["make"] + " " + cars["model"]).str.lower()
        # An asking price under 40% of fair value is almost always a deposit, a monthly
        # payment or a typo, not a real bargain. Flag it so it never tops the "best deal" list.
        cars.loc[cars["deal_ratio"] < SUSPICIOUS_RATIO, "deal"] = "check"
        cars["deal_rank"] = cars["deal_ratio"] + (cars["deal"] == "check") * 100
        self.cars = cars.set_index("id", drop=False)
        self.low_q, self.high_q = self.meta["range_log_quantiles"]
        self.typical_error = next(r["mae"] for r in self.meta["results"] if r["model"] == self.meta["winner"])
        self._fallback = self._category_fallbacks()
        self.options = self._build_options()

    # ---------- photos ----------
    def _category_fallbacks(self):
        """Pools of stand-in photos per (make, body style), per make and per body style, used in that order."""
        with_photo = self.cars[self.cars["make_model"].isin(self.images.keys())]
        pool = lambda g: [(k, i) for k in g["make_model"].value_counts().index for i in range(len(self.images[k]))]
        fall = {("mc", m, c): pool(g) for (m, c), g in with_photo.groupby(["make", "category"])}
        fall.update({("m", m): pool(g) for m, g in with_photo.groupby("make")})
        fall.update({("c", c): pool(g) for c, g in with_photo.groupby("category")})
        fall["*"] = pool(with_photo)
        return fall

    def photo(self, make_model, category, seed=0):
        """A photo for this car. `seed` (the listing id) spreads different photos across listings of one model."""
        make = make_model.split(" | ")[0]
        if make_model in self.images:
            options = [(make_model, i) for i in range(len(self.images[make_model]))]
        else:
            f = self._fallback
            options = f.get(("mc", make, category)) or f.get(("m", make)) or f.get(("c", category)) or f.get("*")
        if not options:
            return None, None
        key, i = options[seed % len(options)]
        info = self.images[key][i]
        credit = {"artist": info["artist"], "license": info["license"], "source": info["source"],
                  "exact": key == make_model, "shows": key}
        return IMG_PREFIX + info["file"], credit

    # ---------- options ----------
    def _build_options(self):
        c = self.cars
        cols = ["category", "fuel", "gearbox", "drive", "doors", "engine", "cylinders"]
        groups = defaultdict(lambda: {
            "count": 0, "turbo": 0.0, "years": [],
            **{k: Counter() for k in cols},
        })
        for make, model, cat, fuel, gb, drive, doors, eng, cyl, turbo, yr in zip(
            c["make"], c["model"], c["category"], c["fuel"], c["gearbox"],
            c["drive"], c["doors"], c["engine"], c["cylinders"], c["turbo"], c["year"],
        ):
            g = groups[(make, model)]
            g["count"] += 1
            g["turbo"] += float(turbo)
            g["years"].append(int(yr))
            for k, v in zip(cols, (cat, fuel, gb, drive, doors, eng, cyl)):
                if pd.notna(v):
                    g[k][v] += 1

        by_make = defaultdict(list)
        make_counts = Counter()
        top = lambda ctr: None if not ctr else min(ctr.items(), key=lambda kv: (-kv[1], kv[0]))[0]
        for (make, model), g in groups.items():
            n = g["count"]
            make_counts[make] += n
            eng = top(g["engine"])
            cyl = top(g["cylinders"])
            yrs = g["years"]
            by_make[make].append({
                "name": model,
                "count": n,
                "defaults": {
                    "category": top(g["category"]),
                    "fuel": top(g["fuel"]),
                    "gearbox": top(g["gearbox"]),
                    "drive": top(g["drive"]),
                    "doors": top(g["doors"]),
                    "engine": float(eng if eng is not None and eng != 0 else 2.0),
                    "cylinders": int(cyl if cyl is not None and cyl != 0 else 4),
                    "turbo": bool(g["turbo"] / n > 0.5),
                    "year": int(median(yrs)),
                    "years": [min(yrs), max(yrs)],
                },
            })

        makes = [
            {"name": make, "count": cnt, "models": sorted(by_make[make], key=lambda d: -d["count"])}
            for make, cnt in make_counts.most_common()
        ]
        counts = lambda col: [k for k, _ in c[col].value_counts().items()]
        return {
            "makes": makes, "categories": counts("category"), "fuels": counts("fuel"), "gearboxes": counts("gearbox"),
            "drives": counts("drive"), "doors": counts("doors"), "wheels": counts("wheel"), "colors": counts("color"),
            "years": [int(c["year"].min()), int(c["year"].max())],
            "images": {k: IMG_PREFIX + v[0]["file"] for k, v in self.images.items()},
            "category_images": {cat: self.photo("", cat)[0] for cat in c["category"].unique()},
        }

    def known(self, make, model):
        return bool(((self.cars["make"] == make) & (self.cars["model"] == model)).any())

    # ---------- prediction ----------
    def predict(self, car: dict):
        row = pd.DataFrame([car])
        X = make_features(row)[FEATURES]
        log_pred = float(self.model.predict(X)[0])
        price = float(np.expm1(log_pred))
        out = {
            "price": round(price, -1),
            "low": round(float(np.expm1(log_pred + self.low_q)), -1),
            "high": round(float(np.expm1(log_pred + self.high_q)), -1),
            "typical_error": round(self.typical_error, -1),
            "model": self.meta["winner"],
            "factors": self._factors(X, log_pred),
        }
        out["image"], out["image_credit"] = self.photo(car["make"] + " | " + car["model"], car["category"])
        return out

    def _factors(self, X, log_pred):
        """Per-car breakdown from XGBoost's SHAP values, turned into dollars that add up to the estimate."""
        pre, est = self.model.named_steps["pre"], self.model.named_steps["model"]
        if not isinstance(est, xgb.XGBRegressor):
            return {"base": None, "items": []}
        contrib = est.get_booster().predict(xgb.DMatrix(pre.transform(X)), pred_contribs=True)[0]
        names = pre.get_feature_names_out()
        bias = float(contrib[-1])
        grouped = {}
        for name, v in zip(names, contrib[:-1]):
            kind, rest = name.split("__", 1)
            col = rest if kind != "oh" else next(c for c in ONE_HOT if rest.startswith(c + "_"))
            grouped[LABELS[col]] = grouped.get(LABELS[col], 0.0) + float(v)
        base_price = float(np.expm1(bias))
        total_log, total_usd = log_pred - bias, float(np.expm1(log_pred)) - base_price
        items = []
        for label, v in grouped.items():
            usd = v / total_log * total_usd if abs(total_log) > 1e-6 else v * base_price
            items.append({"feature": label, "amount": round(usd, -1)})
        items.sort(key=lambda d: -abs(d["amount"]))
        return {"base": round(base_price, -1), "items": items[:7]}

    def judge(self, price, asking):
        low, high = price["low"], price["high"]
        deal = "check" if asking < SUSPICIOUS_RATIO * price["price"] else "great" if asking < low else "high" if asking > high else "fair"
        diff = asking - high if deal == "high" else low - asking if deal == "great" else asking - price["price"]
        return {"asking": asking, "deal": deal, "diff": round(diff, -1)}

    # ---------- listings ----------
    def card(self, r):
        image, credit = self.photo(r["make_model"], r["category"], int(r["id"]))
        nz = lambda v: None if pd.isna(v) else v
        return {
            "id": int(r["id"]), "title": r["title"], "make": r["make"], "model": r["model"], "year": int(r["year"]),
            "category": r["category"], "fuel": r["fuel"], "gearbox": r["gearbox"], "drive": r["drive"],
            "engine": nz(r["engine"]), "turbo": bool(r["turbo"]), "mileage": nz(r["mileage"]),
            "cylinders": nz(r["cylinders"]), "doors": r["doors"], "wheel": r["wheel"], "color": r["color"],
            "leather": bool(r["leather"]), "airbags": int(r["airbags"]), "levy": nz(r["levy"]),
            "price": float(r["price"]), "fair_value": float(r["fair_value"]), "deal": r["deal"],
            "image": image, "image_credit": credit,
        }

    def filtered(self, f: dict, skip=None):
        c = self.cars
        if f.get("q"):
            for word in f["q"].lower().split():
                c = c[c["search"].str.contains(word, regex=False)]
        for key, col in [("make", "make"), ("category", "category"), ("fuel", "fuel"), ("gearbox", "gearbox"),
                         ("drive", "drive"), ("deal", "deal"), ("model", "model")]:
            if key != skip and f.get(key):
                c = c[c[col].isin(f[key])]
        if f.get("price_min") is not None: c = c[c["price"] >= f["price_min"]]
        if f.get("price_max") is not None: c = c[c["price"] <= f["price_max"]]
        if f.get("year_min") is not None: c = c[c["year"] >= f["year_min"]]
        if f.get("year_max") is not None: c = c[c["year"] <= f["year_max"]]
        if f.get("mileage_max") is not None: c = c[c["mileage"].fillna(0) <= f["mileage_max"]]
        return c

    def search(self, f: dict, sort: str, page: int, size: int):
        c = self.filtered(f)
        order = {
            "deal": (["deal_rank"], [True]), "price_asc": (["price"], [True]), "price_desc": (["price"], [False]),
            "year_desc": (["year", "price"], [False, True]), "mileage_asc": (["mileage"], [True]),
        }[sort]
        c = c.sort_values(order[0], ascending=order[1], na_position="last")
        total = len(c)
        rows = c.iloc[(page - 1) * size: page * size]
        facets = {}
        for key in ["deal", "make", "fuel", "gearbox", "category", "drive"]:
            vc = self.filtered(f, skip=key)[key].value_counts()
            facets[key] = [{"value": k, "count": int(v)} for k, v in vc.items()]
        return {"total": total, "page": page, "pages": max(1, -(-total // size)),
                "items": [self.card(r) for _, r in rows.iterrows()], "facets": facets}

    def detail(self, car_id: int):
        if car_id not in self.cars.index:
            return None
        r = self.cars.loc[car_id]
        same = self.cars[(self.cars["make_model"] == r["make_model"]) & (self.cars["id"] != car_id)]
        same = same.assign(gap=(same["year"] - r["year"]).abs()).sort_values(["gap", "deal_rank"]).head(4)
        out = self.card(r)
        out["range"] = {"low": round(r["fair_value"] * np.exp(self.low_q), -1), "high": round(r["fair_value"] * np.exp(self.high_q), -1)}
        out["similar"] = [self.card(s) for _, s in same.iterrows()]
        return out

    # ---------- dashboard ----------
    def stats(self, make=None, year_min=None, year_max=None):
        c = self.cars
        if make: c = c[c["make"] == make]
        if year_min: c = c[c["year"] >= year_min]
        if year_max: c = c[c["year"] <= year_max]
        if c.empty:
            return {"empty": True}
        by_year = c[c["year"] >= 1995].groupby("year")["price"].agg(["median", "count"]).reset_index()
        bands = []
        for lo, hi, label in MILEAGE_BANDS:
            b = c[(c["mileage"] >= lo) & (c["mileage"] < hi)]["price"]
            if len(b) >= 5:
                bands.append({"label": label, "median": float(b.median()), "count": int(len(b))})
        share = lambda col: [{"label": k, "count": int(v), "share": float(v / len(c))} for k, v in c[col].value_counts().items()]
        top = c.groupby("make")["price"].agg(["count", "median"]).sort_values("count", ascending=False).head(10)
        return {
            "empty": False,
            "kpis": {"listings": int(len(c)), "median_price": float(c["price"].median()),
                     "median_mileage": float(c["mileage"].median()), "common_year": int(c["year"].mode().iloc[0]),
                     "makes": int(c["make"].nunique()), "models": int(c["make_model"].nunique())},
            "price_by_year": [{"year": int(r.year), "median": float(r["median"]), "count": int(r["count"])} for _, r in by_year.iterrows()],
            "makes": [{"label": k, "count": int(r["count"]), "median": float(r["median"])} for k, r in top.iterrows()],
            "mileage_bands": bands,
            "fuel": share("fuel"), "gearbox": share("gearbox"), "category": share("category")[:8], "deal": share("deal"),
            "models": self.meta["results"], "winner": self.meta["winner"], "importance": self.meta["importance"],
            "clean_log": self.meta["clean_log"], "trained_at": self.meta["trained_at"],
        }
