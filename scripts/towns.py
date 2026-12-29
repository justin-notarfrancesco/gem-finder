"""Find lively small-town centers and score each hex by the best one nearby."""

import gzip, json, re
import duckdb
import numpy as np
import pyogrio
import shapely as s
from pyproj import Transformer
from scipy.spatial import cKDTree
from scipy.stats import rankdata

from grid import CACHE, OUT, read_shapes, sphere
from metrics import chord, miles, normalize
from walkability import LAYER, database

# A center is five or more independent venues of three or more kinds within half a
# mile, at least three of them not cafés.
CENTER_MILES = 0.5
VENUES, KINDS, BEYOND_CAFES = 5, 3, 3
# "Small" means at most this many residents within seven miles of the center.
TOWN_MILES = 7
MAX_RESIDENTS = 100_000
# The score fades to zero at this distance. Keep in step with townMiles in src/score.ts.
REACH = 15
NONE = 65535

KIND = {
    "books": "books",
    "music": "music",
    "antiques": "antiques",
    "art": "gallery",
    "gallery": "gallery",
    "craft": "crafts",
    "pottery": "crafts",
    "arts_centre": "arts center",
    "theatre": "theater",
    "cinema": "cinema",
    "music_venue": "music venue",
    "marketplace": "market",
    "farm": "market",
    "cheese": "food shop",
    "health_food": "food shop",
    "brewery": "maker",
    "winery": "maker",
    "distillery": "maker",
    "cider": "maker",
}
CHAINS = re.compile(
    r"barnes (&|and) noble|books-a-million|half price books|michaels|hobby lobby|joann"
    r"|guitar center|\bamc\b|regal|cinemark|gamestop|blick|gnc|vitamin shoppe"
    r"|starbuck|dunkin|tim horton|mcdonald|caribou|dutch bros|scooter.s|biggby|panera"
    r"|7 brew|peet.s|krispy|einstein|barnie"
)


def independents():
    found = []
    for el in json.loads((CACHE / "towns-osm.json").read_text())["elements"]:
        tags, point = el["tags"], el.get("center", el)
        kind = next(
            (
                KIND[tags[key]]
                for key in ("shop", "tourism", "amenity", "craft")
                if tags.get(key) in KIND
            ),
            None,
        )
        if kind and not CHAINS.search(tags["name"].lower()):
            found.append((point["lon"], point["lat"], tags["name"], kind))
    # The OSM query box includes parts of Canada, Mexico and the Caribbean.
    counties, _ = read_shapes("counties.zip")
    points = s.points([v[:2] for v in found])
    inside = np.unique(s.STRtree(counties).query(points, predicate="within")[0])
    found = [found[i] for i in inside]
    cafes = duckdb.sql(
        """select lon,lat,title from '.cache/poi-*.parquet'
      where country='US' and coalesce(operating_status,'open')='open' and confidence>=0.65
      and category in ('coffee_shop','cafe') and title is not null
      order by confidence desc,lon,lat,title"""
    ).fetchall()
    found += [(*v, "café") for v in cafes if not CHAINS.search(v[2].lower())]
    xyz = sphere(np.array([v[:2] for v in found]))
    names = [normalize(v[2]) for v in found]
    keep = np.ones(len(found), dtype=bool)
    for a, b in sorted(cKDTree(xyz).query_pairs(chord(0.1))):
        if keep[a] and names[a] == names[b]:
            keep[b] = False
    kinds = np.array([v[3] for v in found])[keep]
    return np.array([v[:2] for v in found])[keep], xyz[keep], kinds


def residents(xyz):
    """Total people in block groups whose centers are within TOWN_MILES."""
    meta, _, shapes, (people,) = pyogrio.raw.read(
        database(), layer=LAYER, columns=["TotPop"]
    )
    centers = s.centroid(s.from_wkb(shapes))
    x, y = Transformer.from_crs(meta["crs"], "EPSG:4326", always_xy=True).transform(
        s.get_x(centers), s.get_y(centers)
    )
    ok = np.isfinite(x) & np.isfinite(y)
    tree = cKDTree(sphere(np.column_stack((x, y))[ok]))
    people = people[ok].astype(float)
    return np.array(
        [people[i].sum() for i in tree.query_ball_point(xyz, chord(TOWN_MILES))]
    )


def towns():
    xy, xyz, kinds = independents()
    codes = np.unique(kinds, return_inverse=True)[1]
    cafe = kinds == "café"
    near = cKDTree(xyz).query_ball_point(xyz, chord(CENTER_MILES))
    size = np.array([len(i) for i in near])
    center = np.flatnonzero(
        (size >= VENUES)
        & (np.array([(~cafe[i]).sum() for i in near]) >= BEYOND_CAFES)
        & (np.array([len(set(codes[i])) for i in near]) >= KINDS)
    )
    people = residents(xyz[center])
    small = people <= MAX_RESIDENTS
    center, people = center[small], people[small]
    # Venues per resident, damped so a hamlet with few people cannot dominate.
    strength = rankdata(size[center] / np.sqrt(np.maximum(people, 3000))) / len(center)

    grid = np.load(CACHE / "grid.npz")
    hexes = sphere(grid["xy"])
    n = len(hexes)
    score = np.zeros(n)
    best = np.full(n, -1)
    tree = cKDTree(xyz[center])
    for start in range(0, n, 20000):
        block = hexes[start : start + 20000]
        for i, options in enumerate(tree.query_ball_point(block, chord(REACH)), start):
            if not options:
                continue
            away = miles(np.linalg.norm(xyz[center[options]] - hexes[i], axis=1))
            value = strength[options] * (1 - away / REACH)
            k = value.argmax()
            score[i], best[i] = value[k], options[k]

    # Name each center after the nearest Census place.
    labels = json.loads((OUT / "labels.json").read_text())["cities"]
    places = np.fromfile(OUT / "cities.bin", dtype="<f4").reshape(-1, 2)
    named = cKDTree(sphere(places)).query(xyz[center])[1]
    # Decide on the rounded score so a town is named only where it counts.
    raw = (score * 100).round(3)
    has = raw > 0
    used = np.unique(best[has])
    away = np.full(n, NONE)
    away[has] = np.rint(
        miles(np.linalg.norm(xyz[center[best[has]]] - hexes[has], axis=1)) * 10
    )
    index = np.full(n, NONE)
    index[has] = np.searchsorted(used, best[has])
    assert len(used) < NONE
    walk = np.load(CACHE / "walkability.npz")
    assert np.array_equal(walk["ids"], grid["ids"])
    # Round up so a displayed density never passes a limit the exact one exceeds.
    density = np.where(
        walk["density"] < 0, NONE, np.minimum(np.ceil(walk["density"]), NONE - 1)
    )
    columns = np.vstack([index, away, density]).astype("<u2")
    (OUT / "small-towns.bin").write_bytes(
        gzip.compress(columns.tobytes(), compresslevel=6, mtime=0)
    )
    (OUT / "small-towns.json").write_text(
        json.dumps(
            [[*labels[named[k]], int(size[center[k]])] for k in used],
            separators=(",", ":"),
            ensure_ascii=False,
        )
    )
    np.savez(CACHE / "towns.npz", ids=grid["ids"], raw=raw)
    print(
        f"{len(xy):,} independent venues, {len(center):,} center points in small towns,",
        f"{has.sum():,} hexes within {REACH} mi",
    )


if __name__ == "__main__":
    towns()
