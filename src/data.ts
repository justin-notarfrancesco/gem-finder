import { useEffect, useMemo, useState } from 'react'
import { decodeColumns } from './columns'
import { buildGeometry, cellNumber, origin } from './geometry'
import { decodeWater, type WaterData, type WaterDistances } from './water'
import type { UrbanArea, UrbanIndex } from './urban'
import { decodeClimate, type Climate } from './climate'
import { decodeTowns, type SmallTowns, type TownFile } from './towns'
import {
  layerCount,
  setsApart,
  townRow,
  type Apart,
  type Place,
  type Preference,
  type Result,
  type Spots,
  type TownScores,
} from './score'
import type { Impact } from './impact'
import { presets, type PresetKey } from './presets'
import type { ColumnFile } from './plan'
type Label = [string, string]
export type Town = [number, string, number, number]
type Airport = { code: string; name: string }
type Manifest = {
  count: number
  resolution: number
  // Hexes per details file.
  chunk: number
  // What to divide each layer by, or 0 when it holds exact decimals.
  divisors: number[]
  floors: number[][]
  cutoffs: number[]
  // Towns with lively small downtowns.
  downtowns: number[]
  presets: {
    key: PresetKey
    top: number[]
    count: number
    total: number
    places: Place[]
    // What sets each of those places apart.
    apart: Apart[]
    impact: Impact
  }[]
}
export type Grid = Manifest & {
  n: number
  cells: Uint32Array
  xy: Float32Array
  mesh: Float32Array
  city: Uint32Array
  county: Uint32Array
  cities: Label[]
  counties: Label[]
  towns: Town[]
  search: Int32Array
  // The hex at each town's strongest indie downtown or center, or -1.
  centers: Int32Array
  // Everywhere each town can be scored. The first is its center.
  spots: Spots
  // These arrive when something needs them. See plan.ts.
  results: Partial<Record<PresetKey, Result>>
  townResults: Partial<Record<PresetKey, TownScores>>
  scores?: Float32Array
  values: Float32Array
  urban?: UrbanIndex
  airportTenths?: Uint32Array
  // Averaged around each hex, like the hills.
  density?: Uint32Array
  // The town behind each hex's lively score, for scoring by other settings.
  lively?: { index: Uint32Array; tenths: Uint32Array; file: TownFile }
  water: WaterDistances
  climate: Record<keyof Climate, Uint32Array>
  locations?: Float32Array
  arrived: Set<ColumnFile>
}
async function get(name: string, init?: RequestInit) {
  const r = await fetch('/data/' + name + '?v=towns-27', init)
  if (!r.ok || r.headers.get('Content-Type')?.includes('text/html'))
    throw Error(name + ' unavailable')
  return r
}
async function unpack(name: string) {
  const r = await get(name)
  return new Response(
    r.body!.pipeThrough(new DecompressionStream('gzip')),
  ).arrayBuffer()
}
const columns = (name: string) => unpack(name + '.bin').then(decodeColumns)

// Repeat requests share one download. A failed one can be tried again.
function once<K, T>(load: (key: K) => Promise<T>) {
  const started = new Map<K, Promise<T>>()
  return (key: K) => {
    let request = started.get(key)
    if (!request) {
      request = load(key)
      started.set(key, request)
      request.catch(() => started.delete(key))
    }
    return request
  }
}

// The map's worker reads this from memory, so it can start downloading before
// there is a map.
export const basemap = get('base.geojson', { priority: 'low' })
  .then((r) => r.blob())
  .then((blob) => URL.createObjectURL(blob))
basemap.catch(() => {})

// Results store one more than the tenths shown on screen, and 0 for hidden.
const fromShown = (shown: Uint32Array) =>
  Float32Array.from(shown, (v) => (v ? (v - 1) / 10 : -1))
function finished(g: Manifest, key: PresetKey, shown: Uint32Array): Result {
  const { top, count, total } = g.presets.find((p) => p.key === key)!
  return { scores: fromShown(shown), top, count, total }
}

// The ready-made score of every town, and which of its spots earned it.
const townsFrom = (
  { starts }: Spots,
  shown: Uint32Array,
  picks: Uint32Array,
): TownScores => ({
  scores: fromShown(shown),
  spots: Int32Array.from(picks, (pick, town) =>
    starts[town] < starts[town + 1] ? starts[town] + pick : -1,
  ),
})

export async function load(): Promise<Grid> {
  const [manifest, core, { cities, counties }, towns, targets, townColumns] =
    await Promise.all([
      get('grid.json').then((r) => r.json() as Promise<Manifest>),
      columns('core'),
      get('labels.json').then((r) => r.json()),
      get('towns.json').then((r) => r.json()),
      get('search.bin').then((r) => r.arrayBuffer()),
      columns('centers'),
    ])
  const n = manifest.count
  const [cells, city, county, shown] = core
  const [sizes, townsShown, picks, hexes, hills, walks] = townColumns
  const starts = new Int32Array(cities.length + 1)
  sizes.forEach((size, town) => (starts[town + 1] = starts[town] + size))
  if (
    core.some((column) => column.length !== n) ||
    targets.byteLength !== 4 * cities.length ||
    [sizes, townsShown, picks].some((c) => c.length !== cities.length) ||
    [hexes, hills, walks].some((c) => c.length !== starts[cities.length])
  )
    throw Error('Dataset mismatch')
  // Stored as whole ten-thousandths, which can be negative.
  const share = (column: Uint32Array) =>
    Float64Array.from(column, (v) => (v | 0) / 10000)
  const spots = { starts, hexes, hills: share(hills), walks: share(walks) }
  const { key } = presets[0]
  const later = () => ({ tenths: new Uint32Array(0) })
  return {
    ...manifest,
    ...buildGeometry(cells),
    n,
    cells,
    city,
    county,
    cities,
    counties,
    towns,
    search: new Int32Array(targets),
    centers: Int32Array.from(sizes, (size, town) =>
      size ? hexes[starts[town]] : -1,
    ),
    spots,
    results: { [key]: finished(manifest, key, shown) },
    townResults: { [key]: townsFrom(spots, townsShown, picks) },
    values: new Float32Array(n * layerCount),
    water: {
      ocean: later(),
      great: later(),
      sound: later(),
      inland: { 1000: later(), 5000: later(), 10000: later() },
    },
    climate: {
      seas: new Uint32Array(0),
      flash: new Uint32Array(0),
      heat: new Uint32Array(0),
    },
    arrived: new Set(),
  }
}

async function urbanIndex(n: number): Promise<UrbanIndex> {
  const [[lengths, hexes, owners], names] = await Promise.all([
    columns('urban'),
    get('urban.json').then(
      (r) => r.json() as Promise<Omit<UrbanArea, 'hexes'>[]>,
    ),
  ])
  let list = 0,
    at = 0
  const next = () => hexes.subarray(at, (at += lengths[list++]))
  const areas = names.map((area) => ({ ...area, hexes: next() }))
  const places = Array.from(owners, (owner): UrbanIndex['places'][number] =>
    owner ? [owner - 2, next(), next(), next(), next()] : null,
  )
  if (at !== hexes.length || list !== lengths.length)
    throw Error('Urban areas mismatch')
  return { count: n, areas, places }
}

// Fetch one file and put its data where the scoring and filters look for it.
async function fetchColumn(g: Grid, file: ColumnFile) {
  if (file === 'urban') g.urban = await urbanIndex(g.n)
  else if (file === 'towns') {
    const [[index, tenths], names] = await Promise.all([
      columns(file),
      loadNames('small-towns.json') as Promise<TownFile>,
    ])
    if (index.length !== g.n) throw Error('Small towns mismatch')
    g.lively = { index, tenths, file: names }
  }
  else {
    const [column, townsShown, picks] = await columns(file)
    if (column.length !== g.n) throw Error(file + ' mismatch')
    const [kind, name] = file.split('-')
    if (kind === 'layer') {
      const j = Number(name),
        divisor = g.divisors[j],
        decimals = new Float32Array(column.buffer)
      for (let i = 0; i < g.n; i++)
        g.values[i * layerCount + j] = divisor
          ? (column[i] | 0) / divisor
          : decimals[i]
    } else if (kind === 'preset') {
      const key = name as PresetKey
      g.results[key] = finished(g, key, column)
      g.townResults[key] = townsFrom(g.spots, townsShown, picks)
    } else if (kind === 'shore') {
      const { inland, ...open } = g.water
      const shores: Record<string, { tenths: ArrayLike<number> }> = {
        ...open,
        ...inland,
      }
      shores[name].tenths = column
    } else if (kind === 'climate') g.climate[name as keyof Climate] = column
    else if (kind === 'scores') g.scores = new Float32Array(column.buffer)
    else if (kind === 'airport') g.airportTenths = column
    else g.density = column
  }
  g.arrived.add(file)
}
let grid: Grid
const loadColumn = once((file: ColumnFile) => fetchColumn(grid, file))

// Loads what the current settings need. Not ready means the map should keep
// showing the previous settings.
export function useColumns(g: Grid, files: ColumnFile[]) {
  grid = g
  const [, arrived] = useState(0)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const ready = files.every((file) => g.arrived.has(file))
  const wanted = files.join()
  useEffect(() => {
    setFailed(false)
    if (ready) return
    let current = true
    Promise.all(files.map(loadColumn)).then(
      () => current && arrived((v) => v + 1),
      () => current && setFailed(true),
    )
    return () => {
      current = false
    }
  }, [g, wanted, attempt])
  return { ready, failed, retry: () => setAttempt((v) => v + 1) }
}

// Every measurement for the hexes in one details file. Hex i of the grid is
// row i % chunk here.
export type Details = {
  raw: Float32Array
  values: Float32Array
  airports: Airport[]
  airportTenths: Uint16Array
  nearestAirport: Uint8Array
  water: WaterData
  smallTowns: SmallTowns
  climate: Climate
  trailMiles: Uint16Array
  publicLand: Uint16Array
}
const loadNames = once((name: string) => get(name).then((r) => r.json()))
function layers(buffer: ArrayBuffer, n: number) {
  const column = new Float32Array(buffer)
  const rows = new Float32Array(column.length)
  for (let j = 0; j < layerCount; j++)
    for (let i = 0; i < n; i++) rows[i * layerCount + j] = column[j * n + i]
  return rows
}
export const loadDetails = once(async (file: number): Promise<Details> => {
  const n = Math.min(grid.chunk, grid.n - file * grid.chunk)
  const [buffer, airports, shoreNames, townNames] = await Promise.all([
    unpack(`details/${file}.bin`),
    loadNames('airports.json'),
    loadNames('water.json'),
    loadNames('small-towns.json'),
  ])
  let at = 0
  const take = (bytesPerHex: number) =>
    buffer.slice(at, (at += bytesPerHex * n))
  const details = {
    raw: layers(take(4 * layerCount), n),
    values: layers(take(4 * layerCount), n),
    water: decodeWater(take(24), shoreNames, n),
    smallTowns: decodeTowns(take(6), townNames, n),
    airports,
    airportTenths: new Uint16Array(take(2)),
    nearestAirport: new Uint8Array(take(1)),
    climate: decodeClimate(take(3), n),
    trailMiles: new Uint16Array(take(2)),
    publicLand: new Uint16Array(take(2)),
  }
  if (at !== buffer.byteLength) throw Error('Details mismatch')
  return details
})
export function useDetails(g: Grid, i: number) {
  grid = g
  const [details, setDetails] = useState<Details>()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const file = Math.floor(i / g.chunk)
  useEffect(() => {
    let current = true
    setFailed(false)
    loadDetails(file).then(
      (d) => current && setDetails(d),
      () => current && setFailed(true),
    )
    return () => {
      current = false
    }
  }, [file, attempt])
  return { details, failed, retry: () => setAttempt((v) => v + 1) }
}

// Town centers only label the map once it is zoomed in.
export const loadLocations = once(async (g: Grid) => {
  const buffer = await get('cities.bin').then((r) => r.arrayBuffer())
  if (buffer.byteLength !== 8 * g.cities.length)
    throw Error('Town centers mismatch')
  g.locations = new Float32Array(buffer)
})

// Cell numbers sort the same way as H3 IDs, so a binary search finds them.
export function locateCell(g: Grid, hex: string) {
  const cell = cellNumber(hex)
  let left = 0,
    right = g.n
  while (left < right) {
    const i = (left + right) >>> 1
    if (g.cells[i] < cell) left = i + 1
    else right = i
  }
  return g.cells[left] === cell ? left : -1
}

// Only allocate closed polygon paths for the visible outlines and selection.
export function ring(g: Grid, i: number) {
  const corners = g.mesh.subarray(16 * i, 16 * i + 16)
  let count = 8
  // Cells with fewer than eight corners repeat the last one.
  while (
    corners[2 * count - 2] === corners[2 * count - 4] &&
    corners[2 * count - 1] === corners[2 * count - 3]
  )
    count--
  const points = new Float64Array((count + 1) * 2)
  for (let j = 0; j <= count; j++) {
    const v = 2 * (j % count)
    points[j * 2] = (corners[v] + origin[0] - 0.5) * 360
    points[j * 2 + 1] =
      (Math.atan(Math.sinh((0.5 - corners[v + 1] - origin[1]) * 2 * Math.PI)) *
        180) /
      Math.PI
  }
  return points
}
export const county = (g: Grid, i: number) => g.counties[g.county[i]].join(', ')
export function label(g: Grid, i: number) {
  const code = g.city[i]
  if (code === 0xffff) return county(g, i)
  return (code & 0x8000 ? 'Near ' : '') + g.cities[code & 0x7fff].join(', ')
}
export const townName = (g: Grid, town: number) => g.cities[town].join(', ')
// The town a hex goes by, or -1. A few hexes have none.
export const townOf = (g: Grid, i: number) =>
  g.city[i] === 0xffff ? -1 : g.city[i] & 0x7fff
// The other towns in a Top 25 entry, best first. The state is only worth
// repeating when it changes.
export function nearbyNames(g: Grid, { town, nearby }: Place) {
  const state = g.cities[town][1]
  const names = nearby.map((j) => {
    const [name, st] = g.cities[j]
    return st === state ? name : `${name}, ${st}`
  })
  return names.join(', ')
}

// What sets each listed place apart from the rest of the list. The ready-made
// score comes without its layers, so those places load their details files, but
// only while the list is open.
export function useApart(
  g: Grid,
  // Scores by hex and layer, under the current settings.
  values: Float32Array,
  places: Place[],
  byTown: TownScores,
  prefs: Preference[],
  readyMade: Apart[] | undefined,
  scored: boolean,
  open: boolean,
): Apart[] {
  const known = useMemo(() => {
    if (readyMade || scored) return readyMade
    return setsApart(
      places.map((p) =>
        townRow(
          values.subarray(p.i * layerCount, (p.i + 1) * layerCount),
          g.spots,
          byTown.spots[p.town],
        ),
      ),
      prefs,
    )
  }, [values, places, byTown, prefs, readyMade, scored])
  const [loaded, setLoaded] = useState<{ places: Place[]; apart: Apart[] }>()
  useEffect(() => {
    if (known || !open) return
    let current = true
    Promise.all(
      places.map(async (p) => {
        const { values } = await loadDetails(Math.floor(p.i / g.chunk))
        const row = p.i % g.chunk
        return townRow(
          values.subarray(row * layerCount, (row + 1) * layerCount),
          g.spots,
          byTown.spots[p.town],
        )
      }),
    ).then(
      (rows) =>
        current && setLoaded({ places, apart: setsApart(rows, prefs) }),
      // The list still works without these notes.
      () => {},
    )
    return () => {
      current = false
    }
  }, [g, places, prefs, known, open])
  return known ?? (loaded?.places === places ? loaded.apart : [])
}
