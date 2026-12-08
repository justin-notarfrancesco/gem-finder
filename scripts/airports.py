"""Map hex centers to the nearest FAA passenger hub in the contiguous US."""

import csv
import gzip
import json
from xml.etree import ElementTree as ET
from zipfile import ZipFile

import numpy as np
from scipy.spatial import cKDTree

from grid import CACHE, OUT, download, sphere
from metrics import miles

FAA = "https://www.faa.gov/airports/planning_capacity/passenger_allcargo_stats/passenger/arp-cy2025-commercial-service-enplanements.xlsx"
COORDINATES = "https://ourairports.com/data/airports.csv"


def passenger_hubs():
    # The FAA workbook uses shared strings and a single ranked worksheet.
    with ZipFile(download(FAA, CACHE / "faa-2025.xlsx")) as z:
        strings = [
            "".join(item.itertext())
            for item in ET.fromstring(z.read("xl/sharedStrings.xml"))
        ]
        sheet = ET.fromstring(z.read("xl/worksheets/sheet1.xml"))
    rows = iter(sheet.findall(".//{*}row"))

    def fields(row):
        values = {}
        for cell in row.findall("{*}c"):
            value = cell.findtext("{*}v", "")
            if cell.get("t") == "s":
                value = strings[int(value)]
            values[cell.get("r")[0]] = value.strip()
        return values

    headers = fields(next(rows))
    hubs = {}
    for row in rows:
        record = {headers[key]: value for key, value in fields(row).items()}
        if record.get("Hub") not in {"S", "M", "L"}:
            continue
        if record["ST"] in {"AK", "HI", "GU", "PR", "VI", "AS", "MP"}:
            continue
        code = record["Locid"]
        hubs[code] = dict(
            code=code,
            city=record["City"],
            state=record["ST"],
            hub=record["Hub"],
        )
    if not hubs or len(hubs) > 256:
        raise ValueError("Unexpected FAA passenger hub count")

    with download(COORDINATES, CACHE / "airports.csv").open(encoding="utf-8-sig") as f:
        for row in csv.DictReader(f):
            airport = hubs.get(row["local_code"])
            # FAA location IDs are national. The sources assign DCA to different states.
            if not airport or row["iso_country"] != "US":
                continue
            if row["type"] == "closed":
                continue
            if "xy" in airport:
                raise ValueError(f"Duplicate airport code {airport['code']}")
            airport["name"] = row["name"]
            airport["code"] = row["iata_code"] or row["local_code"]
            airport["xy"] = [float(row["longitude_deg"]), float(row["latitude_deg"])]
    missing = [code for code, a in hubs.items() if "xy" not in a]
    if missing:
        raise ValueError(f"Missing airport coordinates for {missing}")
    return list(hubs.values())


def airports():
    hubs = passenger_hubs()
    centers = np.load(CACHE / "grid.npz")["xy"]
    tree = cKDTree(sphere(np.array([a["xy"] for a in hubs])))
    chord, nearest = tree.query(sphere(centers))
    # Use the displayed precision for an inclusive cutoff. Store columns separately.
    tenths = np.rint(miles(chord) * 10)
    if not np.all((tenths >= 0) & (tenths <= 65535)):
        raise ValueError("Airport distance outside uint16 range")
    data = tenths.astype("<u2").tobytes() + nearest.astype("u1").tobytes()
    (OUT / "airports.bin").write_bytes(gzip.compress(data, compresslevel=6, mtime=0))
    (OUT / "airports.json").write_text(json.dumps(hubs, separators=(",", ":")))
    print(
        f"{len(hubs)} passenger hubs, {len(centers):,} hexes, {(tenths <= 500).sum():,} within 50 mi"
    )


if __name__ == "__main__":
    airports()
