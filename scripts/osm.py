"""Supplement the store inventory with a single regional OpenStreetMap query."""

from grid import CACHE
import requests, json

BBOX = "(23,-107,51,-65)"
# Each file is cached on its own, so adding a query leaves earlier snapshots alone.
QUERIES = {
    "stores-osm.json": f"""
nwr["brand"="Trader Joe's"]{BBOX};
nwr["brand"="Target"]["shop"]{BBOX};
nwr["shop"~"^(department_store|supermarket|general|variety_store)$"]["name"~"^(Super ?Target|Target|Trader Joe.s)$",i]{BBOX};
""",
    "chains-osm.json": f"""
nwr["shop"]["brand"~"^(aldi|lidl)$",i]{BBOX};
nwr["shop"="supermarket"]["name"~"^(aldi|lidl)$",i]{BBOX};
nwr["leisure"~"^(fitness_centre|sports_centre)$"]["name"~"life ?time|equinox|midtown athletic|villa ?sport|chelsea piers|vida fitness|st\\\\. james|east bank club|houstonian|lakeshore sport",i]{BBOX};
""",
    "towns-osm.json": f"""
nwr["shop"~"^(books|music|antiques|art|craft|pottery|farm|cheese|health_food)$"]["name"]{BBOX};
nwr["tourism"="gallery"]["name"]{BBOX};
nwr["amenity"~"^(arts_centre|theatre|cinema|music_venue|marketplace)$"]["name"]{BBOX};
nwr["craft"~"^(brewery|winery|distillery|cider)$"]["name"]{BBOX};
""",
    "museums-osm.json": f"""
nwr["tourism"="museum"]["name"]{BBOX};
nwr["shop"="gift"]["name"]{BBOX};
""",
    # Only used to confirm music venues that Overture lists.
    "nightlife-osm.json": f"""
nwr["amenity"~"^(bar|pub|nightclub|music_venue|events_venue)$"]["name"]{BBOX};
nwr["live_music"]["live_music"!="no"]["name"]{BBOX};
""",
    "coops-osm.json": f"""
nwr["shop"]["name"~"co-?op([^a-z]|$)|cooperative",i]{BBOX};
""",
    "cafes-osm.json": f"""
nwr["amenity"="cafe"]["name"]{BBOX};
nwr["shop"="coffee"]["name"]{BBOX};
nwr["amenity"~"^(fast_food|restaurant)$"]["cuisine"~"coffee"]["name"]{BBOX};
nwr["name"~"^(Dunkin|Starbucks)"]["amenity"]{BBOX};
""",
}


def fetch():
    for name, query in QUERIES.items():
        fetch_query(CACHE / name, query)


def fetch_query(path, query):
    if path.exists():
        return
    for host in ("overpass-api.de", "overpass.kumi.systems", "overpass.private.coffee"):
        try:
            r = requests.post(
                "https://" + host + "/api/interpreter",
                data={"data": f"[out:json][timeout:150];({query});out center;"},
                headers={
                    "User-Agent": "GemFinder/1.0 (one-time personal regional store data check)"
                },
                timeout=200,
            )
            r.raise_for_status()
            data = r.json()
            if data.get("remark") or not data["elements"]:
                continue
            print(len(data["elements"]), "features for", path.name)
            path.write_text(json.dumps(data))
            return
        except Exception as e:
            print(e)
    raise RuntimeError("No complete OSM response")


if __name__ == "__main__":
    fetch()
