import { useState, useEffect, useMemo, useRef, type CSSProperties } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Apple,
  Plane,
  Waves,
  BookOpen,
  Check,
  Coffee,
  Mountain,
  Footprints,
  Target as Bullseye,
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
import '@fontsource-variable/manrope'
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
  walkCutoff,
  walkPoints,
  walkabilityLayer,
  rawText,
  contributions,
  type Preference,
  type Result,
} from './score'
import { load, type Grid, label, county } from './data'
import UrbanFilter from './UrbanFilter'
import WaterFilter from './WaterFilter'
import {
  closestShore,
  waterDefaults,
  waterMask,
  type WaterSettings,
} from './water'
import { exclusions, urbanDefaults } from './urban'
import MapView, { type Target } from './MapView'

const icons = [Apple, Bullseye, BookOpen, Coffee, Mountain, Footprints]
const descriptions = [
  'Miles to the nearest Trader Joe’s',
  'Miles to the nearest Target',
  'Libraries within 5 miles',
  'Coffee shops within 5 miles',
  'Elevation standard deviation in meters',
  'EPA National Walkability Index. A rating of 1 scores 0 and 20 scores 100.',
]
function LayerIcon({ j }: { j: number }) {
  const Icon = icons[j]
  return (
    <span className={'layer-icon tone-' + j}>
      <Icon size={19} strokeWidth={2} />
    </span>
  )
}
function Filter({
  j,
  p,
  change,
}: {
  j: number
  p: Preference
  change: (v: Partial<Preference>) => void
}) {
  const walk = j === walkabilityLayer
  const cutoff = walkCutoff(p)
  function setMinimum(value: number) {
    change({ required: value > 0, walkMinimum: value || undefined })
  }
  return (
    <div className={`filter${walk ? ' walk-filter' : ''}${p.on ? '' : ' off'}`}>
      <div className="row">
        <div className="layer-title" title={descriptions[j]}>
          <LayerIcon j={j} />
          <strong>{names[j]}</strong>
        </div>
        <button
          aria-label={names[j]}
          className="switch"
          role="switch"
          aria-checked={p.on}
          onClick={() => change({ on: !p.on })}
        >
          <span />
        </button>
      </div>
      <div className="weight">
        {!walk && <label htmlFor={'weight-' + j}>Weight</label>}
        <input
          id={'weight-' + j}
          aria-label={names[j] + ' weight'}
          type="range"
          min={0}
          max={5}
          step={1}
          value={p.weight}
          disabled={!p.on}
          style={{ '--pct': p.weight * 20 + '%' } as CSSProperties}
          onChange={(e) => change({ weight: +e.target.value })}
        />
        <output>{p.weight}</output>
      </div>
      <label
        className="must"
        title={
          walk
            ? 'Apply or pause the minimum walkability score'
            : 'Only include hexes at or above the regional 50th percentile'
        }
      >
        <input
          type="checkbox"
          aria-label={names[j] + ' must have'}
          disabled={!p.on}
          checked={p.required}
          onChange={(e) => change({ required: e.target.checked })}
        />
        <span>
          <Check size={13} strokeWidth={3} />
        </span>
        Must have
      </label>
      {walk && (
        <div className="walk-minimum">
          <div className="row">
            <label htmlFor="walk-minimum">Minimum walkability</label>
            <output htmlFor="walk-minimum">
              {cutoff ? `${cutoff} / 100` : 'Any'}
            </output>
          </div>
          <input
            id="walk-minimum"
            type="range"
            min={0}
            max={100}
            step={0.1}
            value={cutoff}
            aria-valuetext={
              cutoff ? `At least ${cutoff} out of 100` : 'Any score'
            }
            disabled={!p.on}
            style={{ '--pct': cutoff + '%' } as CSSProperties}
            onChange={(e) => setMinimum(e.target.valueAsNumber)}
          />
          <div className="walk-presets">
            {[0, 50, 60, 70, 80].map((value) => (
              <button
                key={value}
                disabled={!p.on}
                aria-pressed={value === cutoff}
                onClick={() => setMinimum(value)}
              >
                {value ? `${value}+` : 'Any'}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
const stateNames: Record<string, string> = {
  AL: 'Alabama',
  AR: 'Arkansas',
  CO: 'Colorado',
  CT: 'Connecticut',
  DC: 'District of Columbia',
  DE: 'Delaware',
  FL: 'Florida',
  GA: 'Georgia',
  IA: 'Iowa',
  IL: 'Illinois',
  IN: 'Indiana',
  KS: 'Kansas',
  KY: 'Kentucky',
  LA: 'Louisiana',
  MA: 'Massachusetts',
  MD: 'Maryland',
  ME: 'Maine',
  MI: 'Michigan',
  MN: 'Minnesota',
  MO: 'Missouri',
  MS: 'Mississippi',
  MT: 'Montana',
  NC: 'North Carolina',
  ND: 'North Dakota',
  NE: 'Nebraska',
  NH: 'New Hampshire',
  NJ: 'New Jersey',
  NM: 'New Mexico',
  NY: 'New York',
  OH: 'Ohio',
  OK: 'Oklahoma',
  PA: 'Pennsylvania',
  RI: 'Rhode Island',
  SC: 'South Carolina',
  SD: 'South Dakota',
  TN: 'Tennessee',
  TX: 'Texas',
  VA: 'Virginia',
  VT: 'Vermont',
  WI: 'Wisconsin',
  WV: 'West Virginia',
  WY: 'Wyoming',
}

function AirportFilter({
  radius,
  update,
}: {
  radius: ReturnType<typeof airportDefaults>
  update: (next: ReturnType<typeof airportDefaults>) => void
}) {
  const { enabled, miles } = radius
  return (
    <div className="states optional-filter airport">
      <button
        className="filter-toggle"
        role="switch"
        aria-checked={enabled}
        onClick={() => update({ ...radius, enabled: !enabled })}
      >
        <Plane size={16} />
        Near a major airport
        <span className="switch" aria-hidden="true">
          <span />
        </span>
      </button>
      {enabled && (
        <div className="walk-minimum">
          <div className="row">
            <label htmlFor="airport-radius">Maximum distance</label>
            <output htmlFor="airport-radius">{miles} mi</output>
          </div>
          <input
            id="airport-radius"
            type="range"
            min={5}
            max={100}
            step={1}
            value={miles}
            aria-valuetext={miles + ' miles'}
            style={{ '--pct': ((miles - 5) / 95) * 100 + '%' } as CSSProperties}
            onChange={(e) =>
              update({ ...radius, miles: e.target.valueAsNumber })
            }
          />
          <div className="walk-presets">
            {[25, 40, 50, 75, 100].map((value) => (
              <button
                key={value}
                aria-pressed={miles === value}
                onClick={() => update({ ...radius, miles: value })}
              >
                {value} mi
              </button>
            ))}
          </div>
          <p>
            Straight-line miles to the nearest FAA passenger hub. Driving times
            vary.
          </p>
        </div>
      )}
    </div>
  )
}

function StateFilter({
  states,
  excluded,
  update,
}: {
  states: string[]
  excluded: Set<string>
  update: (next: Set<string>) => void
}) {
  const [query, setQuery] = useState('')
  const term = query.trim().toLowerCase()
  const visible = states.filter(
    (code) =>
      code.toLowerCase() === term ||
      stateNames[code].toLowerCase().includes(term),
  )
  return (
    <details
      className="states"
      onToggle={(e) => {
        if (!e.currentTarget.open) setQuery('')
      }}
    >
      <summary>
        <MapPin size={16} />
        Exclude states
        <small>
          {excluded.size === 0
            ? 'None'
            : excluded.size <= 3
              ? [...excluded].join(', ')
              : excluded.size + ' excluded'}
        </small>
        <ChevronDown size={16} />
      </summary>
      <div className="state-options">
        <div className="row">
          <button className="link" onClick={() => update(new Set(states))}>
            Exclude all
          </button>
          <button
            className="link"
            onClick={() => {
              update(new Set())
              setQuery('')
            }}
          >
            Clear exclusions
          </button>
        </div>
        <input
          type="search"
          aria-label="Find a state"
          placeholder="Find a state or abbreviation"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="state-list">
          {visible.map((code) => (
            <label key={code}>
              <input
                type="checkbox"
                checked={excluded.has(code)}
                onChange={(e) => {
                  const next = new Set(excluded)
                  if (e.target.checked) next.add(code)
                  else next.delete(code)
                  update(next)
                }}
              />
              {stateNames[code]}
              <small>{code}</small>
            </label>
          ))}
          {!visible.length && <p>No matching states</p>}
        </div>
      </div>
    </details>
  )
}
function Detail({
  excludedState,
  excludedUrban,
  airportRadius,
  water,
  place,
  g,
  i,
  prefs,
  result,
  close,
}: {
  excludedState: boolean
  excludedUrban: boolean
  airportRadius: ReturnType<typeof airportDefaults>
  water: WaterSettings
  place: number
  g: Grid
  i: number
  prefs: Preference[]
  result: Result
  close: () => void
}) {
  const airport = g.airports[g.nearestAirport[i]]
  const airportMiles = g.airportTenths[i] / 10
  const missesAirport =
    airportRadius.enabled && airportMiles > airportRadius.miles
  const shore = closestShore(g.water, water, i)
  const missesWater = water.enabled && shore.miles > water.miles
  const shared = place >= 0 && place !== g.city[i]
  const score = result.scores[i]
  const pts = contributions(g.values, i, prefs, result.total, score)
  const walk = prefs[walkabilityLayer]
  const k = i * layerCount + walkabilityLayer
  const missesWalk = belowMinimum(g.values[k], walkabilityLayer, walk)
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
      <div className={'row walk-score' + (missesWalk ? ' miss' : '')}>
        <span>
          <Footprints size={16} />
          Walkability
        </span>
        <strong>
          {g.raw[k] < 0
            ? 'No data'
            : `${walkPoints(g.values[k]).toFixed(1)} / 100`}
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
      {score < 0 && (
        <p className="excluded">
          {excludedState
            ? stateNames[g.counties[g.county[i]][1]] +
              ' is excluded by your state filter.'
            : excludedUrban
              ? 'Excluded by your urban area filter.'
              : missesAirport
                ? `Outside your ${airportRadius.miles}-mile airport radius.`
                : missesWater
                  ? `Outside your ${water.miles}-mile shoreline radius.`
                  : !result.total
                    ? 'No active weight.'
                    : missesWalk
                      ? `Excluded by your walkability minimum of ${walkCutoff(walk)}.`
                      : 'Excluded by your must-have filters.'}
        </p>
      )}
      <div className="breakdown">
        <div className="head">
          <span>Layer</span>
          <span>Raw value</span>
          <span>0–1 score</span>
          <span>Points</span>
        </div>
        {prefs.map((p, j) => (
          <div
            className={!p.on ? 'disabled' : ''}
            key={j}
            title={descriptions[j]}
          >
            <span>
              {j === 4
                ? 'Terrain'
                : j === walkabilityLayer
                  ? 'Walkability'
                  : names[j]}
            </span>
            <span>{rawText(g.raw[i * layerCount + j], j)}</span>
            <span
              className={
                belowMinimum(g.values[i * layerCount + j], j, p) ? 'miss' : ''
              }
            >
              {g.values[i * layerCount + j].toFixed(3)}
            </span>
            <b>{!p.on ? 'Off' : pts[j].toFixed(1)}</b>
          </div>
        ))}
      </div>
      <div className="detail-id">H3 · {g.ids[i].toString(16)}</div>
    </aside>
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
        <p>
          Exclude states hides hexes whose centers fall in the checked states.
          Scores use the same regional data, including nearby amenities across
          state lines.
        </p>
        <p>
          Exclude urban areas hides the selected cities and nearby hexes in
          their Census urban areas, including suburbs across state lines. The
          distance runs from each hex center to the nearest city limit. Full
          area includes every hex that touches the urban area. Population uses
          2020 Census urban area totals and measures from the cities named in
          each qualifying area.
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
          Select any mix of the Atlantic and Gulf coasts, the Great Lakes, and
          inland lakes and reservoirs. A hex qualifies when its center is within
          your radius of at least one selected shoreline. The minimum size
          applies only to inland water. When the filter is off, details show the
          nearest of all three categories with a 5,000-acre minimum.
        </p>
        <p>
          Distances use approximate US shorelines and are rounded to 0.1 mile.
          <a href="https://www.census.gov/geographies/mapping-files/time-series/geo/tiger-line-file.2024.html">
            {' '}
            Census coastline data
          </a>{' '}
          includes bays and some river mouths.{' '}
          <a href="https://hydro.nationalmap.gov/arcgis/rest/services/nhd/MapServer/12">
            USGS waterbody outlines
          </a>{' '}
          include named and unnamed inland lakes regardless of ownership. Water
          levels can change. A nearby shoreline may be private or inaccessible.
        </p>
        <h3>Six layers, one score</h3>
        <p>
          Store distances are straight-line miles from the hex center. Libraries
          and coffee shops are counts within five miles. Terrain measures the
          standard deviation of elevation in meters inside the hex. These five
          layers use regional percentiles. Closer stores, more amenities and
          hillier terrain score higher. Ties share their average rank.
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
          The Gem score is the weighted average of active layer scores
          multiplied by 100. Filtering leaves the layer scores unchanged.
        </p>
        <h3>Minimum walkability</h3>
        <p>
          Weight controls how much walkability contributes to the Gem score. Set
          a minimum to hide hexes below that walkability score. For example, 60+
          keeps a score of 66.5 and hides 46.9. Select Any to clear the minimum.
        </p>
        <h3>Must have</h3>
        <p>
          Moving the minimum slider checks Must have automatically. Checking it
          directly restores your last minimum or starts at the EPA threshold of{' '}
          {epaMinimum} out of 20 (about 50.1 out of 100). Other checked layers
          must rank at or above the regional median. A filter stays active at
          weight zero. Turning the layer off pauses its filter. Gray areas
          outside the grid and filtered hexes are unscored.
        </p>
        <h3>Coverage and sources</h3>
        <p>
          A layer scores zero when no store is within 100 miles, no matching
          amenities are nearby, or terrain or walkability data is missing.
          Directory coverage varies. A zero count means no matching location in
          the data.
        </p>
        <p>
          H3 resolution {g.res} ·{' '}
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
      </article>
    </dialog>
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
  const stateFlags = useMemo(
    () => stateMask(g.county, g.counties, excluded),
    [g, excluded],
  )
  const mask = useMemo(
    () => exclusions(g.urban, urban, stateFlags),
    [g, urban, stateFlags],
  )
  const airportFlags = useMemo(
    () => airportMask(g.airportTenths, airportRadius, mask),
    [g, airportRadius, mask],
  )
  const filtered = useMemo(
    () => waterMask(g.water, water, airportFlags),
    [g, water, airportFlags],
  )
  const result = useMemo(
    () => calculate(g.values, prefs, filtered),
    [g, prefs, filtered],
  )
  function reset() {
    setPrefs(defaults())
    setExcluded(new Set())
    setUrban(urbanDefaults())
    setAirportRadius(airportDefaults())
    setWater(waterDefaults())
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
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && !about) {
        select(-1)
        setSheet(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [about])
  return (
    <main
      className={(collapsed ? 'collapsed ' : '') + (sheet ? 'sheet-open' : '')}
    >
      <aside className="sidebar" aria-label="Gem Finder controls">
        <header>
          <div className="brand">
            <img src="/gem.svg" alt="" width={37} height={34} />
            <h1>Gem Finder</h1>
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
        <div className="scroll" key={tab}>
          {tab === 'filters' ? (
            <>
              <div className="section-title row">
                <h2>Score layers</h2>
                <button className="link" onClick={reset}>
                  <RotateCcw size={14} />
                  Reset
                </button>
              </div>
              <StateFilter
                states={states}
                excluded={excluded}
                update={setExcluded}
              />
              <UrbanFilter g={g} settings={urban} update={setUrban} />
              <AirportFilter radius={airportRadius} update={setAirportRadius} />
              <WaterFilter settings={water} update={setWater} />
              {prefs.map((p, j) => (
                <Filter key={j} j={j} p={p} change={(v) => change(j, v)} />
              ))}
            </>
          ) : (
            <>
              <div className="section-title row">
                <h2>Top 25 hexes</h2>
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
            </>
          )}
        </div>
        <footer>
          <div>
            <Hexagon size={17} />
            <strong>{result.count.toLocaleString('en-US')}</strong> matching
            hexes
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
            airportRadius={airportRadius}
            water={water}
            place={place}
            g={g}
            i={selected}
            prefs={prefs}
            result={result}
            close={() => select(-1)}
          />
        )}
        {!result.count && (
          <div className="notice floating">
            <strong>
              {result.total ? 'No matching hexes' : 'No active weights'}
            </strong>
            <span>
              {result.total
                ? water.enabled
                  ? 'Try a larger shoreline radius or select more water types.'
                  : airportRadius.enabled
                    ? 'Try increasing the airport radius or relaxing other filters.'
                    : excluded.size
                      ? 'Try including more states or relaxing other filters.'
                      : mask
                        ? 'Try turning off urban exclusions or relaxing other filters.'
                        : prefs[walkabilityLayer].on &&
                            prefs[walkabilityLayer].required
                          ? 'Try lowering the walkability minimum.'
                          : 'Try removing a must-have filter.'
                : 'Turn on a layer and set its weight above zero.'}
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
