"""Area-weight EPA 2021 National Walkability Index block groups onto the H3 grid."""

from concurrent.futures import ThreadPoolExecutor
from zipfile import ZipFile
import h3.api.basic_int as h3
import numpy as np
import pyogrio
from pyproj import Transformer
import shapely as s

from grid import CACHE, download

SOURCE = "https://edg.epa.gov/EPADataCommons/public/OA/WalkabilityIndex.zip"
LAYER = "NationalWalkabilityIndex"


def database():
    path = CACHE / "Natl_WI.gdb"
    if not path.exists():
        archive = download(SOURCE, CACHE / "walk.zip")
        tmp = CACHE / "walk-unpack"
        with ZipFile(archive) as z:
            z.extractall(
                tmp, [f for f in z.namelist() if f.startswith(path.name + "/")]
            )
        (tmp / path.name).rename(path)
    return path


def walkability():
    path = database()
    info = pyogrio.read_info(path, layer=LAYER)
    grid = np.load(CACHE / "grid.npz")
    ids = grid["ids"]
    # Project hexes to the EPA's contiguous-US equal-area coordinate system.
    project = Transformer.from_crs("EPSG:4326", info["crs"], always_xy=True)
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
    tree = s.STRtree(cells)
    area = s.area(cells)
    sums = np.zeros(len(ids))
    covered = np.zeros(len(ids))

    def overlaps(batch):
        scores = batch["NatWalkInd"].to_numpy()
        valid = (scores >= 1) & (scores <= 20) & (batch["Ac_Land"].to_numpy() > 0)
        groups = s.from_wkb(batch["Shape"].to_numpy(zero_copy_only=False)[valid])
        scores = scores[valid]
        bad = ~s.is_valid(groups)
        if bad.any():
            groups[bad] = s.make_valid(groups[bad])
        s.prepare(groups)
        bg, cell = tree.query(groups, predicate="intersects")
        weights = np.empty(len(cell))
        full = s.covers(groups[bg], cells[cell])
        weights[full] = area[cell[full]]
        partial = ~full
        weights[partial] = s.area(
            s.intersection(groups[bg[partial]], cells[cell[partial]])
        )
        return cell, weights, weights * scores[bg]

    with pyogrio.raw.open_arrow(
        path,
        layer=LAYER,
        columns=["NatWalkInd", "Ac_Land"],
        bbox=tuple(s.total_bounds(cells)),
        batch_size=3000,
        use_pyarrow=True,
    ) as (_, batches), ThreadPoolExecutor(4) as pool:
        pending = []

        # Limit the number of geometry batches held in memory.
        def consume(job):
            cell, weights, totals = job.result()
            np.add.at(sums, cell, totals)
            np.add.at(covered, cell, weights)

        for k, batch in enumerate(batches):
            pending.append(pool.submit(overlaps, batch))
            if len(pending) >= 6:
                consume(pending.pop(0))
            if k % 10 == 0:
                print("Read block group batch", k + 1, flush=True)
        for job in pending:
            consume(job)
    # Remove floating point noise so identical block-group scores tie in the rankings.
    raw = np.divide(
        sums, covered, out=np.full(len(ids), -1.0), where=covered > 0
    ).round(6)
    if np.mean(raw < 0) > 0.01:
        raise ValueError("Incomplete EPA coverage")
    np.savez(CACHE / "walkability.npz", ids=ids, raw=raw, coverage=covered / area)
    print(
        "EPA coverage",
        int(sum(raw >= 0)),
        "of",
        len(ids),
        "hexes. Quartiles",
        np.percentile(raw[raw >= 0], [0, 25, 50, 75, 100]),
    )


if __name__ == "__main__":
    walkability()
