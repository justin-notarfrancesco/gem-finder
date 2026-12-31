"""One list of cafés and coffee shops, for the Cafés layer and for indie towns."""

import json, re, unicodedata
import duckdb
import numpy as np
import shapely as s
from scipy.spatial import cKDTree

from grid import CACHE, read_shapes, sphere

# Overture's lowest confidence for a record to count.
CONFIDENCE = 0.65
# Overture files many other businesses under "cafe", so those also need a name that
# fits. Cafés named anything else can still come from OpenStreetMap.
CAFE_NAME = re.compile(
    r"caf|coffee|espresso|roast|latte|java|mocha|cappuc|barista|brew|bean|grind|perk"
)
NOT_CAFE = re.compile(r"cafeteria|internet|cyber|sweepstake|insurance|school|hospital")
CHAIN = re.compile(r"starbucks|dunkin")
# Records this many miles apart are one place if their names match, or if they come
# from different sources and are closer still.
SAME_NAME, SAME_SPOT = 0.1, 0.02


def plain(name):
    name = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
    return re.sub("[^a-z0-9 ]", "", name.lower().replace("&", " and ")).strip()


def core(name):
    """A name without the words that one source adds and another leaves out."""
    name = plain(name)
    chain = CHAIN.search(name)
    if chain:
        return chain[0]
    extra = r"\b(the|coffee|cafe|caffe|shop|house|coffeehouse|roasters?|company|co|llc|inc|and)\b"
    return re.sub(" ", "", re.sub(extra, "", name)) or name.replace(" ", "")


def alike(a, b):
    short, long = sorted((a, b), key=len)
    return short == long or len(short) >= 5 and short in long


def mapped():
    found = []
    for el in json.loads((CACHE / "cafes-osm.json").read_text())["elements"]:
        tags, point = el["tags"], el.get("center", el)
        if tags.get("amenity") in ("cafe", "fast_food", "restaurant") or (
            tags.get("shop") == "coffee"
        ):
            found.append((point["lon"], point["lat"], tags["name"]))
    # The OSM query box includes parts of Canada, Mexico and the Caribbean.
    counties, _ = read_shapes("counties.zip")
    points = s.points([v[:2] for v in found])
    inside = np.unique(s.STRtree(counties).query(points, predicate="within")[0])
    return [found[i] for i in inside]


def listed():
    rows = duckdb.sql(
        f"""select lon,lat,title,category from '{CACHE}/poi-*.parquet'
      where country='US' and coalesce(operating_status,'open')='open'
      and confidence>={CONFIDENCE} and title is not null
      order by confidence desc,lon,lat,title"""
    ).fetchall()
    found = []
    for x, y, title, category in rows:
        name = plain(title)
        if (
            category in ("coffee_shop", "coffee_roastery")
            or category in ("cafe", "internet_cafe")
            and CAFE_NAME.search(name)
            and not NOT_CAFE.search(name)
            or category in ("donut_shop", "fast_food_restaurant", "bakery", "restaurant")
            and re.match(CHAIN, name)
        ):
            found.append((x, y, title))
    return found


def cafes():
    """Longitude, latitude and name of each, with duplicates merged."""
    first = mapped()
    found = first + listed()
    xyz = sphere(np.array([v[:2] for v in found]))
    names = [core(v[2]) for v in found]
    keep = np.ones(len(found), dtype=bool)
    chord = lambda mi: 2 * np.sin(mi / (2 * 3958.7613))
    for a, b in sorted(cKDTree(xyz).query_pairs(chord(SAME_NAME))):
        if not (keep[a] and keep[b]):
            continue
        across = a < len(first) <= b
        close = np.linalg.norm(xyz[a] - xyz[b]) <= chord(SAME_SPOT)
        if alike(names[a], names[b]) or across and close:
            keep[b] = False
    result = [v for v, k in zip(found, keep) if k]
    print(f"{len(result):,} cafés, {int(keep[: len(first)].sum()):,} of them mapped in OSM")
    return result
