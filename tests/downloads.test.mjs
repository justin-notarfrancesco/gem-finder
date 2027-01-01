// The browser's files are packed from data/. These tests read them back the way
// the app does and compare every hex with the source.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { gridDisk } from 'h3-js'
import { decodeColumns, encodeColumns } from '../src/columns.ts'
import { buildGeometry, cellHex, cellNumber, origin } from '../src/geometry.ts'
import { plan } from '../src/plan.ts'
import { presets, startingPrefs } from '../src/presets.ts'
import {
  aroundMiles,
  airportDefaults,
  calculate,
  contributions,
  distanceLayers,
  farthestNeed,
  hide,
  layerCount,
  milesApart,
  needMiles,
  airportMask,
  setsApart,
  topPlaces,
  townRow,
  townScores,
} from '../src/score.ts'
import { impactOf } from '../src/impact.ts'
import { climateDefaults } from '../src/climate.ts'
import { townDefaults } from '../src/lively.ts'
import { quietDefaults, quietMask } from '../src/towns.ts'
import { exclusions, urbanDefaults } from '../src/urban.ts'
import { decodeWater, waterDefaults, waterMask } from '../src/water.ts'

const read = (folder, name) =>
  readFileSync(new URL(`../${folder}/${name}`, import.meta.url))
function unzip(folder, name) {
  const b = gunzipSync(read(folder, name))
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)
}
const source = (name) => unzip('data', name)
const packed = (name) => decodeColumns(unzip('public/data', name + '.bin'))
const g = JSON.parse(read('public/data', 'grid.json'))
const { count: n, vertices, scale } = JSON.parse(read('data', 'grid.json'))
const grid = source('grid.bin')
const [cells, city, county, opening] = packed('core')
const [sizes, openingTowns, openingPicks, spotHexes, spotHills, spotWalks] =
  packed('centers')
const starts = [0]
for (const size of sizes) starts.push(starts.at(-1) + size)
const share = (column) => Float64Array.from(column, (v) => (v | 0) / 10000)
const spots = {
  starts,
  hexes: spotHexes,
  hills: share(spotHills),
  walks: share(spotWalks),
}
const centers = Int32Array.from(sizes, (size, t) =>
  size ? spotHexes[starts[t]] : -1,
)
const raw = new Float32Array(source('raw.bin'))
const metrics = new Float32Array(source('metrics.bin'))
const values = new Float32Array(n * layerCount)
for (let j = 0; j < layerCount; j++)
  for (let i = 0; i < n; i++) values[i * layerCount + j] = metrics[j * n + i]
function same(a, b, name) {
  assert.equal(a.length, b.length, name)
  for (let i = 0; i < a.length; i++)
    if (a[i] !== b[i]) assert.fail(`${name}: ${a[i]} is not ${b[i]} at ${i}`)
}
const u16 = (buffer, j) => new Uint16Array(buffer, 2 * n * j, n)
const settings = (change = {}) => ({
  prefs: startingPrefs(),
  excluded: new Set(),
  urban: urbanDefaults(),
  airport: airportDefaults(),
  water: waterDefaults(),
  quiet: quietDefaults(),
  climate: climateDefaults(),
  town: townDefaults(),
  ...change,
})

test('columns survive packing, including extremes and negative steps', () => {
  const columns = [[5, 3, 3, 900], [0, 2 ** 32 - 1, 1, 2 ** 31], [], [70000, 0]]
  for (const codes of [[], [0, 1, 2, 3]])
    assert.deepEqual(
      decodeColumns(encodeColumns(columns, codes).buffer).map((c) => [...c]),
      columns,
    )
})
test('the opening file has every hex, place and county', () => {
  const ids = new BigUint64Array(grid, 0, n)
  for (let i = 0; i < n; i++) {
    const hex = ids[i].toString(16)
    if (cellHex(cells[i]) !== hex || cellNumber(hex) !== cells[i])
      assert.fail(hex)
  }
  same(city, new Uint16Array(grid, 16 * n, n), 'city')
  same(county, new Uint16Array(grid, 18 * n, n), 'county')
})
test('computed centers and corners match the published H3 geometry', () => {
  const xy = new Float32Array(grid, 8 * n, 2 * n)
  const sizes = new Uint8Array(grid, 20 * n, n)
  const offsets = new Int16Array(source('corners.bin'))
  const built = buildGeometry(cells)
  let v = 0
  for (let i = 0; i < n; i++) {
    const lon = xy[2 * i],
      lat = xy[2 * i + 1]
    if (
      Math.abs(built.xy[2 * i] - lon) > 1e-5 ||
      Math.abs(built.xy[2 * i + 1] - lat) > 1e-5
    )
      assert.fail(`Center ${i}`)
    for (let j = 0; j < sizes[i]; j++, v++) {
      const x = 0.5 + (lon + offsets[v] / scale) / 360 - origin[0]
      const angle = ((lat + offsets[v + vertices] / scale) * Math.PI) / 180
      const y = 0.5 - Math.asinh(Math.tan(angle)) / (2 * Math.PI) - origin[1]
      let nearest = 1
      for (let k = 16 * i; k < 16 * i + 16; k += 2)
        nearest = Math.min(
          nearest,
          Math.max(
            Math.abs(built.mesh[k] - x),
            Math.abs(built.mesh[k + 1] - y),
          ),
        )
      // About 0.4 m.
      if (nearest > 1e-8) assert.fail(`Corner ${j} of ${i}`)
    }
  }
  assert.equal(v, vertices)
})
test('ready-made presets show the same scores, order and count as scoring them', () => {
  const tenths = new Uint16Array(source('airports.bin'), 0, n)
  const [density] = packed('density')
  const areas = JSON.parse(new TextDecoder().decode(source('urban.bin')))
  const xy = new Float32Array(grid, 8 * n, 2 * n)
  const shores = decodeWater(
    source('water.bin'),
    JSON.parse(read('data', 'water.json')),
    n,
  )
  presets.forEach(({ key, settings }, k) => {
    const {
      prefs,
      airport,
      quiet,
      urban = urbanDefaults(),
      water = waterDefaults(),
    } = settings()
    const exact = calculate(
      g.floors,
      values,
      prefs,
      quietMask(
        density,
        quiet,
        waterMask(
          shores,
          water,
          airportMask(tenths, airport, exclusions(areas, urban)),
        ),
      ),
    )
    const { scores, ...rest } = exact
    const [shown, townsShown, picks] = k
      ? packed('preset-' + key)
      : [opening, openingTowns, openingPicks]
    // The counts have to match what the app would work out with every file.
    const impact = impactOf(
      {
        floors: g.floors,
        values,
        airportTenths: tenths,
        density,
        urban: areas,
        water: shores,
        climate: {},
      },
      {
        prefs,
        airport,
        quiet,
        excluded: new Set(),
        urban,
        water,
        climate: climateDefaults(),
      },
    )
    const towns = { xy, spots, downtowns: g.downtowns }
    const byTown = townScores(scores, prefs, towns)
    const places = topPlaces(byTown, prefs, towns)
    assert.deepEqual(g.presets[k], {
      key,
      ...rest,
      places,
      apart: setsApart(
        places.map((p) =>
          townRow(
            values.subarray(p.i * layerCount, (p.i + 1) * layerCount),
            spots,
            byTown.spots[p.town],
          ),
        ),
        prefs,
      ),
      impact,
    })
    for (let i = 0; i < n; i++) {
      const score = shown[i] ? (shown[i] - 1) / 10 : -1
      if (score.toFixed(1) !== scores[i].toFixed(1)) assert.fail(`${key} ${i}`)
    }
    // A town on the list is never gray on the map.
    for (const p of places) assert.ok(shown[p.i], `${key} ${p.town}`)
    byTown.scores.forEach((exact, t) => {
      if (exact >= 0) {
        // The breakdown in a town's details adds up to its score.
        const spot = byTown.spots[t]
        const at = spots.hexes[spot] * layerCount
        const row = townRow(values.subarray(at, at + layerCount), spots, spot)
        const points = contributions(row, 0, prefs, rest.total, exact)
        const sum = points.reduce((a, b) => a + b, 0)
        if (sum.toFixed(1) !== (Math.round(exact * 10) / 10).toFixed(1))
          assert.fail(`${key} breakdown of town ${t}`)
      }
      const score = townsShown[t] ? (townsShown[t] - 1) / 10 : -1
      if (score.toFixed(1) !== exact.toFixed(1)) assert.fail(`${key} town ${t}`)
      const spot = sizes[t] ? starts[t] + picks[t] : -1
      if (spot !== byTown.spots[t]) assert.fail(`${key} spot of town ${t}`)
    })
  })
})
test('towns are scored at their center or a hex touching it in the same town', () => {
  const at = (i) => cellHex(cells[i])
  for (let t = 0; t < sizes.length; t += 7) {
    const [center, ...rest] = spotHexes.subarray(starts[t], starts[t + 1])
    const near = new Set(rest.length ? gridDisk(at(center), 1) : [])
    for (const i of rest)
      if (!near.has(at(i)) || city[i] !== t) assert.fail(`town ${t} hex ${i}`)
  }
})
test('mountain towns are mostly indie downtowns, and cities are scored downtown', () => {
  const { cities } = JSON.parse(read('data', 'labels.json'))
  // No town is expected by name, so better data can reorder the list freely.
  const { places } = g.presets.find((p) => p.key === 'town')
  const downtowns = new Set(g.downtowns)
  assert.equal(places.length, 25)
  assert.ok(places.filter((p) => downtowns.has(p.town)).length >= 20)
  assert.equal(new Set(places.map((p) => p.town)).size, 25)
  assert.equal(centers.length, cities.length)
  // The middle of Philadelphia's land is miles north of its downtown.
  const city = cities.findIndex((c) => c.join() === 'Philadelphia,PA')
  const xy = new Float32Array(grid, 8 * n, 2 * n)
  const [lng, lat] = xy.subarray(2 * centers[city])
  assert.ok(milesApart(lng, lat, -75.1652, 39.9526) < 1.5)
})
test('deferred layers and the shared score are exact', () => {
  for (let j = 0; j < layerCount; j++) {
    const [column] = packed('layer-' + j)
    const layer = g.divisors[j]
      ? Float32Array.from(column, (v) => (v | 0) / g.divisors[j])
      : new Float32Array(column.buffer)
    same(layer, metrics.subarray(j * n, (j + 1) * n), 'layer ' + j)
  }
  const scores = new Float32Array(packed('scores')[0].buffer)
  const mask = Uint8Array.from(county, (c) => c % 3)
  assert.deepEqual(
    hide(scores, 21, mask),
    calculate(g.floors, values, startingPrefs(), mask),
  )
})
test('a distance Need by score keeps exactly the hexes within its miles', () => {
  for (let j = 0; j < distanceLayers; j++)
    for (const limit of [1, needMiles[j], 33, farthestNeed])
      for (let i = 0; i < n; i++) {
        const miles = raw[j * n + i]
        const near = miles >= 0 && miles <= limit
        if (near !== metrics[j * n + i] >= g.floors[j][limit])
          assert.fail(`${j} ${i} within ${limit}`)
      }
})
test('deferred filter files match their sources', () => {
  const water = source('water.bin')
  ;['ocean', 'great', 1000, 5000, 10000, 'sound'].forEach((name, j) =>
    same(packed('shore-' + name)[0], u16(water, 2 * j), 'shore ' + name),
  )
  same(packed('airport')[0], u16(source('airports.bin'), 0), 'airport')
  // Density is averaged over the hexes within three miles, and rounded up.
  const [density] = packed('density')
  const single = u16(source('small-towns.bin'), 2)
  const xy = new Float32Array(grid, 8 * n, 2 * n)
  for (let i = 0; i < n; i += 40009) {
    let sum = 0,
      count = 0
    for (let j = 0; j < n; j++) {
      if (single[j] === 0xffff || Math.abs(xy[2 * j + 1] - xy[2 * i + 1]) > 0.05)
        continue
      const away = milesApart(xy[2 * i], xy[2 * i + 1], xy[2 * j], xy[2 * j + 1])
      if (away > aroundMiles) continue
      sum += single[j]
      count++
    }
    assert.equal(density[i], count ? Math.ceil(sum / count) : 0xffff)
  }
  packed('towns').forEach((column, j) =>
    same(column, u16(source('small-towns.bin'), j), 'towns ' + j),
  )
  const climate = source('climate.bin')
  ;['seas', 'flash', 'heat'].forEach((name, j) =>
    same(packed('climate-' + name)[0], new Uint8Array(climate, j * n, n), name),
  )
  const urban = JSON.parse(new TextDecoder().decode(source('urban.bin')))
  const [lengths, hexes, owners] = packed('urban')
  let list = 0,
    at = 0
  const next = (expected) => {
    same(hexes.subarray(at, (at += lengths[list++])), expected, 'urban ' + list)
  }
  urban.areas.forEach((a) => next(a.hexes))
  urban.places.forEach((p, j) => {
    assert.equal(owners[j], p ? p[0] + 2 : 0)
    p?.slice(1).forEach(next)
  })
  assert.equal(at, hexes.length)
})
test('details files hold the source measurements for each of their hexes', () => {
  const towns = new Uint16Array(source('small-towns.bin'))
  towns.set(packed('density')[0], 2 * n)
  const sources = [
    [raw, Float32Array, layerCount],
    [metrics, Float32Array, layerCount],
    [new Uint16Array(source('water.bin')), Uint16Array, 12],
    [towns, Uint16Array, 3],
    [new Uint16Array(source('airports.bin'), 0, n), Uint16Array, 1],
    [new Uint8Array(source('airports.bin'), 2 * n, n), Uint8Array, 1],
    [new Uint8Array(source('climate.bin')), Uint8Array, 3],
    [new Uint16Array(source('trails.bin')), Uint16Array, 2],
  ]
  for (let start = 0; start < n; start += g.chunk) {
    const buffer = unzip('public/data', `details/${start / g.chunk}.bin`)
    const size = Math.min(g.chunk, n - start)
    let at = 0
    for (const [column, Type, count] of sources)
      for (let j = 0; j < count; j++) {
        const end = at + size * Type.BYTES_PER_ELEMENT
        same(
          new Type(buffer.slice(at, end)),
          column.subarray(j * n + start, j * n + start + size),
          `details ${start} column ${j}`,
        )
        at = end
      }
    assert.equal(at, buffer.byteLength)
  }
})
test('only the choices in use are downloaded', () => {
  assert.deepEqual(plan(settings()).files, [])
  const town = presets[1].settings()
  assert.deepEqual(plan(settings(town)).files, ['preset-town'])
  assert.deepEqual(plan(settings(town)).later, ['urban'])
  const farther = { ...town.urban, distance: 10 }
  assert.ok(
    plan(settings({ ...town, urban: farther })).files.includes('layer-7'),
  )
  const lake = presets.find((p) => p.key === 'lake').settings()
  assert.deepEqual(plan(settings(lake)).files, ['preset-lake'])
  assert.deepEqual(
    plan(settings({ ...lake, water: { ...lake.water, miles: 5 } })).files,
    ['urban', 'shore-10000', 'density', 'layer-4', 'layer-7', 'layer-8'],
  )
  const ohio = { excluded: new Set(['OH']) }
  assert.deepEqual(plan(settings(ohio)).files, ['scores'])
  assert.deepEqual(plan(settings({ ...town, ...ohio })).files, [
    'urban',
    'airport',
    'layer-3',
    'layer-4',
    'layer-5',
    'layer-7',
    'layer-8',
  ])
  const double = startingPrefs()
  double[0].weight *= 2
  assert.ok(!plan(settings({ prefs: double })).files.includes('scores'))
  const prefs = startingPrefs()
  prefs[0].required = true
  prefs[4].on = false
  assert.deepEqual(
    plan(settings({ prefs })).files,
    [0, 1, 2, 3, 6].map((j) => 'layer-' + j),
  )
  const water = {
    ...waterDefaults(),
    enabled: true,
    types: ['inland', 'ocean'],
  }
  const climate = { avoid: ['heat'], from: 'high' }
  assert.deepEqual(plan(settings({ water, climate })).files, [
    'shore-5000',
    'shore-ocean',
    'climate-heat',
    'scores',
  ])
  const urban = { ...urbanDefaults(), mode: 'cities' }
  assert.deepEqual(plan(settings({ urban })).files, [])
  urban.cities = [1]
  assert.deepEqual(plan(settings({ urban })).files, ['urban', 'scores'])
})
