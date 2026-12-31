"""Find lively downtowns and score each hex by the best one nearby."""

import gzip, json, re
import duckdb
import numpy as np
import pyogrio
import shapely as s
from pyproj import Transformer
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

from cafes import plain
from grid import CACHE, OUT, read_shapes, sphere
from indie import (
    EXHIBITS,
    COOP_SHOPS,
    EXHIBITS_APART,
    NIGHTLIFE_APART,
    SHARE_WORD,
    full_name,
    is_exhibit,
    is_musical,
    kind_of,
    same_night_spot,
    same_place,
    share_word,
)
from libraries import part_of_library
from metrics import chord, miles, normalize
from places import VENUES
from walkability import LAYER, database

# No single definition of a lively center is right, so strength is the average over
# several. Each pair is a radius in miles and the fewest independent venues inside it.
# Every center also needs four kinds of venue. Cafés are a layer of their own.
CENTERS = [(0.35, 10), (0.5, 10), (0.5, 16), (0.75, 16)]
KINDS = 4
# Strength averages venues for the population and venues in all, so a tiny town with a
# few shops can't match a real hub. Gift shops help a center qualify but add nothing.
# Fewer residents than this earn no extra credit for being small.
FEWEST_RESIDENTS = 20_000
# How strongly nearby population discounts the venue count.
DISCOUNTS = [0.25, 0.5, 0.75]
# Residents are counted within seven miles of the center. Centers with at most this
# many set the scale, and those in bigger places are placed on it, so a city's many
# venues don't push small towns down.
TOWN_MILES = 7
SCALE_RESIDENTS = 100_000
# The score averages a fade to zero at each distance. Keep the largest in step with
# townMiles in src/score.ts.
FADES = [10, 15]
REACH = max(FADES)
# Hexes this many miles from a center or closer get full credit. No point is farther
# than about 0.95 miles from the middle of its hex, so a town's score doesn't depend
# on where the grid happens to fall.
FULL_CREDIT = 1
NONE = 65535
CURVE = 1000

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
    "museum": "museum",
    "gift": "gifts",
}
# The two sources often name or place one venue differently. Within this many miles,
# matching kinds from different sources are one venue.
SAME_VENUE = 0.03


def book_core(name):
    """A bookstore's name without the words that sources write differently."""
    extra = r"\b(the|and|new|used|books?|book ?(store|shop|shoppe|sellers?)|store|shop|llc|inc|co)\b"
    return re.sub(" ", "", re.sub(extra, "", plain(name)))


def same_venue(a, b, close):
    """Whether two nearby records, each a (name, kind, source, core), are one venue."""
    if a[0] == b[0]:
        return True
    if a[1] != b[1]:
        return False
    if a[3] and a[3] == b[3]:
        return True
    short, long = sorted((a[0], b[0]), key=len)
    return len(short) >= 5 and short in long or close and a[2] != b[2]


def osm(name):
    return json.loads((CACHE / name).read_text())["elements"]


def confirmed(venues):
    """Leave out music venues that nothing but Overture's category says are any."""
    spots = [(el.get("center", el), el["tags"]["name"]) for el in osm("nightlife-osm.json")]
    tree = cKDTree(sphere(np.array([(p["lon"], p["lat"]) for p, _ in spots])))
    names = [full_name(name) for _, name in spots]
    near = tree.query_ball_point(
        sphere(np.array([v[:2] for v in venues])), chord(NIGHTLIFE_APART)
    )
    return [
        v
        for v, around in zip(venues, near)
        if v[3] != "music venue"
        or is_musical(v[2])
        or any(same_night_spot(full_name(v[2]), names[i]) for i in around)
    ]


def extra_exhibits(found, xyz, mapped):
    """All but one building of each open-air museum."""
    spots = np.array([i for i in range(mapped) if is_exhibit(*found[i][2:4])])
    pairs = cKDTree(xyz[spots]).query_pairs(chord(EXHIBITS_APART), output_type="ndarray")
    links = coo_matrix((np.ones(len(pairs)), pairs.T), shape=(len(spots),) * 2)
    group = connected_components(links, directed=False)[1]
    big = np.bincount(group)[group] >= EXHIBITS
    first = np.zeros(len(spots), dtype=bool)
    first[np.unique(group, return_index=True)[1]] = True
    return spots[big & ~first]


def independents():
    found = []
    elements = osm("towns-osm.json") + osm("museums-osm.json")
    # Food co-ops are mapped as supermarkets.
    elements += [
        {**el, "tags": {"name": el["tags"]["name"], "shop": "health_food"}}
        for el in osm("coops-osm.json")
        if el["tags"]["shop"] in COOP_SHOPS
    ]
    # A place with tags from both queries is in both files.
    for el in {(el["type"], el["id"]): el for el in elements}.values():
        tags, point = el["tags"], el.get("center", el)
        kinds = [
            KIND[tags[key]]
            for key in ("shop", "tourism", "amenity", "craft")
            if tags.get(key) in KIND
        ]
        # A theater or gallery that is also tagged as a museum or gift shop is the former.
        kind = min(kinds, key=("museum", "gifts").__contains__, default=None)
        kind = kind and kind_of(tags["name"], kind)
        if kind:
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
    listed = [(*v[:3], kind_of(v[2], VENUES[v[3]])) for v in venues]
    found += confirmed([v for v in listed if v[3]])
    xyz = sphere(np.array([v[:2] for v in found]))
    records = [
        (normalize(v[2]), v[3], i < mapped, v[3] == "books" and book_core(v[2]))
        for i, v in enumerate(found)
    ]
    names = [full_name(v[2]) for v in found]
    # Libraries are a layer of their own, so they and their shops do not count here.
    keep = ~part_of_library(found)
    keep[extra_exhibits(found, xyz, mapped)] = False
    for a, b in sorted(cKDTree(xyz).query_pairs(chord(0.1))):
        close = np.linalg.norm(xyz[a] - xyz[b]) <= chord(SAME_VENUE) and (
            records[a][1] not in SHARE_WORD or share_word(names[a], names[b])
        )
        if not (keep[a] and keep[b]):
            continue
        if same_venue(records[a], records[b], close):
            keep[b] = False
        elif records[a][1] != records[b][1] and same_place(names[a], names[b]):
            # A place's own gift shop is part of the place.
            keep[a if records[a][1] == "gifts" else b] = False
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
    past = np.maximum(0, away - FULL_CREDIT)
    return np.mean(
        [np.maximum(0, 1 - past / (limit - FULL_CREDIT)) for limit in FADES], axis=0
    )


def percentile(values, scale):
    """Where values fall among the scale's, from 0 to 1, giving ties their average."""
    scale = np.sort(scale)
    left, right = (np.searchsorted(scale, values, side) for side in ("left", "right"))
    return np.minimum((left + right + 1) / 2 / len(scale), 1)


def towns():
    xy, xyz, kinds = independents()
    kind_names, codes = np.unique(kinds, return_inverse=True)
    tree = cKDTree(xyz)
    sizes, counted, qualifies = [], [], []
    for radius, venues in CENTERS:
        near = tree.query_ball_point(xyz, chord(radius))
        size = np.array([len(i) for i in near])
        sizes.append(size)
        counted.append(np.array([(kinds[i] != "gifts").sum() for i in near]))
        qualifies.append(
            (size >= venues)
            & (np.array([len(set(codes[i])) for i in near]) >= KINDS)
        )
    center = np.flatnonzero(np.any(qualifies, axis=0))
    people = residents(xyz[center])
    small = people <= SCALE_RESIDENTS
    # Rank the centers that meet each definition. A place that misses one scores zero
    # there. The population floor stops a tiny town from dominating.
    strength = np.zeros(len(center))
    for size, ok in zip(counted, qualifies):
        ok = ok[center]
        venues, crowd = size[center[ok]], np.maximum(people[ok], FEWEST_RESIDENTS)
        ranks = lambda v: percentile(v, v[small[ok]])
        share = [ranks(venues / crowd**power) for power in DISCOUNTS]
        strength[ok] += np.mean([np.mean(share, axis=0), ranks(venues)], axis=0)
    strength /= len(CENTERS)
    # Report venues within the widest radius, in all and by kind.
    size = sizes[-1]
    around = tree.query_ball_point(xyz[center], chord(CENTERS[-1][0]))
    by_kind = np.array(
        [np.bincount(codes[i], minlength=len(kind_names)) for i in around]
    )

    grid = np.load(CACHE / "grid.npz")
    hexes = sphere(grid["xy"])
    n = len(hexes)
    score = np.zeros(n)
    best = np.full(n, -1)
    # The same from small centers alone, which set the scale.
    small_score = np.zeros(n)
    small_best = np.full(n, -1)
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
            value = value * small[options]
            k = value.argmax()
            if value[k]:
                small_score[i], small_best[i] = value[k], options[k]
    # Average the score itself with its percentile among hexes in reach of a small one.
    reached = score > 0
    # The same conversion at evenly spaced values, so the app can score a hex by
    # another town when someone's settings rule out its best one.
    steps = np.linspace(0, 1, CURVE + 1)
    ordered = np.sort(small_score[small_score > 0])
    curve = (steps + np.searchsorted(ordered, steps, "right") / len(ordered)) / 2
    score[reached] = (score[reached] + percentile(score[reached], ordered)) / 2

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
    # Small centers that are the best small one somewhere can name Top 25 entries.
    naming = np.unique(small_best[small_best >= 0])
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
    # Towns the app can choose between: every one above in the same order, then the
    # strongest center in each other place, which counts only if its neighbors don't.
    strongest = {}
    for k in np.argsort(-strength, kind="stable"):
        strongest.setdefault(int(named[k]), k)
    known = {int(named[k]) for k in used}
    rest = {k for place, k in strongest.items() if place not in known}
    listed = [*used, *sorted(rest)]
    # The hex nearest each naming center among those it is best for, if it is close
    # enough to mark the spot. Busiest first.
    spot = {}
    hexes_in = np.flatnonzero(small_best >= 0)
    apart = np.rint(
        miles(np.linalg.norm(xyz[center[small_best[hexes_in]]] - hexes[hexes_in], axis=1))
        * 10
    )
    for i, tenths in zip(hexes_in, apart):
        k = int(small_best[i])
        if k not in spot or tenths < spot[k][0]:
            spot[k] = (tenths, int(i))
    busiest = sorted(naming.tolist(), key=lambda k: (-size[center[k]], k))
    downtowns = [
        [*labels[named[k]], spot[k][1]] for k in busiest if spot[k][0] <= 10
    ]
    (OUT / "small-towns.json").write_text(
        json.dumps(
            dict(
                kinds=kind_names.tolist(),
                curve=curve.round(5).tolist(),
                towns=[
                    [
                        *labels[named[k]],
                        int(size[center[k]]),
                        int(people[k]),
                        by_kind[k].tolist(),
                        *xy[center[k]].round(4).tolist(),
                        round(float(strength[k]), 5),
                    ]
                    for k in listed
                ],
                downtowns=downtowns,
            ),
            separators=(",", ":"),
            ensure_ascii=False,
        )
    )
    np.savez(CACHE / "towns.npz", ids=grid["ids"], raw=raw)
    print(
        f"{len(xy):,} independent venues, {len(center):,} downtown center points,",
        f"{has.sum():,} hexes within {REACH} mi",
    )


if __name__ == "__main__":
    towns()
