"""Pack H3 geometry with adaptively scaled, signed 16-bit corner offsets."""

import gzip
import h3.api.basic_int as h3
import numpy as np
import json
from grid import CACHE, OUT, RESOLUTION


def geometry():
    data = np.load(CACHE / "grid.npz")
    ids = data["ids"]
    xy = data["xy"].astype("<f4")
    # Limit temporary Python objects while building the high-resolution mesh.
    sizes = np.empty(len(ids), dtype="u1")
    chunks = []
    for start in range(0, len(ids), 25000):
        rings = [h3.cell_to_boundary(int(i)) for i in ids[start : start + 25000]]
        part = slice(start, start + len(rings))
        sizes[part] = list(map(len, rings))
        chunks.append(
            np.concatenate(rings)[:, ::-1] - np.repeat(xy[part], sizes[part], axis=0)
        )
    delta = np.concatenate(chunks)
    scale = int(32766 / np.abs(delta).max())
    city = data["city"].astype("<u2")
    city[data["near"]] |= 0x8000
    with (OUT / "grid.bin").open("wb") as f:
        parts = [ids.astype("<u8"), xy, city, data["county"].astype("<u2"), sizes]
        f.write(
            gzip.compress(
                b"".join(a.tobytes() for a in parts), compresslevel=4, mtime=0
            )
        )
    # Transpose the offsets so similar values within a neighborhood compress together.
    with (OUT / "corners.bin").open("wb") as f:
        f.write(
            gzip.compress(
                np.round(delta.T * scale).astype("<i2").tobytes(),
                compresslevel=4,
                mtime=0,
            )
        )
    (OUT / "grid.json").write_text(
        json.dumps(
            dict(
                count=len(ids), resolution=RESOLUTION, scale=scale, vertices=len(delta)
            )
        )
    )


if __name__ == "__main__":
    geometry()
