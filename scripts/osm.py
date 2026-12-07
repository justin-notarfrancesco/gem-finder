"""Supplement the store inventory with a single regional OpenStreetMap query."""

from grid import CACHE
import requests, json

query = """[out:json][timeout:150];
(
nwr["brand"="Trader Joe's"](23,-107,51,-65);
nwr["brand"="Target"]["shop"](23,-107,51,-65);
nwr["shop"~"^(department_store|supermarket|general|variety_store)$"]["name"~"^(Super ?Target|Target|Trader Joe.s)$",i](23,-107,51,-65);
);out center;"""


def fetch():
    path = CACHE / "stores-osm.json"
    if path.exists():
        return
    for host in ("overpass-api.de", "overpass.kumi.systems", "overpass.private.coffee"):
        try:
            r = requests.post(
                "https://" + host + "/api/interpreter",
                data={"data": query},
                headers={
                    "User-Agent": "GemFinder/1.0 (one-time personal regional store data check)"
                },
                timeout=200,
            )
            r.raise_for_status()
            data = r.json()
            if data.get("remark") or not data["elements"]:
                continue
            print(len(data["elements"]), "store features")
            path.write_text(json.dumps(data))
            return
        except Exception as e:
            print(e)
    raise RuntimeError("No complete OSM response")


if __name__ == "__main__":
    fetch()
