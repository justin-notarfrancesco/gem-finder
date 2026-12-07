"""Stream USGS 1 arc-second tiles. Retain only per-cell sufficient statistics."""

from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
import hashlib, time, threading
import numpy as np
import rasterio as rio
from rasterio.features import rasterize
from rasterio.windows import Window
import h3.api.basic_int as h3
import requests
from grid import CACHE


def terrain():
    grid = np.load(CACHE / "grid.npz")
    ids = grid["ids"]
    cache = CACHE / ("elevation-" + hashlib.sha256(ids.tobytes()).hexdigest()[:12])
    cache.mkdir(exist_ok=True)
    tiles = defaultdict(list)
    for i, c in enumerate(ids):
        b = h3.cell_to_boundary(int(c))
        lat, lon = zip(*b)
        for n in range(int(min(lat)) + 1, int(max(lat)) + 2):
            for w in range(int(-max(lon)) + 1, int(-min(lon)) + 2):
                tiles[n, w].append(i)
    print(len(tiles), "tiles", flush=True)
    unavailable = []
    lock = threading.Semaphore(2)

    def process(key):
        n, w = key
        name = f"n{n:02}w{w:03}"
        target = cache / (name + ".npz")
        if target.exists():
            return
        url = f"https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/1/TIFF/current/{name}/USGS_1_{name}.tif"
        for attempt in range(5):
            try:
                response = requests.get(url, timeout=80)
                if response.status_code == 404:
                    unavailable.append(name)
                    print("No USGS tile", name, flush=True)
                    return
                response.raise_for_status()
                with lock, rio.MemoryFile(response.content) as mem, mem.open() as src:
                    # Ignore the 6-pixel overlap on each side of the 1-degree core.
                    row, col = src.index(-w + 1 / 7200, n - 1 / 7200)
                    window = Window(col, row, 3600, 3600)
                    dem = src.read(1, window=window)
                    assert dem.shape == (3600, 3600)
                    indexes = tiles[key]
                    shapes = [
                        (
                            {
                                "type": "Polygon",
                                "coordinates": [
                                    [
                                        [x, y]
                                        for y, x in h3.cell_to_boundary(int(ids[i]))
                                    ]
                                ],
                            },
                            j + 1,
                        )
                        for j, i in enumerate(indexes)
                    ]
                    for geom, _ in shapes:
                        ring = geom["coordinates"][0]
                        ring.append(ring[0])
                    labels = rasterize(
                        shapes,
                        out_shape=dem.shape,
                        transform=src.window_transform(window),
                        dtype="int32",
                    )
                    labels[(dem == src.nodata) | ~np.isfinite(dem)] = 0
                    sums = np.zeros((3, len(indexes) + 1))
                    for start in range(0, 3600, 300):
                        part = labels[start : start + 300].ravel()
                        z = dem[start : start + 300].ravel().astype("float64")
                        for p, v in enumerate((None, z, z * z)):
                            sums[p] += np.bincount(
                                part, weights=v, minlength=len(indexes) + 1
                            )
                    tmp = target.with_suffix(".part.npz")
                    np.savez(tmp, idx=indexes, sums=sums[:, 1:])
                    tmp.replace(target)
                print(name, flush=True)
                return
            except Exception as e:
                print(name, str(e), flush=True)
                time.sleep(2**attempt)
        raise RuntimeError("Failed tile " + name)

    with ThreadPoolExecutor(7) as pool:
        list(pool.map(process, sorted(tiles)))
    all_sums = np.zeros((3, len(ids)))
    for path in sorted(cache.glob("n??w???.npz")):
        with np.load(path) as tile:
            all_sums[:, tile["idx"]] += tile["sums"]
    count, total, square = all_sums
    with np.errstate(invalid="ignore"):
        std = np.sqrt(np.maximum(0, square / count - (total / count) ** 2))
    np.savez(
        CACHE / "terrain.npz",
        ids=ids,
        std=std,
        count=count,
        unavailable=sorted(unavailable),
    )
    print("Missing", np.sum(count == 0), "median", np.nanmedian(std))


if __name__ == "__main__":
    terrain()
