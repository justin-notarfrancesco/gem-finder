"""Precompute straight-line distances to US shores, independent of public access."""

import gzip
import json
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlencode
import numpy as np
from pyproj import Transformer
from scipy.spatial import cKDTree
import shapely as s
from grid import CACHE, OUT, download, read_shapes, sphere
from metrics import miles

COAST = "https://www2.census.gov/geo/tiger/TIGER2024/COASTLINE/tl_2024_us_coastline.zip"
WATER = "https://hydro.nationalmap.gov/arcgis/rest/services/nhd/MapServer/12/query?"
# Census areal hydrography covers the sounds and rivers that NHD lakes leave out.
AREAL = (
    "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Hydro/"
    "MapServer/1/query?"
)
# Bays, estuaries and sounds, then rivers and braided rivers.
SOUNDS = ("H2051", "H3010", "H3020")
# A bay or river counts where it is at least this many meters (a quarter mile) wide.
MIN_WIDTH = 402
WORDS = {
    "Riv": "River",
    "Crk": "Creek",
    "Byu": "Bayou",
    "Lk": "Lake",
    "Cv": "Cove",
    "Chnnl": "Channel",
    "Cnl": "Canal",
    "Hbr": "Harbor",
    "Inlt": "Inlet",
    "Br": "Branch",
    "Frk": "Fork",
    "Strm": "Stream",
    "Brk": "Brook",
    "N": "North",
    "S": "South",
    "E": "East",
    "W": "West",
}
BBOX = (-107, 24, -66, 50)
ACRE_KM2 = 0.0040468564224
GREAT = {
    "01618946": "Lake Superior",
    "01624619": "Lake Huron",
    "01623080": "Lake Michigan",
    "01075813": "Lake Erie",
    "00970427": "Lake Ontario",
}
# Keep perennial and unspecified lakes, general reservoirs and water storage.
# Skip intermittent ponds and facilities classified as industrial or treatment.
CODES = {
    39000,
    39004,
    39009,
    39010,
    39011,
    39012,
    43600,
    43613,
    43614,
    43615,
    43617,
    43618,
    43619,
    43621,
}


def features():
    # Split by size and name so each response fits the service's transfer limit.
    for key, condition in [
        ("biglakes", "AREASQKM >= 20.234282 AND GNIS_NAME IS NOT NULL"),
        (
            "smalllakes",
            "AREASQKM >= 4.046856 AND AREASQKM < 20.234282 AND GNIS_NAME IS NOT NULL",
        ),
        ("unnamed", "AREASQKM >= 4.046856 AND GNIS_NAME IS NULL"),
    ]:
        params = dict(
            where="FTYPE IN (390,436) AND " + condition,
            outFields="GNIS_NAME,GNIS_ID,AREASQKM,FTYPE,FCODE,OBJECTID",
            geometry=",".join(map(str, BBOX)),
            inSR=4326,
            geometryType="esriGeometryEnvelope",
            spatialRel="esriSpatialRelIntersects",
            outSR=4326,
            maxAllowableOffset="0.00065",
            f="geojson",
        )
        path = download(WATER + urlencode(params), CACHE / (key + ".geojson"))
        result = json.loads(path.read_bytes())
        if result.get("exceededTransferLimit") or len(result["features"]) >= 2000:
            raise ValueError("Split the USGS query before building the shoreline index")
        yield from result["features"]


def areal():
    """Census bays, sounds and rivers. Counties split them, so pieces can be small."""
    kinds = ",".join(f"'{k}'" for k in SOUNDS)
    limits = [250_000, 500_000, 1_000_000, 4_000_000, 1e12]
    for low, high in zip(limits, limits[1:]):
        params = dict(
            where=f"MTFCC IN ({kinds}) AND AREAWATER >= {low:.0f}"
            f" AND AREAWATER < {high:.0f}",
            outFields="NAME",
            geometry=",".join(map(str, BBOX)),
            inSR=4326,
            geometryType="esriGeometryEnvelope",
            spatialRel="esriSpatialRelIntersects",
            outSR=4326,
            maxAllowableOffset="0.0002",
            f="geojson",
        )
        path = download(AREAL + urlencode(params), CACHE / f"areal-{low}.geojson")
        result = json.loads(path.read_bytes())
        if "features" not in result or result.get("exceededTransferLimit"):
            path.unlink()
            raise ValueError("Incomplete Census water response")
        yield from result["features"]


def full_name(name):
    """Spell out the Census abbreviations, as in Pamlico Riv."""
    words = (name or "").split()
    return " ".join(WORDS.get(w, w) for w in words) or "Unnamed bay or river"


def sounds():
    """Shore samples and names for bays, sounds and rivers at least MIN_WIDTH wide."""
    found = [f for f in areal() if f["geometry"]]
    project = Transformer.from_crs("EPSG:4326", "EPSG:5070", always_xy=True)
    shapes = s.make_valid(
        s.transform(
            [s.geometry.shape(f["geometry"]) for f in found],
            lambda p: np.column_stack(project.transform(*p.T)),
        )
    )
    # County lines run down the middle of rivers, so join the pieces before
    # measuring width. Shrinking and regrowing them removes the narrow stretches.
    waters = s.get_parts(s.union_all(shapes))
    waters = waters[np.argsort(-s.get_num_coordinates(waters))]
    half = MIN_WIDTH / 2

    def widen(water):
        core = s.buffer(water, -half, quad_segs=4)
        return s.boundary(s.buffer(core, half, quad_segs=4))

    with ThreadPoolExecutor(4) as pool:
        lines = np.array(list(pool.map(widen, waters)))
    xy = s.get_coordinates(s.segmentize(lines[~s.is_empty(lines)], 89))
    # Name each sample after the closest piece.
    tree = s.STRtree(shapes)

    def closest(start):
        points = s.points(xy[start : start + 100000])
        return tree.query_nearest(points, all_matches=False)[1]

    with ThreadPoolExecutor(4) as pool:
        piece = np.concatenate(list(pool.map(closest, range(0, len(xy), 100000))))
    named = [full_name(f["properties"]["NAME"]) for f in found]
    names, code = np.unique(named, return_inverse=True)
    lon, lat = project.transform(*xy.T, direction="INVERSE")
    print("Sounds and wide rivers", len(np.unique(code[piece])), "names", flush=True)
    return np.column_stack((lon, lat)), code[piece], names.tolist()


def samples(lines):
    # Densify to at most 0.0008 degrees (~89 m) between shore samples.
    xy, index = s.get_coordinates(s.segmentize(lines, 0.0008), return_index=True)
    return xy, index


def nearest(centers, points, labels):
    chord, ids = cKDTree(sphere(points)).query(centers, workers=4)
    distance = np.rint(miles(chord) * 10).astype("<u2")
    print("Within 10 miles:", int((distance <= 100).sum()), flush=True)
    return distance, labels[ids].astype("<u2")


def water():
    centers = sphere(np.load(CACHE / "grid.npz")["xy"])
    download(COAST, CACHE / "coastline.zip")
    lines, props = read_shapes("coastline.zip", bbox=BBOX, columns=["NAME"])
    names = ["Atlantic Ocean", "Gulf Coast", *GREAT.values()]
    ocean = np.isin(props["NAME"], ["Atlantic", "Gulf"])
    xy, idx = samples(lines[ocean])
    columns = list(
        nearest(centers, xy, (props["NAME"][ocean][idx] == "Gulf").astype(int))
    )

    lakes, sizes, great = [], [], {}
    for f in features():
        p = f["properties"]
        acres = p["AREASQKM"] / ACRE_KM2
        if p["FCODE"] not in CODES or acres < 1000:
            continue
        shape = s.geometry.shape(f["geometry"])
        if not shape.is_valid:
            shape = shape.buffer(0)
        if shape.is_empty:
            continue
        if p["GNIS_ID"] in GREAT:
            great[p["GNIS_ID"]] = shape.boundary
            continue
        lakes.append(shape.boundary)
        sizes.append(acres)
        name = (p["GNIS_NAME"] or "").strip()
        names.append(
            name or ("Unnamed reservoir" if p["FTYPE"] == 436 else "Unnamed lake")
        )

    # TIGER separates the Great Lakes from the ocean but doesn't name each
    # lake. Use NHD only for the identity of the closest Great Lakes coast.
    xy, _ = samples(lines[props["NAME"] == "Great Lakes"])
    refs, ref_ids = samples([great[k] for k in GREAT])
    _, match = cKDTree(sphere(refs)).query(sphere(xy), workers=4)
    columns.extend(nearest(centers, xy, ref_ids[match] + 2))

    # Keep only actual US shoreline samples, without manufacturing a shoreline
    # along the international border through the middle of a lake.
    xy, owner = samples(lakes)
    counties, _ = read_shapes("tiger-counties.zip", bbox=BBOX, columns=["GEOID"])
    inside = np.zeros(len(xy), dtype=bool)
    for start in range(0, len(xy), 300000):
        tree = s.STRtree(s.points(xy[start : start + 300000]))
        _, indices = tree.query(counties, predicate="covers")
        inside[start + indices] = True
    xy, owner = xy[inside], owner[inside]
    labels = owner + 2 + len(GREAT)
    acres = np.array(sizes)[owner]
    for minimum in (1000, 5000, 10000):
        selected = acres >= minimum
        print(
            minimum,
            "acres:",
            len(np.unique(owner[selected])),
            "waterbodies",
            flush=True,
        )
        columns.extend(nearest(centers, xy[selected], labels[selected]))

    xy, code, titles = sounds()
    columns.extend(nearest(centers, xy, code + len(names)))
    names.extend(titles)
    if len(names) > 65535:
        raise ValueError("Too many shoreline labels")

    print(
        "Default matches",
        int((np.minimum.reduce([columns[j] for j in (0, 2, 6, 10)]) <= 100).sum()),
    )
    (OUT / "water.bin").write_bytes(
        gzip.compress(b"".join(c.tobytes() for c in columns), compresslevel=6, mtime=0)
    )
    (OUT / "water.json").write_text(json.dumps(names, separators=(",", ":")))


if __name__ == "__main__":
    water()
