"""Run from the project root. Each upstream download is cached independently."""

from grid import make_grid
from airports import airports
from urban import urban
from water import water
from basemap import generate
from geometry import geometry
from places import extract
from directories import inventory
from osm import fetch
from metrics import amenities, export
from terrain import terrain
from walkability import walkability
from acceptance import test

if __name__ == "__main__":
    make_grid()
    airports()
    urban()
    water()
    generate()
    geometry()
    extract()
    inventory()
    fetch()
    amenities()
    terrain()
    walkability()
    export()
    if not test():
        raise SystemExit("Review the geographic acceptance report before publishing.")
