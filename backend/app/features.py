"""Cleaning and feature engineering shared by training (ml/train.py) and the API.

Keeping both in one place guarantees a car typed into the wizard is encoded
exactly like the listings the model learned from.
"""
import re

import numpy as np
import pandas as pd

# The newest cars in the dataset are from 2020, so age is measured from there.
REFERENCE_YEAR = 2020
MIN_YEAR = 1985
MIN_PRICE, MAX_PRICE = 500, 150_000

DOORS = {"04-May": "4-5", "02-Mar": "2-3", ">5": "5+"}  # Excel turned "4-5" into a date
WHEEL = {"Left wheel": "Left", "Right-hand drive": "Right"}
MAKE_NAMES = {
    "MERCEDES-BENZ": "Mercedes-Benz", "SSANGYONG": "SsangYong", "LAND ROVER": "Land Rover",
    "ALFA ROMEO": "Alfa Romeo", "ROLLS-ROYCE": "Rolls-Royce", "ASTON MARTIN": "Aston Martin",
    "GREATWALL": "Great Wall", "MINI": "MINI",
    "სხვა": "Other",  # Georgian for "other" in the source site
}
ACRONYM_MAKES = {"BMW", "VAZ", "GAZ", "UAZ", "ZAZ", "GMC", "MG", "SRT", "FAW", "JAC", "BYD", "ВАЗ"}

CATEGORICAL = ["make", "make_model", "category", "fuel", "gearbox", "drive", "doors", "wheel", "color"]
TARGET_ENCODED = ["make", "make_model"]
ONE_HOT = ["category", "fuel", "gearbox", "drive", "doors", "wheel", "color"]
NUMERIC = ["age", "mileage_log", "mileage_missing", "engine", "turbo", "cylinders", "airbags", "leather"]
FEATURES = TARGET_ENCODED + ONE_HOT + NUMERIC

# Friendly names for the "what moved this price" breakdown and the importance chart.
LABELS = {
    "make": "Manufacturer", "make_model": "Model", "category": "Body style", "fuel": "Fuel type",
    "gearbox": "Gear box", "drive": "Drive wheels", "doors": "Doors", "wheel": "Steering wheel",
    "color": "Color", "age": "Production year", "mileage_log": "Mileage", "mileage_missing": "Mileage",
    "engine": "Engine volume", "turbo": "Turbo", "cylinders": "Cylinders", "airbags": "Airbags",
    "leather": "Leather interior",
}


def pretty_make(raw: str) -> str:
    raw = raw.strip()
    if raw in MAKE_NAMES:
        return MAKE_NAMES[raw]
    if raw in ACRONYM_MAKES:
        return raw
    return raw.title()


def slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def clean_raw(df: pd.DataFrame) -> tuple[pd.DataFrame, dict]:
    """Turns the Kaggle CSV into one tidy row per car. Returns the frame and a log of what was removed."""
    log = {"raw_rows": int(len(df))}
    df = df.drop_duplicates(subset=[c for c in df.columns if c != "ID"]).copy()
    log["after_duplicates"] = int(len(df))

    out = pd.DataFrame({
        "id": df["ID"].astype(int),
        "price": df["Price"].astype(float),
        "levy": pd.to_numeric(df["Levy"].replace("-", np.nan), errors="coerce"),
        "make_raw": df["Manufacturer"].str.strip(),
        "model": df["Model"].str.strip(),
        "year": df["Prod. year"].astype(int),
        "category": df["Category"].str.strip(),
        "leather": (df["Leather interior"] == "Yes").astype(int),
        "fuel": df["Fuel type"].str.strip(),
        "engine": pd.to_numeric(df["Engine volume"].str.replace("Turbo", "", regex=False).str.strip(), errors="coerce"),
        "turbo": df["Engine volume"].str.contains("Turbo").astype(int),
        "mileage": pd.to_numeric(df["Mileage"].str.replace("km", "", regex=False).str.strip(), errors="coerce"),
        "cylinders": df["Cylinders"].astype(float),
        "gearbox": df["Gear box type"].str.strip(),
        "drive": df["Drive wheels"].str.strip(),
        "doors": df["Doors"].map(DOORS).fillna(df["Doors"]),
        "wheel": df["Wheel"].map(WHEEL).fillna(df["Wheel"]),
        "color": df["Color"].str.strip(),
        "airbags": df["Airbags"].astype(int),
    })
    out["make"] = out["make_raw"].map(pretty_make)
    # 0 km on a used car means the seller left it blank, not a brand new car.
    out.loc[out["mileage"] <= 0, "mileage"] = np.nan
    out.loc[out["engine"] <= 0, "engine"] = np.nan
    out = out[out["fuel"] != "Hydrogen"]  # a single listing, too rare to learn from

    log["price_below_min"] = int((out["price"] < MIN_PRICE).sum())
    log["price_above_max"] = int((out["price"] > MAX_PRICE).sum())
    log["year_below_min"] = int((out["year"] < MIN_YEAR).sum())
    out = out[out["price"].between(MIN_PRICE, MAX_PRICE) & (out["year"] >= MIN_YEAR)]
    log["clean_rows"] = int(len(out))
    log["mileage_missing"] = int(out["mileage"].isna().sum())
    log["levy_missing"] = int(out["levy"].isna().sum())
    return out.reset_index(drop=True), log


def make_features(cars: pd.DataFrame) -> pd.DataFrame:
    """Model inputs from tidy car rows (cleaned listings or a single wizard answer)."""
    mileage = cars["mileage"].astype(float)
    return pd.DataFrame({
        "make": cars["make"],
        "make_model": cars["make"] + " | " + cars["model"],
        "category": cars["category"],
        "fuel": cars["fuel"],
        "gearbox": cars["gearbox"],
        "drive": cars["drive"],
        "doors": cars["doors"],
        "wheel": cars["wheel"],
        "color": cars["color"],
        "age": REFERENCE_YEAR - cars["year"].astype(float),
        "mileage_log": np.log1p(mileage),
        "mileage_missing": mileage.isna().astype(int),
        "engine": cars["engine"].astype(float),
        "turbo": cars["turbo"].astype(int),
        "cylinders": cars["cylinders"].astype(float),
        "airbags": cars["airbags"].astype(float),
        "leather": cars["leather"].astype(int),
    }, index=cars.index)
