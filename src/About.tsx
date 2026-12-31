import Dialog from './Dialog'
import { risks } from './climate'
import type { Grid } from './data'
import { aroundMiles, clearGap, enoughVenues, epaMinimum, groupMiles, needMiles, townMiles, venueFade } from './score'

function Author() {
  return (
    <p className="author">
      Made by{' '}
      <a href="https://notar.nyc" target="_blank" rel="noopener">
        Justin Notarfrancesco
      </a>
    </p>
  )
}
export default function About({ g, close }: { g: Grid; close: () => void }) {
  return (
    <Dialog title="How Gem Finder works" close={close}>
      <p>
        Each of the {g.n.toLocaleString('en-US')} hexes has its center on US
        land observing Central or Eastern time. The hex center determines the
        county and the city or Census-designated place. “Near” marks centers
        outside place boundaries and names a nearby place in the same county.
        When a town has no hex center inside it, search shows a shared hex
        that overlaps the town in its county. Hexes can cross boundaries.
      </p>
      <p>
        Hexes centered on water are left out even when they include some land,
        so small gaps can appear along rivers and coasts.
      </p>
      <h3>Rank places by</h3>
      <p>
        Every preference set to Want or Must have counts toward the Gem score.
        They count equally unless you mark one as mattering most, which counts
        double. Must have also hides hexes that fall short. For walkability
        you choose the minimum, which starts at the EPA threshold of{' '}
        {epaMinimum} out of 20 (about 50.1 out of 100). For Value grocers,
        Target and Athletic clubs you choose the distance, starting at{' '}
        {needMiles[0]}, {needMiles[1]} and {needMiles[2]} miles. Indie
        towns needs one within {townMiles} miles, and Libraries and Cafés
        need at least one within five. Hilly terrain needs a place in the
        hilliest quarter of the region. Hiking access must rank at or above the
        regional median. Off removes a preference from the score.
      </p>
      <h3>Top 25</h3>
      <p>
        Each town is scored at its best hex among its indie downtown, or its
        center if it has none, and the hexes touching that one inside the town.
        Walkability is averaged with the hexes around it, so one busy spot can’t
        stand for a quiet town. Hilly terrain averages the hexes within{' '}
        {aroundMiles} miles, so a town in a valley gets credit for the hills
        around it. If filters and must-haves rule out all of a town’s hexes, the
        town is left out. The score can
        differ from the color of any one hex. Towns within {groupMiles} miles of
        each other share an entry, named for the indie downtown while Indie
        towns counts, or else for the best one. A note marks the preference
        where a town most
        beats or trails the list’s average, when the gap is at least {clearGap}{' '}
        points out of 100.
      </p>
      <h3>Only show places</h3>
      <p>
        These filters hide places without changing any scores. States shows
        only hexes whose centers fall in the states you pick. Their scores
        still count nearby amenities across state lines.
      </p>
      <p>
        City size and distance hides cities and nearby hexes in their Census urban
        areas, including suburbs across state lines. The distance runs from
        each hex center to the nearest city limit. All suburbs includes every
        hex that touches the urban area. By size uses 2020 Census urban area
        totals and measures from the cities named in each qualifying area.
      </p>
      <h3>Major airports</h3>
      <p>
        Choose a maximum straight-line distance from the hex center to a US
        passenger hub. This filter uses small, medium and large hubs in the{' '}
        <a href="https://www.faa.gov/airports/planning_capacity/passenger_allcargo_stats/passenger/arp-cy2025-commercial-service-enplanements.pdf">
          FAA’s 2025 passenger rankings
        </a>{' '}
        and coordinates from{' '}
        <a href="https://ourairports.com/data/">OurAirports</a>. Grand Rapids
        (GRR) qualifies. Rickenbacker (LCK) is a nonhub. Distances are rounded
        to 0.1 mile. Road routes and traffic can make drives longer than the
        radius suggests.
      </p>
      <h3>Near water</h3>
      <p>
        Pick any mix of the Atlantic and Gulf coasts, the Great Lakes, bays,
        sounds and wide rivers, and inland lakes and reservoirs. A hex
        qualifies when its center is within your radius of at least one
        selected shoreline. The minimum size applies only to inland water.
        When the filter is off, details show the nearest of all four
        categories with a 5,000-acre minimum.
      </p>
      <p>
        Distances use approximate US shorelines and are rounded to 0.1 mile.
        <a href="https://www.census.gov/geographies/mapping-files/time-series/geo/tiger-line-file.2024.html">
          {' '}
          Census coastline data
        </a>{' '}
        includes bays and some river mouths.{' '}
        <a href="https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Hydro/MapServer/1">
          Census water areas
        </a>{' '}
        supply bays, sounds and rivers where they are at least a quarter mile
        wide.{' '}
        <a href="https://hydro.nationalmap.gov/arcgis/rest/services/nhd/MapServer/12">
          USGS waterbody outlines
        </a>{' '}
        include named and unnamed inland lakes regardless of ownership. Water
        levels can change. A nearby shoreline may be private or inaccessible.
      </p>
      <h3>Indie towns and quiet surroundings</h3>
      <p>
        Indie towns looks for downtowns with a cluster of independent
        bookstores, galleries, museums, theaters, music and gift shops, markets,
        makers and similar spots. Cafés and libraries have their own preferences, so they
        don’t count here, and neither do chains, college stores or library-run
        bookstores. A place listed under two kinds counts once. Cities count too. Use City size and distance
        to keep them away, as the Mountain town preset does.
        A town’s strength averages two things: how many of these spots it has for
        its population and how many in all. That keeps tiny towns with a few
        shops below real hubs. Places within a mile of the center get full credit, which fades to
        zero {townMiles} miles away.
        Under What a town needs you can ask for more spots or certain kinds.
        That can only lower a place’s score, never raise it.
        Details name the town that gives a hex its best score, which may not
        be the nearest. Mapping is uneven, so some lively towns are missing,
        and gaps of a point or so mean little.
      </p>
      <p>
        Quiet surroundings limits residents per square mile, averaged from the
        Census block groups overlapping each hex. The counts come from the
        EPA’s 2021 data and predate recent growth.
      </p>
      <h3>Hiking access</h3>
      <p>
        Hiking access averages how a place ranks for miles of unpaved trail
        and for its share of open public land, each within 5 and 10 miles.
        Trails come from OpenStreetMap, where volunteers map some areas more
        fully than others. Public land comes from the{' '}
        <a href="https://www.usgs.gov/programs/gap-analysis-project/science/pad-us-data-overview">
          USGS Protected Areas Database
        </a>
        . The score can’t tell how scenic, steep or crowded a trail is.
      </p>
      <h3>Climate risks</h3>
      <p>
        This filter hides places with a high risk, or an elevated one too, for
        each risk you pick. It compares places. It is not a forecast for an
        address, and a lower rating does not mean safe.
      </p>
      <p>
        Rising seas is the share of land that NOAA projects would flood with
        one meter of sea level rise by 2100, high from {risks.seas.high}%.
        Flash floods and landslides multiplies how steep the land is within
        three miles by how much rain falls in a once-in-100-years day, high in
        the top 5% of the region. Extreme heat counts projected days above
        95°F around mid-century with intermediate emissions, high from{' '}
        {risks.heat.high} days.
      </p>
      <p>
        River flooding on flatter land, wind, wildfire and drought are not
        covered. The rain estimates use past records, so they do not include
        future warming.
      </p>
      <h3>How each layer is scored</h3>
      <p>
        Value grocers measures miles to the nearest Trader Joe’s, ALDI or
        Lidl. Athletic clubs measures miles to the nearest Life Time, Equinox
        or similar full-service club. These and Target are straight-line
        distances from the hex center. Libraries and cafés earn full
        credit within {venueFade[0]} miles, which fades to zero at{' '}
        {venueFade[1]} miles. The nearest library sets that score. Cafés
        average the nearest {enoughVenues[1]}, and any missing count as zero.
        Cafés include coffee shops and chains, from OpenStreetMap and Overture.
        Some small-town cafés are in neither source. A must-have for either needs one within five miles.
        Terrain measures the standard deviation of elevation in meters inside
        the hex. Stores and clubs use regional percentiles, and closer ones
        score higher. Terrain is ranked within the hilliest quarter of the
        region, from 0 at its edge to 100 for the hilliest hex. Everywhere
        flatter scores zero. Ties share their average rank.
      </p>
      <p>
        The{' '}
        <a href="https://www.epa.gov/smartgrowth/national-walkability-index-user-guide-and-methodology">
          EPA National Walkability Index
        </a>{' '}
        (2021) rates areas from 1 to 20 using street connectivity, land use
        and access to transit. Each hex averages the overlapping Census block
        groups by area. Walkability uses a fixed scale. We subtract 1 from the
        EPA index and divide by 19, so 1 scores 0 and 20 scores 1. The index
        can understate walkability in very dense areas, especially New York
        City.
      </p>
      <p>
        The Gem score is the weighted average of your active layer scores
        multiplied by 100. Gray areas are outside the grid or hidden by your choices.
      </p>
      <p>
        Places show that score as a letter, because small differences in points
        don’t mean much. S is 90 and up, A is the 80s, B the 70s, C the 60s, D
        the 50s and F anything lower. A to D add a minus below 3 and a plus from
        7, so 83 is an A and 87 is an A+. The cutoffs never move. The points are
        under Full score breakdown in a place’s details.
      </p>
      <h3>Coverage and sources</h3>
      <p>
        A layer scores zero when no store or club is within 100 miles, no
        matching amenities or indie towns are nearby, or terrain or
        walkability data is missing. Directory coverage varies. A zero count
        means no matching location in the data.
      </p>
      <p>
        H3 resolution {g.resolution} ·{' '}
        <a href="https://github.com/evansiroky/timezone-boundary-builder">
          Time zone boundaries
        </a>{' '}
        ·{' '}
        <a href="https://www.census.gov/geographies/reference-files/time-series/geo/gazetteer-files.html">
          US Census
        </a>{' '}
        ·{' '}
        <a href="https://docs.overturemaps.org/attribution/">Overture Maps</a>{' '}
        (November 2026) ·{' '}
        <a href="https://www.openstreetmap.org/copyright">
          OpenStreetMap contributors
        </a>{' '}
        · <a href="https://www.usgs.gov/3d-elevation-program">USGS 3DEP</a> ·{' '}
        <a href="https://www.naturalearthdata.com/">Natural Earth</a>
      </p>
      <h3>Privacy</h3>
      <p>
        Gem Finder uses{' '}
        <a href="https://vercel.com/docs/analytics/privacy-policy">
          Vercel Web Analytics
        </a>{' '}
        to count visits and which screens people open. It uses no cookies. The
        counts include the site that linked here, country, browser and device
        type, and whether this browser has visited on an earlier day. They
        leave out your settings, searches and the places you open or save.
      </p>
      <Author />
    </Dialog>
  )
}
