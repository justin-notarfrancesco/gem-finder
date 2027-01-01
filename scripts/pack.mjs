// Turns the source data in data/ into the files the browser downloads. The map
// opens with core.bin. Everything else is split so that a filter, preference or
// hex fetches only its own part.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { promisify } from 'node:util'
import { gunzipSync, gzip } from 'node:zlib'
import { gridDisk, latLngToCell } from 'h3-js'
import { encodeColumns } from '../src/columns.ts'
import { cellNumber } from '../src/geometry.ts'
import { presets, startingPrefs } from '../src/presets.ts'
import {
  airportMask,
  calculate,
  groupMiles,
  layerCount,
  milesApart,
  needCutoffs,
  needFloors,
  setsApart,
  terrainLayer,
  topPlaces,
  townRow,
  townScores,
  walkabilityLayer,
} from '../src/score.ts'
import { averagesAround } from './around.mjs'
import { countImpact, needMasks } from '../src/impact.ts'
import { none, quietMask } from '../src/towns.ts'
import { exclusions } from '../src/urban.ts'
import { decodeWater, waterDefaults, waterMask } from '../src/water.ts'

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

const { cities } = json('labels.json')
const placeIndex = new Map(cities.map((c, j) => [c.join(), j]))
const { downtowns: spots, ...townFile } = json('small-towns.json')
// The place with a name, preferring the one a hex belongs to, since a state can
// have two of the same name.
function placeAt(name, state, i) {
  const home = city[i] === 0xffff ? -1 : city[i] & 0x7fff
  return cities[home]?.join() === `${name},${state}`
    ? home
    : placeIndex.get(`${name},${state}`)
}
// The hex each place is scored at, or -1: its strongest downtown, or else the one
// search opens. A city's Census point is the middle of its land, not its downtown.
const targets = read('search.bin')
const centers = Array.from(
  new Int32Array(
    targets.buffer.slice(targets.byteOffset, targets.byteOffset + targets.length),
  ),
)
const position = new Map(Array.from(ids, (id, i) => [id, i]))
const strongest = new Map()
for (const [name, state, , , , lng, lat, strength] of townFile.towns) {
  const i = position.get(BigInt('0x' + latLngToCell(lat, lng, resolution)))
  if (i === undefined) continue
  const place = placeAt(name, state, i)
  if (place === undefined || strength <= (strongest.get(place) ?? 0)) continue
  strongest.set(place, strength)
  centers[place] = i
}
// Lively small downtowns, busiest first. Of any within a group's reach of each
// other, only the liveliest counts.
const downtowns = []
for (const [name, state, i] of spots) {
  const place = placeAt(name, state, i)
  const k = centers[place]
  if (
    k >= 0 &&
    downtowns.every(
      (other) =>
        other !== place &&
        milesApart(
          xy[2 * centers[other]],
          xy[2 * centers[other] + 1],
          xy[2 * k],
          xy[2 * k + 1],
        ) > groupMiles,
    )
  )
    downtowns.push(place)
}

// Terrain in ten-thousandths, which is finer than any score shows.
const terrainAt = (i) => values[i * layerCount + terrainLayer]
const steps = (v) => Math.round(v * 10000)
const [hillsAround, peopleAround] = averagesAround(xy, [
  Float64Array.from(ids, (_, i) => terrainAt(i)),
  Float64Array.from(towns[2], (v) => (v === none ? NaN : v)),
])
// The map, the list and the details all use the density around a hex, so they
// always agree on what is quiet. Rounded up, so a limit is never passed.
towns[2] = Uint16Array.from(peopleAround, (v) =>
  Number.isNaN(v) ? none : Math.ceil(v),
)
// A hex with its neighbors on the map, itself first.
const touching = (i) => [
  i,
  ...gridDisk(ids[i].toString(16), 1)
    .map((h) => position.get(BigInt('0x' + h)))
    .filter((k) => k !== undefined && k !== i),
]
const walkAt = (i) => values[i * layerCount + walkabilityLayer]
// Walkability averaged over a hex and the ones touching it, so a single busy hex
// can't stand for a quiet town. Missing data is skipped.
function walkAround(i) {
  const known = touching(i).filter((k) => raw[k * layerCount + walkabilityLayer] >= 0)
  return known.reduce((sum, k) => sum + walkAt(k), 0) / known.length
}
const spotLists = centers.map((i, town) =>
  i < 0 ? [] : touching(i).filter((k) => k === i || city[k] === town),
)
const spotHexes = spotLists.flat()
const spotHills = spotHexes.map((i) => steps(hillsAround[i] - terrainAt(i)))
const spotWalks = spotHexes.map((i) =>
  raw[i * layerCount + walkabilityLayer] < 0 ? 0 : steps(walkAround(i) - walkAt(i)),
)
const starts = [0]
for (const list of spotLists) starts.push(starts.at(-1) + list.length)
const townData = {
  xy,
  downtowns,
  spots: {
    starts,
    hexes: spotHexes,
    hills: spotHills.map((v) => v / 10000),
    walks: spotWalks.map((v) => v / 10000),
  },
}

// The opening view: hexes, place names and the finished map for the first preset.
const floors = needFloors(raw, values)
const urban = JSON.parse(new TextDecoder().decode(unzip('urban.bin')))
const shores = decodeWater(unzip('water.bin'), json('water.json'), n)
const results = presets.map(({ key, settings }) => {
  const {
    prefs,
    airport,
    quiet,
    urban: avoid,
    water: near = waterDefaults(),
  } = settings()
  const cities = avoid && exclusions(urban, avoid)
  const mask = quietMask(
    towns[2],
    quiet,
    waterMask(shores, near, airportMask(airportTenths, airport, cities)),
  )
  const result = calculate(floors, values, prefs, mask)
  const byTown = townScores(result.scores, prefs, townData)
  const places = topPlaces(byTown, prefs, townData)
  return {
    key,
    ...result,
    byTown,
    places,
    apart: setsApart(
      places.map((p) =>
        townRow(
          values.subarray(p.i * layerCount, (p.i + 1) * layerCount),
          townData.spots,
          byTown.spots[p.town],
        ),
      ),
      prefs,
    ),
    // Untouched presets don't download the columns these counts come from.
    impact: countImpact([
      ['urban', cities],
      ['airport', airportMask(airportTenths, airport)],
      ['water', waterMask(shores, near)],
      ['quiet', quietMask(towns[2], quiet)],
      ...needMasks(floors, values, prefs),
    ]),
  }
})
// One more than the tenths shown on screen, so that 0 can mean hidden.
const shown = (scores) =>
  Uint16Array.from(scores, (v) =>
    v < 0 ? 0 : 1 + Math.round(Number(v.toFixed(1)) * 10),
  )
// Which of a town's spots each one is scored at, counting from its first.
const picks = ({ spots }) =>
  Array.from(spots, (k, town) => (k < 0 ? 0 : k - starts[town]))
save(
  'core.bin',
  encodeColumns(
    [
      Array.from(ids, (id) => cellNumber(id.toString(16))),
      city,
      county,
      shown(results[0].scores),
    ],
    [1, 2],
  ),
)

for (const result of results.slice(1))
  save(`preset-${result.key}.bin`, encodeColumns([
    shown(result.scores),
    shown(result.byTown.scores),
    picks(result.byTown),
  ]))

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
    new Uint32Array(calculate(floors, values, startingPrefs()).scores.buffer),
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
  presets: results.map(({ scores, byTown, ...rest }) => rest),
})

save(
  'centers.bin',
  encodeColumns([
    spotLists.map((list) => list.length),
    shown(results[0].byTown.scores),
    picks(results[0].byTown),
    spotHexes,
    spotHills,
    spotWalks,
  ]),
)
save('airport.bin', encodeColumns([airportTenths]))
saveJson('small-towns.json', townFile)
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
])
  writeFileSync(new URL(name, target), read(name))
await Promise.all(writes)
