"""Create a deterministic, land-centered H3 grid and place index."""

from pathlib import Path
from zipfile import ZipFile
import csv, io, json, subprocess
import numpy as np
import h3.api.basic_int as h3
import pyogrio, shapely as s
from scipy.spatial import cKDTree

RESOLUTION = 6
CACHE = Path(".cache")
OUT = Path("public/data")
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
    with ZipFile(CACHE / "cities.zip") as z:
        rows = list(
            csv.DictReader(
                io.StringIO(
                    z.read(z.namelist()[0]).decode("utf8").strip().replace("  \n", "\n")
                ),
                delimiter="\t",
            )
        )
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
            cities.append([name, row["USPS"]])
            city_xy.append([lon, lat])
    nearest = cKDTree(sphere(city_xy)).query(sphere(xy))[1]
    np.savez(CACHE / "grid.npz", ids=ids, xy=xy, county=county, city=nearest)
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
