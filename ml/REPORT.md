# Model report

Trained 2026-12-07 08:30 on 11,796 cars, tested on 2,949 cars it never saw.

## Cleaning

- Raw rows: 19,237
- Removed 3,512 duplicate listings (same car posted under different IDs)
- Removed 924 prices under $500 and 27 over $150,000
- Removed 34 cars older than 1985
- Mileage of 0 km treated as missing: 519 cars
- Rows used: 14,745

## Results (test set, US dollars)

| Model | MAE | RMSE | R² | Median % error |
|---|---|---|---|---|
| Linear Regression | $8,125 | $13,584 | 0.354 | 33.7% |
| Random Forest | $4,930 | $9,831 | 0.662 | 17.7% |
| XGBoost | $5,112 | $9,689 | 0.672 | 19.4% |
| XGBoost (tuned) | $4,952 | $9,444 | 0.688 | 18.4% |

Used by the app: **XGBoost (tuned)**

Best parameters: `{"subsample": 0.7, "reg_lambda": 3, "n_estimators": 400, "min_child_weight": 1, "max_depth": 8, "learning_rate": 0.03, "colsample_bytree": 0.7}`

## What matters most (permutation importance, drop in R²)

- Airbags: 0.478
- Production year: 0.361
- Gear box: 0.217
- Leather interior: 0.097
- Turbo: 0.080
- Mileage: 0.067
- Engine volume: 0.048
- Model: 0.041
- Manufacturer: 0.037
- Fuel type: 0.032
- Drive wheels: 0.016
- Body style: 0.013
- Cylinders: 0.008
- Steering wheel: 0.003
- Color: 0.002
- Doors: 0.000

## Biggest errors

| Car | Mileage | Price | Predicted |
|---|---|---|---|
| 2019 Mercedes-Benz CLS 55 AMG | — | $121,524 | $7,595 |
| 2008 Porsche 911 | 126,000 km | $117,604 | $25,656 |
| 2019 Mercedes-Benz X 250 | 102 km | $116,036 | $26,591 |
| 2017 Lexus GS 350 | 25,000 km | $100,355 | $11,633 |
| 2015 Lexus GX 460 | 57,000 km | $97,219 | $10,794 |
| 2019 Mercedes-Benz CLS 55 AMG | — | $87,027 | $5,300 |
| 2012 Ford F150 | 42,187 km | $104,216 | $32,607 |
| 2016 Audi A7 Prestige | 35,000 km | $100,355 | $30,621 |
| 2016 Audi A8 | 33,000 km | $111,332 | $52,242 |
| 2016 Land Rover Land Rover Sport | 51,000 km | $114,468 | $55,644 |
