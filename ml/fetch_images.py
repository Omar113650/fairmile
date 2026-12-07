"""Downloads free car photos from Wikimedia Commons, with credits: up to 400 in total.

Run from the project root:  python ml/fetch_images.py [max_photos]

How the budget is spent (most common models first, since they fill most of Browse):
  - models ranked 1-25   get up to 5 photos
  - models ranked 26-75  get up to 3 photos
  - models ranked 76-200 get 1 photo
The first photo of a model is the lead image of its Wikipedia article. Extra photos come from a
Commons file search, filtered to landscape exterior shots whose file name mentions the model.

Writes backend/static/cars/*.jpg and backend/artifacts/images.json  ({"Make | Model": [photo, ...]}).
The script saves after every photo, so it can be stopped and re-run: it skips what it already has.
"""
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from app.features import clean_raw, slug  # noqa: E402

OUT = ROOT / "backend" / "static" / "cars"
INDEX = ROOT / "backend" / "artifacts" / "images.json"
UA = {"User-Agent": "FairmileStudentProject/1.0 (university course project; car price prediction)"}
WIKI = "https://en.wikipedia.org/w/api.php"
COMMONS = "https://commons.wikimedia.org/w/api.php"
TIERS = [(25, 5), (75, 3), (200, 1)]  # (models up to this rank, photos each)
PAUSE = 1.5

# Wikipedia article titles for models whose dataset name doesn't search well.
ARTICLE = {
    "Toyota | Prius": "Toyota Prius", "Toyota | Prius C": "Toyota Aqua", "Toyota | Aqua": "Toyota Aqua",
    "Toyota | Camry": "Toyota Camry", "Toyota | CHR": "Toyota C-HR", "Toyota | RAV 4": "Toyota RAV4",
    "Toyota | Vitz": "Toyota Vitz", "Hyundai | H1": "Hyundai Starex", "Hyundai | Santa FE": "Hyundai Santa Fe",
    "Hyundai | Genesis": "Hyundai Genesis", "Honda | FIT": "Honda Fit", "Honda | Cr-v": "Honda CR-V",
    "Lexus | GX 460": "Lexus GX", "Lexus | GX 470": "Lexus GX", "Lexus | RX 450": "Lexus RX", "Lexus | RX 350": "Lexus RX",
    "Lexus | CT 200h": "Lexus CT", "Lexus | ES 350": "Lexus ES", "Lexus | IS 250": "Lexus IS",
    "Mercedes-Benz | E 350": "Mercedes-Benz E-Class", "Mercedes-Benz | E 300": "Mercedes-Benz E-Class",
    "Mercedes-Benz | E 320": "Mercedes-Benz E-Class", "Mercedes-Benz | E 220": "Mercedes-Benz E-Class",
    "Mercedes-Benz | ML 350": "Mercedes-Benz M-Class", "Mercedes-Benz | GLE 350": "Mercedes-Benz GLE",
    "Mercedes-Benz | C 180": "Mercedes-Benz C-Class", "Mercedes-Benz | C 200": "Mercedes-Benz C-Class",
    "Mercedes-Benz | C 300": "Mercedes-Benz C-Class", "Mercedes-Benz | Sprinter": "Mercedes-Benz Sprinter",
    "Mercedes-Benz | Vito": "Mercedes-Benz Vito", "BMW | X5": "BMW X5", "BMW | 328": "BMW 3 Series",
    "BMW | 528": "BMW 5 Series", "BMW | 535": "BMW 5 Series", "BMW | 320": "BMW 3 Series",
    "Ford | Transit": "Ford Transit", "Ford | Fusion": "Ford Fusion (Americas)", "Ford | Escape": "Ford Escape",
    "Ford | Focus": "Ford Focus", "Chevrolet | Volt": "Chevrolet Volt", "Chevrolet | Cruze": "Chevrolet Cruze",
    "SsangYong | REXTON": "SsangYong Rexton", "SsangYong | Actyon": "SsangYong Actyon",
    "SsangYong | Korando": "SsangYong Korando", "Kia | Optima": "Kia Optima", "Nissan | Juke": "Nissan Juke",
    "Daewoo | Lacetti": "Daewoo Lacetti", "Opel | Astra": "Opel Astra", "Opel | Vectra": "Opel Vectra",
    "Volkswagen | Jetta": "Volkswagen Jetta", "Volkswagen | Passat": "Volkswagen Passat", "Volkswagen | Golf": "Volkswagen Golf",
}

# File names with these words are rarely a clean outside shot of the whole car.
BAD_WORDS = re.compile(
    r"(interior|engine|motor|dashboard|cockpit|steering|seats?|trunk|boot|badge|emblem|logo|wheels?|rims?|tyres?|tires?|"
    r"lights?|headlights?|taillights?|lamps?|grille|gauges?|instruments?|console|details?|keys?|crash|wreck|accident|"
    r"burnt?|toys?|scale|model car|lego|diecast|matchbox|hot wheels|render|sketch|drawing|cutaway|chassis|sign|"
    r"museum|parade|race|racing|rally|tcr|show car|police|taxi|ambulance|tuning|tuned|modified|slammed|limousine|"
    r"stretch|convoy|wedding|rear|back)",
    re.I,
)


def fetch(url, tries=6):
    """GET with backoff: Wikimedia answers 429 when asked too quickly."""
    for attempt in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code not in (429, 503) or attempt == tries - 1:
                raise
            time.sleep(int(e.headers.get("Retry-After") or 0) or 15 * (attempt + 1))


def get(api, params):
    url = api + "?" + urllib.parse.urlencode({**params, "format": "json", "formatversion": 2, "maxlag": 5})
    return json.loads(fetch(url))


def strip_html(s):
    return re.sub(r"<[^>]+>", "", s or "").strip()


def describe(info, name):
    meta = info.get("extmetadata", {})
    return {
        "url": info["thumburl"], "source": info["descriptionurl"], "file_name": name,
        "artist": strip_html(meta.get("Artist", {}).get("value")) or "Unknown",
        "license": meta.get("LicenseShortName", {}).get("value", "See source"),
    }


def find_article(key):
    if key in ARTICLE:
        return ARTICLE[key]
    make, model = key.split(" | ")
    hits = get(WIKI, {"action": "query", "list": "search", "srsearch": f"{make} {model} car", "srlimit": 1})["query"]["search"]
    return hits[0]["title"] if hits else None


def lead_photo(title):
    pages = get(WIKI, {"action": "query", "titles": title, "prop": "pageimages", "piprop": "name", "redirects": 1})["query"]["pages"]
    name = pages[0].get("pageimage") if pages else None
    if not name or not name.lower().endswith((".jpg", ".jpeg")):
        return None  # skips logos and diagrams, which are usually SVG or PNG
    info = get(WIKI, {"action": "query", "titles": "File:" + name, "prop": "imageinfo",
                      "iiprop": "url|extmetadata", "iiurlwidth": 900})["query"]["pages"][0]["imageinfo"][0]
    return describe(info, name)


def name_tokens(key, article):
    """Words that must appear in a file name for it to count as this model, e.g. 'prius' or 'e-class'."""
    make, model = key.split(" | ")
    tokens = {model.lower()}
    if article and article.lower().startswith(make.lower()):
        tokens.add(re.sub(r"\s*\(.*\)", "", article[len(make):]).strip().lower())
    return {t for t in tokens if len(t) >= 2}


def extra_photos(key, article, want, have_names):
    """Commons search for more shots of this model. Returns up to `want` photo dicts."""
    make = key.split(" | ")[0]
    query = f'"{article or key.replace(" | ", " ")}" filetype:bitmap'
    pages = get(COMMONS, {
        "action": "query", "generator": "search", "gsrnamespace": 6, "gsrsearch": query, "gsrlimit": 40,
        "prop": "imageinfo", "iiprop": "url|extmetadata|size|mime", "iiurlwidth": 900,
    }).get("query", {}).get("pages", [])
    tokens = name_tokens(key, article)
    found = []
    for p in sorted(pages, key=lambda p: p.get("index", 99)):
        info = (p.get("imageinfo") or [{}])[0]
        name = p["title"].removeprefix("File:")
        lower = name.lower()
        w, h = info.get("width", 0), info.get("height", 1)
        if (info.get("mime") != "image/jpeg" or w < 1000 or not 1.25 <= w / h <= 2.1 or name in have_names
                or BAD_WORDS.search(name) or make.lower().split("-")[0] not in lower.replace("-", " ").replace("_", " ")
                or not any(t in lower.replace("_", " ") for t in tokens)):
            continue
        found.append(describe(info, name))
        if len(found) >= want:
            break
    return found


def save(index):
    INDEX.write_text(json.dumps(index, indent=2, ensure_ascii=False), encoding="utf8")


def main(budget):
    cars, _ = clean_raw(pd.read_csv(ROOT / "data" / "car_price_prediction.csv"))
    counts = (cars["make"] + " | " + cars["model"]).value_counts()
    OUT.mkdir(parents=True, exist_ok=True)
    INDEX.parent.mkdir(parents=True, exist_ok=True)
    index = json.loads(INDEX.read_text(encoding="utf8")) if INDEX.exists() else {}
    # Older runs stored one photo per model as a plain object.
    index = {k: (v if isinstance(v, list) else [v]) for k, v in index.items()}
    index = {k: [p for p in v if (OUT / p["file"]).exists()] for k, v in index.items()}
    total = lambda: sum(len(v) for v in index.values())

    plan, start = [], 0
    for upto, n in TIERS:
        plan += [(k, n) for k in counts.index[start:upto]]
        start = upto

    # Pass 1 gives every model in the plan its lead photo; pass 2 adds extras, so the budget never
    # runs out before less common models get at least one picture.
    for pass_no in (1, 2):
        for key, want in plan:
            if total() >= budget:
                break
            photos = index.setdefault(key, [])
            target = 1 if pass_no == 1 else want
            if len(photos) >= target:
                continue
            try:
                article = photos[0].get("article") if photos else find_article(key)
                if not photos:
                    new = [lead_photo(article)] if article else []
                    new = [p for p in new if p]
                else:
                    new = extra_photos(key, article, min(target - len(photos), budget - total()),
                                       {p["file_name"] for v in index.values() for p in v})
                for p in new:
                    file = f"{slug(key)}{'' if not photos else '-' + str(len(photos) + 1)}.jpg"
                    (OUT / file).write_bytes(fetch(p["url"]))
                    photos.append({"file": file, "article": article, **p})
                    save(index)
                    time.sleep(PAUSE)
                print(f"pass {pass_no} {key}: {len(photos)} photo(s) [{total()} total]", flush=True)
            except Exception as e:  # one bad lookup should not stop the batch
                print("error", key, e, flush=True)
            time.sleep(PAUSE)

    index = {k: v for k, v in index.items() if v}
    save(index)
    covered = counts[counts.index.isin(index.keys())].sum() / counts.sum()
    print(f"{total()} photos of {len(index)} models, covering {covered:.0%} of listings")


if __name__ == "__main__":
    main(int(sys.argv[1]) if len(sys.argv) > 1 else 400)
