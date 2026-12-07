import { layerCount } from './score'
type Label = [string, string]
export type Town = [number, string, number, number]
export type Grid = {
  n: number
  res: number
  xy: Float32Array
  ids: BigUint64Array
  polygons: Float64Array[]
  cities: Label[]
  counties: Label[]
  city: Uint16Array
  county: Uint16Array
  towns: Town[]
  locations: Float32Array
  lookup: Map<string, number>
  raw: Float32Array
  values: Float32Array
}
async function get(name: string) {
  const r = await fetch('/data/' + name)
  if (!r.ok || r.headers.get('Content-Type')?.includes('text/html'))
    throw Error(name + ' unavailable')
  return r
}
export async function load(): Promise<Grid> {
  const [
    { count: n, resolution: res, vertices, scale },
    g,
    { cities, counties },
    towns,
    loc,
    metrics,
  ] = await Promise.all([
    get('grid.json').then((r) => r.json()),
    get('grid.bin').then((r) => r.arrayBuffer()),
    get('labels.json').then((r) => r.json()),
    get('towns.json').then((r) => r.json()),
    get('cities.bin').then((r) => r.arrayBuffer()),
    get('metrics.bin?v=epa-fixed').then((r) => r.arrayBuffer()),
  ])
  const metricCount = layerCount * n
  const metricBytes = metricCount * Float32Array.BYTES_PER_ELEMENT
  if (
    metrics.byteLength !== 2 * metricBytes ||
    g.byteLength !== 21 * n + 4 * vertices
  )
    throw Error('Dataset mismatch')
  const ids = new BigUint64Array(g, 0, n),
    xy = new Float32Array(g, 8 * n, 2 * n)
  const city = new Uint16Array(g, 16 * n, n),
    county = new Uint16Array(g, 18 * n, n)
  const sizes = new Uint8Array(g, 20 * n + 4 * vertices, n)
  let start = 0
  const offsets = new Int16Array(g, 20 * n, 2 * vertices),
    lookup = new Map<string, number>()
  const polygons = Array.from({ length: n }, (_, i) => {
    lookup.set(ids[i].toString(16), i)
    const size = sizes[i] * 2,
      pts = new Float64Array(size + 2)
    for (let j = 0; j < size + 2; j++)
      pts[j] = xy[i * 2 + (j % 2)] + offsets[start + (j % size)] / scale
    start += size
    return pts
  })
  return {
    n,
    res,
    ids,
    xy,
    city,
    county,
    cities,
    counties,
    towns,
    locations: new Float32Array(loc),
    lookup,
    polygons,
    raw: new Float32Array(metrics, 0, metricCount),
    values: new Float32Array(metrics, metricBytes, metricCount),
  }
}
export const label = (g: Grid, i: number) => g.cities[g.city[i]].join(', ')
export const county = (g: Grid, i: number) => g.counties[g.county[i]].join(', ')
