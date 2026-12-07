"""Compare the places snapshot with the chains' state and city lists."""

from grid import CACHE, download, read_shapes
from bs4 import BeautifulSoup
from concurrent.futures import ThreadPoolExecutor
import re, json


def inventory():
    roots = {
        "target": "https://www.target.com/store-locator/store-directory",
        "tj": "https://locations.traderjoes.com/",
    }
    _, cols = read_shapes("counties.zip", bbox=(-106, 24, -66, 50))
    abbr = {
        n.lower().replace(" ", "-"): a.lower()
        for n, a in zip(cols["STATE_NAME"], cols["STUSPS"])
    }

    def read(job):
        brand, state, url = job
        try:
            file = download(url, CACHE / f"{brand}-{state}.html")
            soup = BeautifulSoup(file.read_bytes(), "html.parser")
            paths = {a["href"]: a.get_text(strip=True) for a in soup.select("a[href]")}
            if brand == "target":
                return (
                    brand,
                    state,
                    [v for k, v in paths.items() if re.fullmatch(r"/sl/[^/]+/\d+", k)],
                )
            return (
                brand,
                state,
                [
                    v
                    for k, v in paths.items()
                    if re.fullmatch("/" + state + "/[^/]+/", k)
                ],
            )
        except Exception as e:
            print(e)
            return (brand, state, [])

    jobs = []
    for brand, url in roots.items():
        soup = BeautifulSoup(
            download(url, CACHE / f"{brand}-index.html").read_bytes(), "html.parser"
        )
        for a in soup.select("a[href]"):
            path = a["href"]
            if (
                brand == "target"
                and path.startswith("/store-locator/store-directory/")
                and path.split("/")[-1] in abbr
            ):
                jobs.append(
                    (brand, abbr[path.split("/")[-1]], "https://www.target.com" + path)
                )
            elif (
                brand == "tj"
                and re.fullmatch(r"/[a-z]{2}/", path)
                and path[1:3] in abbr.values()
            ):
                jobs.append((brand, path[1:3], url.rstrip("/") + path))
    with ThreadPoolExecutor(3) as pool:
        result = list(pool.map(read, sorted(set(jobs))))
    (CACHE / "directories.json").write_text(json.dumps(result))
    print(len(result), "directory pages", [(b, s) for b, s, x in result if not x])


if __name__ == "__main__":
    inventory()


def target_coordinates():
    """Review the official pages for gaps identified in the December directory audit."""
    paths = [
        "albertville/2963",
        "selma/2930",
        "grand-island/2918",
        "findlay/2960",
        "hermitage/2965",
        "seneca/2942",
        "brookings/2952",
        "mesquite/2572",
    ]
    for path in paths:
        url = "https://www.target.com/sl/" + path
        html = (
            download(url, CACHE / ("store-" + path.split("/")[-1] + ".html"))
            .read_text()
            .replace(chr(92), "")
        )
        match = re.search(
            r'"geo":\{"latitude":([-\d.]+),"longitude":([-\d.]+)\},"opening_hours_specification":\[\{',
            html,
        )
        if match:
            yield float(match[2]), float(match[1]), "Target", 1.2
        else:
            print("No listed hours, skipping", url)
