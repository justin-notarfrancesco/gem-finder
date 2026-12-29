import { useEffect, useRef, useState } from 'react'
import { Map as MLMap, type MapMouseEvent } from 'maplibre-gl'
import { MapboxOverlay } from '@deck.gl/mapbox'
import { PolygonLayer, PathLayer } from '@deck.gl/layers'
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
import { extent, style, textOverlay } from './cartography'
import { label, locateCell, ring, type Grid } from './data'
import { hexLayer } from './hexLayer'
import { palette, type Result, type RGBA } from './score'

// A negative index returns the map to the whole region.
export type Target = { i: number; zoom?: number }
type Props = {
  grid: Grid
  result: Result
  selection: number
  place: number
  target: Target | null
  choose: (i: number, zoom?: boolean, place?: number) => void
  about: () => void
  collapsed: boolean
  expand: () => void
}
function fit(map: MLMap, duration = 500) {
  const width = map.getContainer().clientWidth
  map.fitBounds(extent, {
    padding: {
      top: width < 600 ? 62 : 80,
      bottom: width < 600 ? 85 : 76,
      left: width < 600 ? 12 : 32,
      right: width < 600 ? 12 : 32,
    },
    duration,
  })
}
function SearchBox({
  grid: g,
  place,
  go,
}: {
  grid: Grid
  place: number
  go: (i: number, place: number) => void
}) {
  const [query, setQuery] = useState(
      place < 0 ? '' : g.cities[place].join(', '),
    ),
    [active, setActive] = useState(false),
    [pos, setPos] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const q = query.toLowerCase().trim().replace(/,/g, '').replace(/\s+/g, ' ')
  const options: { text: string; i: number; place: number }[] = []
  if (active && q.length >= 2) {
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
      if (index >= 0) options.push({ text, i: index, place: j })
    }
  }
  function pick(k: number) {
    if (!options[k]) return
    go(options[k].i, options[k].place)
    setActive(false)
    setQuery(options[k].text)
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
          aria-label="Search cities and towns"
          value={query}
          placeholder="Search cities and towns"
          autoComplete="off"
          onFocus={() => setActive(true)}
          onChange={(e) => {
            setQuery(e.target.value)
            setActive(true)
            setPos(0)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setActive(false)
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
          {options.length ? (
            options.map(({ text, i }, k) => (
              <button
                className={k === pos ? 'highlight' : ''}
                key={i + '-' + k}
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
                {text}
              </button>
            ))
          ) : (
            <span>
              No match. Gem Finder covers only the US Eastern and Central time
              zones.
            </span>
          )}
        </div>
      )}
    </div>
  )
}
const invisible: RGBA = [0, 0, 0, 0]
export default function MapView({
  grid: g,
  result,
  selection,
  place,
  target,
  choose,
  about,
  collapsed,
  expand,
}: Props) {
  const container = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null)
  const map = useRef<MLMap | null>(null),
    overlay = useRef<MapboxOverlay | null>(null)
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
    const deck = new MapboxOverlay({ interleaved: true, layers: [] })
    overlay.current = deck
    const clear = textOverlay(m, canvas.current!, g)
    m.on('load', () => {
      fills.current = hexLayer(g)
      m.addLayer(fills.current.layer, 'states')
      m.addControl(deck)
      setReady(true)
    })
    const locate = (e: MapMouseEvent) =>
      locateCell(g, latLngToCell(e.lngLat.lat, e.lngLat.lng, g.res))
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
    }
  }, [g])
  useEffect(() => {
    if (!ready) return
    const scores = result.scores
    fills.current!.update(scores, opacity * (street ? 0.4 : 1))
    const focus =
      selection >= 0
        ? [4, 2].map(
            (width) =>
              new PolygonLayer<Float64Array>({
                id: 'chosen-' + width,
                data: [ring(g, selection)],
                getPolygon: (p) => p,
                positionFormat: 'XY',
                getLineColor: width === 4 ? [255, 255, 255] : [20, 35, 31],
                filled: false,
                lineWidthUnits: 'pixels',
                getLineWidth: width,
              }),
          )
        : []
    const boundaries = visible.length
      ? new PathLayer<number>({
          id: 'hex-edges',
          data: visible,
          positionFormat: 'XY',
          getPath: (i) => ring(g, i),
          getWidth: street ? 1.1 : 0.55,
          widthUnits: 'pixels',
          getColor: (i) =>
            scores[i] >= 0 ? [255, 255, 255, street ? 125 : 70] : invisible,
          updateTriggers: { getColor: [scores, street] },
          parameters: { depthCompare: 'always', depthWriteEnabled: false },
        })
      : null
    overlay.current!.setProps({ layers: [boundaries, ...focus] })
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
  }, [g, result, ready, selection, street, opacity, visible])
  useEffect(() => {
    if (!target || !map.current) return
    const { i, zoom } = target
    if (i >= 0)
      map.current.flyTo({
        center: [g.xy[2 * i], g.xy[2 * i + 1]],
        zoom: zoom ?? 10.6,
        duration: 800,
        offset:
          window.innerWidth <= 760
            ? [0, -container.current!.clientHeight * 0.26]
            : [-Math.min(185, container.current!.clientWidth * 0.3), 0],
      })
    else fit(map.current, 800)
  }, [target, g])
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
            <span>{result.scores[hover.i].toFixed(1)}</span>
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
        <div
          className="spectrum"
          style={{
            background: 'linear-gradient(to right,' + palette.join(',') + ')',
          }}
        />
        <div className="row ticks">
          {[0, 25, 50, 75, 100].map((v) => (
            <span key={v}>{v}</span>
          ))}
        </div>
        <div className="row meaning">
          <span>Lower match</span>
          <span>Better match</span>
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
