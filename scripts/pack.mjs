// Turns the source data in data/ into the files the browser downloads. The map
// opens with core.bin. Everything else is split so that a filter, preference or
// hex fetches only its own part.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { promisify } from 'node:util'
import { gunzipSync, gzip } from 'node:zlib'
import { encodeColumns } from '../src/columns.ts'
import { cellNumber } from '../src/geometry.ts'
import { presets } from '../src/presets.ts'
import {
  airportMask,
  calculate,
  defaults,
  groupMiles,
  layerCount,
  milesApart,
  needCutoffs,
  needFloors,
  setsApart,
  topPlaces,
} from '../src/score.ts'
import { countImpact, needMasks } from '../src/impact.ts'
import { quietMask } from '../src/towns.ts'

const source = new URL('../data/', import.meta.url)
const target = new URL('../public/data/', import.meta.url)
// Hexes per details file.
const chunk = 1024

const read = (name) => readFileSync(new URL(name, source))
const json = (name) => JSON.parse(read(name))
function unzip(name) {
  const b = gunzipSync(read(name))
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)
}
rmSync(target, { recursive: true, force: true })
mkdirSync(new URL('details/', target), { recursive: true })

const { count: n, resolution } = json('grid.json')
const compress = promisify(gzip)
const writes = []
const save = (name, bytes) =>
  writes.push(
    compress(bytes, { level: 9 }).then((b) =>
      writeFileSync(new URL(name, target), b),
    ),
  )
const saveJson = (name, value) =>
  writeFileSync(new URL(name, target), JSON.stringify(value))

const u16 = (buffer) =>
  Array.from(
    { length: buffer.byteLength / (2 * n) },
    (_, j) => new Uint16Array(buffer, 2 * n * j, n),
  )
const grid = unzip('grid.bin')
const ids = new BigUint64Array(grid, 0, n)
const xy = new Float32Array(grid, 8 * n, 2 * n)
const [city, county] = u16(grid.slice(16 * n, 20 * n))
const rawColumns = new Float32Array(unzip('raw.bin'))
const valueColumns = new Float32Array(unzip('metrics.bin'))
function rows(columns) {
  const out = new Float32Array(columns.length)
  for (let j = 0; j < layerCount; j++)
    for (let i = 0; i < n; i++) out[i * layerCount + j] = columns[j * n + i]
  return out
}
const raw = rows(rawColumns)
const values = rows(valueColumns)
const water = u16(unzip('water.bin'))
const towns = u16(unzip('small-towns.bin'))
const airports = unzip('airports.bin')
const airportTenths = new Uint16Array(airports, 0, n)
const nearestAirport = new Uint8Array(airports, 2 * n, n)
const trails = u16(unzip('trails.bin'))
const climateBytes = unzip('climate.bin')
const climate = [0, 1, 2].map((j) => new Uint8Array(climateBytes, j * n, n))

// One point for each lively downtown, at the hex closest to its busiest center.
// Of any within a group's reach of each other, only the liveliest counts.
const { cities } = json('labels.json')
const placeIndex = new Map(cities.map((c, j) => [c.join(), j]))
const { towns: centers } = json('small-towns.json')
const nearest = new Map()
for (let i = 0; i < n; i++) {
  const at = nearest.get(towns[0][i])
  if (at === undefined || towns[1][i] < towns[1][at]) nearest.set(towns[0][i], i)
}
const downtowns = []
const busiest = centers
  .map((_, k) => k)
  .sort((a, b) => centers[b][2] - centers[a][2] || a - b)
for (const k of busiest) {
  const [name, state] = centers[k]
  const i = nearest.get(k)
  // Outshone by another center close by, so no hex here marks where it is.
  if (i === undefined || towns[1][i] > 10) continue
  const home = city[i] === 0xffff ? -1 : city[i] & 0x7fff
  const place =
    cities[home]?.join() === `${name},${state}`
      ? home
      : placeIndex.get(`${name},${state}`)
  const [lng, lat] = [xy[2 * i], xy[2 * i + 1]].map((v) => Number(v.toFixed(3)))
  if (
    downtowns.every(
      ([other, x, y]) =>
        other !== place && milesApart(x, y, lng, lat) > groupMiles,
    )
  )
    downtowns.push([place, lng, lat])
}

// The opening view: hexes, place names and the finished map for the first preset.
const floors = needFloors(raw, values)
const results = presets.map(({ key, settings }) => {
  const { prefs, airport, quiet } = settings()
  const mask = quietMask(towns[2], quiet, airportMask(airportTenths, airport))
  const result = calculate(floors, values, prefs, mask)
  const places = topPlaces(result.scores, { city, county, xy, downtowns })
  return {
    key,
    ...result,
    places,
    apart: setsApart(
      places.map(({ i }) => values.subarray(i * layerCount, (i + 1) * layerCount)),
      prefs,
    ),
    // Untouched presets don't download the columns these counts come from.
    impact: countImpact([
      ['airport', airportMask(airportTenths, airport)],
      ['quiet', quietMask(towns[2], quiet)],
      ...needMasks(floors, values, prefs),
    ]),
  }
})
// One more than the tenths shown on screen, so that 0 can mean hidden.
const shown = ({ scores }) =>
  Uint16Array.from(scores, (v) =>
    v < 0 ? 0 : 1 + Math.round(Number(v.toFixed(1)) * 10),
  )
save(
  'core.bin',
  encodeColumns(
    [
      Array.from(ids, (id) => cellNumber(id.toString(16))),
      city,
      county,
      shown(results[0]),
    ],
    [1, 2],
  ),
)

for (const result of results.slice(1))
  save(`preset-${result.key}.bin`, encodeColumns([shown(result)]))

// Percentile layers are whole numbers of half ranks, and library and coffee scores
// are thousandths. Both compress better than decimals. The others keep their exact
// bits.
const ranks = 2 * (n - 1)
const divisors = []
for (let j = 0; j < layerCount; j++) {
  const column = valueColumns.slice(j * n, (j + 1) * n)
  const whole = (divisor) => Int32Array.from(column, (v) => Math.round(v * divisor))
  const divisor =
    [ranks, 1000].find((d) => {
      const steps = whole(d)
      return column.every((v, i) => Math.fround(steps[i] / d) === v)
    }) ?? 0
  divisors.push(divisor)
  save(
    `layer-${j}.bin`,
    encodeColumns([divisor ? whole(divisor) : new Uint32Array(column.buffer)]),
  )
}
save(
  'scores.bin',
  encodeColumns([
    new Uint32Array(calculate(floors, values, defaults()).scores.buffer),
  ]),
)
saveJson('grid.json', {
  count: n,
  resolution,
  chunk,
  divisors,
  floors,
  cutoffs: needCutoffs(raw, values),
  downtowns,
  presets: results.map(({ scores, ...rest }) => rest),
})

save('airport.bin', encodeColumns([airportTenths]))
save('density.bin', encodeColumns([towns[2]]))
// The town behind each hex's lively score and how far it is, in tenths of a mile.
save('towns.bin', encodeColumns([towns[0], towns[1]]))
;['ocean', 'great', 1000, 5000, 10000, 'sound'].forEach((name, j) =>
  save(`shore-${name}.bin`, encodeColumns([water[2 * j]])),
)
;['seas', 'flash', 'heat'].forEach((name, j) =>
  save(`climate-${name}.bin`, encodeColumns([climate[j]])),
)

// One long list of hexes, with the length of each area's and place's part.
const urban = JSON.parse(new TextDecoder().decode(unzip('urban.bin')))
if (urban.count !== n) throw Error('Urban areas do not match the grid')
const lists = [
  ...urban.areas.map((a) => a.hexes),
  ...urban.places.flatMap((p) => (p ? p.slice(1) : [])),
]
save(
  'urban.bin',
  encodeColumns(
    [
      lists.map((l) => l.length),
      lists.flat(),
      // 0 is no place, 1 a place outside every urban area.
      urban.places.map((p) => (p ? p[0] + 2 : 0)),
    ],
    [0, 2],
  ),
)
saveJson(
  'urban.json',
  urban.areas.map(({ name, population, anchors }) => ({
    name,
    population,
    anchors,
  })),
)

// Everything known about each hex, for the details panel.
for (let start = 0; start < n; start += chunk) {
  const part = (columns) => columns.map((c) => c.slice(start, start + chunk))
  const layers = (columns) =>
    part(
      Array.from({ length: layerCount }, (_, j) =>
        columns.subarray(j * n, (j + 1) * n),
      ),
    )
  save(
    `details/${start / chunk}.bin`,
    Buffer.concat(
      [
        ...layers(rawColumns),
        ...layers(valueColumns),
        ...part(water),
        ...part(towns),
        ...part([airportTenths, nearestAirport]),
        ...part(climate),
        ...part(trails),
      ].map((a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength)),
    ),
  )
}

// Roads only show once zoomed in, so they stay out of the opening basemap.
const { features } = json('base.geojson')
const trim = (v) => (Array.isArray(v) ? v.map(trim) : Math.round(v * 1e4) / 1e4)
const collection = (list) => ({
  type: 'FeatureCollection',
  features: list.map((f) => ({
    ...f,
    geometry: { ...f.geometry, coordinates: trim(f.geometry.coordinates) },
  })),
})
const road = (f) => f.properties.kind === 'roads'
saveJson('base.geojson', collection(features.filter((f) => !road(f))))
saveJson('roads.geojson', collection(features.filter(road)))

for (const name of [
  'labels.json',
  'towns.json',
  'cities.bin',
  'search.bin',
  'airports.json',
  'water.json',
  'small-towns.json',
])
  writeFileSync(new URL(name, target), read(name))
await Promise.all(writes)
