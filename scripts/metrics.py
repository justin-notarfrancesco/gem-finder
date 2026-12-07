"""Deduplicate venues, measure great-circle distances and compute regional percentiles."""

from directories import target_coordinates
import gzip, re, json
import numpy as np
import duckdb
from scipy.spatial import cKDTree
from scipy.stats import rankdata
from grid import CACHE, OUT, sphere

R = 3958.7613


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
        re.sub("[^a-z0-9]", "", r[2].lower())
        .replace("starbuckscoffeecompany", "starbucks")
        .replace("dunkindonuts", "dunkin")
        for r in items
    ]
    xyz = sphere(xy)
    pairs = cKDTree(xyz).query_pairs(
        chord((450 if layer < 2 else 120) / 1609.344), output_type="ndarray"
    )
    keep = np.ones(len(items), dtype=bool)
    for a, b in sorted(map(tuple, pairs)):
        if keep[a] and (
            layer < 2
            or titles[a] == titles[b]
            or np.linalg.norm(xyz[a] - xyz[b])
            < chord((45 if layer == 2 else 18) / 1609.344)
        ):
            keep[b] = False
    return xy[keep]


def inventory():
    data = json.loads((CACHE / "stores-osm.json").read_text())
    places = [[], list(target_coordinates()), [], []]
    for el in data["elements"]:
        pt = el.get("center", el)
        title = el["tags"].get("brand") or el["tags"].get("name", "")
        if "target" in title.lower():
            j = 1
        elif "trader joe" in title.lower():
            j = 0
        else:
            continue
        places[j].append((pt["lon"], pt["lat"], title, 1.1))
    rows = duckdb.sql(
        """select lon,lat,title,confidence,category,brand_name from '.cache/poi-*.parquet'
      where country='US' and coalesce(operating_status,'open')='open' and confidence>=0.65 and title is not null"""
    ).fetchall()
    for x, y, name, conf, category, brand in rows:
        title = re.sub("[^a-z0-9]", "", name.lower())
        if title == "traderjoes" and category in (
            "specialty_foods_store",
            "grocery_store",
            "supermarket",
            "shopping",
            "food_and_beverage_store",
        ):
            j = 0
        elif title in ("target", "supertarget") and category in (
            "department_store",
            "superstore",
            "discount_store",
            "grocery_store",
            "shopping",
        ):
            j = 1
        elif category == "library" and "littlefreelibrary" not in title:
            j = 2
        elif category == "coffee_shop" or (
            category == "cafe"
            and re.search("coffee|espresso|roaster|starbucks|dunkin", title)
        ):
            j = 3
        else:
            continue
        places[j].append((x, y, name, conf))
    result = [clean(p, j) for j, p in enumerate(places)]
    print("Venues", list(map(len, result)))
    return result


def verify(stores):
    # Directory listings are grouped by city. Test for a store within 15 mi of its Census point.
    labels = json.loads((OUT / "labels.json").read_text())["cities"]
    xy = np.fromfile(OUT / "cities.bin", dtype="<f4").reshape(-1, 2)
    indexes = {}
    for i, r in enumerate(labels):
        indexes.setdefault(tuple(r), []).append(i)
    trees = [cKDTree(sphere(k)) for k in stores[:2]]
    report = {}
    for brand, state, names in json.loads((CACHE / "directories.json").read_text()):
        key = "Target" if brand == "target" else "Trader Joe's"
        section = report.setdefault(key, dict(checked=0, unmatched=[], not_geocoded=0))
        for name in set(names):
            i = indexes.get((name, state.upper()), [])
            i = [idx for idx in i if -105 <= xy[idx, 0] <= -66]
            if not i:
                section["not_geocoded"] += 1
                continue
            section["checked"] += 1
            dist = miles(trees[int(brand == "target")].query(sphere(xy[i]))[0].min())
            if dist > 15:
                section["unmatched"].append([name, state, round(float(dist), 1)])
    print("Directory audit", report)
    return report


def amenities():
    grid = np.load(CACHE / "grid.npz")
    xyz = sphere(grid["xy"])
    points = inventory()
    audit = verify(points)
    raw = []
    for j, layer in enumerate(points):
        tree = cKDTree(sphere(layer))
        if j < 2:
            vals = miles(tree.query(xyz)[0])
            vals[vals > 100] = -1
        else:
            vals = tree.query_ball_point(xyz, r=chord(5), return_length=True)
        raw.append(vals)
    np.savez(
        CACHE / "amenities.npz",
        ids=grid["ids"],
        raw=np.array(raw),
        counts=list(map(len, points)),
    )
    (CACHE / "audit.json").write_text(json.dumps(audit, indent=2))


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
    raw = np.vstack([data["raw"], np.nan_to_num(terrain["std"], nan=-1.0), walk["raw"]])
    # Preserve EPA's fixed scale across regions. Missing values (-1) score zero.
    walk_score = np.maximum(0, (walk["raw"] - 1) / 19)
    regional = [rank(x, j < 2) for j, x in enumerate(raw[:5])]
    scores = np.vstack([*regional, walk_score])
    scores[2:4][raw[2:4] == 0] = 0
    assert np.isfinite(scores).all() and scores.max() <= 1 and scores.min() >= 0
    for name, arr in [("raw.bin", raw), ("metrics.bin", scores)]:
        (OUT / name).write_bytes(
            gzip.compress(arr.astype("<f4").tobytes(), compresslevel=4, mtime=0)
        )
    summary = {
        "cells": len(data["ids"]),
        "layers": [
            "traderJoes",
            "target",
            "libraries",
            "coffee",
            "terrain",
            "walkability",
        ],
        "walkability": {
            "source": "EPA National Walkability Index 2021",
            "coveredHexes": int(np.sum(walk["raw"] >= 0)),
            "missingHexes": int(np.sum(walk["raw"] < 0)),
        },
        "venues": data["counts"].tolist(),
        "elevationSamples": int(terrain["count"].sum()),
        "sourceTilesUnavailable": terrain["unavailable"].tolist(),
        "over100miOrMissing": (raw < 0).sum(1).tolist(),
        "zeroCounts": (raw[2:4] == 0).sum(1).tolist(),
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
