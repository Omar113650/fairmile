"""Fairmile API: /predict, /cars, /stats, /options and accounts (see auth.py), all under /api."""
import json
import os
import time
from pathlib import Path
from typing import Literal, Optional

from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, model_validator

from . import auth
from .auth import current_user, db, insert_id, optional_user
from .data import Store
from .features import MIN_YEAR, REFERENCE_YEAR

app = FastAPI(title="Fairmile API", version="1.0")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
store = Store()
STATIC = Path(__file__).resolve().parents[1] / "static"
STATIC.mkdir(exist_ok=True)
app.mount("/api/static", StaticFiles(directory=STATIC), name="static")
app.include_router(auth.router)


class CarIn(BaseModel):
    make: str
    model: str
    year: int = Field(ge=MIN_YEAR, le=REFERENCE_YEAR)
    category: str
    color: str = "Black"
    mileage: Optional[int] = Field(default=None, ge=0, le=1_500_000)
    engine: float = Field(ge=0.4, le=8.0)
    turbo: bool = False
    cylinders: int = Field(ge=1, le=16)
    fuel: str
    gearbox: str
    drive: str
    doors: str = "4-5"
    wheel: str = "Left"
    leather: bool = False
    airbags: int = Field(default=6, ge=0, le=16)
    asking_price: Optional[float] = Field(default=None, gt=0)

    @model_validator(mode="after")
    def check_choices(self):
        o = store.options
        for field, allowed in [("category", o["categories"]), ("fuel", o["fuels"]), ("gearbox", o["gearboxes"]),
                               ("drive", o["drives"]), ("doors", o["doors"]), ("wheel", o["wheels"]), ("color", o["colors"])]:
            if getattr(self, field) not in allowed:
                raise ValueError(f"{field} must be one of: {', '.join(allowed)}")
        if not store.known(self.make, self.model):
            raise ValueError(f"Unknown car: {self.make} {self.model}")
        return self


@app.get("/api/health")
def health():
    return {"ok": True, "listings": len(store.cars), "model": store.meta["winner"]}


@app.get("/api/options")
def options():
    return store.options


@app.post("/api/predict")
def predict(car: CarIn, user=Depends(optional_user)):
    data = car.model_dump()
    asking = data.pop("asking_price")
    data["mileage"] = data["mileage"] or None  # 0 km is treated as unknown, like in training
    data["turbo"], data["leather"] = int(data["turbo"]), int(data["leather"])
    result = store.predict(data)
    if asking:
        result["comparison"] = store.judge(result, asking)
    similar = store.search({"make": [car.make], "model": [car.model], "year_min": car.year - 2, "year_max": car.year + 2}, "deal", 1, 4)
    result["similar"] = similar["items"]
    result["similar_total"] = similar["total"]
    if user:  # signed-in users get a history of their valuations
        saved = car.model_dump(exclude={"asking_price"})
        with db() as con:
            result["valuation_id"] = insert_id(
                con,
                "INSERT INTO valuations (user_id, car, price, low, high, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                (user["id"], json.dumps(saved), result["price"], result["low"], result["high"], time.time()),
            )
    return result


def split(v: Optional[str]):
    return [x for x in v.split(",") if x] if v else None


@app.get("/api/cars")
def cars(
    q: Optional[str] = None, make: Optional[str] = None, model: Optional[str] = None, category: Optional[str] = None,
    fuel: Optional[str] = None, gearbox: Optional[str] = None, drive: Optional[str] = None, deal: Optional[str] = None,
    price_min: Optional[float] = None, price_max: Optional[float] = None,
    year_min: Optional[int] = None, year_max: Optional[int] = None, mileage_max: Optional[int] = None,
    sort: Literal["deal", "price_asc", "price_desc", "year_desc", "mileage_asc"] = "deal",
    page: int = Query(1, ge=1), size: int = Query(18, ge=1, le=60),
):
    f = {"q": q, "make": split(make), "model": split(model), "category": split(category), "fuel": split(fuel),
         "gearbox": split(gearbox), "drive": split(drive), "deal": split(deal), "price_min": price_min,
         "price_max": price_max, "year_min": year_min, "year_max": year_max, "mileage_max": mileage_max}
    return store.search(f, sort, page, size)


@app.get("/api/cars/{car_id}")
def car(car_id: int):
    found = store.detail(car_id)
    if not found:
        raise HTTPException(404, "No car with that id")
    return found


@app.get("/api/stats")
def stats(make: Optional[str] = None, year_min: Optional[int] = None, year_max: Optional[int] = None):
    return store.stats(make, year_min, year_max)


# ---------- the signed-in user's own data ----------
@app.get("/api/me/saved")
def saved_cars(user=Depends(current_user)):
    with db() as con:
        rows = con.execute("SELECT car_id, created_at FROM saved_cars WHERE user_id = ? ORDER BY created_at DESC",
                           (user["id"],)).fetchall()
    cards = []
    for r in rows:
        if r["car_id"] in store.cars.index:
            cards.append({**store.card(store.cars.loc[r["car_id"]]), "saved_at": r["created_at"]})
    return cards


@app.get("/api/me/saved/ids")
def saved_ids(user=Depends(current_user)):
    with db() as con:
        return [r["car_id"] for r in con.execute("SELECT car_id FROM saved_cars WHERE user_id = ?", (user["id"],))]


@app.put("/api/me/saved/{car_id}", status_code=204)
def save_car(car_id: int, user=Depends(current_user)):
    if car_id not in store.cars.index:
        raise HTTPException(404, "No car with that id")
    with db() as con:
        con.execute("INSERT INTO saved_cars (user_id, car_id, created_at) VALUES (?, ?, ?) ON CONFLICT (user_id, car_id) DO NOTHING",
                    (user["id"], car_id, time.time()))


@app.delete("/api/me/saved/{car_id}", status_code=204)
def unsave_car(car_id: int, user=Depends(current_user)):
    with db() as con:
        con.execute("DELETE FROM saved_cars WHERE user_id = ? AND car_id = ?", (user["id"], car_id))


@app.get("/api/me/valuations")
def my_valuations(user=Depends(current_user)):
    with db() as con:
        rows = con.execute("SELECT * FROM valuations WHERE user_id = ? ORDER BY created_at DESC LIMIT 100",
                           (user["id"],)).fetchall()
    out = []
    for r in rows:
        car = json.loads(r["car"])
        image, _ = store.photo(f"{car['make']} | {car['model']}", car["category"])
        out.append({"id": r["id"], "car": car, "price": r["price"], "low": r["low"], "high": r["high"],
                    "created_at": r["created_at"], "image": image})
    return out


@app.delete("/api/me/valuations/{valuation_id}", status_code=204)
def delete_valuation(valuation_id: int, user=Depends(current_user)):
    with db() as con:
        gone = con.execute("DELETE FROM valuations WHERE id = ? AND user_id = ?", (valuation_id, user["id"])).rowcount
    if not gone:
        raise HTTPException(404, "No such valuation")


# ---------- the React app (single-container deploys) ----------
# When the built frontend is present (the root Dockerfile puts it in backend/web), the API serves it too,
# so the whole site runs as one service. In local development Vite serves the frontend instead.
WEB = Path(os.environ.get("FAIRMILE_WEB", Path(__file__).resolve().parents[1] / "web")).resolve()
if (WEB / "index.html").exists():
    @app.get("/{path:path}", include_in_schema=False)
    def web(path: str):
        if path.startswith("api/"):
            raise HTTPException(404, "Not Found")
        file = (WEB / path).resolve()
        if path and file.is_file() and file.is_relative_to(WEB):
            return FileResponse(file)
        return FileResponse(WEB / "index.html")  # client-side routes like /browse or /cars/123
