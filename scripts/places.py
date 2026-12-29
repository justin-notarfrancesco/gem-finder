"""Read only relevant Parquet row groups from the anonymous Overture bucket."""

import xml.etree.ElementTree as et
from concurrent.futures import ThreadPoolExecutor
import pyarrow.parquet as pq, pyarrow.fs as fs, pyarrow as pa
import duckdb, tempfile, struct, pyarrow.dataset
from grid import CACHE, download

RELEASE = "2026-11-18.0"
BUCKET = "overturemaps-us-west-2"


COLUMNS = [
    "bbox.xmin",
    "bbox.ymin",
    "confidence",
    "names.primary",
    "brand.names.primary",
    "operating_status",
    "taxonomy.primary",
    "basic_category",
    "addresses.list.element.country",
]
ITEMS = """with items as (select bbox.xmin lon,bbox.ymin lat,names."primary" as title,brand.names."primary" as brand_name, taxonomy."primary" as category,basic_category, confidence,operating_status,addresses[1].country as country from places)
              select * from items where lon between -107 and -65 and lat between 23 and 51"""


def snapshot():
    listing = download(
        f"https://{BUCKET}.s3.us-west-2.amazonaws.com/?list-type=2&prefix=release/{RELEASE}/theme=places/type=place/",
        CACHE / "places.xml",
    )
    xml = et.parse(listing)
    assert xml.find(".//{*}IsTruncated").text == "false"
    files = [i.text for i in xml.findall(".//{*}Key")]
    store = fs.S3FileSystem(anonymous=True, region="us-west-2", request_timeout=120)
    pa.set_io_thread_count(16)
    return files, store


def regional_groups(m):
    keys = {m.schema.column(i).path: i for i in range(m.num_columns)}
    groups = []
    for i in range(m.num_row_groups):
        row = m.row_group(i)
        x, y = [row.column(keys["bbox." + axis + "min"]).statistics for axis in "xy"]
        if x.max >= -107 and x.min <= -65 and y.max >= 23 and y.min <= 51:
            groups.append(i)
    return groups


def extract():
    files, store = snapshot()

    def process(k):
        f = pq.ParquetFile(BUCKET + "/" + k, filesystem=store, pre_buffer=True)
        m = f.metadata
        groups = regional_groups(m)
        print(k.split("/")[-1][:10], len(groups), "groups", flush=True)
        db = duckdb.connect(config={"threads": 2})
        for j in range(0, len(groups), 24):
            path = CACHE / f"poi-{files.index(k)}-{j}.parquet"
            if path.exists() and path.stat().st_size:
                continue
            # Fetch contiguous blocks with one range request instead of many per column.
            with store.open_input_file(
                BUCKET + "/" + k
            ) as remote, tempfile.TemporaryFile(dir=CACHE) as tmp:
                size = remote.size()
                footer_size = struct.unpack("<I", remote.read_at(4, size - 8))[0] + 8
                tmp.write(b"PAR1")
                tmp.seek(size - footer_size)
                tmp.write(remote.read_at(footer_size, size - footer_size))
                ranges = []
                for ri in groups[j : j + 24]:
                    row = m.row_group(ri)

                    def offset(col):
                        return col.dictionary_page_offset or col.data_page_offset

                    start = offset(row.column(0))
                    last = row.column(row.num_columns - 1)
                    end = offset(last) + last.total_compressed_size
                    if ranges and start - ranges[-1][1] < 65536:
                        ranges[-1][1] = end
                    else:
                        ranges.append([start, end])
                for start, end in ranges:
                    tmp.seek(start)
                    tmp.write(remote.read_at(end - start, start))
                tmp.flush()
                local = pq.ParquetFile(tmp)
                data = local.read_row_groups(
                    groups[j : j + 24],
                    columns=COLUMNS,
                )
            db.register("places", data)
            db.execute(
                f"""copy ({ITEMS}
              and (regexp_matches(lower(title),'^(super ?target|target|trader joe|starbucks|dunkin)') or lower(brand_name) in ('target','trader joe''s','starbucks','dunkin''') or regexp_matches(category||' '||coalesce(basic_category,''),'cafe|coffee|library')) ) to '{path}.part' (format parquet)"""
            )
            path.with_suffix(".parquet.part").replace(path)
            print(path, flush=True)

    list(ThreadPoolExecutor(4).map(process, files))


CHAINS = """regexp_matches(lower(title),'^(aldi|lidl)\\b')
                or lower(brand_name) in ('aldi','lidl')
                or regexp_matches(lower(title),'life ?time|equinox')
                or regexp_matches(category||' '||coalesce(basic_category,''),'gym|fitness|health_club|sports_club|athletic')"""
# Downtown venues for the small town score, by the kind each category counts as.
VENUES = {
    "bookstore": "books",
    "vinyl_record_store": "music",
    "antique_store": "antiques",
    "art_gallery": "gallery",
    "craft_store": "crafts",
    "theatre_venue": "theater",
    "performing_arts_venue": "theater",
    "movie_theater": "cinema",
    "music_venue": "music venue",
    "farmers_market": "market",
    "brewery": "maker",
    "winery": "maker",
    "distillery": "maker",
    "museum": "museum",
    "history_museum": "museum",
    "art_museum": "museum",
    "gift_shop": "gifts",
}


def extract_chains():
    """Grocery and fitness records."""
    stream("chains", CHAINS)


def extract_venues():
    """Downtown venues for the small town score."""
    stream("venues", "category in (" + ",".join(f"'{c}'" for c in VENUES) + ")")


def stream(name, condition):
    """Save matching records, reading only the needed columns."""
    files, store = snapshot()

    def open_file(k):
        return pq.ParquetFile(BUCKET + "/" + k, filesystem=store, pre_buffer=True)

    def plan(k):
        groups = regional_groups(open_file(k).metadata)
        return [(k, j, groups[j : j + 24]) for j in range(0, len(groups), 24)]

    def process(job):
        k, j, groups = job
        path = CACHE / f"{name}-{files.index(k)}-{j}.parquet"
        if path.exists() and path.stat().st_size:
            return
        db = duckdb.connect(config={"threads": 1})
        db.register("places", open_file(k).read_row_groups(groups, columns=COLUMNS))
        db.execute(
            f"""copy ({ITEMS}
              and ({condition}) ) to '{path}.part' (format parquet)"""
        )
        path.with_suffix(".parquet.part").replace(path)
        print(path, flush=True)

    # Network latency dominates these small reads, so overlap independent batches.
    # DuckDB scans share Arrow's IO pool, which needs room beyond the S3 reads.
    pa.set_io_thread_count(64)
    with ThreadPoolExecutor(12) as pool:
        jobs = [job for jobs in pool.map(plan, files) for job in jobs]
        list(pool.map(process, jobs))


if __name__ == "__main__":
    extract()
    extract_chains()
    extract_venues()
