import { decodeWater, type WaterData } from './water'
import type { UrbanIndex } from './urban'
import { decodeClimate, type Climate } from './climate'
import { decodeTowns, type SmallTowns } from './towns'
import { layerCount } from './score'
type Label = [string, string]
export type Town = [number, string, number, number]
type Airport = { code: string; name: string }
export type Grid = {
  water: WaterData
  smallTowns: SmallTowns
  climate: Climate
  airports: Airport[]
  airportTenths: Uint16Array
  nearestAirport: Uint8Array
  n: number
  urban: UrbanIndex
  res: number
  xy: Float32Array
  ids: BigUint64Array
  cities: Label[]
  counties: Label[]
  city: Uint16Array
  county: Uint16Array
  towns: Town[]
  locations: Float32Array
  search: Int32Array
  starts: Uint32Array
  offsets: Int16Array
  scale: number
  raw: Float32Array
  values: Float32Array
}
async function get(name: string) {
  const r = await fetch('/data/' + name + '?v=sounds-1')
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
function layers(buffer: ArrayBuffer, n: number) {
  const column = new Float32Array(buffer)
  if (column.length !== n * layerCount) throw Error('Layer count mismatch')
  const rows = new Float32Array(column.length)
  for (let j = 0; j < layerCount; j++)
    for (let i = 0; i < n; i++) rows[i * layerCount + j] = column[j * n + i]
  return rows
}
export async function load(): Promise<Grid> {
  const [
    { count: n, resolution: res, vertices, scale },
    g,
    corners,
    { cities, counties },
    towns,
    loc,
    targets,
    raw,
    metrics,
    urban,
    airports,
    airportData,
    shoreNames,
    shores,
    townNames,
    townData,
    climateData,
  ] = await Promise.all([
    get('grid.json').then((r) => r.json()),
    unpack('grid.bin'),
    unpack('corners.bin'),
    get('labels.json').then((r) => r.json()),
    get('towns.json').then((r) => r.json()),
    get('cities.bin').then((r) => r.arrayBuffer()),
    get('search.bin').then((r) => r.arrayBuffer()),
    unpack('raw.bin'),
    unpack('metrics.bin'),
    unpack('urban.bin').then(
      (buffer) => JSON.parse(new TextDecoder().decode(buffer)) as UrbanIndex,
    ),
    get('airports.json').then((r) => r.json() as Promise<Airport[]>),
    unpack('airports.bin'),
    get('water.json').then((r) => r.json() as Promise<string[]>),
    unpack('water.bin'),
    get('small-towns.json').then(
      (r) => r.json() as Promise<SmallTowns['names']>,
    ),
    unpack('small-towns.bin'),
    unpack('climate.bin'),
  ])
  if (
    airportData.byteLength !== n * 3 ||
    !airports.length ||
    urban.count !== n ||
    urban.places.length !== cities.length ||
    g.byteLength !== 21 * n ||
    corners.byteLength !== 4 * vertices ||
    targets.byteLength !== 4 * cities.length ||
    loc.byteLength !== 8 * cities.length
  )
    throw Error('Dataset mismatch')
  const sizes = new Uint8Array(g, 20 * n, n)
  const starts = new Uint32Array(n + 1)
  for (let i = 0; i < n; i++) starts[i + 1] = starts[i] + sizes[i]
  if (starts[n] !== vertices) throw Error('Geometry mismatch')
  return {
    n,
    airports,
    water: decodeWater(shores, shoreNames, n),
    smallTowns: decodeTowns(townData, townNames, n),
    climate: decodeClimate(climateData, n),
    airportTenths: new Uint16Array(airportData, 0, n),
    nearestAirport: new Uint8Array(airportData, 2 * n, n),
    urban,
    res,
    scale,
    starts,
    cities,
    counties,
    towns,
    offsets: new Int16Array(corners),
    ids: new BigUint64Array(g, 0, n),
    xy: new Float32Array(g, 8 * n, 2 * n),
    city: new Uint16Array(g, 16 * n, n),
    county: new Uint16Array(g, 18 * n, n),
    locations: new Float32Array(loc),
    search: new Int32Array(targets),
    raw: layers(raw, n),
    values: layers(metrics, n),
  }
}

// H3 IDs are sorted. Binary search avoids keeping a second, string-keyed grid.
export function locateCell(g: Grid, hex: string) {
  const id = BigInt('0x' + hex)
  let left = 0,
    right = g.n
  while (left < right) {
    const i = (left + right) >>> 1
    if (g.ids[i] < id) left = i + 1
    else right = i
  }
  return g.ids[left] === id ? left : -1
}

// Only allocate closed polygon paths for the visible outlines and selection.
export function ring(g: Grid, i: number) {
  const start = g.starts[i],
    count = g.starts[i + 1] - start
  const points = new Float64Array((count + 1) * 2)
  for (let j = 0; j <= count; j++) {
    const v = start + (j % count)
    points[j * 2] = g.xy[i * 2] + g.offsets[v] / g.scale
    points[j * 2 + 1] = g.xy[i * 2 + 1] + g.offsets[v + g.starts[g.n]] / g.scale
  }
  return points
}
export const county = (g: Grid, i: number) => g.counties[g.county[i]].join(', ')
export function label(g: Grid, i: number) {
  const code = g.city[i]
  if (code === 0xffff) return county(g, i)
  return (code & 0x8000 ? 'Near ' : '') + g.cities[code & 0x7fff].join(', ')
}
