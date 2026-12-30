"""Deduplicate venues, measure great-circle distances and compute regional percentiles."""

from directories import target_coordinates
from collections import Counter
import gzip, re, json
import numpy as np
import duckdb
from scipy.spatial import cKDTree
from scipy.stats import rankdata
from grid import CACHE, OUT, sphere

R = 3958.7613
LAYERS = [
    "valueGrocers",
    "target",
    "athleticClubs",
    "libraries",
    "coffee",
    "terrain",
    "walkability",
    "livelyTown",
    "hiking",
]
# The first layers measure distance to the nearest location. The next two count
# venues within five miles.
DISTANCE = 3
AMENITIES = 5
# How many libraries and coffee shops earn full credit. Keep in step with
# enoughVenues in src/score.ts.
ENOUGH = np.array([1, 5])
# A library or coffee shop earns full credit up to the first distance in miles, then
# less in a straight line to none at the second.
VENUE_FADE = (2, 10)
# Overture's lowest confidence for a record to count. Libraries go a little lower,
# because many real ones fall just short of the usual cutoff.
CONFIDENCE, LIBRARY_CONFIDENCE = 0.65, 0.6
# Libraries Overture puts in the wrong spot, by normalized name and wrong location.
# A corrected location counts again.
MISPLACED = [
    # In Branson. Eagle Rock, MO is 30 miles west.
    ("eaglerockbranchlibrary", -93.22367, 36.64318),
    # Downtown Gatlinburg. The library is at 159 Mills Park Rd, which has its own record.
    ("annaporterpubliclibrary", -83.51348, 35.71079),
]
GROCERS = {"aldi": "ALDI", "lidl": "Lidl"}
GROCERY_CATEGORIES = (
    "grocery_store",
    "discount_store",
    "supermarket",
    "superstore",
    "shopping",
    "food_and_beverage_store",
    "specialty_foods_store",
)
# Premium clubs with several amenities under one roof. "Lifetime" as one word is
# common among unrelated gyms, so it also needs the club's older full names.
CLUBS = {
    "Life Time": r"life time\b|lifetime (fitness|athletic)\b",
    "Equinox": r"equinox\b",
    "Midtown Athletic Club": r"(the )?midtown athletic club\b",
    "VillaSport": r"villa ?sport\b",
    "Chelsea Piers": r"chelsea piers( fitness| field house)?\b",
    "VIDA Fitness": r"vida fitness\b",
    "The St. James": r"the st\.? james\b",
    "East Bank Club": r"(the )?east bank club\b",
    "The Houstonian": r"(the )?houstonian\b",
    "Lakeshore Sport & Fitness": r"lakeshore sport (and|&) fitness\b",
}
NOT_CLUBS = r"\b(center|women|rehab|health|work|office|corporate|champions|gameface|performance|academy|wellness)\b"
CLUB_CATEGORIES = (
    "gym",
    "sport_or_fitness_facility",
    "sport_league",
    "sports_and_recreation",
)


def normalize(name):
    return re.sub("[^a-z0-9]", "", name.lower())


def club(name):
    name = name.lower().strip()
    if re.search(NOT_CLUBS, name) and not name.startswith("the st"):
        return None
    return next((k for k, v in CLUBS.items() if re.match(v, name)), None)


def chord(mi):
    return 2 * np.sin(mi / (2 * R))


def miles(c):
    return 2 * R * np.arcsin(np.minimum(1, c / 2))


def rank(x, reverse=False):
    valid = np.isfinite(x) & (x >= 0)
    a = np.where(valid, -x if reverse else x, -np.inf)
    p = (rankdata(a, method="average") - 1) / (len(x) - 1)
    p[~valid] = 0
    return p


def clean(items, layer):
    items = sorted(items, key=lambda r: -r[3])
    xy = np.asarray([r[:2] for r in items])
    titles = [
        normalize(r[2])
        .replace("starbuckscoffeecompany", "starbucks")
        .replace("dunkindonuts", "dunkin")
        for r in items
    ]
    xyz = sphere(xy)
    pairs = cKDTree(xyz).query_pairs(
        chord((450 if layer < DISTANCE else 120) / 1609.344), output_type="ndarray"
    )
    keep = np.ones(len(items), dtype=bool)
    for a, b in sorted(map(tuple, pairs)):
        if keep[a] and (
            titles[a] == titles[b]
            or layer >= DISTANCE
            and np.linalg.norm(xyz[a] - xyz[b])
            < chord((45 if layer == 3 else 18) / 1609.344)
        ):
            keep[b] = False
    return xy[keep], [r[2] for r, k in zip(items, keep) if k]


def near_mapped(clubs):
    """Drop Overture clubs over 40 miles from any club mapped in OpenStreetMap.

    Isolated matches are mostly unrelated businesses sharing a name, and each one
    would raise scores for 100 miles around it.
    """
    xyz = sphere(np.asarray([r[:2] for r in clubs]))
    mapped = np.array([r[3] > 1 for r in clubs])
    near = cKDTree(xyz[mapped]).query(xyz)[0] <= chord(40)
    print("Isolated clubs dropped", [r for r, ok in zip(clubs, near) if not ok])
    return [r for r, ok in zip(clubs, near) if ok]


def inventory():
    data = json.loads((CACHE / "stores-osm.json").read_text())
    places = [[], list(target_coordinates()), [], [], []]
    for el in data["elements"]:
        pt = el.get("center", el)
        title = el["tags"].get("brand") or el["tags"].get("name", "")
        if "target" in title.lower():
            j, chain = 1, "Target"
        elif "trader joe" in title.lower():
            j, chain = 0, "Trader Joe's"
        else:
            continue
        places[j].append((pt["lon"], pt["lat"], chain, 1.1))
    for el in json.loads((CACHE / "chains-osm.json").read_text())["elements"]:
        pt = el.get("center", el)
        tags = el["tags"]
        name = tags.get("name", "")
        if "shop" in tags:
            j = 0
            chain = GROCERS.get(normalize(name)[:4]) or GROCERS.get(
                normalize(tags.get("brand", ""))
            )
            if "distribution" in name.lower():
                continue
        else:
            j = 2
            chain = club(tags.get("brand", "")) or club(name)
        if chain:
            places[j].append((pt["lon"], pt["lat"], chain, 1.1))
    rows = duckdb.sql(
        f"""select lon,lat,title,confidence,category,brand_name from '.cache/poi-*.parquet'
      where country='US' and coalesce(operating_status,'open')='open' and title is not null
      and confidence>=if(category='library',{LIBRARY_CONFIDENCE},{CONFIDENCE})"""
    ).fetchall()
    for x, y, name, conf, category, brand in rows:
        title = normalize(name)
        if title == "traderjoes" and category in (
            "specialty_foods_store",
            "grocery_store",
            "supermarket",
            "shopping",
            "food_and_beverage_store",
        ):
            j, name = 0, "Trader Joe's"
        elif title in ("target", "supertarget") and category in (
            "department_store",
            "superstore",
            "discount_store",
            "grocery_store",
            "shopping",
        ):
            j, name = 1, "Target"
        elif category == "library" and "littlefreelibrar" not in title:
            if any(
                title == t and abs(x - lon) < 0.01 and abs(y - lat) < 0.01
                for t, lon, lat in MISPLACED
            ):
                continue
            j = 3
        elif category == "coffee_shop" or (
            category == "cafe"
            and re.search("coffee|espresso|roaster|starbucks|dunkin", title)
        ):
            j = 4
        else:
            continue
        places[j].append((x, y, name, conf))
    rows = duckdb.sql(
        f"""select lon,lat,title,confidence,category from '.cache/chains-*.parquet'
      where country='US' and coalesce(operating_status,'open')='open' and confidence>={CONFIDENCE} and title is not null"""
    ).fetchall()
    for x, y, name, conf, category in rows:
        title = normalize(name)
        if category in GROCERY_CATEGORIES and re.fullmatch(
            "(aldi|lidl)(s|us|usa|inc)?", title
        ):
            places[0].append((x, y, GROCERS[title[:4]], conf))
        elif category in CLUB_CATEGORIES and club(name):
            places[2].append((x, y, club(name), conf))
    places[2] = near_mapped(places[2])
    result = [clean(p, j) for j, p in enumerate(places)]
    print("Venues", [len(xy) for xy, _ in result])
    return result


def verify(stores):
    # Directory listings are grouped by city. Test for a store within 15 mi of its Census point.
    labels = json.loads((OUT / "labels.json").read_text())["cities"]
    towns = np.fromfile(OUT / "cities.bin", dtype="<f4").reshape(-1, 2)
    indexes = {}
    for i, r in enumerate(labels):
        indexes.setdefault(tuple(r), []).append(i)
    trees = {
        key: cKDTree(sphere(xy[np.array(chains) == key]))
        for key, (xy, chains) in zip(("Trader Joe's", "Target"), stores)
    }
    report = {}
    for brand, state, names in json.loads((CACHE / "directories.json").read_text()):
        key = "Target" if brand == "target" else "Trader Joe's"
        section = report.setdefault(key, dict(checked=0, unmatched=[], not_geocoded=0))
        for name in set(names):
            i = indexes.get((name, state.upper()), [])
            i = [idx for idx in i if -105 <= towns[idx, 0] <= -66]
            if not i:
                section["not_geocoded"] += 1
                continue
            section["checked"] += 1
            dist = miles(trees[key].query(sphere(towns[i]))[0].min())
            if dist > 15:
                section["unmatched"].append([name, state, round(float(dist), 1)])
    print("Directory audit", report)
    return report


def venue_credit(tree, xyz, enough):
    """Average the faded credit of the closest venues, as many as earn full marks."""
    full, none = VENUE_FADE
    away = tree.query(
        xyz, k=list(range(1, enough + 1)), distance_upper_bound=chord(none)
    )[0]
    fade = np.where(np.isfinite(away), (none - miles(away)) / (none - full), 0)
    return np.clip(fade, 0, 1).mean(axis=1)


def amenities():
    grid = np.load(CACHE / "grid.npz")
    xyz = sphere(grid["xy"])
    points = inventory()
    audit = verify(points)
    raw, credit = [], []
    for j, (xy, _) in enumerate(points):
        tree = cKDTree(sphere(xy))
        if j < DISTANCE:
            vals = miles(tree.query(xyz)[0])
            vals[vals > 100] = -1
        else:
            vals = tree.query_ball_point(xyz, r=chord(5), return_length=True)
            credit.append(venue_credit(tree, xyz, ENOUGH[j - DISTANCE]))
        raw.append(vals)
    np.savez(
        CACHE / "amenities.npz",
        ids=grid["ids"],
        raw=np.array(raw),
        credit=np.array(credit),
        counts=[len(xy) for xy, _ in points],
    )
    (CACHE / "audit.json").write_text(json.dumps(audit, indent=2))
    chains = [dict(Counter(names).most_common()) for _, names in points[:DISTANCE]]
    (CACHE / "chains.json").write_text(json.dumps(chains))


def export(terrain=None):
    data = np.load(CACHE / "amenities.npz")
    if terrain is None:
        terrain = np.load(CACHE / "terrain.npz")
    assert np.array_equal(terrain["ids"], data["ids"])
    if (terrain["count"] == 0).mean() > 0.01:
        raise ValueError("Incomplete elevation coverage")
    walk = np.load(CACHE / "walkability.npz")
    if not np.array_equal(walk["ids"], data["ids"]):
        raise ValueError("Walkability does not match the current grid")
    town = np.load(CACHE / "towns.npz")
    if not np.array_equal(town["ids"], data["ids"]):
        raise ValueError("Small towns do not match the current grid")
    hiking = np.load(CACHE / "trails.npz")
    if not np.array_equal(hiking["ids"], data["ids"]):
        raise ValueError("Hiking access does not match the current grid")
    regional = np.vstack([data["raw"], np.nan_to_num(terrain["std"], nan=-1.0)])
    raw = np.vstack([regional, walk["raw"], town["raw"], hiking["raw"]])
    # Preserve EPA's fixed scale across regions. Missing values (-1) score zero.
    walk_score = np.maximum(0, (walk["raw"] - 1) / 19)
    counts = slice(DISTANCE, AMENITIES)
    # A minus sign marks credit from venues that are all over five miles away, which a
    # must-have doesn't accept. Thousandths keep the files small.
    venues = data["credit"].round(3)
    venues[regional[counts] == 0] *= -1
    near = [rank(x, True) for x in regional[:DISTANCE]]
    hills = rank(regional[AMENITIES])
    scores = np.vstack([*near, venues, hills, walk_score, town["raw"] / 100, hiking["raw"] / 100])
    assert np.isfinite(scores).all() and np.abs(scores).max() <= 1
    assert np.delete(scores, counts, axis=0).min() >= 0
    for name, arr in [("raw.bin", raw), ("metrics.bin", scores)]:
        (OUT / name).write_bytes(
            gzip.compress(arr.astype("<f4").tobytes(), compresslevel=4, mtime=0)
        )
    summary = {
        "cells": len(data["ids"]),
        "layers": LAYERS,
        "walkability": {
            "source": "EPA National Walkability Index 2021",
            "coveredHexes": int(np.sum(walk["raw"] >= 0)),
            "missingHexes": int(np.sum(walk["raw"] < 0)),
        },
        "venues": data["counts"].tolist(),
        "chains": dict(
            zip(LAYERS, json.loads((CACHE / "chains.json").read_text()))
        ),
        "elevationSamples": int(terrain["count"].sum()),
        "sourceTilesUnavailable": terrain["unavailable"].tolist(),
        "over100miOrMissing": (raw < 0).sum(1).tolist(),
        "zeroCounts": (raw[counts] == 0).sum(1).tolist(),
        "rawQuartiles": [
            np.percentile(a[a >= 0], [0, 25, 50, 75, 100]).round(3).tolist()
            for a in raw
        ],
        "directoryCheck": json.loads((CACHE / "audit.json").read_text()),
    }
    print(summary)
    (OUT / "quality.json").write_text(json.dumps(summary, indent=2))


if __name__ == "__main__":
    amenities()
    export()
