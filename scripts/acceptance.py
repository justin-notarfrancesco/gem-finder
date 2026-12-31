"""Geographic acceptance samples defined independently of computed rankings."""

import gzip, json
import numpy as np
from scipy.stats import rankdata
from grid import OUT, CACHE, sphere
from metrics import chord

METROS = {
    "Boston": (-71.0589, 42.3601),
    "New York": (-74.006, 40.7128),
    "Washington DC": (-77.0369, 38.9072),
    "Chicago": (-87.6298, 41.8781),
    "Minneapolis": (-93.265, 44.9778),
}
DELTA = {
    "Bolivar",
    "Coahoma",
    "Humphreys",
    "Issaquena",
    "Leflore",
    "Quitman",
    "Sharkey",
    "Sunflower",
    "Tallahatchie",
    "Tunica",
    "Washington",
}
ND = {
    "Benson",
    "Burke",
    "Cavalier",
    "Dickey",
    "Divide",
    "Eddy",
    "Emmons",
    "Foster",
    "Griggs",
    "Kidder",
    "LaMoure",
    "Logan",
    "McHenry",
    "McIntosh",
    "McLean",
    "Nelson",
    "Pierce",
    "Renville",
    "Rolette",
    "Sheridan",
    "Steele",
    "Towner",
    "Wells",
}


def test():
    grid = np.load(CACHE / "grid.npz")
    n = len(grid["ids"])
    raw, vals = (
        np.frombuffer(gzip.decompress((OUT / name).read_bytes()), dtype="<f4")
        .reshape(-1, n)
        .T
        for name in ("raw.bin", "metrics.bin")
    )
    xy = sphere(grid["xy"])
    county_labels = json.loads((OUT / "labels.json").read_text())["counties"]

    def within(lon, lat, mi):
        return np.linalg.norm(xy - sphere([[lon, lat]])[0], axis=1) <= chord(mi)

    def area(state, counties=None):
        return np.asarray(
            [
                st == state
                and (counties is None or name.removesuffix(" County") in counties)
                for name, st in county_labels
            ]
        )[grid["county"]]

    overlap = (rankdata(vals[:, :2].mean(1), method="average") - 1) / (n - 1)
    # Terrain scores are zero outside the hilliest quarter, so rank the measurement.
    relief = (rankdata(raw[:, 5], method="average") - 1) / (n - 1)
    results = {}
    for city, point in METROS.items():
        sample = overlap[within(*point, 30) & ~within(*point, 8)]
        results[city] = {
            "hexes": len(sample),
            "topDecile": int(sum(sample >= 0.9)),
            "pass": bool(sample.max() >= 0.9),
        }
    for name, values, mask, limit, high in [
        ("Rural North Dakota", overlap, area("ND", ND), 0.25, False),
        ("Mississippi Delta", overlap, area("MS", DELTA), 0.25, False),
        ("Asheville", relief, within(-82.5515, 35.5951, 15), 0.8, True),
        (
            "Ozarks",
            relief,
            within(-93.19, 36.01, 45) | within(-91.36, 37.15, 45),
            0.8,
            True,
        ),
        ("Houston", relief, within(-95.3698, 29.7604, 30), 0.2, False),
        ("Florida", relief, area("FL"), 0.2, False),
    ]:
        v = values[mask]
        med = float(np.median(v))
        results[name] = {
            "hexes": len(v),
            "medianPercentile": round(med * 100, 2),
            "pass": bool(med >= limit if high else med <= limit),
        }
    # Check each metro core against the EPA cutoff and the fixed-scale conversion.
    rural = area("ND", ND) & (raw[:, 6] >= 1)
    rural_index = float(np.median(raw[rural, 6]))
    for city, point in METROS.items():
        core = within(*point, 5) & (raw[:, 6] >= 1)
        index = float(np.median(raw[core, 6]))
        score = float(np.median(vals[core, 6]))
        results[city + " walkability"] = {
            "hexes": int(core.sum()),
            "medianEpaIndex": round(index, 2),
            "medianWalkabilityScore": round(score * 100, 2),
            "ruralNDMedianEpaIndex": round(rural_index, 2),
            "pass": bool(
                index >= 10.51
                and index > rural_index
                and abs(score - (index - 1) / 19) < 1e-6
            ),
        }
    print(json.dumps(results, indent=2))
    (OUT / "acceptance.json").write_text(json.dumps(results, indent=2))
    return all(row["pass"] for row in results.values())


if __name__ == "__main__":
    raise SystemExit(0 if test() else 1)
