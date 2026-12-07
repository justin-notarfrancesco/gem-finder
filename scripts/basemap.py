"""Prepare keyless regional cartography and a searchable local gazetteer."""

import json
import shapely as s
from grid import read_shapes, CACHE, OUT, download

extent = (-156, 0, -21, 72)
sources = {
    "land": "physical/land",
    "lakes": "physical/lakes",
    "rivers": "physical/rivers_lake_centerlines",
    "borders": "cultural/admin_0_boundary_lines_land",
    "states": "cultural/admin_1_states_provinces_lines",
    "towns": "cultural/populated_places_simple",
    "roads": "cultural/roads",
}


def generate():
    features = []
    for layer, source in sources.items():
        family, item = source.split("/")
        download(
            f"https://naturalearth.s3.amazonaws.com/10m_{family}/ne_10m_{item}.zip",
            CACHE / (layer + ".zip"),
        )
        g, props = read_shapes(layer + ".zip", bbox=extent)
        if layer == "towns":
            cities = sorted(
                [
                    [int(pop or 0), name, float(lon), float(lat)]
                    for name, lon, lat, pop in zip(
                        props["name"],
                        props["longitude"],
                        props["latitude"],
                        props["pop_max"],
                    )
                ],
                reverse=True,
            )
            (OUT / "towns.json").write_text(json.dumps(cities, separators=(",", ":")))
            continue
        if layer == "roads":
            g = g[
                np.isin(
                    props["type"], ["Major Highway", "Beltway", "Secondary Highway"]
                )
            ]
        if layer == "rivers":
            g = g[props["scalerank"] <= 7]
        if layer == "lakes":
            g = g[props["scalerank"] <= 8]
        g = s.clip_by_rect(g, *extent)
        g = s.simplify(g, 0.008 if layer in ["land", "lakes", "states"] else 0.015)
        for shape in g:
            if shape.is_empty:
                continue
            features.append(
                {
                    "type": "Feature",
                    "properties": {"kind": layer},
                    "geometry": json.loads(
                        s.to_geojson(s.set_precision(shape, 0.0001, mode="pointwise"))
                    ),
                }
            )
    (OUT / "base.geojson").write_text(
        json.dumps(
            {"type": "FeatureCollection", "features": features}, separators=(",", ":")
        )
    )


if __name__ == "__main__":
    generate()
