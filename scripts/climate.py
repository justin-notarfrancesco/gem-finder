"""Rate each hex for rising seas, steep-land flash floods and future heat."""

import gzip, json
from concurrent.futures import ThreadPoolExecutor
from zipfile import ZipFile

import numpy as np
import requests
import shapely as s
from pyproj import Transformer
from scipy.spatial import cKDTree
from scipy.stats import rankdata

from grid import CACHE, OUT, download, projected_cells, read_shapes, sphere
from metrics import chord

# NOAA's Climate Mapping for Resilience and Adaptation projections by 2019 tract.
SERVICE = (
    "https://services3.arcgis.com/0Fs3HcaFfvzXvm7w/arcgis/rest/services/"
    "Climate_Mapping_Resilience_and_Adaptation_(CMRA)_Climate_and_Coastal_"
    "Inundation_Projections/FeatureServer/1/query"
)
# Land under water with one meter of sea level rise by 2100, and days a year above
# 95°F around mid-century with intermediate emissions.
SEAS, HEAT = "RCP85LATE_MEAN_SLR", "RCP45MID_MEAN_TMAX95F"
TRACTS = "https://www2.census.gov/geo/tiger/GENZ2019/shp/cb_2019_us_tract_500k.zip"
# NOAA Atlas 14 volumes. Later ones fill gaps left by earlier ones.
RAIN = "https://hdsc.nws.noaa.gov/pub/hdsc/data/{0}/{0}100yr24ha.zip"
VOLUMES = ["tx", "mw", "se", "orb", "ne"]
# Water collects from the slopes around a valley, so relief averages this radius.
SLOPE_MILES = 3
NONE = 255


def projections():
    path = CACHE / "cmra-tracts.json"
    if not path.exists():

        def query(**params):
            r = requests.post(
                SERVICE, data=dict(where="1=1", f="json", **params), timeout=90
            )
            r.raise_for_status()
            data = r.json()
            if "error" in data:
                raise RuntimeError(data["error"])
            return data

        def page(offset):
            data = query(
                outFields=f"GEOID,{SEAS},{HEAT}",
                returnGeometry="false",
                orderByFields="OBJECTID",
                resultOffset=offset,
                resultRecordCount=2000,
            )
            return [f["attributes"] for f in data["features"]]

        count = query(returnCountOnly="true")["count"]
        with ThreadPoolExecutor(4) as pool:
            rows = sum(pool.map(page, range(0, count, 2000)), [])
        if len(rows) != count:
            raise RuntimeError("Incomplete climate projections")
        path.write_text(json.dumps(rows))
    return {row["GEOID"]: row for row in json.loads(path.read_text())}


def tract_averages(ids):
    """Average the tract projections over each hex by overlapping area."""
    download(TRACTS, CACHE / "tracts2019.zip")
    shapes, cols = read_shapes(
        "tracts2019.zip", bbox=(-107, 24, -66, 50), columns=["GEOID"]
    )
    rows = projections()
    found = [rows.get(geoid) for geoid in cols["GEOID"]]
    print("Tracts without projections", sum(r is None for r in found), "of", len(found))
    heat = np.array(
        [np.nan if r is None or r[HEAT] is None else r[HEAT] for r in found]
    )
    # The source leaves inland tracts blank because no sea level rise reaches them.
    seas = np.array([0 if r is None or r[SEAS] is None else r[SEAS] for r in found])
    keep = np.isfinite(heat)
    shapes, values = shapes[keep], np.column_stack((seas, heat))[keep]
    cells = projected_cells(ids, "EPSG:5070")
    project = Transformer.from_crs("EPSG:4269", "EPSG:5070", always_xy=True)
    shapes = s.make_valid(
        s.transform(shapes, lambda p: np.column_stack(project.transform(*p.T)))
    )
    tree = s.STRtree(cells)
    sums, covered = np.zeros((len(ids), 2)), np.zeros(len(ids))

    def overlaps(start):
        group = shapes[start : start + 2000]
        s.prepare(group)
        tract, cell = tree.query(group, predicate="intersects")
        weight = s.area(cells[cell])
        partial = ~s.covers(group[tract], cells[cell])
        weight[partial] = s.area(
            s.intersection(group[tract[partial]], cells[cell[partial]])
        )
        return cell, weight, weight[:, None] * values[start + tract]

    with ThreadPoolExecutor(4) as pool:
        for cell, weight, total in pool.map(overlaps, range(0, len(shapes), 2000)):
            np.add.at(sums, cell, total)
            np.add.at(covered, cell, weight)
    return np.divide(
        sums.T, covered, out=np.full((2, len(ids)), np.nan), where=covered > 0
    )


def heavy_rain(centers):
    """Inches in a once-in-100-years day at each hex center."""
    rain = np.full(len(centers), np.nan)
    for name in VOLUMES:
        path = download(RAIN.format(name), CACHE / f"rain-{name}.zip")
        with ZipFile(path) as z:
            head = z.read(f"{name}100yr24ha.asc").decode().split("\n", 6)
        info = {k.lower(): float(v) for k, v in (line.split() for line in head[:6])}
        rows, cols = int(info["nrows"]), int(info["ncols"])
        values = np.array(head[6].split(), dtype="f4").reshape(rows, cols)
        lon, lat = centers.T
        j = np.floor((lon - info["xllcorner"]) / info["cellsize"]).astype(int)
        i = rows - 1 - np.floor((lat - info["yllcorner"]) / info["cellsize"]).astype(int)
        empty = np.isnan(rain) & (i >= 0) & (i < rows) & (j >= 0) & (j < cols)
        sample = values[i[empty], j[empty]] / 1000
        rain[empty] = np.where(sample > 0, sample, np.nan)
    # A few shoreline centers fall just outside the rainfall maps.
    gap = np.isnan(rain)
    print("Rainfall gaps filled from the nearest hex", gap.sum())
    rain[gap] = rain[~gap][cKDTree(sphere(centers[~gap])).query(sphere(centers[gap]))[1]]
    return rain


def climate():
    grid = np.load(CACHE / "grid.npz")
    ids, centers = grid["ids"], grid["xy"]
    terrain = np.load(CACHE / "terrain.npz")
    assert np.array_equal(terrain["ids"], ids)
    relief = np.nan_to_num(terrain["std"])
    xyz = sphere(centers)
    near = cKDTree(xyz).query_ball_point(xyz, chord(SLOPE_MILES), workers=4)
    slopes = np.array([relief[i].mean() for i in near])
    # Heavier rain on steeper land makes faster floods and more landslides.
    flash = (rankdata(slopes * heavy_rain(centers)) - 1) / (len(ids) - 1) * 100
    seas, heat = tract_averages(ids)
    columns = []
    # Floor, so a displayed value never overstates which limit a hex reaches.
    for values in (seas, flash, heat):
        whole = np.floor(np.minimum(np.nan_to_num(values), NONE - 1))
        columns.append(np.where(np.isnan(values), NONE, whole))
    (OUT / "climate.bin").write_bytes(
        gzip.compress(np.array(columns).astype("u1").tobytes(), compresslevel=6, mtime=0)
    )
    print("Without projections", int(np.isnan(heat).sum()), "of", len(ids))


if __name__ == "__main__":
    climate()
