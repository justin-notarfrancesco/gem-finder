"""Pack H3 geometry with adaptively scaled, signed 16-bit corner offsets."""

import h3.api.basic_int as h3
import numpy as np
import json
from grid import CACHE, OUT, RESOLUTION


def geometry():
    data = np.load(CACHE / "grid.npz")
    ids = data["ids"]
    rings = [h3.cell_to_boundary(int(i)) for i in ids]
    sizes = np.array(list(map(len, rings)), dtype="u1")
    corners = np.concatenate(rings)[:, ::-1]
    delta = corners - np.repeat(data["xy"].astype("float32"), sizes, axis=0)
    scale = int(32766 / np.abs(delta).max())
    with (OUT / "grid.bin").open("wb") as f:
        for name, dtype in [
            ("ids", "<u8"),
            ("xy", "<f4"),
            ("city", "<u2"),
            ("county", "<u2"),
        ]:
            data[name].astype(dtype).tofile(f)
        np.round(delta * scale).astype("<i2").tofile(f)
        sizes.tofile(f)
    (OUT / "grid.json").write_text(
        json.dumps(
            dict(
                count=len(ids),
                resolution=RESOLUTION,
                scale=scale,
                vertices=len(corners),
            )
        )
    )


if __name__ == "__main__":
    geometry()
