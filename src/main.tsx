import { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Plane,
  Waves,
  Store,
  Trees,
  CloudLightning,
  Footprints,
  Signpost,
  SlidersHorizontal,
  Trophy,
  RotateCcw,
  PanelLeftClose,
  Info,
  X,
  MapPin,
  Hexagon,
  ChevronRight,
  ChevronDown,
} from 'lucide-react'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/overpass'
import 'maplibre-gl/dist/maplibre-gl.css'
import './styles.css'
import {
  calculate,
  airportMask,
  airportDefaults,
  stateMask,
  defaults,
  names,
  layerCount,
  epaMinimum,
  belowMinimum,
  needMiles,
  displayOrder,
  layerGroups,
  walkPoints,
  walkabilityLayer,
  livelyLayer,
  townMiles,
  hide,
  rawText,
  contributions,
  type Preference,
  type Result,
} from './score'
import {
  load,
  type Details,
  type Grid,
  label,
  county,
  useColumns,
  useDetails,
} from './data'
import { cellHex } from './geometry'
import { plan, type Settings } from './plan'
import PreferenceRow, { descriptions } from './Preferences'
import StateFilter, { stateNames } from './StateFilter'
import AirportFilter from './AirportFilter'
import UrbanFilter from './UrbanFilter'
import WaterFilter from './WaterFilter'
import QuietFilter from './QuietFilter'
import ClimateFilter from './ClimateFilter'
import {
  climateDefaults,
  climateMask,
  missesClimate,
  riskKeys,
  riskLevel,
  risks,
  type ClimateSettings,
} from './climate'
import { Segments } from './controls'
import { activePreset, presets, type PresetKey } from './presets'
import {
  densityAt,
  quietDefaults,
  quietMask,
  townNear,
  type QuietSettings,
} from './towns'
import {
  closestShore,
  waterDefaults,
  waterMask,
  type WaterSettings,
} from './water'
import { exclusions, urbanDefaults, type UrbanSettings } from './urban'
import { reasons } from './reasons'
import MapView, { type Target } from './MapView'

type HexProps = {
  excludedState: boolean
  excludedUrban: boolean
  // The settings the map is showing.
  settings: Settings
  g: Grid
  i: number
  result: Result
}
function Detail({
  place,
  close,
  ...hex
}: HexProps & { place: number; close: () => void }) {
  const { g, i } = hex
  const { details, failed, retry } = useDetails(g, i)
  const shared = place >= 0 && place !== g.city[i]
  const score = hex.result.scores[i]
  return (
    <aside className="details floating" aria-label="Hex details">
      <div className="row detail-top">
        <div>
          <h2>{shared ? g.cities[place].join(', ') : label(g, i)}</h2>
          <p>
            <MapPin size={14} />
            {county(g, i)}
          </p>
        </div>
        <button className="icon" aria-label="Close details" onClick={close}>
          <X size={20} />
        </button>
      </div>
      {shared && (
        <p className="shared-hex">
          {g.city[i] & 0x8000
            ? 'Shared hex with its center outside the town. Scores cover the whole hex.'
            : `Shared hex centered in ${label(g, i)}. Scores cover the whole hex.`}
        </p>
      )}
      <div className="scoreline">
        <strong>Gem score</strong>
        <div>
          <b>{score >= 0 ? score.toFixed(1) : '—'}</b> / 100
        </div>
      </div>
      {details ? (
        <Facts {...hex} d={details} />
      ) : (
        <p className="pending" role="status">
          {failed ? (
            <>
              Couldn’t load the details.{' '}
              <button className="link" onClick={retry}>
                Try again
              </button>
            </>
          ) : (
            'Loading details…'
          )}
        </p>
      )}
      <div className="detail-id">H3 · {cellHex(g.cells[i])}</div>
    </aside>
  )
}
// Everything about a hex that comes from its details file.
function Facts({
  excludedState,
  excludedUrban,
  settings,
  g,
  i,
  result,
  d,
}: HexProps & { d: Details }) {
  const {
    prefs,
    urban,
    airport: airportRadius,
    water,
    quiet,
    climate,
  } = settings
  const row = i % g.chunk
  const airport = d.airports[d.nearestAirport[row]]
  const airportMiles = d.airportTenths[row] / 10
  const missesAirport =
    airportRadius.enabled && airportMiles > airportRadius.miles
  const shore = closestShore(d.water, water, row)
  const missesWater = water.enabled && shore.miles > water.miles
  const town = townNear(d.smallTowns, row)
  const missesTown =
    prefs[livelyLayer].on && prefs[livelyLayer].required && !town
  const climateMisses = missesClimate(d.climate, climate, row)
  const density = densityAt(d.smallTowns, row)
  const missesQuiet =
    quiet.enabled && (density === undefined || density > quiet.people)
  const score = result.scores[i]
  const pts = contributions(d.values, row, prefs, result.total, score)
  const walk = prefs[walkabilityLayer]
  const k = row * layerCount + walkabilityLayer
  const missesWalk = belowMinimum(d.values[k], g.floors, walkabilityLayer, walk)
  const why =
    score < 0
      ? reasons(
          d,
          {
            prefs,
            cutoffs: g.cutoffs,
            floors: g.floors,
            hiddenState: excludedState
              ? stateNames[g.counties[g.county[i]][1]]
              : undefined,
            nearAvoidedCity: excludedUrban,
            urban,
            airport: airportRadius,
            water,
            quiet,
            climate,
          },
          row,
        )
      : []
  return (
    <>
      {score < 0 && (
        <div className="excluded">
          <strong>
            {why.length ? 'Why it didn’t make the cut' : 'Not scored'}
          </strong>
          {why.length ? (
            <ul>
              {why.map(({ title, text }) => (
                <li key={title + text}>
                  <b>{title}</b>
                  {text}
                </li>
              ))}
            </ul>
          ) : (
            <p>All of your preferences are off.</p>
          )}
        </div>
      )}
      <div className={'row walk-score' + (missesWalk ? ' miss' : '')}>
        <span>
          <Footprints size={16} />
          Walkability
        </span>
        <strong>
          {d.raw[k] < 0
            ? 'No data'
            : `${walkPoints(d.values[k]).toFixed(1)} / 100`}
        </strong>
      </div>
      <div
        className={
          'walk-score proximity-detail' + (missesAirport ? ' miss' : '')
        }
      >
        <div className="row">
          <span>
            <Plane size={16} />
            Nearest major airport
          </span>
          <strong>{airportMiles.toFixed(1)} mi</strong>
        </div>
        <p>
          {airport.name} ({airport.code})
        </p>
      </div>
      <div
        className={'walk-score proximity-detail' + (missesWater ? ' miss' : '')}
      >
        <div className="row">
          <span>
            <Waves size={16} />
            {water.enabled ? 'Nearest selected shore' : 'Nearest shoreline'}
          </span>
          <strong>{shore.miles.toFixed(1)} mi</strong>
        </div>
        <p>{shore.name}</p>
      </div>
      <div
        className={'walk-score proximity-detail' + (missesTown ? ' miss' : '')}
      >
        <div className="row">
          <span>
            <Store size={16} />
            Lively small town
          </span>
          <strong>
            {town ? `${town.miles.toFixed(1)} mi` : `None in ${townMiles} mi`}
          </strong>
        </div>
        {town && (
          <p>
            {town.name}, with {town.venues} independent spots around its center
          </p>
        )}
      </div>
      <div className="walk-score proximity-detail">
        <div className="row">
          <span>
            <Signpost size={16} />
            Trails within 10 miles
          </span>
          <strong>{d.trailMiles[row].toLocaleString('en-US')} mi</strong>
        </div>
        <p>{d.publicLand[row]}% of the land around is open public land</p>
      </div>
      <div
        className={
          'row walk-score proximity-detail' + (missesQuiet ? ' miss' : '')
        }
      >
        <span>
          <Trees size={16} />
          People per square mile
        </span>
        <strong>
          {density === undefined ? 'No data' : density.toLocaleString('en-US')}
        </strong>
      </div>
      <div className="walk-score proximity-detail climate-detail">
        <div className="row">
          <span>
            <CloudLightning size={16} />
            Climate risks
          </span>
        </div>
        {riskKeys.map((key) => (
          <div key={key}>
            <div className={climateMisses.includes(key) ? 'row miss' : 'row'}>
              <span>{risks[key].title}</span>
              <strong>{riskLevel(d.climate, key, row)}</strong>
            </div>
            <p>{risks[key].text(d.climate[key][row])}</p>
          </div>
        ))}
      </div>
      <div className="breakdown">
        <div className="head">
          <span>Layer</span>
          <span>Raw value</span>
          <span>0–1 score</span>
          <span>Points</span>
        </div>
        {displayOrder.map((j) => (
          <div
            className={!prefs[j].on ? 'disabled' : ''}
            key={j}
            title={descriptions[j]}
          >
            <span>{names[j]}</span>
            <span>{rawText(d.raw[row * layerCount + j], j)}</span>
            <span
              className={
                belowMinimum(
                  d.values[row * layerCount + j],
                  g.floors,
                  j,
                  prefs[j],
                )
                  ? 'miss'
                  : ''
              }
            >
              {d.values[row * layerCount + j].toFixed(3)}
            </span>
            <b>{!prefs[j].on ? 'Off' : pts[j].toFixed(1)}</b>
          </div>
        ))}
      </div>
    </>
  )
}
function About({ g, close }: { g: Grid; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current!.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      onClose={close}
      onClick={(e) => {
        if (e.target === ref.current) ref.current.close()
      }}
    >
      <article>
        <div className="row">
          <h2>How Gem Finder works</h2>
          <button
            className="icon"
            onClick={() => ref.current!.close()}
            aria-label="Close about"
          >
            <X size={21} />
          </button>
        </div>
        <p>
          Each of the {g.n.toLocaleString('en-US')} hexes has its center on US
          land observing Central or Eastern time. The hex center determines the
          county and the city or Census-designated place. “Near” marks centers
          outside place boundaries and names a nearby place in the same county.
          When a town has no hex center inside it, search shows a shared hex
          that overlaps the town in its county. Hexes can cross boundaries.
        </p>
        <h3>Wants and needs</h3>
        <p>
          Every preference set to Want or Need counts equally toward the Gem
          score. Need also hides hexes that fall short. For walkability you
          choose the minimum, which starts at the EPA threshold of {epaMinimum}{' '}
          out of 20 (about 50.1 out of 100). Value grocers and Target must be
          within {needMiles[0]} miles, and Athletic clubs within {needMiles[2]}.
          Lively small town needs one within {townMiles} miles. The others must
          rank at or above the regional median. Off removes a preference from
          the score.
        </p>
        <h3>Where to look</h3>
        <p>
          These filters hide places without changing any scores. States shows
          only hexes whose centers fall in the states you select. Their scores
          still count nearby amenities across state lines.
        </p>
        <p>
          Avoid cities hides cities and nearby hexes in their Census urban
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
        <h3>Small towns and quiet surroundings</h3>
        <p>
          A lively small town has a cluster of independent cafés, bookstores,
          galleries, museums, theaters, music and gift shops, markets, makers
          and similar spots, and no more than 100,000 people within seven miles.
          Its strength averages two things: how many of these spots it has for
          its population and how many in all. That keeps tiny towns with a few
          shops below real hubs. The score fades to zero {townMiles} miles away.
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
        <h3>Eight layers, one score</h3>
        <p>
          Value grocers measures miles to the nearest Trader Joe’s, ALDI or
          Lidl. Athletic clubs measures miles to the nearest Life Time, Equinox
          or similar full-service club. These and Target are straight-line
          distances from the hex center. Libraries and coffee shops are counts
          within five miles. Terrain measures the standard deviation of
          elevation in meters inside the hex. These six layers use regional
          percentiles. Closer stores and clubs, more amenities and hillier
          terrain score higher. Ties share their average rank.
        </p>
        <p>
          The{' '}
          <a href="https://www.epa.gov/smartgrowth/national-walkability-index-user-guide-and-methodology">
            EPA National Walkability Index
          </a>{' '}
          (2021) rates areas from 1 to 20 using street connectivity, land use
          and access to transit. Each hex averages the overlapping Census block
          groups by area. Walkability uses a fixed scale. We subtract 1 from the
          EPA index and divide by 19, so 1 scores 0 and 20 scores 1.
        </p>
        <p>
          The Gem score is the average of your active layer scores multiplied by
          100. Gray areas are outside the grid or hidden by your choices.
        </p>
        <h3>Coverage and sources</h3>
        <p>
          A layer scores zero when no store or club is within 100 miles, no
          matching amenities or lively small town are nearby, or terrain or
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
        <Author />
      </article>
    </dialog>
  )
}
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
function App({ g }: { g: Grid }) {
  const [prefs, setPrefs] = useState(defaults),
    [tab, setTab] = useState<'filters' | 'top'>('filters')
  const [selected, select] = useState(-1),
    [place, setPlace] = useState(-1),
    [target, setTarget] = useState<Target | null>(null)
  const [about, setAbout] = useState(false),
    [collapsed, collapse] = useState(false),
    [sheet, setSheet] = useState(false)
  const panels = {
    filters: useRef<HTMLDivElement>(null),
    top: useRef<HTMLDivElement>(null),
  }
  const offsets = useRef({ filters: 0, top: 0 })
  // Return to where each tab was left, including after the panel was hidden.
  useLayoutEffect(() => {
    const panel = panels[tab].current
    if (panel) panel.scrollTop = offsets.current[tab]
  }, [tab, sheet, collapsed])
  // Both panels stay mounted so open filter cards survive a tab switch.
  const panelProps = (key: typeof tab) => ({
    className: 'scroll',
    hidden: tab !== key,
    ref: panels[key],
    onScroll: (e: React.UIEvent<HTMLDivElement>) => {
      // A hidden panel reports 0, which isn't where the user left it.
      if (e.currentTarget.clientHeight)
        offsets.current[key] = e.currentTarget.scrollTop
    },
  })
  const [excluded, setExcluded] = useState(() => new Set<string>())
  const states = useMemo(
    () =>
      Array.from(
        new Set(Array.from(new Set(g.county), (i) => g.counties[i][1])),
      ).sort((a, b) => stateNames[a].localeCompare(stateNames[b])),
    [g],
  )
  const [urban, setUrban] = useState(urbanDefaults)
  const [airportRadius, setAirportRadius] = useState(airportDefaults)
  const [water, setWater] = useState(waterDefaults)
  const [quiet, setQuiet] = useState(quietDefaults)
  const [climate, setClimate] = useState(climateDefaults)
  const settings = useMemo<Settings>(
    () => ({
      prefs,
      excluded,
      urban,
      airport: airportRadius,
      water,
      quiet,
      climate,
    }),
    [prefs, excluded, urban, airportRadius, water, quiet, climate],
  )
  // The map keeps its last settings until the data for new ones arrives.
  const { ready, failed, retry } = useColumns(
    g,
    useMemo(() => plan(settings).files, [settings]),
  )
  const [shown, show] = useState(settings)
  if (ready && shown !== settings) show(settings)
  const { preset: finished, scored } = useMemo(() => plan(shown), [shown])
  const stateFlags = useMemo(
    () => stateMask(g.county, g.counties, shown.excluded),
    [g, shown.excluded],
  )
  const mask = useMemo(
    () => (g.urban ? exclusions(g.urban, shown.urban, stateFlags) : stateFlags),
    [g, shown.urban, stateFlags],
  )
  // A finished preset already accounts for its own airport and quiet filters.
  const filtered = useMemo(() => {
    if (finished) return undefined
    let flags = mask
    if (g.airportTenths)
      flags = airportMask(g.airportTenths, shown.airport, flags)
    flags = waterMask(g.water, shown.water, flags)
    if (g.density) flags = quietMask(g.density, shown.quiet, flags)
    return climateMask(g.climate, shown.climate, flags)
  }, [
    g,
    finished,
    mask,
    shown.airport,
    shown.water,
    shown.quiet,
    shown.climate,
  ])
  const result = useMemo(
    () =>
      finished
        ? g.results[finished]!
        : scored
          ? hide(g.scores!, g.results.metroburb!.total, filtered)
          : calculate(g.floors, g.values, shown.prefs, filtered),
    [g, finished, scored, shown.prefs, filtered],
  )
  function reset() {
    setPrefs(defaults())
    setExcluded(new Set())
    setUrban(urbanDefaults())
    setAirportRadius(airportDefaults())
    setWater(waterDefaults())
    setQuiet(quietDefaults())
    setClimate(climateDefaults())
  }
  const preset = activePreset({ prefs, airport: airportRadius, quiet })
  function applyPreset(key: PresetKey) {
    performance.mark('filter-input')
    const next = presets.find((p) => p.key === key)!.settings()
    // Keep the walkability minimum for the next time it is a Need.
    setPrefs((prev) =>
      next.prefs.map((p, j) => ({ ...p, walkMinimum: prev[j].walkMinimum })),
    )
    setAirportRadius(next.airport)
    setQuiet(next.quiet)
  }
  function change(j: number, values: Partial<Preference>) {
    performance.mark('filter-input')
    setPrefs((prev) => prev.map((p, k) => (j === k ? { ...p, ...values } : p)))
  }
  function choose(i: number, zoom = false, place = -1) {
    setPlace(place)
    select(i)
    setSheet(false)
    if (i >= 0 && zoom) setTarget({ i })
  }
  function closeDetails() {
    select(-1)
    setTarget({ i: -1 })
  }
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && !about) {
        if (selected >= 0) closeDetails()
        setSheet(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [about, selected])
  return (
    <main
      className={(collapsed ? 'collapsed ' : '') + (sheet ? 'sheet-open' : '')}
    >
      <aside className="sidebar" aria-label="Gem Finder controls">
        <header>
          <div className="brand">
            <img src="/gem.svg" alt="" width={40} height={40} />
            <div>
              <h1>Gem Finder</h1>
              <p>Places to live, scored your way</p>
            </div>
          </div>
          <button
            className="icon hide-side"
            aria-label="Collapse sidebar"
            onClick={() => collapse(true)}
          >
            <PanelLeftClose size={19} />
          </button>
          <button
            className="icon close-sheet"
            aria-label="Close filters"
            onClick={() => setSheet(false)}
          >
            <ChevronDown />
          </button>
        </header>
        <nav>
          {(['filters', 'top'] as const).map((key, j) => (
            <button
              key={key}
              aria-pressed={tab === key}
              onClick={() => setTab(key)}
            >
              {j ? <Trophy size={17} /> : <SlidersHorizontal size={17} />}
              {j ? 'Top 25' : 'Filters'}
            </button>
          ))}
        </nav>
        <div {...panelProps('filters')}>
          <div className="section-title row">
            <h2>What matters to you</h2>
            <button className="link" onClick={reset}>
              <RotateCcw size={14} />
              Reset
            </button>
          </div>
          <div className="presets">
            <Segments
              label="Start from a preset"
              options={presets.map((p) => [p.key, p.title] as const)}
              value={preset?.key}
              change={applyPreset}
            />
            <p>
              {preset?.note ?? 'Your own mix. Pick a preset to start over.'}
            </p>
          </div>
          <p className="section-note">
            Wants raise a place’s score. Needs also hide places that fall short.
          </p>
          {layerGroups.map(({ title, layers }) => (
            <section className="layer-group" key={title}>
              <h3>{title}</h3>
              {layers.map((j) => (
                <PreferenceRow
                  key={j}
                  j={j}
                  p={prefs[j]}
                  cutoff={g.cutoffs[j]}
                  change={(v) => change(j, v)}
                />
              ))}
            </section>
          ))}
          <div className="section-title row">
            <h2>Where to look</h2>
          </div>
          <StateFilter
            states={states}
            excluded={excluded}
            update={setExcluded}
          />
          <UrbanFilter g={g} settings={urban} update={setUrban} />
          <AirportFilter radius={airportRadius} update={setAirportRadius} />
          <WaterFilter settings={water} update={setWater} />
          <QuietFilter quiet={quiet} update={setQuiet} />
          <ClimateFilter settings={climate} update={setClimate} />
        </div>
        <div {...panelProps('top')}>
          <div className="section-title row">
            <h2>Top 25 places</h2>
            <span className="muted">Gem score</span>
          </div>
          <ol>
            {result.top.map((i, k) => (
              <li key={i}>
                <button
                  onClick={() => choose(i, true)}
                  className={selected === i ? 'chosen' : ''}
                >
                  <span className="rank">{k + 1}</span>
                  <span className="place">
                    <strong>{label(g, i)}</strong>
                    <small>
                      {g.city[i] === 0xffff
                        ? 'Outside Census places'
                        : county(g, i)}
                    </small>
                  </span>
                  <b>{result.scores[i].toFixed(1)}</b>
                  <ChevronRight size={15} />
                </button>
              </li>
            ))}
          </ol>
        </div>
        <footer>
          <div>
            <div className="count">
              <Hexagon size={17} />
              {ready ? (
                <>
                  <strong>{result.count.toLocaleString('en-US')}</strong> places
                  match
                </>
              ) : failed ? (
                <button className="link" onClick={retry}>
                  Couldn’t update. Try again
                </button>
              ) : (
                'Updating the map…'
              )}
            </div>
            <p>in the US Eastern and Central time zones</p>
          </div>
          <button
            className="icon"
            title="About the data"
            aria-label="About the data"
            onClick={() => setAbout(true)}
          >
            <Info size={18} />
          </button>
        </footer>
      </aside>
      <div className="workspace">
        <MapView
          grid={g}
          result={result}
          selection={selected}
          place={selected < 0 ? -1 : place}
          target={target}
          choose={choose}
          about={() => setAbout(true)}
          collapsed={collapsed}
          expand={() => collapse(false)}
        />
        {selected >= 0 && (
          <Detail
            key={selected}
            excludedState={!!stateFlags?.[selected]}
            excludedUrban={!!((mask?.[selected] ?? 0) & 2)}
            settings={shown}
            place={place}
            g={g}
            i={selected}
            result={result}
            close={closeDetails}
          />
        )}
        {!ready && (
          <div className="updating floating" role="status">
            {failed ? (
              <>
                Couldn’t load the data for that choice.
                <button className="link" onClick={retry}>
                  Try again
                </button>
              </>
            ) : (
              'Updating the map…'
            )}
          </div>
        )}
        {ready && !result.count && (
          <div className="notice floating">
            <strong>
              {result.total ? 'No matching places' : 'No preferences selected'}
            </strong>
            <span>
              {result.total
                ? excluded.size === states.length
                  ? 'Select at least one state.'
                  : climate.avoid.length
                    ? 'Try avoiding fewer climate risks, or high risks only.'
                    : water.enabled
                      ? 'Try a larger shoreline radius or pick more kinds of water.'
                      : airportRadius.enabled
                        ? 'Try increasing the airport radius or relaxing other filters.'
                        : quiet.enabled
                          ? 'Try allowing more people per square mile.'
                          : excluded.size
                            ? 'Try including more states or relaxing other filters.'
                            : mask
                              ? 'Try avoiding fewer cities or relaxing other filters.'
                              : prefs[walkabilityLayer].on &&
                                  prefs[walkabilityLayer].required
                                ? 'Try lowering the walkability minimum.'
                                : 'Try changing a Need to a Want.'
                : 'Set at least one preference to Want or Need.'}
            </span>
            <button className="link" onClick={reset}>
              Reset filters
            </button>
          </div>
        )}
      </div>
      <div className="mobilebar">
        <div className="brand">
          <img src="/gem.svg" width={28} alt="" />
          Gem Finder
        </div>
        <button
          onClick={() => {
            setTab('filters')
            setSheet(true)
          }}
        >
          <SlidersHorizontal size={16} />
          Filters
        </button>
        <button
          onClick={() => {
            setTab('top')
            setSheet(true)
          }}
        >
          <Trophy size={16} />
          Top 25
        </button>
      </div>
      {sheet && (
        <button
          className="veil"
          aria-label="Dismiss panel"
          onClick={() => setSheet(false)}
        />
      )}
      {about && <About g={g} close={() => setAbout(false)} />}
    </main>
  )
}
const root = createRoot(document.getElementById('root')!)
root.render(
  <div className="splash">
    <img src="/gem.svg" width={46} alt="" />
    <h1>Gem Finder</h1>
    <p>Loading the regional map…</p>
  </div>,
)
load()
  .then((g) => root.render(<App g={g} />))
  .catch((e) =>
    root.render(
      <div className="splash">
        <h1>Gem Finder</h1>
        <p>Couldn't load the map data. {e.message}</p>
        <button className="link" onClick={() => location.reload()}>
          Try again
        </button>
      </div>,
    ),
  )
