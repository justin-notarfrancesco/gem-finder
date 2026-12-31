"""One list of libraries, and which indie venues are really part of one."""

import re
import duckdb
import numpy as np
from scipy.spatial import cKDTree

from cafes import plain
from grid import CACHE, sphere

# Overture's lowest confidence for a library. Many real ones fall just short of the
# usual cutoff.
CONFIDENCE = 0.6
# Libraries Overture puts in the wrong spot, by name without spaces and wrong location.
# A corrected location counts again.
MISPLACED = [
    # In Branson. Eagle Rock, MO is 30 miles west.
    ("eaglerockbranchlibrary", -93.22367, 36.64318),
    # Downtown Gatlinburg. The library is at 159 Mills Park Rd, which has its own record.
    ("annaporterpubliclibrary", -83.51348, 35.71079),
]
# Bookstores and book boxes filed as libraries. Rare and talking book libraries are real.
SHOP = re.compile(r"\bbook ?(store|shop|shoppe|sellers?|outlet|sale|swap|box|booth|drop)s?\b")
BOOKS = re.compile(r"\bbooks?\b")
LIBRARY = re.compile(r"\b(librar|branch\b|collection|rare book|talking book)")
# Two records are one library this close together, whatever they are called, or this
# close with the same name.
SAME_SPOT, SAME_NAME = 0.028, 0.1


def chord(mi):
    return 2 * np.sin(mi / (2 * 3958.7613))


def core(name):
    extra = r"\b(the|public|free|memorial|branch|library|libraries|district|system|of)\b"
    return re.sub(" ", "", re.sub(extra, "", plain(name)))


def is_library(name):
    name = plain(name)
    if "littlefreelibrar" in name.replace(" ", ""):
        return False
    if SHOP.search(name):
        return bool(re.search(r"\bbranch\b", name))
    return not BOOKS.search(name) or bool(LIBRARY.search(name))


def libraries():
    """Longitude, latitude and name of each, with duplicates merged."""
    rows = duckdb.sql(
        f"""select lon,lat,title from '{CACHE}/poi-*.parquet'
      where country='US' and coalesce(operating_status,'open')='open'
      and category='library' and confidence>={CONFIDENCE} and title is not null
      order by confidence desc,lon,lat,title"""
    ).fetchall()
    found = [
        (x, y, name)
        for x, y, name in rows
        if is_library(name)
        and not any(
            plain(name).replace(" ", "") == t and abs(x - lon) < 0.01 and abs(y - lat) < 0.01
            for t, lon, lat in MISPLACED
        )
    ]
    xyz = sphere(np.array([v[:2] for v in found]))
    names = [core(v[2]) or plain(v[2]) for v in found]
    keep = np.ones(len(found), dtype=bool)
    for a, b in sorted(cKDTree(xyz).query_pairs(chord(SAME_NAME))):
        close = np.linalg.norm(xyz[a] - xyz[b]) <= chord(SAME_SPOT)
        if keep[a] and (close or names[a] == names[b]):
            keep[b] = False
    return [v for v, k in zip(found, keep) if k]


def part_of_library(venues):
    """Whether each venue, a (lon, lat, name, kind), is a library or a library's shop.

    It has to be beside a listed library. A bookstore counts as the library's if its
    name says so, and anything else only if it is the library under the same name.
    """
    found = libraries()
    tree = cKDTree(sphere(np.array([v[:2] for v in found])))
    near = tree.query_ball_point(
        sphere(np.array([v[:2] for v in venues])), chord(SAME_NAME)
    )
    result = []
    for (_, _, name, kind), around in zip(venues, near):
        name = plain(name)
        named = re.search(r"\blibrary\b(?! (square|street|house))|\bfriends of (?!art\b)", name)
        result.append(
            bool(around and named)
            and (kind == "books" or any(name == plain(found[i][2]) for i in around))
        )
    return np.array(result)
