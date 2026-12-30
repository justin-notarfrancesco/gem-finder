"""Create a deterministic, land-centered H3 grid and place index."""

from pathlib import Path
from zipfile import ZipFile
import csv, io, json, subprocess
import numpy as np
import h3.api.basic_int as h3
import pyogrio, shapely as s
from scipy.spatial import cKDTree
from pyproj import Transformer

RESOLUTION = 7
CACHE = Path(".cache")
# Source data for the map. scripts/pack.mjs turns it into browser downloads.
OUT = Path("data")
CACHE.mkdir(exist_ok=True)
OUT.mkdir(exist_ok=True, parents=True)
SOURCES = {
    "zones.zip": "https://github.com/evansiroky/timezone-boundary-builder/releases/download/2026f/timezones-now.shapefile.zip",
    "counties.zip": "https://www2.census.gov/geo/tiger/GENZ2024/shp/cb_2024_us_county_500k.zip",
    "cities.zip": "https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2024_Gazetteer/2024_Gaz_place_national.zip",
}


def download(url, path):
    if not path.exists():
        tmp = path.with_suffix(".part")
        subprocess.run(
            ["curl", "--retry", "4", "-fsSL", url, "-o", str(tmp)], check=True
        )
        tmp.replace(path)
    return path


def sphere(lonlat):
    lon, lat = np.radians(lonlat).T
    return np.column_stack(
        [np.cos(lon) * np.cos(lat), np.sin(lon) * np.cos(lat), np.sin(lat)]
    )


def projected_cells(ids, crs):
    """Project H3 cell polygons in grid order for area-weighted overlays."""
    project = Transformer.from_crs("EPSG:4326", crs, always_xy=True)
    cells = np.empty(len(ids), dtype=object)
    for start in range(0, len(ids), 25000):
        rings = [h3.cell_to_boundary(int(i)) for i in ids[start : start + 25000]]
        sizes = [len(ring) for ring in rings]
        lat, lon = np.concatenate(rings).T
        x, y = project.transform(lon, lat)
        cells[start : start + len(rings)] = s.polygons(
            s.linearrings(
                np.column_stack((x, y)), indices=np.repeat(np.arange(len(rings)), sizes)
            )
        )
    return cells


def read_shapes(name, **kwargs):
    m, _, w, cols = pyogrio.raw.read(str(CACHE / name), **kwargs)
    return s.from_wkb(w), dict(zip(m["fields"], cols))


def make_grid():
    for name, url in SOURCES.items():
        download(url, CACHE / name)
    zones, _ = read_shapes(
        "zones.zip", where="tzid IN ('America/New_York','America/Chicago')"
    )
    counties, cols = read_shapes("counties.zip", bbox=(-107, 24, -66, 50))
    cells = sorted(
        h3.polygon_to_cells(
            h3.LatLngPoly([(24, -107), (50, -107), (50, -66), (24, -66)]), RESOLUTION
        )
    )
    xy = np.array([h3.cell_to_latlng(c)[::-1] for c in cells])
    s.prepare(zones)
    mask = np.logical_or.reduce([s.contains_xy(z, *xy.T) for z in zones])
    idx, county = s.STRtree(counties).query(s.points(xy[mask]), predicate="within")
    _, uniq = np.unique(idx, return_index=True)
    idx, county = idx[uniq], county[uniq]
    ids = np.array(cells, dtype="uint64")[mask][idx]
    xy = xy[mask][idx]
    print(f"{len(ids):,} H3 cells, resolution {RESOLUTION}", flush=True)
    index_places(ids, xy, county, cols)


def point_owners(points, polygons, keys):
    """Query the point tree so GEOS prepares the larger polygons once."""
    owners = np.full(len(points), -1, dtype=np.int32)
    feature, point = s.STRtree(s.points(points)).query(polygons, predicate="contains")
    owners[point] = keys[feature]
    return owners


def gazetteer():
    with ZipFile(CACHE / "cities.zip") as z:
        rows = list(
            csv.DictReader(
                io.StringIO(
                    z.read(z.namelist()[0]).decode("utf8").strip().replace("  \n", "\n")
                ),
                delimiter="\t",
            )
        )
    geoid = {}
    cities = []
    city_xy = []
    for row in rows:
        lon = float(next(v for k, v in row.items() if k.strip() == "INTPTLONG"))
        lat = float(row["INTPTLAT"])
        if -108 < lon < -65 and 23 < lat < 51:
            name = row["NAME"]
            for suffix in (
                " CDP",
                " city",
                " village",
                " town",
                " borough",
                " municipality",
                " (balance)",
            ):
                name = name.removesuffix(suffix)
            geoid[row["GEOID"]] = len(cities)
            cities.append([name, row["USPS"]])
            city_xy.append([lon, lat])
    return cities, city_xy, geoid


def index_places(ids, xy, county, cols):
    cities, city_xy, geoid = gazetteer()
    # Keep the cartographic land mask, but resolve jurisdiction boundaries at
    # full TIGER/Line precision, including near rivers and state borders.
    root = "https://www2.census.gov/geo/tiger/TIGER2024"
    download(f"{root}/COUNTY/tl_2024_us_county.zip", CACHE / "tiger-counties.zip")
    shapes, props = read_shapes(
        "tiger-counties.zip", bbox=(-107, 24, -66, 50), columns=["GEOID"]
    )
    county_index = {key: j for j, key in enumerate(cols["GEOID"])}
    keys = np.array([county_index.get(key, -1) for key in props["GEOID"]])
    city_xy = np.asarray(city_xy)
    owner = point_owners(np.vstack((xy, city_xy)), shapes, keys)
    exact = owner[: len(ids)]
    county = np.where(exact >= 0, exact, county)
    place_county = owner[len(ids) :]
    print("County centers resolved", (exact >= 0).sum(), flush=True)
    del shapes
    city = np.full(len(ids), -1, dtype=np.int32)
    search = np.full(len(cities), -1, dtype="<i4")
    state = cols["STATEFP"][county]
    xyz = sphere(xy)
    places_xyz = sphere(city_xy)
    for st in np.unique(state):
        filename = f"places-{st}.zip"
        download(f"{root}/PLACE/tl_2024_{st}_place.zip", CACHE / filename)
        shapes, props = read_shapes(filename, columns=["GEOID"])
        keys = np.array([geoid.get(key, -1) for key in props["GEOID"]])
        idx = np.flatnonzero(state == st)
        city[idx] = point_owners(xy[idx], shapes, keys)
        # Prefer the nearest center actually inside each place, even when its
        # Census point falls in a neighboring jurisdiction's hex.
        inside = idx[city[idx] >= 0]
        dist = np.linalg.norm(xyz[inside] - places_xyz[city[inside]], axis=1)
        order = inside[np.argsort(dist)]
        unique, first = np.unique(city[order], return_index=True)
        search[unique] = order[first]
        # A small town may have no hex center at all. Only link it to a
        # genuinely intersecting hex with a center in the same county.
        for j, shape in zip(keys, shapes):
            if j < 0 or search[j] >= 0 or place_county[j] < 0:
                continue
            lon, lat = city_xy[j]
            ref = h3.latlng_to_cell(lat, lon, RESOLUTION)
            nearby = np.array(h3.grid_disk(ref, 1), dtype=np.uint64)
            pos = np.searchsorted(ids, nearby)
            ok = (pos < len(ids)) & (ids[pos.clip(max=len(ids) - 1)] == nearby)
            best = 0
            for i in pos[ok]:
                if county[i] != place_county[j]:
                    continue
                if ids[i] == ref and shape.covers(s.Point(lon, lat)):
                    search[j] = i
                    break
                ring = h3.cell_to_boundary(int(ids[i]))
                overlap = shape.intersection(s.Polygon([(x, y) for y, x in ring])).area
                if overlap > best:
                    search[j], best = i, overlap

    # Outside a place, mark the nearest same-county reference explicitly as
    # "Near". Reserve 65535 for counties with no local place reference.
    near = city < 0
    assert len(cities) < 32767
    groups = np.argsort(county)
    for cells in np.split(groups, np.flatnonzero(np.diff(county[groups])) + 1):
        candidates = np.flatnonzero(place_county == county[cells[0]])
        outside = cells[near[cells]]
        if not len(candidates) or not len(outside):
            continue
        nearest = cKDTree(places_xyz[candidates]).query(xyz[outside])[1]
        city[outside] = candidates[nearest]
    valid = city >= 0
    if not np.all(np.array(cities)[city[valid], 1] == cols["STUSPS"][county[valid]]):
        raise ValueError("Cross-state place label")
    print(
        "Inside a place",
        (~near).sum(),
        "nearby",
        (near & valid).sum(),
        "county only",
        (~valid).sum(),
        "searchable",
        (search >= 0).sum(),
    )
    np.savez(CACHE / "grid.npz", ids=ids, xy=xy, county=county, city=city, near=near)
    search.tofile(OUT / "search.bin")
    city_xy.astype("<f4").tofile(OUT / "cities.bin")
    county_labels = list(zip(cols["NAMELSAD"].tolist(), cols["STUSPS"].tolist()))
    (OUT / "labels.json").write_text(
        json.dumps(
            dict(cities=cities, counties=county_labels),
            separators=(",", ":"),
            ensure_ascii=False,
        )
    )
    print("Grid bounds", xy.min(0), xy.max(0))


if __name__ == "__main__":
    make_grid()
