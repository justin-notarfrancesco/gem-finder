import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { createRoot } from 'react-dom/client'
import {
  Bookmark,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Hexagon,
  Info,
  PanelLeftClose,
  RotateCcw,
  SlidersHorizontal,
  Trophy,
  Undo2,
  X,
} from 'lucide-react'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/overpass'
import 'maplibre-gl/dist/maplibre-gl.css'
import './styles.css'
import About from './About'
import AirportFilter from './AirportFilter'
import {
  activeFilters,
  decode,
  encode,
  startingChoices,
  toSettings,
  type Choices,
} from './choices'
import ClimateFilter from './ClimateFilter'
import { climateMask } from './climate'
import { count } from './controls'
import { county, label, load, locateCell, useColumns, type Grid } from './data'
import Detail, { urlDelay } from './Details'
import { cellHex } from './geometry'
import { impactOf } from './impact'
import MapView, { type Target } from './MapView'
import { plan } from './plan'
import PreferenceRow from './Preferences'
import { activePreset, presets, type PresetKey } from './presets'
import QuietFilter from './QuietFilter'
import Saved from './Saved'
import { read, useSaved, write } from './storage'
import {
  airportMask,
  calculate,
  hide,
  layerGroups,
  stateMask,
  topPlaces,
  type Preference,
} from './score'
import StateFilter, { stateNames } from './StateFilter'
import { quietMask } from './towns'
import { exclusions } from './urban'
import UrbanFilter from './UrbanFilter'
import { waterMask } from './water'
import WaterFilter from './WaterFilter'
import Welcome from './Welcome'

const tabs = [
  ['filters', 'Filters', SlidersHorizontal],
  ['top', 'Top 25', Trophy],
  ['saved', 'Saved', Bookmark],
] as const
type Tab = (typeof tabs)[number][0]

// The settings and open place in the address bar.
function readAddress(g: Grid, states: string[]) {
  const q = new URLSearchParams(location.hash.slice(1))
  const hex = q.get('at') ?? ''
  return {
    choices: decode(q, g.cities, states),
    selected: /^87[0-9a-f]{13}$/.test(hex) ? locateCell(g, hex) : -1,
  }
}

function App({ g }: { g: Grid }) {
  const states = useMemo(
    () =>
      Array.from(
        new Set(Array.from(new Set(g.county), (i) => g.counties[i][1])),
      ).sort((a, b) => stateNames[a].localeCompare(stateNames[b])),
    [g],
  )
  const [opening] = useState(() => readAddress(g, states))
  const [choices, setChoices] = useState(opening.choices)
  // What to go back to after a reset or preset, until the next change.
  const [undo, setUndo] = useState<{ label: string; choices: Choices }>()
  const [tab, setTab] = useState<Tab>('filters')
  const [selected, select] = useState(opening.selected),
    [place, setPlace] = useState(-1),
    [target, setTarget] = useState<Target | null>(
      opening.selected >= 0 ? { i: opening.selected } : null,
    )
  const [about, setAbout] = useState(false),
    [collapsed, collapse] = useState(false),
    [sheet, setSheet] = useState(false),
    [tall, setTall] = useState(false)
  const [welcome, setWelcome] = useState(
    () => !location.hash && !read('welcomed'),
  )
  const { saved, toggle: toggleSaved } = useSaved(g)
  const panels = {
    filters: useRef<HTMLDivElement>(null),
    top: useRef<HTMLDivElement>(null),
    saved: useRef<HTMLDivElement>(null),
  }
  const offsets = useRef({ filters: 0, top: 0, saved: 0 })
  // Return to where each tab was left, including after the panel was hidden.
  useLayoutEffect(() => {
    const panel = panels[tab].current
    if (panel) panel.scrollTop = offsets.current[tab]
  }, [tab, sheet, collapsed])
  // Every panel stays mounted so open filter cards survive a tab switch.
  const panelProps = (key: Tab) => ({
    className: 'scroll',
    hidden: tab !== key,
    ref: panels[key],
    onScroll: (e: React.UIEvent<HTMLDivElement>) => {
      // A hidden panel reports 0, which isn't where the user left it.
      if (e.currentTarget.clientHeight)
        offsets.current[key] = e.currentTarget.scrollTop
    },
  })

  const { prefs, urban, airport, water, quiet, climate } = choices
  function update(next: (c: Choices) => Choices) {
    performance.mark('filter-input')
    setUndo(undefined)
    setChoices(next)
  }
  const set =
    <K extends keyof Choices>(key: K) =>
    (value: Choices[K]) =>
      update((c) => ({ ...c, [key]: value }))
  function change(j: number, values: Partial<Preference>) {
    update((c) => ({
      ...c,
      prefs: c.prefs.map((p, k) => (j === k ? { ...p, ...values } : p)),
    }))
  }
  function replaceAll(label: string, next: Choices) {
    update(() => next)
    setUndo({ label, choices })
  }
  function withPreset(key: PresetKey, base: Choices): Choices {
    const next = presets.find((p) => p.key === key)!.settings()
    return {
      ...base,
      ...next,
      // Keep chosen limits for the next time they are must-haves.
      prefs: next.prefs.map((p, j) => ({
        ...p,
        walkMinimum: base.prefs[j].walkMinimum,
        miles: base.prefs[j].miles,
      })),
    }
  }
  const settings = useMemo(() => toSettings(choices, states), [choices, states])
  const preset = activePreset(choices)

  // The map keeps its last settings until the data for new ones arrives.
  const { ready, failed, retry } = useColumns(
    g,
    useMemo(() => plan(settings).files, [settings]),
  )
  const [shown, show] = useState(settings)
  // An opening link can need data the map doesn't have yet.
  const [started, start] = useState(ready)
  if (ready && shown !== settings) show(settings)
  if (ready && !started) start(true)
  const drawn = useMemo(
    () => (started ? shown : toSettings(startingChoices(), states)),
    [started, shown, states],
  )
  const { preset: finished, scored } = useMemo(() => plan(drawn), [drawn])
  const stateFlags = useMemo(
    () => stateMask(g.county, g.counties, drawn.excluded),
    [g, drawn.excluded],
  )
  const mask = useMemo(
    () => (g.urban ? exclusions(g.urban, drawn.urban, stateFlags) : stateFlags),
    [g, drawn.urban, stateFlags],
  )
  // A finished preset already accounts for its own airport and quiet filters.
  const filtered = useMemo(() => {
    if (finished) return undefined
    let flags = mask
    if (g.airportTenths)
      flags = airportMask(g.airportTenths, drawn.airport, flags)
    flags = waterMask(g.water, drawn.water, flags)
    if (g.density) flags = quietMask(g.density, drawn.quiet, flags)
    return climateMask(g.climate, drawn.climate, flags)
  }, [
    g,
    finished,
    mask,
    drawn.airport,
    drawn.water,
    drawn.quiet,
    drawn.climate,
  ])
  const result = useMemo(
    () =>
      finished
        ? g.results[finished]!
        : scored
          ? hide(g.scores!, g.results.metroburb!.total, filtered)
          : calculate(g.floors, g.values, drawn.prefs, filtered),
    [g, finished, scored, drawn.prefs, filtered],
  )
  const readyMade = g.presets.find((p) => p.key === finished)
  const places = useMemo(
    () => readyMade?.places ?? topPlaces(result.scores, g.city, g.county),
    [g, readyMade, result],
  )
  const impact = useMemo(
    () => readyMade?.impact ?? impactOf(g, drawn),
    [g, readyMade, drawn],
  )
  const active = activeFilters(choices, g.cities, stateNames)
  // The filters most worth loosening when nothing is left.
  const culprits = active
    .map((f) => ({ ...f, ...(impact[f.key] ?? { hides: 0, alone: 0 }) }))
    .filter((f) => f.hides)
    .sort((a, b) => b.alone - a.alone || b.hides - a.hides)
  const total = result.total
    ? active.length
      ? `${count(result.count)} of ${count(g.n)} areas match`
      : `Comparing all ${count(g.n)} areas`
    : 'Nothing to rank by yet'

  // Screen readers hear the new count once changes settle.
  const [spoken, speak] = useState('')
  useEffect(() => {
    if (!ready) return
    const timer = setTimeout(() => speak(total), 700)
    return () => clearTimeout(timer)
  }, [ready, total])

  // Keep the address in step, so refresh, Back and copied links all work.
  const address = useMemo(() => {
    const q = encode(choices, g.cities)
    if (selected >= 0) q.set('at', cellHex(g.cells[selected]))
    return q.toString()
  }, [choices, selected, g])
  const written = useRef<string>(undefined)
  useEffect(() => {
    const first = written.current === undefined
    if (written.current === address) return
    const save = () => {
      written.current = address
      const url = address ? '#' + address : location.pathname + location.search
      // Tidy an opening link in place, then add a step per change.
      if (first) history.replaceState(null, '', url)
      else history.pushState(null, '', url)
    }
    if (first) return save()
    const timer = setTimeout(save, urlDelay)
    return () => clearTimeout(timer)
  }, [address])
  useEffect(() => {
    function onBack() {
      const next = readAddress(g, states)
      const q = encode(next.choices, g.cities)
      if (next.selected >= 0) q.set('at', cellHex(g.cells[next.selected]))
      written.current = q.toString()
      setUndo(undefined)
      setChoices(next.choices)
      setPlace(-1)
      select((old) => {
        if (old !== next.selected) setTarget({ i: next.selected })
        return next.selected
      })
    }
    window.addEventListener('popstate', onBack)
    return () => window.removeEventListener('popstate', onBack)
  }, [g, states])

  // Whether closing the current place should bring back the phone panel.
  const cameFromSheet = useRef(false)
  function choose(i: number, zoom = false, place = -1) {
    // Moving on to another place keeps the way back.
    cameFromSheet.current =
      i >= 0 && (sheet || (selected >= 0 && cameFromSheet.current))
    setPlace(place)
    select(i)
    setSheet(false)
    if (i >= 0 && zoom) setTarget({ i })
  }
  function closeDetails() {
    select(-1)
    setTarget({ i: -1 })
    if (cameFromSheet.current) setSheet(true)
    cameFromSheet.current = false
  }
  function closeSheet() {
    cameFromSheet.current = false
    setSheet(false)
  }
  const closeWelcome = useCallback(() => {
    write('welcomed', '1')
    setWelcome(false)
  }, [])
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (
        e.key === 'Escape' &&
        !e.defaultPrevented &&
        !document.querySelector('dialog[open]')
      ) {
        if (selected >= 0) closeDetails()
        else closeSheet()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selected])

  const resetAll = () => replaceAll('Everything was reset.', startingChoices())
  const chips = active.length > 0 && (
    <div className="active-filters" role="group" aria-label="Active filters">
      <span>Only showing</span>
      <div className="chips removable">
        {active.map((f) => (
          <button
            key={f.key}
            aria-label={`Remove filter: ${f.label}`}
            onClick={() => update(f.remove)}
          >
            {f.label}
            <X size={14} />
          </button>
        ))}
      </div>
    </div>
  )
  return (
    <main
      className={
        (collapsed ? 'collapsed ' : '') +
        (sheet ? 'sheet-open ' : '') +
        (tall ? 'tall' : '')
      }
    >
      <a
        className="skip"
        href="#search"
        onClick={(e) => {
          e.preventDefault()
          document.getElementById('place-search')?.focus()
        }}
      >
        Skip to place search
      </a>
      <p className="unseen" role="status">
        {spoken}
      </p>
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
            className="icon"
            aria-label="Collapse sidebar"
            onClick={() => collapse(true)}
          >
            <PanelLeftClose size={19} />
          </button>
        </header>
        <nav aria-label="Panels">
          {tabs.map(([key, title, Icon]) => (
            <button
              key={key}
              aria-pressed={tab === key}
              onClick={() => setTab(key)}
            >
              <Icon size={17} />
              {title}
              {key === 'saved' && saved.length > 0 && ` ${saved.length}`}
            </button>
          ))}
          <button
            className="icon sheet-only"
            aria-label={tall ? 'Make panel shorter' : 'Make panel taller'}
            onClick={() => setTall(!tall)}
          >
            {tall ? <ChevronDown /> : <ChevronUp />}
          </button>
          <button
            className="icon sheet-only"
            aria-label="Close panel"
            onClick={closeSheet}
          >
            <X />
          </button>
        </nav>
        {tab !== 'saved' && chips}
        <div {...panelProps('filters')}>
          <div className="section-title row">
            <h2>Start with</h2>
            <button className="link" onClick={resetAll}>
              <RotateCcw size={14} />
              Reset all
            </button>
          </div>
          <div className="presets">
            <div className="chips" role="group" aria-label="Presets">
              {presets.map((p) => (
                <button
                  key={p.key}
                  aria-pressed={preset?.key === p.key}
                  onClick={() =>
                    preset?.key !== p.key &&
                    replaceAll(
                      `Switched to ${p.title}.`,
                      withPreset(p.key, choices),
                    )
                  }
                >
                  {p.title}
                </button>
              ))}
            </div>
            <p>{preset?.note ?? 'Your own mix. Pick a preset to start over.'}</p>
          </div>
          <h2>Rank places by</h2>
          <p className="section-note">
            Want raises a place’s score. Must have also hides places without it.
            Select a name to see what it measures or make it count double.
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
                  impact={impact[`need-${j}`]}
                  change={(v) => change(j, v)}
                />
              ))}
            </section>
          ))}
          <div className="section-title row">
            <h2>Only show places</h2>
          </div>
          <p className="section-note">
            These hide places without changing any scores.
          </p>
          <StateFilter
            states={states}
            chosen={choices.states}
            impact={impact.states}
            update={set('states')}
          />
          <UrbanFilter
            g={g}
            settings={urban}
            impact={impact.urban}
            update={set('urban')}
          />
          <AirportFilter
            radius={airport}
            impact={impact.airport}
            update={set('airport')}
          />
          <WaterFilter
            settings={water}
            impact={impact.water}
            update={set('water')}
          />
          <QuietFilter
            quiet={quiet}
            impact={impact.quiet}
            update={set('quiet')}
          />
          <ClimateFilter
            settings={climate}
            impact={impact.climate}
            update={set('climate')}
          />
        </div>
        <div {...panelProps('top')}>
          <div className="section-title row">
            <h2>Top {places.length === 25 ? '25 ' : ''}places</h2>
            <span className="muted">Best Gem score</span>
          </div>
          {!places.length && (
            <p className="empty">No places match your choices.</p>
          )}
          <ol>
            {places.map(({ i, areas }, k) => (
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
                      {areas > 1 && ` · ${count(areas)} areas`}
                    </small>
                  </span>
                  <b>{result.scores[i].toFixed(1)}</b>
                  <ChevronRight size={15} />
                </button>
              </li>
            ))}
          </ol>
        </div>
        <div {...panelProps('saved')}>
          <div className="section-title row">
            <h2>Saved places</h2>
            {saved.length > 0 && <span className="muted">Gem score</span>}
          </div>
          <Saved
            g={g}
            result={result}
            prefs={drawn.prefs}
            saved={saved}
            selected={selected}
            choose={(i) => choose(i, true)}
            remove={toggleSaved}
          />
        </div>
        {undo && (
          <div className="undo">
            <span role="status">{undo.label}</span>
            <button
              className="link"
              onClick={() => update(() => undo.choices)}
            >
              <Undo2 size={14} />
              Undo
            </button>
            <button
              className="icon"
              aria-label="Dismiss"
              onClick={() => setUndo(undefined)}
            >
              <X size={16} />
            </button>
          </div>
        )}
        <footer>
          <div>
            <div className="count">
              <Hexagon size={17} />
              {ready ? (
                <strong>{total}</strong>
              ) : failed ? (
                <button className="link" onClick={retry}>
                  Couldn’t update. Try again
                </button>
              ) : (
                'Updating the map…'
              )}
            </div>
            <p>About 2 sq mi each, in Eastern and Central time</p>
          </div>
          {tab === 'filters' && (
            <button className="primary sheet-only" onClick={() => setTab('top')}>
              Show places
            </button>
          )}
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
          states={states}
          selection={selected}
          place={selected < 0 ? -1 : place}
          target={target}
          sheet={sheet && (tall ? 'tall' : 'half')}
          choose={choose}
          chooseState={(code) => {
            choose(-1)
            set('states')([code])
            setTarget({ i: -1, state: code })
          }}
          about={() => setAbout(true)}
          collapsed={collapsed}
          expand={() => collapse(false)}
        />
        {selected >= 0 && (
          <Detail
            key={selected}
            excludedState={!!stateFlags?.[selected]}
            excludedUrban={!!((mask?.[selected] ?? 0) & 2)}
            settings={drawn}
            place={place}
            g={g}
            i={selected}
            result={result}
            saved={saved.includes(selected)}
            save={() => toggleSaved(selected)}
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
        {ready && !result.count && selected < 0 && (
          <div className="notice floating">
            <strong>
              {result.total ? 'No matching places' : 'Nothing to rank by'}
            </strong>
            {result.total ? (
              <>
                <span>
                  {culprits[0]?.alone
                    ? 'Remove one of these to see places again.'
                    : 'No single filter is the cause. Remove a few, starting with the ones that hide the most.'}
                </span>
                {culprits.slice(0, 3).map((f) => (
                  <button
                    className="culprit"
                    key={f.key}
                    onClick={() => update(f.remove)}
                  >
                    <X size={14} />
                    <span>{f.label}</span>
                    <small>
                      {f.alone
                        ? `brings back ${count(f.alone)}`
                        : `hides ${count(f.hides)}`}
                    </small>
                  </button>
                ))}
              </>
            ) : (
              <span>Set at least one preference to Want or Must have.</span>
            )}
            <button className="link" onClick={resetAll}>
              Reset all
            </button>
          </div>
        )}
      </div>
      <div className="mobilebar">
        <img src="/gem.svg" width={28} alt="Gem Finder" />
        {tabs.map(([key, title, Icon]) => (
          <button
            key={key}
            onClick={() => {
              setTab(key)
              setSheet(true)
            }}
          >
            <Icon size={16} />
            {title}
          </button>
        ))}
      </div>
      {about && <About g={g} close={() => setAbout(false)} />}
      {welcome && (
        <Welcome
          states={states}
          close={closeWelcome}
          start={(key, chosen) => {
            update((c) => ({ ...withPreset(key, c), states: chosen }))
            setTab('top')
            closeWelcome()
          }}
        />
      )}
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
