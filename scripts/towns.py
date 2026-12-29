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
from places import VENUES
from walkability import LAYER, database

# No single definition of a lively center is right, so strength is the average over
# several. Each pair is a radius in miles and the fewest independent venues inside it.
# Every center also needs four kinds of venue and six venues that are not cafés.
CENTERS = [(0.35, 10), (0.5, 10), (0.5, 16), (0.75, 16)]
KINDS, BEYOND_CAFES = 4, 6
# Strength averages three things, so a tiny town with a few shops can't match a real
# hub: venues for its population, venues in all, and arts and culture venues.
ARTS = [
    "books",
    "music",
    "antiques",
    "gallery",
    "crafts",
    "arts center",
    "theater",
    "cinema",
    "music venue",
    "museum",
]
# A tourist strip repeats a few kinds, so each counts at most this many times among
# all venues and among arts venues. Gift shops help a center qualify but add nothing.
MOST_OF_A_KIND, MOST_OF_AN_ART = 5, 3
# Fewer residents than this earn no extra credit for being small.
FEWEST_RESIDENTS = 20_000
# How strongly nearby population discounts the venue count.
DISCOUNTS = [0.25, 0.5, 0.75]
# "Small" means at most this many residents within seven miles of the center.
TOWN_MILES = 7
MAX_RESIDENTS = 100_000
# The score averages a fade to zero at each distance. Keep the largest in step with
# townMiles in src/score.ts.
FADES = [10, 15]
REACH = max(FADES)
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
    r"barnes (&|and) noble|books-a-million|half price books|^michaels|hobby lobby|joann"
    r"|guitar center|\bamc\b|regal|cinemark|gamestop|blick|gnc|vitamin shoppe"
    r"|starbuck|dunkin|tim horton|mcdonald|caribou|dutch bros|scooter.s|biggby|panera"
    r"|7 brew|peet.s|krispy|einstein|barnie|hallmark|spencer.s|yankee candle"
    r"|things remembered|marcus (theat|cinema)|cinepolis|showcase cinema|2nd (&|and) charles"
    r"|follett|goodwill|edible arrangements|hickory farms|go! calendars|calendar club"
    r"|brookstone|boxlunch|little green apple|harry (&|and) david|disney store|hobbytown"
    r"|^f\.?y\.?e\.?$|papyrus|christmas tree shop|mardel|hastings ent|granite city food"
    r"|ripley|guinness world|hollywood wax|wonderworks|ole smoky"
)
# The two sources often name or place one venue differently. Within this many miles,
# matching kinds from different sources are one venue.
SAME_VENUE = 0.03


def same_venue(a, b, close):
    """Whether two nearby records, each a (name, kind, source), are one venue."""
    if a[0] == b[0]:
        return True
    if a[1] != b[1]:
        return False
    short, long = sorted((a[0], b[0]), key=len)
    return len(short) >= 5 and short in long or close and a[2] != b[2]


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
    mapped = len(found)
    venues = duckdb.sql(
        """select lon,lat,title,category from '.cache/venues-*.parquet'
      where country='US' and coalesce(operating_status,'open')='open' and confidence>=0.65
      and title is not null order by confidence desc,lon,lat,title"""
    ).fetchall()
    found += [
        (*v[:3], VENUES[v[3]]) for v in venues if not CHAINS.search(v[2].lower())
    ]
    cafes = duckdb.sql(
        """select lon,lat,title from '.cache/poi-*.parquet'
      where country='US' and coalesce(operating_status,'open')='open' and confidence>=0.65
      and category in ('coffee_shop','cafe') and title is not null
      order by confidence desc,lon,lat,title"""
    ).fetchall()
    found += [(*v, "café") for v in cafes if not CHAINS.search(v[2].lower())]
    xyz = sphere(np.array([v[:2] for v in found]))
    records = [(normalize(v[2]), v[3], i < mapped) for i, v in enumerate(found)]
    keep = np.ones(len(found), dtype=bool)
    for a, b in sorted(cKDTree(xyz).query_pairs(chord(0.1))):
        close = np.linalg.norm(xyz[a] - xyz[b]) <= chord(SAME_VENUE)
        if keep[a] and keep[b] and same_venue(records[a], records[b], close):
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


def fade(away):
    return np.mean([np.maximum(0, 1 - away / limit) for limit in FADES], axis=0)


def towns():
    xy, xyz, kinds = independents()
    codes = np.unique(kinds, return_inverse=True)[1]
    cafe = kinds == "café"

    def capped(near, counted, most):
        return np.array(
            [np.minimum(np.bincount(codes[i][counted[i]]), most).sum() for i in near]
        )

    tree = cKDTree(xyz)
    sizes, variety, culture, qualifies = [], [], [], []
    for radius, venues in CENTERS:
        near = tree.query_ball_point(xyz, chord(radius))
        size = np.array([len(i) for i in near])
        sizes.append(size)
        variety.append(capped(near, kinds != "gifts", MOST_OF_A_KIND))
        culture.append(capped(near, np.isin(kinds, ARTS), MOST_OF_AN_ART))
        qualifies.append(
            (size >= venues)
            & (np.array([(~cafe[i]).sum() for i in near]) >= BEYOND_CAFES)
            & (np.array([len(set(codes[i])) for i in near]) >= KINDS)
        )
    center = np.flatnonzero(np.any(qualifies, axis=0))
    people = residents(xyz[center])
    small = people <= MAX_RESIDENTS
    center, people = center[small], people[small]
    # Rank the centers that meet each definition. A place that misses one scores zero
    # there. The population floor stops a tiny town from dominating.
    strength = np.zeros(len(center))
    for size, art, ok in zip(variety, culture, qualifies):
        ok = ok[center]
        venues, crowd = size[center[ok]], np.maximum(people[ok], FEWEST_RESIDENTS)
        share = [rankdata(venues / crowd**power) for power in DISCOUNTS]
        parts = [np.mean(share, axis=0), rankdata(venues), rankdata(art[center[ok]])]
        strength[ok] += np.mean(parts, axis=0) / ok.sum()
    strength /= len(CENTERS)
    # Report venues within the widest radius.
    size = sizes[-1]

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
            value = strength[options] * fade(away)
            k = value.argmax()
            score[i], best[i] = value[k], options[k]
    # Average the score itself with its percentile among hexes in reach of a town.
    reached = score > 0
    score[reached] = (score[reached] + rankdata(score[reached]) / reached.sum()) / 2

    # Name each center after the place its hex is in, or else the nearest Census place.
    # The nearest one alone can be across a river, in another town.
    labels = json.loads((OUT / "labels.json").read_text())["cities"]
    places = np.fromfile(OUT / "cities.bin", dtype="<f4").reshape(-1, 2)
    named = cKDTree(sphere(places)).query(xyz[center])[1]
    home = cKDTree(hexes).query(xyz[center])[1]
    inside = ~grid["near"][home]
    named[inside] = grid["city"][home[inside]]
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
