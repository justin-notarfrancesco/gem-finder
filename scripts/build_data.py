"""Run from the project root. Each upstream download is cached independently."""

from grid import make_grid
from airports import airports
from urban import urban
from water import water
from basemap import generate
from geometry import geometry
from places import extract, extract_chains, extract_venues
from directories import inventory
from osm import fetch
from metrics import amenities, export
from terrain import terrain
from walkability import walkability
from towns import towns
from climate import climate
from trails import trails
from acceptance import test

if __name__ == "__main__":
    make_grid()
    airports()
    urban()
    water()
    generate()
    geometry()
    extract()
    extract_chains()
    extract_venues()
    inventory()
    fetch()
    amenities()
    terrain()
    walkability()
    towns()
    climate()
    trails()
    export()
    if not test():
        raise SystemExit("Review the geographic acceptance report before publishing.")
