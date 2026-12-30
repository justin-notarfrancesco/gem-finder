import { useEffect, useRef, useState } from 'react'
import {
  Map as MLMap,
  type GeoJSONSource,
  type MapMouseEvent,
} from 'maplibre-gl'
import { latLngToCell } from 'h3-js'
import {
  Minus,
  Plus,
  Scan,
  Search,
  X,
  MapPin,
  Layers,
  Check,
  Info,
  PanelLeftOpen,
} from 'lucide-react'
import { extent, roadsUrl, roadsZoom, style, textOverlay } from './cartography'
import { basemap, label, locateCell, type Grid } from './data'
import { hexLayer } from './hexLayer'
import type { outlines } from './outlines'
import { Grade, gradeColors } from './controls'
import { ramp, rampAlpha, type Result } from './score'
import { stateNames, uncovered } from './StateFilter'

const loadOutlines = () => import('./outlines')
// Every deploy renames this file, so a tab that waited until it zoomed in could find
// it gone and never draw the hex lines. Fetch it once the basemap is out of the way.
basemap
  .catch(() => {})
  .then(loadOutlines)
  .catch(() => {})
// A negative index returns the map to the whole region.
export type Target = { i: number; zoom?: number; state?: string }
type Props = {
  grid: Grid
  result: Result
  states: string[]
  selection: number
  place: number
  target: Target | null
  // How much of a phone screen the panel covers.
  sheet: false | 'half' | 'tall'
  choose: (i: number, zoom?: boolean, place?: number) => void
  chooseState: (code: string) => void
  about: () => void
  collapsed: boolean
  expand: () => void
}
// How much of the scores shows over the street map.
const streetFade = 0.6
const landColor = [236, 238, 235]
// Each grade's range of points, best first. The legend gives them equal room,
// though F covers half the scale.
const grades: [string, number, number][] = [
  ['S', 100, 90],
  ['A', 90, 80],
  ['B', 80, 70],
  ['C', 70, 60],
  ['D', 60, 50],
  ['F', 50, 0],
]
// The colors a grade takes on the map, over plain land.
const swatch = (high: number, low: number, alpha: number) => {
  const stops = [0, 1, 2, 3, 4].map((k) => {
    const color = ramp[Math.round(10 * (high + ((low - high) * k) / 4))]
    const mixed = landColor.map((v, j) =>
      Math.round(color[j] * alpha + v * (1 - alpha)),
    )
    return `rgb(${mixed.join()})`
  })
  return `linear-gradient(to right,${stops.join()})`
}
function fit(map: MLMap, duration = 500, bounds = extent) {
  const { clientWidth: width, clientHeight: height } = map.getContainer()
  const short = height < 420
  map.fitBounds(bounds, {
    padding: {
      top: width < 600 ? 62 : 80,
      bottom: short ? 12 : width < 600 ? 85 : 76,
      left: width < 600 ? 12 : 32,
      right: width < 600 ? 12 : 32,
    },
    duration,
  })
}
type Option = { text: string; note?: string; pick: () => void }
function SearchBox({
  grid: g,
  states,
  place,
  go,
  goState,
}: {
  grid: Grid
  states: string[]
  place: number
  go: (i: number, place: number) => void
  goState: (code: string) => void
}) {
  const [query, setQuery] = useState(
      place < 0 ? '' : g.cities[place].join(', '),
    ),
    [active, setActive] = useState(false),
    [pos, setPos] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const q = query.toLowerCase().trim().replace(/,/g, '').replace(/\s+/g, ' ')
  const options: Option[] = []
  let note = ''
  if (active && q.length >= 2) {
    for (const code of states)
      if (stateNames[code].toLowerCase().startsWith(q) && options.length < 2)
        options.push({
          text: stateNames[code],
          note: 'Show only this state',
          pick: () => goState(code),
        })
    const picks = g.cities
      .flatMap(([name, state], j) => {
        const lower = name.toLowerCase(),
          text = name + ', ' + state
        if (!(lower + ' ' + state.toLowerCase()).startsWith(q)) return []
        return [{ text, j, priority: lower === q ? 0 : 1 }]
      })
      .sort((a, b) => a.priority - b.priority || a.text.length - b.text.length)
    for (const { text, j } of picks) {
      if (options.length >= 6) break
      const index = g.search[j]
      if (index >= 0) options.push({ text, pick: () => go(index, j) })
    }
    const covered = new Set(states.map((code) => stateNames[code]))
    const away =
      uncovered.find(
        (name) => !covered.has(name) && name.toLowerCase().startsWith(q),
      ) ??
      g.towns.find(
        ([, name, x, y]) =>
          name.toLowerCase() === q &&
          locateCell(g, latLngToCell(y, x, g.resolution)) < 0,
      )?.[1]
    if (/^\d+$/.test(q))
      note = 'ZIP codes don’t work here yet. Search for the town instead.'
    else if (away && q.length >= 4)
      note = `${options.length ? 'Looking for the bigger one? ' : ''}${away} isn’t covered. The map stops at the US Eastern and Central time zones.`
    else if (!options.length)
      note =
        'No match. Gem Finder covers only the US Eastern and Central time zones.'
  }
  function pick(k: number) {
    if (!options[k]) return
    setActive(false)
    setQuery(options[k].text)
    options[k].pick()
  }
  return (
    <div
      className="search-wrap"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setActive(false)
      }}
    >
      <div className="search floating">
        <Search size={19} />
        <input
          ref={input}
          id="place-search"
          role="combobox"
          aria-expanded={options.length > 0}
          aria-controls="place-options"
          aria-autocomplete="list"
          aria-activedescendant={options.length ? `place-option-${pos}` : undefined}
          aria-label="Search towns and states"
          value={query}
          placeholder="Search towns and states"
          autoComplete="off"
          onFocus={() => setActive(true)}
          onChange={(e) => {
            setQuery(e.target.value)
            setActive(true)
            setPos(0)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && active) {
              e.preventDefault()
              setActive(false)
            }
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setPos(Math.min(options.length - 1, pos + 1))
            }
            if (e.key === 'ArrowUp') {
              e.preventDefault()
              setPos(Math.max(0, pos - 1))
            }
            if (e.key === 'Enter') pick(pos)
          }}
        />
        {query && (
          <button
            className="icon"
            aria-label="Clear search"
            onClick={() => {
              setQuery('')
              setActive(false)
            }}
          >
            <X size={17} />
          </button>
        )}
      </div>
      {active && q.length >= 2 && (
        <div className="suggestions floating">
          <div id="place-options" role="listbox" aria-label="Matching places">
            {options.map(({ text, note }, k) => (
              <button
                id={`place-option-${k}`}
                role="option"
                aria-selected={k === pos}
                tabIndex={-1}
                className={k === pos ? 'highlight' : ''}
                key={k}
                // Safari doesn't focus a clicked button, so the search box would
                // lose focus and close this list before the click lands.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  pick(k)
                  // Put away the phone keyboard.
                  input.current?.blur()
                }}
              >
                <MapPin size={16} />
                <span>
                  {text}
                  {note && <small>{note}</small>}
                </span>
              </button>
            ))}
          </div>
          {note && <p role="status">{note}</p>}
        </div>
      )}
    </div>
  )
}
export default function MapView({
  grid: g,
  result,
  states,
  selection,
  place,
  target,
  sheet,
  choose,
  chooseState,
  about,
  collapsed,
  expand,
}: Props) {
  const container = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null)
  const map = useRef<MLMap | null>(null)
  const draw = useRef<ReturnType<typeof outlines> | null>(null)
  const fills = useRef<ReturnType<typeof hexLayer> | null>(null)
  const [hover, setHover] = useState<{
    i: number
    x: number
    y: number
  } | null>(null)
  const [ready, setReady] = useState(false),
    [menu, setMenu] = useState(false),
    [labels, setLabels] = useState(true)
  const [opacity, setOpacity] = useState(0.94),
    [failed, setFailed] = useState(false)
  const latest = useRef({ choose })
  latest.current = { choose }
  const [street, setStreet] = useState(false)
  const [visible, setVisible] = useState<number[]>([])
  useEffect(() => {
    let m: MLMap
    try {
      m = new MLMap({
        container: container.current!,
        style,
        attributionControl: false,
        center: [-86, 38],
        zoom: 4,
        minZoom: 1.8,
        maxZoom: 13,
        dragRotate: false,
        pitchWithRotate: false,
        renderWorldCopies: false,
        touchPitch: false,
        canvasContextAttributes: { antialias: true },
      })
    } catch {
      setFailed(true)
      return
    }
    map.current = m
    m.touchZoomRotate.disableRotation()
    fit(m, 0)
    const clear = textOverlay(m, canvas.current!, g)
    m.on('load', () => {
      fills.current = hexLayer(g)
      m.addLayer(fills.current.layer, 'states')
      setReady(true)
      basemap.then(
        (url) => {
          if (map.current === m)
            m.getSource<GeoJSONSource>('atlas')!.setData(url)
        },
        () => console.warn('The basemap is unavailable.'),
      )
      const showRoads = () => {
        if (m.getZoom() < roadsZoom) return
        m.off('zoom', showRoads)
        m.getSource<GeoJSONSource>('roads')!.setData(roadsUrl)
      }
      m.on('zoom', showRoads)
      showRoads()
    })
    const locate = (e: MapMouseEvent) =>
      locateCell(g, latLngToCell(e.lngLat.lat, e.lngLat.lng, g.resolution))
    m.on('mousemove', (e) => {
      const i = locate(e),
        ok = i >= 0
      m.getCanvas().style.cursor = ok ? 'pointer' : ''
      setHover(
        ok &&
          !m.isMoving() &&
          (e.originalEvent as PointerEvent).pointerType !== 'touch'
          ? { i, x: e.point.x, y: e.point.y }
          : null,
      )
    })
    m.on('mouseout', () => setHover(null))
    m.on('movestart', () => setHover(null))
    m.on('moveend', () => {
      setStreet(m.getZoom() >= 8)
      if (m.getZoom() < 7.25) {
        setVisible((old) => (old.length ? [] : old))
        return
      }
      const b = m.getBounds(),
        west = b.getWest() - 0.12,
        east = b.getEast() + 0.12,
        south = b.getSouth() - 0.12,
        north = b.getNorth() + 0.12
      const rows: number[] = []
      for (let i = 0; i < g.n; i++) {
        const x = g.xy[2 * i],
          y = g.xy[2 * i + 1]
        if (x >= west && x <= east && y >= south && y <= north) rows.push(i)
      }
      setVisible(rows)
    })
    m.on('click', (e) => {
      // Hidden hexes open too, so their details can say what ruled them out.
      latest.current.choose(locate(e))
      setHover(null)
    })
    const resize = new ResizeObserver(() => m.resize())
    resize.observe(container.current!)
    return () => {
      resize.disconnect()
      clear()
      m.remove()
      map.current = null
      draw.current = null
    }
  }, [g])
  useEffect(() => {
    if (!ready) return
    const scores = result.scores
    fills.current!.update(scores, opacity * (street ? streetFade : 1))
    const m = map.current!
    m.triggerRepaint()
    if (performance.getEntriesByName('filter-input').length) {
      m.once('render', () => {
        if (performance.getEntriesByName('filter-input').length) {
          const measurement = performance.measure(
            'filter-to-map',
            'filter-input',
          )
          performance.clearMarks('filter-input')
          if (import.meta.env.DEV)
            console.info(
              'Gem Finder input to map render',
              measurement.duration.toFixed(1) + ' ms',
            )
          performance.clearMeasures('filter-to-map')
        }
      })
    }
  }, [g, result, ready, street, opacity])
  useEffect(() => {
    if (!ready || (selection < 0 && !visible.length && !draw.current)) return
    let current = true
    const update = () =>
      draw.current!(result.scores, selection, visible, street)
    if (draw.current) update()
    else
      loadOutlines().then(
        ({ outlines }) => {
          if (!current) return
          draw.current ??= outlines(map.current!, g)
          update()
        },
        () => {},
      )
    return () => {
      current = false
    }
  }, [g, result, ready, selection, street, visible])
  // Keep the whole region in view when the phone panel changes the map's size.
  const wasOpen = useRef(sheet)
  useEffect(() => {
    if (wasOpen.current === sheet) return
    wasOpen.current = sheet
    const m = map.current
    if (!m || selection >= 0 || m.getZoom() > 5) return
    const frame = requestAnimationFrame(() => {
      m.resize()
      fit(m, 0)
    })
    return () => cancelAnimationFrame(frame)
  }, [sheet, selection])
  useEffect(() => {
    if (!target || !map.current) return
    const { i, zoom, state } = target
    // The phone panel may have just closed, which the map hasn't noticed yet.
    map.current.resize()
    if (state) {
      const box: [[number, number], [number, number]] = [
        [180, 90],
        [-180, -90],
      ]
      for (let k = 0; k < g.n; k++)
        if (g.counties[g.county[k]][1] === state)
          for (const d of [0, 1]) {
            box[0][d] = Math.min(box[0][d], g.xy[2 * k + d])
            box[1][d] = Math.max(box[1][d], g.xy[2 * k + d])
          }
      fit(map.current, 800, box)
      return
    }
    if (i >= 0)
      map.current.flyTo({
        center: [g.xy[2 * i], g.xy[2 * i + 1]],
        zoom: zoom ?? 10.6,
        duration: 800,
        offset:
          window.innerWidth <= 760
            ? [0, -container.current!.clientHeight * 0.26]
            : [-Math.min(210, container.current!.clientWidth * 0.3), 0],
      })
    else fit(map.current, 800)
  }, [target, g])
  const shade = rampAlpha * opacity * (street ? streetFade : 1)
  return (
    <section className="map" aria-label="Interactive Gem Score map">
      <div className="surface" ref={container} />
      <canvas className="labels" hidden={!labels} ref={canvas} />
      {failed && (
        <div className="error floating">
          WebGL 2 is unavailable. Enable hardware acceleration to see the map.
        </div>
      )}
      {!ready && !failed && (
        <div className="loading floating">Drawing the map…</div>
      )}
      <div className="map-head">
        {collapsed && (
          <button
            className="icon floating expand"
            aria-label="Open sidebar"
            onClick={expand}
          >
            <PanelLeftOpen size={20} />
          </button>
        )}
        <SearchBox
          key={place}
          place={place}
          grid={g}
          states={states}
          goState={chooseState}
          go={(i, place) => choose(i, true, place)}
        />
      </div>
      <div className="map-tools">
        <div className="floating group">
          <button
            aria-label="Zoom in"
            title="Zoom in"
            onClick={() => map.current?.zoomIn()}
          >
            <Plus />
          </button>
          <button
            aria-label="Zoom out"
            title="Zoom out"
            onClick={() => map.current?.zoomOut()}
          >
            <Minus />
          </button>
        </div>
        <button
          className="floating"
          title="Fit region"
          aria-label="Fit region"
          onClick={() => map.current && fit(map.current)}
        >
          <Scan />
        </button>
        <button
          className={'floating ' + (menu ? 'pressed' : '')}
          title="Map display"
          aria-label="Map display"
          aria-expanded={menu}
          onClick={() => setMenu(!menu)}
        >
          <Layers />
        </button>
        {menu && (
          <div className="display floating">
            <div className="row">
              <strong>Map display</strong>
              <button
                className="icon"
                aria-label="Close map display"
                onClick={() => setMenu(false)}
              >
                <X size={16} />
              </button>
            </div>
            <label>
              Score opacity
              <input
                aria-label="Score opacity"
                type="range"
                min=".1"
                max="1"
                step=".01"
                value={opacity}
                onChange={(e) => setOpacity(+e.target.value)}
              />
            </label>
            <button
              className="check"
              aria-pressed={labels}
              onClick={() => setLabels(!labels)}
            >
              <span>{labels && <Check size={13} />}</span>Regional labels
            </button>
          </div>
        )}
      </div>
      {hover && selection !== hover.i && (
        <div
          className="hover floating"
          style={{
            left: Math.max(
              5,
              Math.min(
                hover.x + 15,
                (container.current?.clientWidth ?? 700) - 220,
              ),
            ),
            top: Math.max(4, hover.y - 58),
          }}
        >
          <b>{label(g, hover.i)}</b>
          {result.scores[hover.i] >= 0 ? (
            <Grade score={result.scores[hover.i]} />
          ) : (
            <span className="ruled-out">Ruled out</span>
          )}
        </div>
      )}
      <div className="legend floating">
        <div className="row">
          <b>Gem score</b>
          <button
            title="About the data"
            className="icon"
            onClick={about}
            aria-label="About Gem scores"
          >
            <Info size={16} />
          </button>
        </div>
        <div className="grades">
          {grades.map(([v, high, low]) => (
            <span key={v}>
              <i style={{ background: swatch(high, low, shade) }} />
              <b
                className={v === 'S' ? 'gold' : undefined}
                style={{ color: gradeColors[v] }}
              >
                {v}
              </b>
            </span>
          ))}
        </div>
        <div className="row meaning">
          <span>Best match</span>
          <span>Weakest match</span>
        </div>
        <div className="ruled">
          <i /> Gray: ruled out or not covered
        </div>
      </div>
      <div className="credit">
        Made by{' '}
        <a
          className="maker"
          href="https://notar.nyc"
          target="_blank"
          rel="noopener"
        >
          Justin Notarfrancesco
        </a>{' '}
        ·{' '}
        <a
          href="https://www.naturalearthdata.com/"
          target="_blank"
          rel="noreferrer"
        >
          Natural Earth
        </a>{' '}
        ·{' '}
        <a
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noreferrer"
        >
          © OpenStreetMap
        </a>
      </div>
    </section>
  )
}
