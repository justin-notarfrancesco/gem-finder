"""Build compressed lists of hex indexes for local and population-based exclusions."""

import gzip, json, re
from collections import defaultdict
from functools import lru_cache
import numpy as np
import h3.api.basic_int as h3
import shapely as s
from pyproj import Proj
from grid import CACHE, OUT, download, read_shapes, gazetteer

URBAN = "https://www2.census.gov/geo/tiger/TIGER2024/UAC20/tl_2024_us_uac20.zip"
POP = "https://tigerweb.geo.census.gov/tigerwebmain/Files/bas26/tigerweb_bas26_ua_2020_tab20_us.html"


def populations():
    html = download(POP, CACHE / "urban-pop.html").read_text(encoding="latin1")
    cols = re.findall(r"<th[^>]*>([^<]+)</th>", html)
    result = {}
    for row in html.split("<tr>"):
        fields = re.findall(r"<td [^>]*>([^<]*)</td>", row)
        if len(fields) == len(cols):
            record = dict(zip(cols, fields))
            result[record["GEOID"]] = int(record["POP100"])
    return result


def city_distances(shape, centers):
    # Local azimuthal equidistant coordinates match the comparison map.
    center = shape.centroid
    proj = Proj(proj="aeqd", lon_0=center.x, lat_0=center.y, datum="WGS84")
    border = s.transform(shape, lambda a: np.column_stack(proj(*a.T)))
    return s.distance(border, s.points(*proj(*centers.T))) / 1609.344


def urban():
    download(URBAN, CACHE / "urban2024.zip")
    population = populations()
    grid = np.load(CACHE / "grid.npz")
    ids, xy = grid["ids"], grid["xy"]
    tree = s.STRtree(s.points(xy))
    cities, points, geoid = gazetteer()
    points = np.asarray(points)
    search = np.fromfile(OUT / "search.bin", "<i4")
    assert len(cities) == len(search)
    boundary_files = sorted({key[:2] for key, j in geoid.items() if search[j] >= 0})
    city_ids = defaultdict(list)
    city = grid["city"]
    for i in np.flatnonzero(~grid["near"]):
        city_ids[int(city[i])].append(int(i))

    @lru_cache(maxsize=24000)
    def cell(i):
        return s.Polygon([(x, y) for y, x in h3.cell_to_boundary(int(ids[i]))])

    # A hex can straddle two urban areas. Keep both memberships.
    max_pad = (
        2 * h3.average_hexagon_edge_length(h3.get_resolution(int(ids[0])), "km") / 65
    )

    def candidates(shape, pad):
        x0, y0, x1, y1 = shape.bounds
        return tree.query(s.box(x0 - pad, y0 - pad, x1 + pad, y1 + pad))

    shapes, props = read_shapes(
        "urban2024.zip", bbox=(-107, 24, -66, 50), columns=["UACE20", "NAME20"]
    )
    areas, polygons = [], []
    for shape, code, name in zip(shapes, props["UACE20"], props["NAME20"]):
        idx = candidates(shape, max_pad)
        if not len(idx):
            continue
        s.prepare(shape)
        hits = np.sort(idx[s.intersects(shape, [cell(i) for i in idx])])
        if not len(hits):
            continue
        areas.append(
            dict(
                name=name.replace("--", "–"),
                population=population[code],
                anchors=[],
                hexes=hits.tolist(),
            )
        )
        polygons.append(shape)
    print(len(areas), "urban areas", flush=True)
    urban_tree = s.STRtree(polygons)
    places = [None] * len(cities)
    for state in boundary_files:
        shapes, props = read_shapes(f"places-{state}.zip", columns=["GEOID"])
        for shape, code in zip(shapes, props["GEOID"]):
            j = geoid.get(code)
            if j is None or search[j] < 0:
                continue
            # Relate a municipality to the urban area at its reference point,
            # resolving partial overlaps using intersection area.
            choices = [
                int(k) for k in urban_tree.query(shape) if polygons[k].intersects(shape)
            ]
            area = next(
                (k for k in choices if polygons[k].covers(s.Point(points[j]))), -1
            )
            if area < 0 and choices:
                area = (
                    choices[0]
                    if len(choices) == 1
                    else max(
                        choices, key=lambda k: polygons[k].intersection(shape).area
                    )
                )
            idx = candidates(shape, 0.26)
            if area >= 0:
                idx = np.intersect1d(idx, areas[area]["hexes"], assume_unique=True)
            dist = city_distances(shape, xy[idx])
            # Always include the requested place, including shared search hexes.
            base = set(city_ids[j])
            base.add(int(search[j]))
            tiers = []
            for limit in (3, 5, 10):
                selected = set(idx[dist <= limit].tolist()) - base
                tiers.append(sorted(selected))
                base.update(selected)
            places[j] = [area, sorted(set(city_ids[j]) | {int(search[j])}), *tiers]
        print(state, flush=True)

    # Use the named principal cities for each population filter. Consolidated
    # governments have longer official names than their urban areas.
    for k, area in enumerate(areas):
        if area["population"] < 100000:
            continue
        title, states = area["name"].rsplit(", ", 1)
        for name in title.split("–"):
            options = [
                j
                for j, (place, st) in enumerate(cities)
                if st in states.split("–")
                and (place == name or place.startswith(name + " "))
                and places[j]
                and places[j][0] == k
            ]
            if options:
                area["anchors"].append(min(options, key=lambda j: len(cities[j][0])))
        if not area["anchors"]:
            raise ValueError(f"Missing principal city for {area['name']}")
    assert all((search[j] < 0) == (place is None) for j, place in enumerate(places))
    result = dict(count=len(ids), areas=areas, places=places)
    data = json.dumps(result, separators=(",", ":")).encode()
    (OUT / "urban.bin").write_bytes(gzip.compress(data, compresslevel=5, mtime=0))
    print("Raw bytes", len(data), "compressed", (OUT / "urban.bin").stat().st_size)


if __name__ == "__main__":
    urban()
