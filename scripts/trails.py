"""Score hiking access from mapped trails and open public land near each hex."""

import gzip, json, time
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import requests
import shapely as s
from pyproj import Transformer
from scipy.spatial import cKDTree

from grid import CACHE, OUT, sphere
from metrics import chord, rank

# Unpaved footpaths, leaving out sidewalks, paved paths and closed trails.
HOSTS = ("maps.mail.ru/osm/tools/overpass", "overpass.private.coffee")
TILE = 3
QUERY = """[out:csv(::lat,::lon,len;false;",")][timeout:120];(
way[highway=path][footway!~"sidewalk|crossing"][access!~"^(private|no)$"][foot!~"^(private|no)$"][surface!~"paved|asphalt|concrete|paving"]({box});
way[highway=path][footway!~"sidewalk|crossing"][access!~"^(private|no)$"][foot!~"^(private|no)$"][surface=unpaved]({box});
way[highway=footway][footway!~"sidewalk|crossing"][access!~"^(private|no)$"][surface~"^(ground|dirt|earth|unpaved|gravel|fine_gravel|compacted|woodchips|grass|rock|sand)$"]({box});
);convert item ::geom=center(geom()),len=length();out geom;"""
# USGS Protected Areas Database 4.1: land owned outright or under easement that is
# open to the public, freely or with a permit or fee.
LANDS = (
    "https://services.arcgis.com/v01gqwM5QqNysAAi/arcgis/rest/services/"
    "Manager_Name_PADUS/FeatureServer/0/query"
)
FILTER = (
    "Pub_Access IN ('OA','RA') AND FeatClass IN ('Fee','Easement')"
    " AND GIS_Acres >= 100"
)
BBOX = (-107, 24, -66, 50)
# The score averages trail miles and public land within each distance. Details show
# the largest.
RADII = [5, 10]


def fetch_trails(centers):
    """One small CSV of trail midpoints and lengths in meters per map tile."""
    tiles = np.unique(np.floor(centers / TILE).astype(int), axis=0)

    def tile(corner):
        lon, lat = corner * TILE
        path = CACHE / f"trails-{lon}-{lat}.csv"
        if path.exists():
            return path
        query = QUERY.replace("{box}", f"{lat},{lon},{lat + TILE},{lon + TILE}")
        for attempt in range(8):
            try:
                r = requests.post(
                    f"https://{HOSTS[attempt % 2]}/api/interpreter",
                    data={"data": query},
                    headers={"User-Agent": "GemFinder/1.0 (one-time trail data check)"},
                    timeout=150,
                )
                # Errors arrive as HTML or a remark with a normal status.
                rows = r.text.strip().splitlines()
                if r.ok and all(row.count(",") == 2 for row in rows):
                    path.write_text(r.text)
                    print(path.name, len(rows), flush=True)
                    return path
            except requests.RequestException as e:
                print(e, flush=True)
            time.sleep(10 * (attempt + 1))
        raise RuntimeError(f"No trails for {corner}")

    with ThreadPoolExecutor(2) as pool:
        return list(pool.map(tile, tiles))


def fetch_lands():
    path = CACHE / "lands.json"
    if path.exists():
        return json.loads(path.read_text())

    def query(**params):
        for attempt in range(4):
            try:
                r = requests.post(
                    LANDS, data=dict(where=FILTER, f="json", **params), timeout=60
                )
                data = r.json()
                if "error" not in data:
                    return data
            except (requests.RequestException, ValueError) as e:
                print(e, flush=True)
            time.sleep(3 * (attempt + 1))
        raise RuntimeError("Incomplete protected lands")

    area = dict(
        geometry=",".join(map(str, BBOX)),
        geometryType="esriGeometryEnvelope",
        inSR=4326,
        spatialRel="esriSpatialRelIntersects",
    )
    ids = sorted(query(returnIdsOnly="true", **area)["objectIds"])
    print(len(ids), "public land areas", flush=True)

    def page(start):
        chunk = ids[start : start + 250]
        found = query(
            objectIds=",".join(map(str, chunk)),
            outFields="OBJECTID",
            outSR=5070,
            maxAllowableOffset=60,
            geometryPrecision=0,
        )["features"]
        if len(found) != len(chunk):
            raise RuntimeError("Incomplete protected lands")
        return [f["geometry"]["rings"] for f in found if f.get("geometry")]

    with ThreadPoolExecutor(6) as pool:
        rings = sum(pool.map(page, range(0, len(ids), 250)), [])
    path.write_text(json.dumps(rings, separators=(",", ":")))
    return rings


def trail_miles(centers, xyz):
    """Miles of trail in each hex, placing every trail at its midpoint."""
    rows = [
        np.loadtxt(path, delimiter=",", ndmin=2)
        for path in fetch_trails(centers)
        if path.stat().st_size
    ]
    # A trail that crosses a tile edge is in both files.
    lat, lon, meters = np.unique(np.concatenate(rows), axis=0).T
    away, cell = cKDTree(xyz).query(sphere(np.column_stack((lon, lat))))
    inside = away <= chord(2)
    print(f"{meters[inside].sum() / 1609.344:,.0f} trail miles", flush=True)
    return np.bincount(cell[inside], meters[inside] / 1609.344, minlength=len(xyz))


def public_share(centers):
    """Share of seven points across each hex that are on open public land."""
    x, y = Transformer.from_crs("EPSG:4326", "EPSG:5070", always_xy=True).transform(
        *centers.T
    )
    angle = np.arange(6) * np.pi / 3
    dx = np.append(0, 850 * np.cos(angle))
    dy = np.append(0, 850 * np.sin(angle))
    points = np.column_stack(((x[:, None] + dx).ravel(), (y[:, None] + dy).ravel()))
    rings, owner = [], []
    for j, area in enumerate(fetch_lands()):
        for ring in area:
            if len(ring) > 3:
                rings.append(s.linearrings(ring))
                owner.append(j)
    shapes, owner = s.polygons(rings), np.array(owner)
    s.prepare(shapes)
    public = np.zeros(len(points), dtype=bool)

    def mark(start):
        tree = s.STRtree(s.points(points[start : start + 500000]))
        ring, point = tree.query(shapes, predicate="intersects")
        # A point is in an area when an odd number of its rings surround it, which
        # handles holes and separate parts together.
        pairs, count = np.unique(
            owner[ring] * 500000 + point, return_counts=True
        )
        return start + np.unique(pairs[count % 2 == 1] % 500000)

    with ThreadPoolExecutor(4) as pool:
        for found in pool.map(mark, range(0, len(points), 500000)):
            public[found] = True
    share = public.reshape(-1, 7).mean(axis=1)
    print(f"{share.mean():.1%} open public land", flush=True)
    return share


def nearby(xyz, values, radius):
    """Sum each column over the hexes centered within a radius, and count them."""
    tree = cKDTree(xyz)
    columns = np.vstack((values, np.ones(len(xyz))))

    def block(start):
        found = tree.query_ball_point(xyz[start : start + 10000], chord(radius))
        sizes = np.array([len(i) for i in found])
        starts = np.append(0, np.cumsum(sizes)[:-1])
        return np.add.reduceat(columns[:, np.concatenate(found)], starts, axis=1)

    with ThreadPoolExecutor(4) as pool:
        return np.hstack(list(pool.map(block, range(0, len(xyz), 10000))))


def trails():
    grid = np.load(CACHE / "grid.npz")
    centers = grid["xy"]
    xyz = sphere(centers)
    values = np.vstack((trail_miles(centers, xyz), public_share(centers)))
    parts = []
    for radius in RADII:
        length, land, count = nearby(xyz, values, radius)
        for measure in (length, land / count):
            score = rank(measure)
            score[measure < 1e-6] = 0
            parts.append(score)
    access = np.mean(parts, axis=0)
    # Rank the average, so that 50 is the middle of the region.
    raw = np.where(access > 0, rank(access) * 100, 0).round(3)
    np.savez(CACHE / "trails.npz", ids=grid["ids"], raw=raw)
    details = np.vstack((np.rint(length), np.rint(land / count * 100)))
    (OUT / "trails.bin").write_bytes(
        gzip.compress(details.astype("<u2").tobytes(), compresslevel=6, mtime=0)
    )


if __name__ == "__main__":
    trails()
