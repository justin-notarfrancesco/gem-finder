# Gem Finder

Gem Finder compares 855,826 H3 resolution 7 cells (mean area 5.28 km²) across US land on Central and Eastern time. All scoring, filtering, place search and ranking run in the browser. No application accounts, API keys or database are needed.

## Making it load fast

The first version downloaded about 69 MB before the map appeared. Now it downloads about 3 MB.

| Live site | Before | After |
|---|---|---|
| Desktop | 4.0 s | 0.8 s |
| Phone, fast 4G | 70 s | 5.1 s |
| Phone, slow 4G | 385 s | 19 s |

Each time is one run in Chrome on December 29, 2026, until the map was drawn. The phone runs were simulated, with a processor slowed down four times.

- **Send only the opening map.** It needs one finished score per hex. Data for a filter or preference loads the first time it's used.
- **Work out the shapes.** Hexes follow a regular grid, so the browser gets each hex's ID and calculates its corners instead of downloading them.
- **Store differences.** Neighboring hexes often have similar values, so each file saves the change from the previous hex. Nothing is rounded.
- **Split up the details.** Opening a place loads a small file for its group of hexes, not every measurement for the whole map.

The tradeoff is a wait the first time a filter or preference is used. Changing one preference can load up to about 9 MB, which could take nearly a minute on slow 4G. The map keeps its previous settings until the new data arrives.

[Data and method](#data-and-method) describes the files.

## Run and test

Use Node 24 and npm. The prepared data is already included.

```sh
npm ci
npm run dev
npm test
npm run build
npm run preview
```

Open the URL printed by Vite. Serve the build output over HTTP at the site root. WebGL 2 is required. Zooming to street level requests ordinary map tiles from OpenStreetMap. Regional cartography, fonts, boundaries, search and metrics are bundled. Filters and preferences request their own data from the same site the first time they are used. The public hosted copy runs on Vercel at https://gem-finder-green.vercel.app. Pushing to `main` on GitHub deploys it automatically.

## How to use it

- The first visit asks what kind of place you want and, if you like, which states. Skip it to start with **Walkable city**.
- Start from a preset. **Walkable city** is the default. It counts walkability double, with groceries, Target, clubs, libraries and cafés. **Mountain town** needs an indie town within 15 miles, wants hiking access, hilly terrain, cafés and libraries, looks within 120 miles of a major airport, and stays 5 miles from cities of at least 100,000 people through **City size and distance**. **Lake town** needs an indie town within 15 miles and wants cafés and hiking access, within 2 miles of a lake or reservoir of at least 10,000 acres, where at most 1,000 people live per square mile and 5 miles from cities of at least 100,000 people. **Trail country** counts hiking access double, wants hills, and allows at most 250 people per square mile. **Quiet and handy** wants groceries, Target, clubs and libraries within 50 miles of an airport where at most 1,000 people live per square mile. Presets leave your states and climate choices alone. **Mountain town** and **Lake town** set **City size and distance** only when it is at Any, and the next preset without it clears that again. **Lake town** also replaces your **Near water** choice, and the next preset clears it unless you changed it. Other presets leave **Near water** alone. **Custom** turns every layer off and clears every filter so you can build your own mix, and **Reset all** does the same. The browser’s Back button reverses a preset or **Reset all**.
- Settings and the open place are kept in the address after `#`, so refresh, Back and copied links restore them. That part of an address is never sent to the server.
- **Save town** in any place's details keeps the town it belongs to, not that one hex. **Saved** lists each town with its Gem score, worked out as in Top 25, and compares up to four. Towns saved this way stay in the browser. Hexes saved by earlier versions become the towns they were listed under.
- Top 25 ranks towns, not hexes, by one rule for every preset and setting. Each town is scored at its best hex among its strongest indie downtown, or its center if it has none, and the hexes touching that one inside the town. Walkability is averaged over the hex and the ones touching it, so one busy spot can't stand for a quiet town. Hilly terrain is averaged over the hexes within three miles, so a town in a valley gets credit for the hills around it. If filters and must-haves rule out all of those hexes, the town drops off, so no listed town is gray on the map. Every other layer uses the score at that hex. A town's details show this same score and break it down, whether it was opened from Top 25, Saved, search or the map. The map still colors each hex by its own Gem score, and the details say so when the two grades differ. Towns within five miles of each other share an entry, named for the best one. While **Indie towns** counts, those near a small indie downtown are listed under it at its own score. Towns run best first without rank numbers, since neighbors on the list are usually less than a point apart. A note marks the preference where a town most beats or trails the list's average, when the gap is at least 5 points.
- The Gem score shows as a letter: S from 90, A from 80, B from 70, C from 60, D from 50 and F below that. A to D add a minus for the bottom three points of their range and a plus from 7 up, so 80 is A−, 83 is A and 87 is A+. The cutoffs are fixed, so filters never change a grade. **Full score breakdown** in a place's details has the points.
- Pick a place in search, click a hex or select a result in Top 25. A town opens at the hex it is scored at, and any other hex shows its own score. Search covers towns and states, not ZIP codes. A place name identifies the boundary containing the hex center. **Near** identifies a nearby place in the same county. A shared-hex note explains when a searched town overlaps a hex centered elsewhere.
- **City size and distance** starts at **Any**. **By size** targets urban areas with at least 100,000, 250,000, 500,000 or 1 million people. **By name** lets you add or remove individual cities. Choose 3, 5 or 10 miles from city limits or **All suburbs**. Switching to Any keeps your cities for later, and Reset all clears them. The filter works alongside the states and walkability choices. Hidden hexes leave the map and Top 25, but clicking one still explains why it is excluded.
- **Near water** starts at Any. Pick any combination of the Atlantic or Gulf coast, Great Lakes, bays, sounds and wide rivers, and lakes and reservoirs, then a distance from 1 to 50 miles (default 10). A match on any picked category is enough, and unpicking them all removes the filter. The smallest inland lake is 5,000 acres by default. Choose 1,000+ to include smaller lakes or 10,000+ for larger ones. The filter affects the map and Top 25 without changing scores. Details show the closest picked shoreline, or all categories with the default size threshold when the filter is not in use.
- **Near a major airport** starts at any distance. Move the slider to a radius from 5 to 150 miles, or back to the far right to remove the filter. Each detail card shows the closest qualifying airport, its code and straight-line distance. The radius filters the map and Top 25 without changing scores.
- **Quiet surroundings** starts at Any. Set the most people per square mile, from 50 to 1,000. The limit applies to the average within three miles of a hex, so an airfield or island doesn't look quiet in the middle of a city. The filter affects the map and Top 25 without changing scores.
- **Avoid climate risks** starts at None. Pick rising seas, flash floods and landslides, extreme heat or any mix, then hide high risks only or elevated ones too. The filter affects the map and Top 25 without changing scores. Every place's details show all three ratings. No place is climate-proof, and a lower rating does not mean safe.
- Under **Rank places by**, set each layer to **Off**, **Want** or **Must have**. Select a layer's name to see what it measures or mark it **Matters most**, which counts double. A must-have also hides hexes that fall short: **Value grocers** and **Target** start at 10 miles and **Athletic clubs** at 25, each adjustable from 1 to 50. **Indie towns** requires a town within 15 miles, **Libraries** and **Cafés** require at least one within 5, walkability uses the minimum you choose, **Hilly terrain** requires the hilliest quarter of the region, and **Hiking access** requires the regional 50th percentile or higher. If everything is Off, the UI shows no ranking.
- While **Indie towns** is on, **What a town needs** lets you set the fewest independent spots a town can have and the kinds it must include. Towns and cities of any size count. Use **City size and distance** to keep cities away. Only towns that fit count, so a score can drop but never rise. The standard settings use the shipped scores. A place's details list the town's population and spots by kind.
- Each active filter shows how many hexes it hides. When nothing matches, the map offers the filters worth removing first.
- Set **Walkability** to **Must have** to choose a minimum score on a 0–100 scale. It starts at the EPA threshold (about 50.1). It applies to each hex's own walkability, before any averaging. For example, a minimum of 65 keeps the hex where Columbus, OH is scored (87.8) and rules out the one for Dublin, OH (62.9). Your minimum is kept when you switch back to Want or Off.
- Under **Only show places**, every filter shows its current setting. **States** starts empty, which means anywhere. Pick the ones you want, or search for a state on the map to show only that one.
- Click an empty spot in the region to see why that hex didn't make the cut. Its details list every filter and must-have that rules it out, with the hex's own value next to your limit.
- Hover over a hex for a quick score, or **Ruled out** if your choices hide it. Use the frame button to fit the region or the layers button to change opacity and regional labels. On phones the controls open in a panel that shares the screen with the map.
- In development, the browser console reports the time from each filter input to the next MapLibre render following the color update. This includes scoring, ranking and issuing the map draw, and excludes initial downloads and display hardware latency.

## Brand

- **Mark:** a gem cut to a hexagon, the shape of the map cells. `public/gem.svg` is the only source, and `public/icon-180.png` is exported from it.
- **Color:** green is for controls and place signs. Pink is reserved for the Gem score and its map ramp, and gold for an S grade. Interface colors are the tokens at the top of `src/styles.css`, the ramp is `palette` in `src/score.ts`, and the basemap is in `src/cartography.ts`.
- **Type:** Overpass, descended from US highway sign lettering, sets headings, place names and scores. DM Sans sets everything else.

## Data and method

The grid uses the current-time grouping in [Timezone Boundary Builder 2026f](https://github.com/evansiroky/timezone-boundary-builder/releases/tag/2026f) intersected by center with [2024 Census county cartographic boundaries](https://www.census.gov/geographies/mapping-files/time-series/geo/cartographic-boundary.html). This includes Detroit, Indianapolis and the other US subzones following the same clocks. Coastal hexes may extend over water. [2024 Census Gazetteer](https://www.census.gov/geographies/reference-files/time-series/geo/gazetteer-files.html) internal points represent cities, towns and census-designated places. A place point is an approximation of its center.

[Shoreline distance](scripts/water.py) uses the US [2024 Census TIGER/Line coastline](https://www.census.gov/geographies/mapping-files/time-series/geo/tiger-line-file.2024.html) for Atlantic, Gulf and Great Lakes shores, including some bays and river mouths. [USGS National Hydrography Dataset waterbodies](https://hydro.nationalmap.gov/arcgis/rest/services/nhd/MapServer/12) supply Great Lakes names and inland outlines. Inland eligibility uses mapped lake/pond and reservoir types and the reported area of each polygon. Separate polygons are not added together. Bays, sounds and rivers come from [Census areal hydrography](https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Hydro/MapServer/1) (retrieved December 29, 2026). Pieces of at least 0.25 km² are joined across county lines, and only stretches at least 402 m (a quarter mile) wide count. Named and unnamed waters qualify regardless of ownership, public access or nearby launches. A match does not establish permission to enter, suitability for recreation or a route to the water.

The pipeline samples shoreline lines at intervals up to about 89 m, retaining US shoreline samples for inland waters. It finds the closest sample by great-circle distance from each hex center and applies an inclusive cutoff rounded to 0.1 mile. Simplified outlines and water levels can affect distances. The snapshot includes 1,985 inland waterbody records at 1,000+ acres, 497 at 5,000+ and 255 at 10,000+. With all four categories enabled at 10 miles and 5,000+ acres, 269,292 hexes qualify before other filters. The gzip-compressed `water.bin` contains six pairs of unsigned 16-bit columns (distance in tenths of a mile and index into `water.json`) for the ocean, Great Lakes, three inland thresholds, and bays, sounds and wide rivers.

[Airport proximity](scripts/airports.py) includes the 134 small, medium and large US passenger hubs in the contiguous states and DC from the [FAA’s 2025 commercial service rankings](https://www.faa.gov/airports/planning_capacity/passenger_allcargo_stats/passenger/arp-cy2025-commercial-service-enplanements.pdf). Grand Rapids (GRR) qualifies as a small hub. Rickenbacker (LCK) is a nonhub, so nearby hexes measure to John Glenn Columbus (CMH). The pipeline matches FAA location IDs to [OurAirports](https://ourairports.com/data/) reference points and finds the closest hub by great-circle distance from each hex center, including across state and time zone boundaries. The inclusive cutoff uses the displayed distance rounded to 0.1 mile. A 50-mile radius is a rough proxy for an hour by car. It does not account for routes, water crossings or traffic.

The pipeline uses [2024 Census TIGER/Line place and county boundaries](https://www.census.gov/geographies/mapping-files/time-series/geo/tiger-line-file.2024.html) to identify the municipality or Census-designated place and county containing each hex center. Six centers outside the detailed county polygons use the county from the land mask. Of all cells, 62,674 have a center inside a place. For the others, 793,061 get a “Near” label from the closest in-county place reference and 91 show only the county.

[Urban exclusions](scripts/urban.py) combine [2020 Census urban area boundaries in TIGER/Line 2024](https://www2.census.gov/geo/tiger/TIGER2024/UAC20/tl_2024_us_uac20.zip) with [Census urban area populations](https://tigerweb.geo.census.gov/tigerwebmain/Files/bas26/tigerweb_bas26_ua_2020_tab20_us.html) and 2024 municipal boundaries. Each place uses the urban area containing its reference point or, if necessary, the one with the largest overlap. Population mode uses the matching named places of each qualifying urban area. A city always excludes hexes centered within its limits and its search hex. Additional hexes must touch that urban area and have their centers within the selected straight-line distance of the city limits. All suburbs removes the distance restriction. For a town outside an urban area, a distance applies in all directions and All suburbs covers just the town. State boundaries do not limit the urban filter.

The condensed lists in `urban.bin` load once, when the filter is first used. Exclusion changes do not re-rank individual layers or remove amenities. Selecting Asheville, Pittsburgh and Cincinnati at 10 miles hides 976 hexes, including all 23 touching Covington, KY. All suburbs for those same three cities hides 1,529.

Search prefers a center inside the place nearest its Gazetteer point. Small towns without a center use a shared hex containing the reference point or an intersecting neighbor in the same county. A town without a suitable hex is omitted from search. Ludlow, KY shares a Kenton County cell centered in Bromley. Filtering, distances, counts and scores are always for hexes, including where a hex crosses a municipal boundary. The five-mile amenity counts can still include locations across a river.

The pipeline writes its full output to `data/`. Before every dev server, test run and build, [the pack script](scripts/pack.mjs) splits it into the files the browser downloads, in the ignored `public/data/`:

- `core.bin` opens the map. It holds each hex's cell number, place, county and the finished score for the Walkable city preset. The high bit of a place index marks a nearby label and 65535 means county only. The browser works out [hex centers and corners](src/geometry.ts) from the cell numbers instead of downloading them.
- `centers.bin` holds the hexes each town can be scored at, what averaging the [terrain](scripts/around.mjs) and walkability around each one adds to its score, and every town's Walkable city score with the hex that earned it. Each other preset's file ends with its own town scores and hexes.
- Each other preset, each preference layer, each kind of shoreline, each climate risk, airports, density and avoided cities have their own files. [The plan](src/plan.ts) lists which ones the current settings need. Until they arrive, the map keeps showing the previous settings.
- `details/` holds every measurement in groups of 1,024 hexes. Opening a hex loads its group.
- Roads, town centers and the outline renderer load once the map is zoomed in or a hex is selected.

[Columns](src/columns.ts) store the difference from the previous hex before gzip, without losing precision. `tests/downloads.test.mjs` compares the packed files with the source for every hex. WebGL draws the filled hexes from a fixed geometry buffer so slider changes only upload colors.

The nine columns below are stored as raw measurements in `raw.bin` and normalized scores in `metrics.bin`. Distances use a spherical great-circle model with a mean Earth radius of 3,958.7613 miles. Venues are collected beyond the time zone boundary to prevent artificial edge effects.

| Layer | Raw metric | Better |
| --- | --- | --- |
| Value grocers | Miles to nearest Trader Joe's, ALDI or Lidl, capped at 100 | Closer |
| Target | Miles to nearest store, capped at 100 | Closer |
| Athletic clubs | Miles to nearest premium full-service club, capped at 100 | Closer |
| Libraries | Library points within 5 miles, including institutional libraries | Nearest one closer |
| Cafés | Cafés and coffee shops within 5 miles, chains included | Nearest 5 closer |
| Terrain | Population standard deviation of valid elevation samples in the hex, in meters | Higher |
| EPA walkability | Area-weighted National Walkability Index, from 1 to 20 | Higher |
| Indie towns | Strength of the best downtown within 15 miles, faded by distance, from 0 to 100 | Higher |
| Hiking access | Percentile for trail miles and open public land within 5 and 10 miles, from 0 to 100 | Higher |

Store and club locations combine [OpenStreetMap](https://www.openstreetmap.org/copyright) brand, shop and leisure tags (Trader Joe's and Target retrieved December 6, 2026, the others December 28, 2026) with [Overture Places](https://docs.overturemaps.org/guides/places/) release 2026-11-18.0. The chain directories ([Target](https://www.target.com/store-locator/store-directory), [Trader Joe's](https://locations.traderjoes.com/)) are checked at city level within 15 miles of matched Census points. The audit covers 77 directory pages. Cities without a matching point or outside the audit bounds are reported separately. Four additional Target locations had official coordinates and hours. Three listings had no hours and were left out of the supplemental set. See the generated quality report for details. This is a coverage check, not an exhaustive certification of open stores. ALDI, Lidl and the clubs have no directory audit. The quality report lists the location count for each chain.

Athletic clubs covers Life Time, Equinox, Midtown Athletic Club, VillaSport, Chelsea Piers, VIDA Fitness, The St. James, East Bank Club, The Houstonian and Lakeshore Sport & Fitness. These are premium clubs that combine a gym with amenities such as pools, courts, spas or studios. An Overture club record counts only within 40 miles of a listed club mapped in OpenStreetMap, which removes isolated businesses with a similar name. A new club far from any existing one can be missed. Budget gyms, single-discipline studios and golf or country clubs are left out. The list is `CLUBS` in [the metrics script](scripts/metrics.py).

Each library and café earns full credit within 2 miles of the hex center, falling in a straight line to zero at 10 miles. Libraries score the nearest one. Cafés average the nearest five, counting any missing as zero. The raw columns keep the count within 5 miles, which is what a must-have checks. In `metrics.bin`, a negative library or café score means there is credit but nothing within 5 miles. Its size is the score.

[Libraries](scripts/libraries.py) use Overture US records with open or unknown status and confidence of at least 0.6. Little Free Library boxes, bookstores filed as libraries and two records with a wrong location are left out by name. Records merge within 0.1 miles if their names match without words such as "public", "branch" or "memorial", and any pair merges within 45 m. Points of the same store or club chain within 450 m are collapsed.

[Cafés](scripts/cafes.py) is one list of cafés and coffee shops, chains included, used only by the Cafés layer. It joins named [OpenStreetMap](https://www.openstreetmap.org/copyright) cafés, coffee sellers and places serving coffee as a cuisine (retrieved December 30, 2026) with Overture coffee shops and roasters of at least 0.65 confidence. Overture files many unrelated businesses under "cafe", so those count only if their name fits, such as "café", "latte" or "roast". Starbucks and Dunkin' count however they are filed. Records with alike names merge within 0.1 miles, as do any two from different sources within 0.02. Places in neither source, or only in low-confidence Overture records, are missed, mostly in small towns.

[Indie towns](scripts/towns.py) combines named [OpenStreetMap](https://www.openstreetmap.org/copyright) bookstores, music, art, antiques and craft shops, galleries, arts centers, theaters, cinemas, music venues, markets, farm and specialty food shops, breweries, wineries and distilleries (retrieved December 29, 2026), plus museums, gift shops and food co-ops (retrieved December 30, 2026), with Overture bookstores, record, antique, craft and gift shops, galleries, museums, theaters, cinemas, music venues, farmers markets, breweries, wineries and distilleries. What counts is decided by name in [the venue rules](scripts/indie.py). Common chains are removed, from bookstores and movie theaters to grocers such as Whole Foods and ALDI. So are college and textbook stores, Christian Science Reading Rooms, orchestras, festivals, event halls, districts, dance and music schools, unnamed park stages, coin, card, smoke and jewelry shops, hospital gift shops, and visitor centers that are not museums. Theaters, performing arts centers and arts centers filed as music venues count as what they are, and record shops filed as gift shops or music venues count as music. Overture also files offices, squares and rental halls as music venues, so one counts only if its name says music or nightlife, such as "jazz" or "tavern", or if OpenStreetMap has a bar, club or venue by that name within 0.15 miles. Real venues that meet neither test are missed. Names can mislead, so some misfiled places remain. Within 0.1 miles, venues with the same name merge, as do venues of one kind when one name contains the other. Venues of different kinds merge there too when one full name contains the other and is more than a common word or a single word, so a theater listed again as a music venue counts once, and a museum's own shop is part of the museum. Venues of one kind from different sources also merge within 0.03 miles, but museums and gift shops must share a distinctive word too. Five or more buildings of an open-air museum mapped within 0.1 miles of each other count as one museum. A center has venues of four or more kinds. Cafés and libraries are left out, since they have layers of their own. So are bookstores run by a library, such as a Friends of the Library shop, within 0.1 miles of it. Bookstores whose names differ only in words such as "books" or "shop" merge within 0.1 miles. No single definition of a cluster is right, so strength averages four versions: at least 10 venues within 0.35 miles, 10 within 0.5, 16 within 0.5 or 16 within 0.75. In each, it averages two percentiles: venues divided by nearby residents (with a floor of 20,000) to the power 0.25, 0.5 or 0.75, and venues in all. Both leave out gift shops. The percentiles compare every center with those that have at most 100,000 residents within seven miles, so a city's many venues don't push small towns down. The floor and the total keep very small towns from outranking larger hubs. A center that misses a version scores zero in it. A hex takes the highest strength × fade of any center in reach, where the fade gives full credit within 1 mile, then averages straight lines to zero at 10 and 15 miles. Every point is within about 0.95 miles of the middle of its hex, so where the grid falls does not affect a town's best score. The final score averages that value with its percentile among all hexes in reach of one of those smaller centers. Differences of a point or so are not meaningful. The town shown in the details is the one that gives that score, named after the place its hex is in, or else the closest Census place. Coverage varies in both sources, so some lively towns are missing or underrated, and some tourist towns, such as Gatlinburg, TN, still score high.

[Hiking access](scripts/trails.py) averages four percentiles, miles of trail and share of open public land, each within 5 and 10 miles of the hex, then ranks the average across the region. Trails are [OpenStreetMap](https://www.openstreetmap.org/copyright) paths, plus footways with a natural surface, that are not paved, private or sidewalks (retrieved December 29, 2026). Each counts at its midpoint, so a long trail mapped as one piece lands in one hex. Public land is owned or under easement, at least 100 acres and open to the public freely or with a permit or fee, from the [USGS Protected Areas Database](https://www.usgs.gov/programs/gap-analysis-project/science/pad-us-data-overview) 4.1, sampled at seven points per hex. No trail or no public land scores zero for that part. Volunteers map trails unevenly, and the score cannot tell how scenic, steep or crowded a trail is. `trails.bin` holds two unsigned 16-bit columns for the details: trail miles and percent public land within 10 miles.

Quiet surroundings uses residents per square mile of land from the block group populations in the EPA walkability data, averaged over each hex by overlapping area and rounded up. [The pack script](scripts/pack.mjs) then averages those over the hexes within three miles, and the filter, details and downloads use that. `small-towns.bin` holds three unsigned 16-bit columns: an index into the towns in `small-towns.json`, the distance to that town in tenths of a mile, and the density. 65535 means none. `small-towns.json` lists each town's venues, residents, venues by kind, location and strength, plus the curve that turns a faded strength into a score. After the towns that are some hex's best come the strongest centers of the other places, which count only when someone's limits rule out their neighbors. `downtowns` lists the smaller centers that nearby towns can be listed under in Top 25.

[Climate risks](scripts/climate.py) are three separate ratings, stored as unsigned 8-bit columns in `climate.bin` (255 means no data):

| Risk | Measure | Elevated | High |
| --- | --- | --- | --- |
| Rising seas | Percent of land flooded by one meter of sea level rise by 2100 | 1+ | 5+ |
| Flash floods and landslides | Regional percentile of slope relief × heavy rain | 90+ | 95+ |
| Extreme heat | Projected days a year above 95°F around mid-century | 30+ | 60+ |

Sea level and heat come from NOAA's [Climate Mapping for Resilience and Adaptation](https://resilience.climate.gov/) projections by 2019 Census tract (retrieved December 29, 2026), averaged over each hex by overlapping area. Heat uses the intermediate emissions pathway (RCP 4.5) and seas the higher one (RCP 8.5). Slope relief averages the terrain measure over hex centers within three miles, because water collects from the slopes around a valley. Heavy rain is the once-in-100-years 24-hour depth from [NOAA Atlas 14](https://hdsc.nws.noaa.gov/pfds/), which reflects past records and not future warming. The limits are judgment calls. FEMA's National Risk Index was considered for inland flooding but rated Yancey County, NC, which Hurricane Helene hit hard in 2024, relatively low. River flooding on flatter land, wind, wildfire and drought are not covered.

Terrain uses [USGS 3DEP one arc-second elevation](https://www.usgs.gov/3d-elevation-program/about-3dep-products-services) retrieved December 7, 2026. The pipeline rasterizes hex boundaries on each source tile, removes tile overlaps, excludes nodata, then aggregates sample count, sum and sum of squares across tile seams. The grid is approximately 30 m north–south. Source survey dates vary. A tile with no available raster is reported separately. A hex with no valid samples is marked missing.

Walkability uses the [EPA National Walkability Index](https://www.epa.gov/smartgrowth/smart-location-mapping) and its [2021 methodology](https://www.epa.gov/smartgrowth/national-walkability-index-user-guide-and-methodology). The index combines pedestrian-oriented street connectivity, land-use diversity and proximity to transit. The pipeline intersects each hex with EPA Census block groups in the source Albers equal-area projection, excludes water-only groups and invalid index values, then averages NatWalkInd weighted by overlapping area. An area average can mask variation between neighborhoods. It describes the built environment, without measuring walking routes from a particular address. The index can understate walkability in very dense areas, especially New York City, where many small block groups are recorded with no intersections.

In this snapshot 855,363 hexes have valid walkability data. The other 463 show No data, score zero and fail a must-have for walkability. For a valid index, the fixed layer score is `(EPA index − 1) / 19`. A custom minimum includes scores equal to or above the selected value using the same one-decimal precision shown in the details. Choosing **Must have** without moving the minimum uses the original EPA cutoff of 10.51/20 (about 50.1/100), the start of the above-average range.

The small town and hiking scores are also fixed: their raw values divided by 100. One library earns full credit. Cafés average the nearest five. For the other four layers, sort from worst to best across the entire region and use (average tied rank − 1) / (N − 1). Distances are inverted. Terrain then keeps only the hilliest quarter: a rank of 0.75 or below scores zero, and the rest stretch evenly from 0 to 1. Against the whole region, which is mostly flat, nearly every mountain town would score in the 90s. No store or club within 100 miles, zero nearby amenities and missing elevation or walkability receive exactly zero. Negative raw values denote missing measurements or out-of-range stores. A venue count of zero means no qualifying records in this snapshot. Preferences never change these regional percentiles. The Gem score is 100 times the weighted average score of the enabled layers. Layers weigh the same unless one is marked as mattering most, which doubles its weight. Ties in the Top 25 break by ascending H3 ID. Grades use the score rounded to a tenth. Displayed points use largest-remainder rounding to total the score in the breakdown.

## Regenerate the data

The data build was run with Python 3.9.6 on macOS arm64. Install the pinned Python dependencies in a virtual environment. The first run needs several gigabytes of network transfers. Temporary elevation tiles are processed in memory and per-tile statistics are cached on disk.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install --upgrade pip
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python scripts/build_data.py
.venv/bin/python scripts/acceptance.py
npm test
```

Change only RESOLUTION in [the grid builder](scripts/grid.py) and rerun the pipeline to change the resolution. A finer grid increases memory, build time and browser cost. The pipeline prints the exact count and writes the resolution, vertex count and coordinate scale into the grid manifest. Run from the project root. The ignored cache allows interrupted downloads to resume. To refresh live inputs, move the existing cache aside first. Upstream data and store pages change. Overture rotates old releases, so when a snapshot expires, select a compatible release in the places reader and start with a fresh cache. The bundled files preserve this version independently of upstream availability.

The [quality report](data/quality.json) contains counts, raw quartiles, elevation coverage and directory discrepancies. The [acceptance report](data/acceptance.json) records reproducible geographic tests. Suburbs use the 8–30 mile ring around each named city and require at least one hex in the top decile of the regional rank of mean grocer and Target percentiles. Rural North Dakota and the Mississippi Delta use the medians across the fixed county samples listed in [the acceptance test](scripts/acceptance.py). Terrain checks use the regional percentile of the raw measurement, with medians within 15 miles of Asheville, 30 miles of Houston, a pair of 45-mile Ozarks samples near Jasper and Eminence, and the full Florida state sample. Walkability checks compare the five-mile core of each named metro against the rural North Dakota sample and verify that its median meets the EPA cutoff and follows the fixed conversion.

## Analytics

[Vercel Web Analytics](https://vercel.com/docs/analytics) counts visits without cookies. Gem Finder is one page, so [the analytics module](src/analytics.ts) reports these screens as page views, each at most once per page load:

| Page | Meaning |
| --- | --- |
| `/` | Opened the site, on the first day this browser visited |
| `/returning` | Opened the site on a later day |
| `/settings` | Changed a preset, preference or filter |
| `/top` | Opened the Top 25 |
| `/place` | Opened a place |
| `/saved` | Opened the Saved tab |
| `/compare` | Compared saved places |

Compare visitors rather than page views, since one visit can open several screens. Settings, searches and place IDs are removed from the address before anything is sent. Open the site once with `?count=off` to leave a browser out of the counts, or `?count=on` to include it again. Development builds log views to the console and send nothing.

## Credits

Made by [Justin Notarfrancesco](https://notar.nyc).

MapLibre GL JS and deck.gl render the map. [Natural Earth](https://www.naturalearthdata.com/) provides public domain regional cartography. Street tiles and OpenStreetMap-derived data are © OpenStreetMap contributors, [ODbL](https://www.openstreetmap.org/copyright). Timezone Boundary Builder data is ODbL. [Overture attribution and data licensing](https://docs.overturemaps.org/attribution/) apply to the Places snapshot and its underlying providers. Census and USGS data are public domain. The bundled fonts are DM Sans and Overpass from Fontsource.
