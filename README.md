# Fairmile: used car price prediction

A web app that estimates a fair price for a used car and flags listings that look under- or over-priced.
It is built on the Kaggle *Car Price Prediction Challenge* dataset (19,237 listings).

**Team:** Omar Ayman Abdelsalam Mansour (ML & API) · Omar Ashraf El-Metwally (UI & frontend) · Omar Abdullah El-Helaly (data & deployment)

| Screen | What it does |
|---|---|
| **Home** | Quick search to value a car or browse the market, plus today's great deals |
| **Browse market** | 14,745 listings with filters, sorting and a deal rating on every card |
| **Value your car** | A 3-step form. The result shows a predicted price, a fair range, what moved the price, and similar cars for sale |
| **Market data** | Dashboard with median price, price by year, makes, mileage and fuel |
| **Sign in / Create account** | Accounts with hashed passwords and 7-day sign-in tokens |
| **My account** | Saved cars, the history of every valuation you ran, and name and password settings |
| **Admin** | Users, roles (user / admin), disable or delete accounts, and recent activity |

Stack: Python, pandas, scikit-learn, XGBoost, FastAPI · React 18 + Vite · Docker + nginx.

```
fairmile/
├── data/car_price_prediction.csv   raw Kaggle data
├── ml/train.py                     cleaning, 4 models, evaluation → backend/artifacts + ml/REPORT.md
├── ml/fetch_images.py              up to 400 Wikimedia Commons photos, several per popular model
├── backend/app/                    FastAPI: /api/predict /api/cars /api/stats /api/options
├── backend/app/auth.py             accounts: sign-up, sign-in, roles, admin routes
├── backend/data/                   SQLite database, token secret, local demo accounts (not in git)
├── backend/tests/                  API tests (pytest)
├── frontend/src/                   React app
└── docker-compose.yml
```

## Run it locally

Requires Python 3.12+ and Node 20+.

```powershell
cd fairmile
python -m venv .venv
.\.venv\Scripts\pip install -r backend\requirements.txt

# 1. Train (about 3–5 min). This writes the model, metadata and listings to backend/artifacts.
.\.venv\Scripts\python ml\train.py

# 2. Optional: download car photos (about 20 min, because Wikimedia rate-limits). 400 = most photos to keep.
.\.venv\Scripts\python ml\fetch_images.py 400

# 3. API on http://localhost:8000
.\.venv\Scripts\python -m uvicorn app.main:app --app-dir backend --port 8000
```

In a second terminal:

```powershell
cd fairmile\frontend
npm install
npm run dev        # http://localhost:5173 (proxies /api to port 8000)
```

Tests: `.\.venv\Scripts\python -m pytest backend\tests -q`

## Run it with Docker

Train first (step 1 above), because the image copies `backend/artifacts`. Then:

```powershell
cd fairmile
docker compose up --build
```

Open http://localhost:8080. nginx serves the React build and forwards `/api` to the FastAPI container.
Accounts live in the `fairmile-data` volume. Before sharing the app, set `FAIRMILE_SECRET` to a long random value in a `.env` file next to `docker-compose.yml`.

## Deploy

The trained model (`backend/artifacts`) and the photos (`backend/static`) are in the repo, so a deploy doesn't need to retrain.

**One container (easiest: Render, Railway, Fly.io, any VPS)**
- The root `Dockerfile` builds the React app and serves it from FastAPI, so the whole site is a single service.
- It listens on `$PORT`, defaulting to 8000.
- Environment variables:
  - `FAIRMILE_SECRET`: a long random string. Required, otherwise sign-ins reset when the container restarts.
  - `FAIRMILE_DATA`: the folder for the SQLite database. Point it at a persistent disk or volume, or accounts are lost on redeploy.
- Health check: `/api/health`.

```powershell
docker build -t fairmile .
docker run -p 8000:8000 -e FAIRMILE_SECRET=some-long-random-string -v fairmile-data:/srv/data fairmile
```

**Two containers:** `docker compose up --build` (nginx + API, see above).

## Accounts and permissions

**Authentication**
- Passwords are hashed with PBKDF2-SHA256 (240,000 rounds, a random salt per user). They are never stored in plain text.
- Signing in returns a signed token (JWT, HS256) valid for 7 days. The frontend sends it as `Authorization: Bearer …`.
- Changing your password, or "Sign out everywhere", invalidates all older tokens at once.
- After 5 wrong passwords for one email, sign-in is blocked for 10 minutes.
- Passwords need at least 8 characters, with a letter and a number.

**Authorization**
- Roles are `user` and `admin`, and the server checks them on every protected route. Hiding admin links in the UI is only cosmetic.
- People can only see and change their own saved cars and valuations.
- Admins can change roles, disable accounts and delete accounts. Any of these signs the affected person out at once.
- The last active admin can't be demoted, disabled or deleted.

**Who is admin?**
- On a fresh database, the first account created becomes the admin.
- For local development, `backend/data/seed_accounts.json` can list accounts to create at start-up (email, name, password, role). This repo's copy has a demo admin, a demo user and a UI test admin. Open the file to see their sign-in details.
- The file is git-ignored and is not copied into the Docker image. Change or delete it before showing the project to anyone else.

| Endpoint | Who |
|---|---|
| `POST /api/auth/register`, `POST /api/auth/login` | anyone |
| `GET/PATCH /api/auth/me`, `POST /api/auth/password`, `POST /api/auth/logout-all` | signed in |
| `GET/PUT/DELETE /api/me/saved/{id}`, `GET/DELETE /api/me/valuations` | signed in, own data only |
| `GET /api/admin/users`, `PATCH/DELETE /api/admin/users/{id}`, `GET /api/admin/overview` | admin |

`POST /api/predict` works for everyone. When you're signed in, it also adds the valuation to your history.

## Model

The target is `log(price)`. The test set is 20% of the cars, held out.

| Model | MAE | RMSE | R² | Median % error |
|---|---|---|---|---|
| Linear Regression | $8,125 | $13,584 | 0.354 | 33.7% |
| Random Forest | $4,930 | $9,831 | 0.662 | 17.7% |
| XGBoost | $5,112 | $9,689 | 0.672 | 19.4% |
| **XGBoost (tuned)** | $4,952 | **$9,444** | **0.688** | 18.4% |

The app uses the model that wins most of MAE, RMSE and R², which is tuned XGBoost.

- **Features:**
  - Manufacturer and model are target-encoded.
  - Body style, fuel, gear box, drive, doors, wheel and colour are one-hot encoded.
  - Numeric features are age, log mileage, engine volume, turbo, cylinders, airbags and leather.
  - Levy is left out because sellers rarely know it.
- **Fair range:**
  - The fair range is the prediction adjusted by the 20th and 80th percentiles of test-set errors.
  - Roughly 6 in 10 real prices fall inside it.
- **Deal ratings:**
  - Every listing is priced by a model that never saw it (5-fold out-of-fold predictions).
  - A listing below the range is a *great deal* and one above it is *priced high*.
  - A listing asking under 40% of fair value is labelled *price looks off*. In this data those are usually deposits, monthly payments or typos.
- **"What moved this price":**
  - These are XGBoost SHAP contributions, converted to dollars so they add up to the estimate.

Full details are in [ml/REPORT.md](ml/REPORT.md).

## Limits worth knowing

- R² ≈ 0.69 and the median error is ≈ 18%. The estimate is a starting point, not a valuation. The data has no condition, accident history or location.
- The listings come from one market (Georgia, myauto.ge), and prices are as posted, not as sold.
- Airbags comes out as the most important feature. That probably reflects data quirks (how sellers fill in the form) more than real value.

## Data cleaning

- 3,512 duplicate reposts removed.
- Prices outside $500–$150,000 removed, along with cars older than 1985.
- 0 km mileage is treated as missing.
- Door values broken by Excel ("04-May") repaired.
- "Turbo" parsed out of engine volume.
- 14,745 cars are left.

## Photos and credits

- The dataset has no photos.
- `ml/fetch_images.py` downloads up to 400 photos from Wikimedia Commons and saves the author and licence of each.
  - Every one of the 200 most common models gets its Wikipedia lead photo.
  - The top 25 models get up to 5 photos each, and models ranked 26–75 get up to 3. These extras come from a Commons search, filtered to wide outside shots whose file name mentions the model.
- Listings of the same model show different photos, so Browse doesn't look like one car repeated.
- Every car page shows the photo credit.
- If a model has no photo, the app shows another model from the same make (or body style) and labels it with the model it actually shows.
- The homepage marketing photos are from Unsplash.
