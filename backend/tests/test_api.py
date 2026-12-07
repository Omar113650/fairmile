"""Basic API tests. Run from backend/:  python -m pytest -q"""
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)

ELANTRA = {
    "make": "Hyundai", "model": "Elantra", "year": 2014, "category": "Sedan", "color": "Silver",
    "mileage": 150000, "engine": 1.8, "turbo": False, "cylinders": 4, "fuel": "Petrol",
    "gearbox": "Automatic", "drive": "Front", "doors": "4-5", "wheel": "Left", "leather": True, "airbags": 4,
}


def test_health():
    r = client.get("/api/health")
    assert r.status_code == 200 and r.json()["listings"] > 10_000


def test_options_have_makes_and_models():
    o = client.get("/api/options").json()
    hyundai = next(m for m in o["makes"] if m["name"] == "Hyundai")
    assert any(m["name"] == "Elantra" for m in hyundai["models"])
    assert "Sedan" in o["categories"]


def test_predict_gives_price_inside_range():
    r = client.post("/api/predict", json={**ELANTRA, "asking_price": 99000})
    assert r.status_code == 200
    body = r.json()
    assert 1_000 < body["price"] < 60_000
    assert body["low"] <= body["price"] <= body["high"]
    assert body["comparison"]["deal"] == "high"
    assert body["factors"]["items"]


def test_newer_car_is_worth_more():
    old = client.post("/api/predict", json={**ELANTRA, "year": 2008}).json()["price"]
    new = client.post("/api/predict", json={**ELANTRA, "year": 2018}).json()["price"]
    assert new > old


def test_predict_rejects_unknown_values():
    assert client.post("/api/predict", json={**ELANTRA, "model": "Batmobile"}).status_code == 422
    assert client.post("/api/predict", json={**ELANTRA, "year": 2031}).status_code == 422
    assert client.post("/api/predict", json={**ELANTRA, "fuel": "Steam"}).status_code == 422


def test_cars_filters_and_pages():
    r = client.get("/api/cars", params={"make": "Toyota", "fuel": "Hybrid", "price_max": 20000, "size": 6}).json()
    assert r["total"] > 0 and len(r["items"]) <= 6
    assert all(c["make"] == "Toyota" and c["fuel"] == "Hybrid" and c["price"] <= 20000 for c in r["items"])
    deals = {f["value"] for f in r["facets"]["deal"]}
    assert deals <= {"great", "fair", "high", "check"}


def test_car_detail_and_missing():
    first = client.get("/api/cars", params={"size": 1}).json()["items"][0]
    d = client.get(f"/api/cars/{first['id']}").json()
    assert d["id"] == first["id"] and d["range"]["low"] <= d["range"]["high"]
    assert client.get("/api/cars/1").status_code == 404


def test_stats_filter_by_make():
    s = client.get("/api/stats", params={"make": "BMW"}).json()
    assert s["kpis"]["makes"] == 1 and s["price_by_year"]
