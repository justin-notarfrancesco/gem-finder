import {
  waterDefaults,
  decodeWater,
  waterMask,
  closestShore,
} from '../src/water.ts'
import {
  decodeTowns,
  densityAt,
  quietDefaults,
  quietMask,
  townNear,
} from '../src/towns.ts'
import {
  climateDefaults,
  climateMask,
  decodeClimate,
  missesClimate,
  riskLevel,
} from '../src/climate.ts'
import { activePreset, presets, startingPrefs } from '../src/presets.ts'
import {
  detailsWith,
  rescore,
  spotCounts,
  townDefaults,
  withLively,
} from '../src/lively.ts'
import { urbanDefaults, exclusions } from '../src/urban.ts'
import { reasons } from '../src/reasons.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { gunzipSync } from 'node:zlib'
import { readFileSync } from 'node:fs'
import { latLngToCell, cellToBoundary } from 'h3-js'
import {
  calculate,
  airportDefaults,
  airportMask,
  stateMask,
  defaults,
  grade,
  setsApart,
  contributions,
  layerCount,
  livelyLayer,
  townMiles,
  displayOrder,
  distanceLayers,
  credit,
  enoughVenues,
  names,
  needCutoffs,
  needFloors,
  rawText,
  hikingLayer,
  startsOff,
  terrainLayer,
  walkCutoff,
  walkabilityLayer,
} from '../src/score.ts'
const data = (name) => readFileSync(new URL('../data/' + name, import.meta.url))
const { count: n, resolution, vertices, scale } = JSON.parse(data('grid.json'))
const grid = gunzipSync(data('grid.bin'))
const ids = new BigUint64Array(grid.buffer, grid.byteOffset, n)
const labels = JSON.parse(data('labels.json'))
const urban = JSON.parse(gunzipSync(data('urban.bin')))
const targets = data('search.bin')
const search = new Int32Array(
  targets.buffer,
  targets.byteOffset,
  labels.cities.length,
)
const lookup = (name, state) =>
  search[labels.cities.findIndex(([city, st]) => city === name && st === state)]
function metrics(name) {
  const b = gunzipSync(data(name))
  assert.equal(b.length, n * layerCount * 4)
  const columns = new Float32Array(b.buffer, b.byteOffset, n * layerCount)
  const rows = new Float32Array(n * layerCount)
  for (let j = 0; j < layerCount; j++)
    for (let i = 0; i < n; i++) rows[i * layerCount + j] = columns[j * n + i]
  return rows
}
const raw = metrics('raw.bin')
const values = metrics('metrics.bin')
const floors = needFloors(raw, values)
test('municipal labels and searches stay in state, including Ludlow and downtown Cincinnati', () => {
  const city = new Uint16Array(grid.buffer, grid.byteOffset + 16 * n, n)
  const county = new Uint16Array(grid.buffer, grid.byteOffset + 18 * n, n)
  assert.equal(resolution, 7)
  for (let i = 0; i < n; i++) {
    if (city[i] !== 0xffff)
      assert.equal(
        labels.cities[city[i] & 0x7fff][1],
        labels.counties[county[i]][1],
      )
  }
  for (let j = 0; j < search.length; j++) {
    const i = search[j]
    if (i >= 0) assert.equal(labels.cities[j][1], labels.counties[county[i]][1])
  }
  const ludlow = lookup('Ludlow', 'KY')
  assert.equal(
    ids[ludlow].toString(16),
    latLngToCell(39.0887486, -84.548476, resolution),
  )
  assert.deepEqual(labels.cities[city[ludlow]], ['Bromley', 'KY'])
  assert.deepEqual(labels.counties[county[ludlow]], ['Kenton County', 'KY'])
  const downtown = ids.indexOf(
    BigInt('0x' + latLngToCell(39.10419685, -84.52234283, resolution)),
  )
  assert.deepEqual(labels.cities[city[downtown]], ['Cincinnati', 'OH'])
  assert.deepEqual(labels.counties[county[downtown]], ['Hamilton County', 'OH'])
  assert.notEqual(ludlow, downtown)
  assert.ok(
    values[ludlow * layerCount + walkabilityLayer] <
      values[downtown * layerCount + walkabilityLayer],
  )
})
test('equal weights, disabled layers, zero weight and inclusive must-have threshold', () => {
  const sample = Float32Array.of(
    ...[0, 0.5, 1, 0.5, 0.5, 0.5, 0.5, 0, 0],
    ...[1, 1, 1, 1, 1, 0, 1, 1, 1],
  )
  const p = defaults()
  p[terrainLayer].on = true
  assert.equal(calculate(floors, sample, p).scores[0], 50)
  p[terrainLayer].required = true
  p[terrainLayer].weight = 0
  const r = calculate(floors, sample, p)
  assert.deepEqual(r.top, [0])
  assert.equal(r.scores[1], -1)
  p[terrainLayer].on = false
  assert.equal(calculate(floors, sample, p).count, 2)
  p.forEach((o) => (o.weight = 0))
  assert.equal(calculate(floors, sample, p).count, 0)
})
test('each H3 center, polygon, and reported extent are consistent', () => {
  const b = grid
  const ids = new BigUint64Array(b.buffer, b.byteOffset, n)
  const xy = new Float32Array(b.buffer, b.byteOffset + 8 * n, 2 * n)
  const cornersBin = gunzipSync(data('corners.bin'))
  const offsets = new Int16Array(
    cornersBin.buffer,
    cornersBin.byteOffset,
    2 * vertices,
  )
  const sizes = new Uint8Array(b.buffer, b.byteOffset + 20 * n, n)
  let start = 0
  for (let i = 0; i < n; i++) {
    if (i) assert.ok(ids[i] > ids[i - 1])
    if (i % 197 === 0) {
      const id = ids[i].toString(16)
      assert.equal(latLngToCell(xy[2 * i + 1], xy[2 * i], resolution), id)
      const corners = cellToBoundary(id, true)
      assert.equal(corners.length - 1, sizes[i])
      for (let j = 0; j < 2 * sizes[i]; j++)
        assert.ok(
          Math.abs(
            corners[j >> 1][j % 2] -
              xy[i * 2 + (j % 2)] -
              offsets[((start + j) >> 1) + (j % 2) * vertices] / scale,
          ) < 0.000003,
        )
    }
    start += sizes[i] * 2
  }
  assert.equal(start, 2 * vertices)
  for (const [x, y] of [
    [-83.05, 42.33],
    [-86.16, 39.77],
    [-100.78, 46.8],
  ])
    assert.ok(ids.includes(BigInt('0x' + latLngToCell(y, x, resolution))))
  for (const [x, y] of [
    [-104.99, 39.74],
    [-79.38, 43.65],
    [-89, 26],
  ])
    assert.ok(!ids.includes(BigInt('0x' + latLngToCell(y, x, resolution))))
})
test('all metrics finite, missing rules and monotone regional ranks', () => {
  for (let j = 0; j < layerCount; j++) {
    const ordered = Array.from({ length: n }, (_, i) => i * layerCount + j)
      .filter((k) => raw[k] >= 0)
      .sort((a, b) => raw[a] - raw[b])
    for (let i = 0; i < ordered.length; i++) {
      const k = ordered[i],
        prev = ordered[i - 1]
      const venues = j === 3 || j === 4
      assert.ok(credit(values[k]) <= 1 && (venues || values[k] >= 0))
      if (!venues && i && raw[prev] !== raw[k])
        assert.ok(
          j < distanceLayers
            ? values[prev] >= values[k]
            : values[prev] <= values[k],
        )
      if (venues) assert.equal(values[k] > 0, raw[k] > 0)
    }
    for (let k = j; k < raw.length; k += layerCount) {
      assert.ok(Number.isFinite(raw[k]))
      if (raw[k] < 0) assert.equal(values[k], 0)
    }
  }
})
test('library and café scores fade with distance, and a must-have needs just one', () => {
  enoughVenues.forEach((enough, k) => {
    const j = distanceLayers + k
    let some = 0
    for (let i = j; i < raw.length; i += layerCount) {
      // Every venue within five miles earns at least 5/8, and none farther does.
      const near = Math.min(enough, raw[i])
      const least = (near * 0.625) / enough
      const most = (near + (enough - near) * 0.625) / enough
      if (credit(values[i]) < least - 0.001 || credit(values[i]) > most + 0.001)
        assert.fail(`layer ${j} at ${i}`)
      if (raw[i] >= 1) some++
    }
    const p = defaults()
    p[j].required = true
    assert.equal(calculate(floors, values, p).count, some)
    assert.equal(needCutoffs(raw, values)[j], 1)
  })
})
test('Top 25 and rounded points agree with independent totals on real data', () => {
  const p = defaults()
  p[2].weight = 5
  p[terrainLayer].on = true
  p[terrainLayer].required = true
  const r = calculate(floors, values, p)
  const all = Array.from({ length: n }, (_, i) => i).filter(
    (i) => values[layerCount * i + terrainLayer] > 0,
  )
  assert.equal(r.count, all.length)
  all.sort((a, b) => r.scores[b] - r.scores[a])
  assert.deepEqual(r.top, all.slice(0, 25))
  for (const i of all) {
    const pts = contributions(values, i, p, r.total, r.scores[i])
    assert.equal(
      Math.round(pts.reduce((a, b) => a + b, 0) * 10),
      Math.round(r.scores[i] * 10),
    )
  }
})
test('hills score by rank within the hilliest quarter of the region', () => {
  const order = Array.from({ length: n }, (_, i) => i).sort(
    (a, b) =>
      raw[a * layerCount + terrainLayer] - raw[b * layerCount + terrainLayer],
  )
  let scoring = 0,
    last = 0
  order.forEach((i, rank) => {
    const value = values[i * layerCount + terrainLayer]
    const expected = Math.max(0, (4 * rank) / (n - 1) - 3)
    // Ties share an average rank, and rounding the stored meters makes a few more,
    // so allow a little either way.
    if (value < last - 0.0001 || Math.abs(value - expected) > 0.001)
      assert.fail(`${i} scores ${value}, not ${expected}`)
    last = value
    if (value > 0) scoring++
  })
  assert.equal(last, 1)
  assert.ok(Math.abs(scoring / n - 0.25) < 0.001)
})
test('full-grid scoring and ranking under 500 ms', () => {
  const p = defaults(),
    samples = []
  for (let i = 0; i < 30; i++) {
    p[i % layerCount].weight = (i + Math.floor(i / layerCount)) % 6
    const a = performance.now()
    calculate(floors, values, p)
    samples.push(performance.now() - a)
  }
  samples.sort((a, b) => a - b)
  console.info(
    'Scoring and ranking median',
    samples[15].toFixed(1),
    'ms, max',
    samples.at(-1).toFixed(1),
    'ms',
  )
  assert.ok(samples.at(-1) < 500)
})

test('EPA walkability uses a fixed scale and an inclusive 10.51 cutoff', () => {
  const p = defaults()
  const j = walkabilityLayer
  assert.equal(layerCount, 9)
  assert.ok(
    p.every(
      (pref, k) =>
        pref.on === !startsOff.includes(k) &&
        pref.weight === 3 &&
        !pref.required,
    ),
  )
  assert.equal(rawText(-1, j), 'No data')
  assert.equal(rawText(12.25, j), '12.25/20')
  assert.equal(rawText(10.509, j), '<10.51/20')
  p.forEach((v, k) => {
    v.on = k === j
  })
  const only = calculate(floors, values, p)
  let eligible = 0,
    covered = 0
  for (let i = 0; i < n; i++) {
    const k = i * layerCount + j
    if (raw[k] >= 0) {
      assert.ok(raw[k] >= 1 && raw[k] <= 20)
      assert.ok(Math.abs(values[k] - (raw[k] - 1) / 19) < 1e-7)
      covered++
    } else assert.equal(values[k], 0)
    if (raw[k] >= 10.51) eligible++
    assert.equal(only.scores[i], Math.fround(values[k] * 100))
  }
  assert.ok(covered >= n * 0.99)
  assert.ok(eligible > 0 && eligible < n)
  p[j].required = true
  const filtered = calculate(floors, values, p)
  assert.equal(filtered.count, eligible)
  for (let i = 0; i < n; i++)
    assert.equal(filtered.scores[i] >= 0, raw[i * layerCount + j] >= 10.51)
  const boundary = new Float32Array(3 * layerCount)
  ;[10.509999, 10.51, 10.510001].forEach((index, i) => {
    boundary[i * layerCount + j] = (index - 1) / 19
  })
  assert.deepEqual(calculate(floors, boundary, p).top, [2, 1])
  p[0].on = true
  p[j].weight = 0
  assert.equal(calculate(floors, values, p).count, eligible)
  p[j].on = false
  assert.equal(calculate(floors, values, p).count, n)
  const quality = JSON.parse(data('quality.json'))
  assert.equal(quality.walkability.coveredHexes, covered)
  assert.equal(quality.walkability.missingHexes, n - covered)
})

test('Hilliard and downtown Columbus have distinct fixed-scale scores', () => {
  const p = defaults()
  p.forEach((pref, j) => (pref.on = j === walkabilityLayer))
  const only = calculate(floors, values, p)
  p[walkabilityLayer].required = true
  const filtered = calculate(floors, values, p)
  for (const [lat, lon, expected, passes] of [
    [40.034718, -83.15779, '53.4', true],
    [39.962, -83.0, '87.6', true],
  ]) {
    const i = ids.indexOf(BigInt('0x' + latLngToCell(lat, lon, resolution)))
    assert.ok(i >= 0)
    assert.equal(only.scores[i].toFixed(1), expected)
    assert.equal(filtered.scores[i] >= 0, passes)
  }
})

test('60+ keeps Columbus and excludes Dublin independently of weight', () => {
  const columbus = lookup('Columbus', 'OH')
  const dublin = lookup('Dublin', 'OH')
  const p = defaults()
  const walk = p[walkabilityLayer]
  assert.equal(walkCutoff(walk), 0)
  const before = calculate(floors, values, p)
  walk.required = true
  assert.equal(walkCutoff(walk), 50.1)
  assert.equal(calculate(floors, values, p).scores[dublin], -1)
  walk.walkMinimum = 60
  const filtered = calculate(floors, values, p)
  assert.equal(filtered.scores[columbus], before.scores[columbus])
  assert.equal(filtered.scores[dublin], -1)
  const eligible = []
  for (let i = 0; i < n; i++) {
    const points = Math.fround(values[i * layerCount + walkabilityLayer] * 100)
    if (Number(points.toFixed(1)) >= 60) eligible.push(i)
  }
  assert.equal(filtered.count, eligible.length)
  eligible.sort((a, b) => before.scores[b] - before.scores[a])
  assert.deepEqual(filtered.top, eligible.slice(0, 25))
  walk.weight = 0
  assert.equal(calculate(floors, values, p).count, eligible.length)
  walk.on = false
  assert.equal(calculate(floors, values, p).count, n)
  walk.on = true
  walk.required = false
  assert.equal(walkCutoff(walk), 0)
  assert.equal(calculate(floors, values, p).count, n)
  walk.required = true
  assert.equal(walkCutoff(walk), 60)
  for (const [i, score] of [
    [columbus, 66.5],
    [dublin, 46.9],
  ]) {
    walk.walkMinimum = score
    assert.ok(calculate(floors, values, p).scores[i] >= 0)
    walk.walkMinimum = Math.round(score * 10 + 1) / 10
    assert.equal(calculate(floors, values, p).scores[i], -1)
  }
})

test('state exclusions use the hex county, stack with walkability and preserve scores', () => {
  const county = new Uint16Array(grid.buffer, grid.byteOffset + 18 * n, n)
  const excluded = new Set(['OH', 'NY'])
  const mask = stateMask(county, labels.counties, excluded)
  const prefs = defaults()
  prefs[walkabilityLayer].required = true
  prefs[walkabilityLayer].walkMinimum = 60
  const original = calculate(floors, values, prefs)
  const filtered = calculate(floors, values, prefs, mask)
  assert.equal(mask[lookup('Ludlow', 'KY')], 0)
  assert.equal(filtered.scores[lookup('Columbus', 'OH')], -1)
  const included = []
  for (let i = 0; i < n; i++) {
    const hidden = excluded.has(labels.counties[county[i]][1])
    assert.equal(filtered.scores[i], hidden ? -1 : original.scores[i])
    if (!hidden && original.scores[i] >= 0) included.push(i)
  }
  assert.equal(filtered.count, included.length)
  assert.deepEqual(
    filtered.top,
    included
      .sort((a, b) => original.scores[b] - original.scores[a])
      .slice(0, 25),
  )
  assert.equal(stateMask(county, labels.counties, new Set()), undefined)
  assert.equal(
    calculate(
      floors,
      values,
      prefs,
      stateMask(
        county,
        labels.counties,
        new Set(labels.counties.map((c) => c[1])),
      ),
    ).count,
    0,
  )
})

test('initial and reset settings exclude no cities', () => {
  const initial = urbanDefaults()
  assert.deepEqual(initial.cities, [])
  assert.equal(initial.mode, 'off')
  assert.equal(exclusions(urban, initial), undefined)
  initial.mode = 'cities'
  assert.equal(exclusions(urban, initial), undefined)
  initial.cities.push(
    labels.cities.findIndex(
      ([name, state]) => name === 'Cincinnati' && state === 'OH',
    ),
  )
  assert.equal(exclusions(urban, initial)[lookup('Covington', 'KY')], 2)
  const reset = urbanDefaults()
  assert.deepEqual(reset.cities, [])
  assert.equal(exclusions(urban, reset), undefined)
})

test('urban exclusions cover neighborhoods across borders while preserving outer towns and rankings', () => {
  const settings = {
    ...urbanDefaults(),
    mode: 'cities',
    cities: ['Asheville, NC', 'Pittsburgh, PA', 'Cincinnati, OH'].map((name) =>
      labels.cities.findIndex((city) => city.join(', ') === name),
    ),
  }
  const mask = exclusions(urban, settings)
  const whole = exclusions(urban, { ...settings, distance: 'whole' })
  for (const [city, state] of [
    ['Asheville', 'NC'],
    ['Biltmore Forest', 'NC'],
    ['Weaverville', 'NC'],
    ['Pittsburgh', 'PA'],
    ['Dormont', 'PA'],
    ['Swissvale', 'PA'],
    ['Cincinnati', 'OH'],
    ['Covington', 'KY'],
    ['Ludlow', 'KY'],
    ['Newport', 'KY'],
  ]) {
    assert.equal(mask[lookup(city, state)], 2, city)
  }
  for (const [city, state] of [
    ['Mason', 'OH'],
    ['Greensburg', 'PA'],
  ]) {
    assert.equal(mask[lookup(city, state)], 0, city)
    assert.equal(whole[lookup(city, state)], 2, city)
  }
  for (const [distance, count] of [
    [3, 391],
    [5, 565],
    [10, 976],
    ['whole', 1529],
  ]) {
    assert.equal(
      exclusions(urban, { ...settings, distance }).filter(Boolean).length,
      count,
    )
  }
  const result = calculate(floors, values, defaults(), mask)
  assert.equal(result.count, n - 976)
  assert.equal(result.top.length, 25)
  assert.ok(result.top.every((i) => !mask[i]))
  const prefs = defaults()
  Object.assign(prefs[walkabilityLayer], { required: true, walkMinimum: 60 })
  const walk = calculate(floors, values, prefs, mask)
  assert.equal(walk.count, 5275)
  assert.ok(walk.scores[lookup('Columbus', 'OH')] >= 0)
  assert.equal(walk.scores[lookup('Dublin', 'OH')], -1)
  const county = new Uint16Array(grid.buffer, grid.byteOffset + 18 * n, n)
  const states = stateMask(county, labels.counties, new Set(['OH']))
  const both = exclusions(urban, settings, states)
  assert.equal(both[lookup('Cincinnati', 'OH')], 3)
  assert.equal(both[lookup('Covington', 'KY')], 2)
  assert.equal(both[lookup('Columbus', 'OH')], 1)
  assert.equal(exclusions(urban, { ...settings, mode: 'off' }, states), states)
  assert.equal(states[lookup('Covington', 'KY')], 0)
  assert.equal(exclusions(urban, { ...settings, cities: [] }), undefined)
  const other = exclusions(urban, {
    ...settings,
    cities: [labels.cities.findIndex((c) => c.join(', ') === 'Columbus, OH')],
  })
  assert.equal(other[lookup('Columbus', 'OH')], 2)
  assert.equal(other[lookup('Covington', 'KY')], 0)
})

test('population thresholds use Census urban totals and cover every qualifying area', () => {
  assert.equal(urban.count, n)
  assert.equal(urban.places.length, search.length)
  for (let j = 0; j < search.length; j++) {
    if (search[j] < 0) assert.equal(urban.places[j], null)
    else assert.ok(urban.places[j][1].includes(search[j]))
  }
  for (const [threshold, count] of [
    [100000, 225],
    [250000, 121],
    [500000, 59],
    [1000000, 32],
  ]) {
    const settings = {
      ...urbanDefaults(),
      mode: 'population',
      threshold,
    }
    const areas = urban.areas.filter((a) => a.population >= threshold)
    assert.equal(areas.length, count)
    const mask = exclusions(urban, settings)
    const whole = exclusions(urban, { ...settings, distance: 'whole' })
    for (const a of areas) {
      assert.ok(a.anchors.length > 0, a.name)
      assert.ok(
        a.anchors.every((j) => mask[search[j]]),
        a.name,
      )
      assert.ok(
        a.hexes.every((i) => whole[i]),
        a.name,
      )
    }
    assert.ok(mask.every((v, i) => !v || whole[i]))
    assert.equal(mask[lookup('Asheville', 'NC')], threshold <= 250000 ? 2 : 0)
    assert.equal(mask[lookup('Covington', 'KY')], 2)
  }
})

const airports = JSON.parse(data('airports.json'))
const airportData = gunzipSync(data('airports.bin'))
const tenths = new Uint16Array(airportData.buffer, airportData.byteOffset, n)
const closest = airportData.subarray(2 * n)
test('nearest FAA passenger hubs include Grand Rapids and exclude Rickenbacker', () => {
  assert.equal(airportData.length, 3 * n)
  assert.equal(airports.find((a) => a.code === 'GRR').hub, 'S')
  assert.ok(!airports.some((a) => a.code === 'LCK'))
  assert.ok(airports.every((a) => ['S', 'M', 'L'].includes(a.hub)))
  assert.equal(airports[closest[lookup('Grand Rapids', 'MI')]].code, 'GRR')
  const lck = ids.indexOf(
    BigInt('0x' + latLngToCell(39.8138, -82.9278, resolution)),
  )
  assert.equal(airports[closest[lck]].code, 'CMH')
  assert.ok(tenths[lck] > 100 && tenths[lck] < 160)
  assert.equal(airports[closest[lookup('Cincinnati', 'OH')]].code, 'CVG')
  const xy = new Float32Array(grid.buffer, grid.byteOffset + 8 * n, 2 * n)
  const rad = Math.PI / 180
  for (let i = 0; i < n; i += 1009) {
    const lon = xy[2 * i],
      lat = xy[2 * i + 1]
    const miles = airports.map(({ xy: [x, y] }) => {
      const h =
        Math.sin(((lat - y) * rad) / 2) ** 2 +
        Math.cos(lat * rad) *
          Math.cos(y * rad) *
          Math.sin(((lon - x) * rad) / 2) ** 2
      return 2 * 3958.7613 * Math.asin(Math.sqrt(h))
    })
    assert.equal(closest[i], miles.indexOf(Math.min(...miles)))
    assert.ok(Math.abs(tenths[i] / 10 - miles[closest[i]]) < 0.051)
  }
})
test('airport radius is optional, inclusive and independent of scores and other filters', () => {
  const radius = { ...airportDefaults(), enabled: true }
  assert.equal(radius.miles, 50)
  assert.equal(airportMask(tenths, airportDefaults()), undefined)
  assert.deepEqual(
    [...airportMask(Uint16Array.of(499, 500, 501), radius)],
    [0, 0, 1],
  )
  const mask = airportMask(tenths, radius)
  const result = calculate(floors, values, defaults(), mask)
  assert.equal(result.count, 261381)
  assert.equal(result.top.length, 25)
  assert.ok(result.top.every((i) => tenths[i] <= 500))
  const full = calculate(floors, values, defaults())
  assert.ok(
    result.scores.every(
      (score, i) => score === (tenths[i] <= 500 ? full.scores[i] : -1),
    ),
  )
  const county = new Uint16Array(grid.buffer, grid.byteOffset + 18 * n, n)
  const states = stateMask(county, labels.counties, new Set(['KY']))
  const cities = exclusions(
    urban,
    {
      ...urbanDefaults(),
      mode: 'cities',
      cities: [
        labels.cities.findIndex((c) => c.join(', ') === 'Grand Rapids, MI'),
      ],
    },
    states,
  )
  const combined = airportMask(tenths, radius, cities)
  assert.equal(combined[lookup('Cincinnati', 'OH')], 0)
  assert.ok(combined[lookup('Covington', 'KY')])
  assert.ok(combined[lookup('Grand Rapids', 'MI')])
  assert.equal(airportMask(tenths, airportDefaults(), cities), cities)
  const prefs = defaults()
  Object.assign(prefs[walkabilityLayer], { required: true, walkMinimum: 60 })
  const ranked = calculate(floors, values, prefs, combined)
  assert.equal(ranked.top.length, 25)
  assert.ok(ranked.top.every((i) => !cities[i] && tenths[i] <= 500))
})

const shoreBytes = gunzipSync(data('water.bin'))
const water = decodeWater(
  shoreBytes.buffer.slice(
    shoreBytes.byteOffset,
    shoreBytes.byteOffset + shoreBytes.byteLength,
  ),
  JSON.parse(data('water.json')),
  n,
)
const nearWater = {
  ...waterDefaults(),
  enabled: true,
  types: ['ocean', 'great', 'inland'],
}
test('shorelines include all five Great Lakes, both coasts and inland lakes irrespective of access or name', () => {
  for (const [city, state, name] of [
    ['Seneca', 'SC', 'Lake Keowee'],
    ['Mooresville', 'NC', 'Lake Norman'],
    ['Gainesville', 'GA', 'Lake Sidney Lanier'],
    ['Six Mile', 'SC', 'Unnamed lake'],
    ['Duluth', 'MN', 'Lake Superior'],
    ['Port Huron', 'MI', 'Lake Huron'],
    ['Chicago', 'IL', 'Lake Michigan'],
    ['Cleveland', 'OH', 'Lake Erie'],
    ['Rochester', 'NY', 'Lake Ontario'],
    ['Myrtle Beach', 'SC', 'Atlantic Ocean'],
    ['Pensacola', 'FL', 'Gulf Coast'],
  ]) {
    const shore = closestShore(water, nearWater, lookup(city, state))
    assert.equal(shore.name, name, city)
    assert.ok(shore.miles <= 10, city)
  }
  // Southern Illinois Power Cooperative owns Lake of Egypt, a private lake.
  const goreville = lookup('Goreville', 'IL')
  const small = { ...nearWater, types: ['inland'], acres: 1000, miles: 5 }
  assert.deepEqual(closestShore(water, small, goreville), {
    name: 'Lake of Egypt',
    miles: 2.2,
  })
  assert.equal(waterMask(water, small)[goreville], 0)
  assert.equal(waterMask(water, { ...small, acres: 5000 })[goreville], 1)
  assert.deepEqual(
    closestShore(water, { ...small, enabled: false }, goreville),
    closestShore(water, nearWater, goreville),
  )
})
test('shoreline radius includes its boundary, matches any selected type and respects inland size', () => {
  assert.deepEqual(waterDefaults(), {
    enabled: false,
    miles: 10,
    acres: 5000,
    types: [],
  })
  assert.equal(waterMask(water, waterDefaults()), undefined)
  const mask = waterMask(water, nearWater)
  assert.equal(mask.filter((x) => !x).length, 176223)
  assert.ok(
    mask.every(
      (v, i) =>
        v ===
        Number(
          Math.min(
            water.ocean.tenths[i],
            water.great.tenths[i],
            water.inland[5000].tenths[i],
          ) > 100,
        ),
    ),
  )
  assert.ok(
    water.inland[5000].tenths.every(
      (v, i) =>
        water.inland[1000].tenths[i] <= v && v <= water.inland[10000].tenths[i],
    ),
  )
  const ohio = lookup('Columbus', 'OH')
  const inland = { ...nearWater, types: ['inland'], acres: 1000 }
  assert.deepEqual(closestShore(water, inland, ohio), {
    name: 'Hoover Reservoir',
    miles: 10,
  })
  assert.equal(waterMask(water, inland)[ohio], 0)
  assert.equal(waterMask(water, { ...inland, miles: 9 })[ohio], 1)
  assert.equal(waterMask(water, inland)[lookup('Chicago', 'IL')], 1)
})
test('bays, sounds and wide rivers put waterfront towns near water', () => {
  const settings = { ...nearWater, types: ['sound'], miles: 3 }
  const mask = waterMask(water, settings)
  for (const [city, state, name] of [
    ['Edenton', 'NC', 'Edenton Bay'],
    ['Washington', 'NC', 'Pamlico River'],
    ['New Bern', 'NC', 'Trent River'],
    ['Hudson', 'NY', 'Hudson River'],
    ['Marietta', 'OH', 'Ohio River'],
  ]) {
    const i = lookup(city, state)
    assert.equal(closestShore(water, settings, i).name, name, city)
    assert.equal(mask[i], 0, city)
  }
  // The French Broad is too narrow at Asheville.
  assert.equal(mask[lookup('Asheville', 'NC')], 1)
})
test('shorelines combine with airport exclusions and preserve rankings by original score', () => {
  const airport = airportMask(tenths, { enabled: true, miles: 50 })
  const original = airport.slice()
  const settings = { ...nearWater, types: ['great', 'ocean'], miles: 5 }
  const combined = waterMask(water, settings, airport)
  assert.deepEqual(airport, original)
  assert.equal(waterMask(water, waterDefaults(), airport), airport)
  const before = calculate(floors, values, defaults(), airport)
  const after = calculate(floors, values, defaults(), combined)
  assert.ok(after.count < before.count)
  assert.equal(after.top.length, 25)
  assert.ok(
    after.top.every(
      (i) => !airport[i] && closestShore(water, settings, i).miles <= 5,
    ),
  )
  assert.ok(
    after.scores.every(
      (score, i) =>
        score ===
        (Math.min(water.great.tenths[i], water.ocean.tenths[i]) <= 50
          ? before.scores[i]
          : -1),
    ),
  )
})
test('Need cutoffs shown in the panel match the places each Need keeps', () => {
  const cutoffs = needCutoffs(raw, values)
  assert.deepEqual(cutoffs.slice(0, distanceLayers), [10, 10, 25])
  for (let j = 0; j < walkabilityLayer; j++) {
    const p = defaults()
    p[j].on = true
    p[j].required = true
    const { scores } = calculate(floors, values, p)
    for (let i = 0; i < n; i++) {
      const value = raw[i * layerCount + j]
      const near =
        j < distanceLayers
          ? value >= 0 && value <= cutoffs[j]
          : value >= cutoffs[j]
      if (near !== scores[i] >= 0) assert.fail(`layer ${j}, hex ${i}`)
    }
  }
})

test('grocer and club distances cover every listed chain and score closer places higher', () => {
  assert.equal(names[0], 'Value grocers')
  assert.equal(names[2], 'Athletic clubs')
  const { chains, layers, venues } = JSON.parse(data('quality.json'))
  assert.equal(layers.length, layerCount)
  assert.deepEqual(Object.keys(chains.valueGrocers).sort(), [
    'ALDI',
    'Lidl',
    "Trader Joe's",
  ])
  for (const chain of ['Life Time', 'Equinox'])
    assert.ok(chains.athleticClubs[chain] > 0, chain)
  Object.values(chains).forEach((counts, j) =>
    assert.equal(
      Object.values(counts).reduce((a, b) => a + b, 0),
      venues[j],
    ),
  )
  const at = (city, state, j) => lookup(city, state) * layerCount + j
  // Batavia, IL is ALDI's US home and Chanhassen, MN is Life Time's.
  assert.ok(raw[at('Batavia', 'IL', 0)] < 5)
  assert.ok(raw[at('Chanhassen', 'MN', 2)] < 5)
  assert.ok(raw[at('New York', 'NY', 2)] < 5)
  assert.equal(rawText(raw[at('Bismarck', 'ND', 2)], 2), '>100 mi')
  assert.ok(
    values[at('Chanhassen', 'MN', 2)] > values[at('St. Cloud', 'MN', 2)],
  )
})

test('the panel lists every layer exactly once', () => {
  assert.deepEqual(
    [...displayOrder].sort((a, b) => a - b),
    names.map((_, j) => j),
  )
})

const townBytes = gunzipSync(data('small-towns.bin'))
const smallTowns = decodeTowns(
  townBytes.buffer.slice(
    townBytes.byteOffset,
    townBytes.byteOffset + townBytes.byteLength,
  ),
  JSON.parse(data('small-towns.json')),
  n,
)
const preset = (key) => presets.find((p) => p.key === key).settings()
const run = ({ prefs, airport, quiet, urban: avoid }) =>
  calculate(
    floors,
    values,
    prefs,
    quietMask(
      smallTowns.density,
      quiet,
      airportMask(tenths, airport, avoid && exclusions(urban, avoid)),
    ),
  )
test('the small town score names a town in reach and is zero everywhere else', () => {
  for (let i = 0; i < n; i++) {
    const k = i * layerCount + livelyLayer
    const town = townNear(smallTowns, i)
    if (town ? !(raw[k] > 0 && town.miles <= townMiles) : raw[k] !== 0)
      assert.fail(`hex ${i}`)
    if (Math.abs(values[k] - raw[k] / 100) > 1e-6) assert.fail(`score ${i}`)
  }
  for (const [city, state] of [
    ['Woodstock', 'NY'],
    ['Black Mountain', 'NC'],
    ['Brattleboro', 'VT'],
    ['Edenton', 'NC'],
    ['Washington', 'NC'],
    ['Beaufort', 'NC'],
  ]) {
    const town = townNear(smallTowns, lookup(city, state))
    assert.equal(town.name, `${city}, ${state}`)
    assert.ok(town.miles < 3 && town.venues >= 5)
  }
  // Cities count too. City size and distance is what keeps them away.
  assert.ok(townNear(smallTowns, lookup('Hoboken', 'NJ')).people > 100000)
  assert.equal(rawText(0, livelyLayer), 'None')
  const p = defaults()
  Object.assign(p[livelyLayer], { on: true, required: true })
  const { scores } = calculate(floors, values, p)
  assert.ok(
    scores.every(
      (score, i) => score >= 0 === raw[i * layerCount + livelyLayer] > 0,
    ),
  )
})
test('custom town limits only ever remove towns, and match checking every town', () => {
  const xy = new Float32Array(grid.buffer, grid.byteOffset + 8 * n, 2 * n)
  const { file } = smallTowns
  const run = (change) =>
    rescore(values, xy, smallTowns, file, { ...townDefaults(), ...change })
  const shipped = (i) => values[i * layerCount + livelyLayer]
  const standard = run({})
  for (let i = 0; i < n; i++)
    if (
      standard.values[i] !== shipped(i) ||
      standard.index[i] !== smallTowns.index[i] ||
      standard.tenths[i] !== smallTowns.tenths[i]
    )
      assert.fail(`standard ${i}`)
  assert.equal(withLively(values), values)
  const radians = Math.PI / 180
  for (const change of [
    { spots: 25 },
    { kinds: ['books'] },
    { spots: 40, kinds: ['books', 'stage'] },
    { spots: 20, kinds: ['music'] },
  ]) {
    const limits = { ...townDefaults(), ...change }
    const fits = file.towns.map(
      ([, , spots, , counts]) =>
        spots >= limits.spots &&
        limits.kinds.every(
          (kind) =>
            spotCounts(file.kinds, counts).find((c) => c.key === kind).spots,
        ),
    )
    const r = run(change)
    let kept = 0,
      moved = 0
    for (let i = 0; i < n; i++) {
      if (r.values[i] > shipped(i)) assert.fail(`raised ${i}`)
      if (r.index[i] === 65535) {
        if (r.values[i] !== 0) assert.fail(`no town ${i}`)
        continue
      }
      if (!fits[r.index[i]] || r.tenths[i] > 10 * townMiles || !r.values[i])
        assert.fail(`town ${i}`)
      kept++
      if (r.index[i] !== smallTowns.index[i]) moved++
    }
    assert.ok(kept > 100 && moved > 0)
    // Check a spread of hexes against every town, without the squares.
    let checked = 0
    for (let i = 0; i < n; i += 997) {
      if (smallTowns.index[i] === 65535 || r.index[i] === smallTowns.index[i])
        continue
      let best = 0
      file.towns.forEach(([, , , , , lng, lat, strength], k) => {
        if (!fits[k]) return
        const h =
          Math.sin(((lat - xy[2 * i + 1]) * radians) / 2) ** 2 +
          Math.cos(lat * radians) *
            Math.cos(xy[2 * i + 1] * radians) *
            Math.sin(((lng - xy[2 * i]) * radians) / 2) ** 2
        const miles = 2 * 3958.7613 * Math.asin(Math.sqrt(h))
        if (miles > townMiles) return
        const past = Math.max(0, miles - 1)
        best = Math.max(
          best,
          (strength *
            (Math.max(0, 1 - past / 9) + Math.max(0, 1 - past / 14))) /
            2,
        )
      })
      const at = best * 1000
      const low = Math.min(Math.floor(at), 999)
      const { curve } = file
      const score = best
        ? curve[low] + (curve[low + 1] - curve[low]) * (at - low)
        : 0
      if (Math.abs(r.values[i] - Math.min(score, shipped(i))) > 0.002)
        assert.fail(`hex ${i}: ${r.values[i]} not ${score}`)
      checked++
    }
    assert.ok(checked > 20, String(checked))
  }
  // Details show the same town and score as the map.
  const start = 400 * 1024
  const part = {
    raw: raw.slice(start * layerCount, (start + 1024) * layerCount),
    values: values.slice(start * layerCount, (start + 1024) * layerCount),
    smallTowns: {
      file,
      index: smallTowns.index.slice(start, start + 1024),
      tenths: smallTowns.tenths.slice(start, start + 1024),
      density: smallTowns.density.slice(start, start + 1024),
    },
  }
  assert.equal(detailsWith(part, start), part)
  const same = detailsWith(part, start, standard)
  assert.deepEqual(same.values, part.values)
  assert.deepEqual(same.smallTowns, part.smallTowns)
  same.raw.forEach((v, k) => assert.ok(Math.abs(v - part.raw[k]) < 1e-4))
})
test('quiet surroundings is optional, inclusive and keeps other exclusions', () => {
  const quiet = { enabled: true, people: 250 }
  const sample = Uint16Array.of(249, 250, 251, 65535)
  assert.equal(quietMask(sample, quietDefaults()), undefined)
  assert.deepEqual([...quietMask(sample, quiet)], [0, 0, 1, 1])
  const before = Uint8Array.of(2, 0, 2, 0)
  assert.deepEqual([...quietMask(sample, quiet, before)], [2, 0, 1, 1])
  assert.deepEqual([...before], [2, 0, 2, 0])
  assert.equal(quietMask(sample, quietDefaults(), before), before)
  assert.ok(densityAt(smallTowns, lookup('Hoboken', 'NJ')) > 10000)
  assert.ok(densityAt(smallTowns, lookup('Woodstock', 'NY')) <= 250)
})
test('Walkable city is the starting point and Mountain town surfaces small towns', () => {
  const start = {
    prefs: startingPrefs(),
    airport: airportDefaults(),
    quiet: quietDefaults(),
  }
  assert.equal(activePreset(start).key, 'city')
  assert.equal(start.prefs[terrainLayer].on, false)
  assert.equal(activePreset(preset('town')).key, 'town')
  start.prefs[0].required = true
  assert.equal(activePreset(start), undefined)
  const custom = preset('town')
  custom.quiet = { enabled: true, people: 250 }
  assert.equal(activePreset(custom), undefined)

  const city = run(preset('city'))
  const town = run(preset('town'))
  assert.equal(city.count, n)
  assert.ok(town.count > 0 && town.count < n / 2)
  // Hold the airport limit still, so this only grows if the scoring loosens.
  const nearer = run({
    ...preset('town'),
    airport: { enabled: true, miles: 75 },
  })
  assert.ok(nearer.count < n / 3)
  assert.ok(town.top.every((i) => tenths[i] <= 1200))
  // The towns themselves stay on the map, not just their outskirts, and cities don't.
  const cities = exclusions(urban, preset('town').urban)
  assert.ok(town.scores.every((score, i) => score < 0 || !cities[i]))
  assert.ok(town.scores[lookup('Hoboken', 'NJ')] < 0)
  for (let i = 0; i < n; i++) {
    const near = townNear(smallTowns, i)
    if (
      near &&
      near.miles <= 1 &&
      tenths[i] <= 1200 &&
      !cities[i] &&
      town.scores[i] < 0
    )
      assert.fail(`${near.name} is hidden`)
  }
  const xy = new Float32Array(grid.buffer, grid.byteOffset + 8 * n, 2 * n)
  // The best hex within about five miles, since a home base can sit outside town.
  const best = ({ scores }, city, state) => {
    const c = lookup(city, state)
    let top = -1
    for (let i = 0; i < n; i++) {
      const y = (xy[2 * i + 1] - xy[2 * c + 1]) * 69
      const x =
        (xy[2 * i] - xy[2 * c]) * 69 * Math.cos((xy[2 * c + 1] * Math.PI) / 180)
      if (x * x + y * y <= 25 && scores[i] > top) top = scores[i]
    }
    return scores.filter((s) => s > top).length + 1
  }
  // An outside list of trail towns, chosen before any were scored. They should
  // stand out as a group, with no town held to a particular rank.
  const { towns } = JSON.parse(
    readFileSync(new URL('trail-towns.json', import.meta.url)),
  )
  const listed = towns
    .map((t) => t.split(', '))
    .filter(([city, state]) => lookup(city, state) >= 0)
  assert.ok(listed.length >= 45)
  const hiking = listed.map(
    ([city, state]) => values[lookup(city, state) * layerCount + hikingLayer],
  )
  assert.ok(hiking.filter((v) => v >= 0.5).length >= listed.length * 0.75)
  const ranks = listed
    .map(([city, state]) => best(town, city, state))
    .sort((a, b) => a - b)
  assert.ok(ranks[listed.length >> 1] <= n / 10)
  // Across the river from Milton, KY, which has no downtown of its own.
  assert.equal(
    townNear(smallTowns, lookup('Madison', 'IN')).name,
    'Madison, IN',
  )
})

const climateBytes = gunzipSync(data('climate.bin'))
const climate = decodeClimate(
  climateBytes.buffer.slice(
    climateBytes.byteOffset,
    climateBytes.byteOffset + climateBytes.byteLength,
  ),
  n,
)
test('climate ratings flag inland flood country and low coasts separately', () => {
  const level = (key, city, state) =>
    riskLevel(climate, key, lookup(city, state))
  // Hit by Helene in 2024, eastern Kentucky in 2022 and Vermont in 2023.
  for (const [city, state] of [
    ['Black Mountain', 'NC'],
    ['Burnsville', 'NC'],
    ['Whitesburg', 'KY'],
    ['Ludlow', 'VT'],
  ]) {
    assert.equal(level('flash', city, state), 'High', city)
    assert.equal(level('seas', city, state), 'Lower', city)
  }
  for (const [city, state] of [
    ['Miami Beach', 'FL'],
    ['Key West', 'FL'],
    ['Galveston', 'TX'],
    ['Houma', 'LA'],
  ]) {
    assert.equal(level('seas', city, state), 'High', city)
    assert.equal(level('flash', city, state), 'Lower', city)
  }
  assert.equal(level('heat', 'Dallas', 'TX'), 'High')
  assert.equal(level('heat', 'Woodstock', 'NY'), 'Lower')
})
test('the climate filter is optional, inclusive and keeps other exclusions', () => {
  const sample = {
    seas: Uint8Array.of(0, 1, 5, 0, 255),
    flash: Uint8Array.of(89, 90, 0, 95, 0),
    heat: Uint8Array.of(0, 0, 0, 0, 0),
  }
  assert.equal(climateMask(sample, climateDefaults()), undefined)
  const high = { avoid: ['seas', 'flash'], from: 'high' }
  assert.deepEqual([...climateMask(sample, high)], [0, 0, 1, 1, 1])
  assert.deepEqual(
    [...climateMask(sample, { ...high, from: 'elevated' })],
    [0, 1, 1, 1, 1],
  )
  assert.deepEqual(missesClimate(sample, high, 3), ['flash'])
  const before = Uint8Array.of(2, 0, 0, 0, 0)
  assert.deepEqual([...climateMask(sample, high, before)], [2, 0, 1, 1, 1])
  assert.deepEqual([...before], [2, 0, 0, 0, 0])
  assert.equal(climateMask(sample, climateDefaults(), before), before)
  const r = calculate(floors, values, defaults(), climateMask(climate, high))
  assert.ok(r.top.every((i) => climate.seas[i] < 5 && climate.flash[i] < 95))
})
test('every hidden hex has a reason and every hex on the map has none', () => {
  const d = { raw, values, airportTenths: tenths, water, smallTowns, climate }
  const prefs = defaults().map((p) => ({ ...p, on: true, required: true }))
  const airport = { enabled: true, miles: 50 }
  const quiet = { enabled: true, people: 1000 }
  const risk = { avoid: ['seas', 'flash', 'heat'], from: 'high' }
  const shore = { ...waterDefaults(), enabled: true, types: ['inland'] }
  const off = {
    prefs: defaults(),
    cutoffs: needCutoffs(raw, values),
    floors,
    nearAvoidedCity: false,
    urban: urbanDefaults(),
    airport: airportDefaults(),
    water: waterDefaults(),
    quiet: quietDefaults(),
    climate: climateDefaults(),
  }
  const cases = [
    [{}, undefined],
    [{ airport }, airportMask(tenths, airport)],
    [{ quiet }, quietMask(smallTowns.density, quiet)],
    [{ climate: risk }, climateMask(climate, risk)],
    [{ water: shore }, waterMask(water, shore)],
    ...prefs.map((p, j) => [
      { prefs: defaults().map((q, k) => (k === j ? p : q)) },
      undefined,
    ]),
  ]
  for (const [change, mask] of cases) {
    const filters = { ...off, ...change }
    const { scores } = calculate(floors, values, filters.prefs, mask)
    for (let i = 0; i < n; i++)
      if (scores[i] < 0 !== reasons(d, filters, i).length > 0)
        assert.fail(`Hex ${i} disagrees for ${JSON.stringify(change)}`)
  }
  // Reasons stack instead of stopping at the first.
  const list = reasons(
    d,
    { ...off, hiddenState: 'New Jersey', nearAvoidedCity: true, quiet },
    lookup('Hoboken', 'NJ'),
  )
  assert.deepEqual(
    list.map((r) => r.title),
    ['States', 'City size and distance', 'Quiet surroundings'],
  )
})

test('grades use fixed cutoffs on the rounded score, and only A to D have plus and minus', () => {
  for (const [score, letter] of [
    [100, 'S'],
    [90, 'S'],
    [89.96, 'S'],
    [89.94, 'A+'],
    [87, 'A+'],
    [86.9, 'A'],
    [83, 'A'],
    [82.9, 'A−'],
    [80, 'A−'],
    [79.9, 'B+'],
    [65, 'C'],
    [57, 'D+'],
    [50, 'D−'],
    [49.9, 'F'],
    [0, 'F'],
  ])
    assert.equal(grade(score), letter, String(score))
})

test('places stand apart on the active layer with the widest clear gap', () => {
  const prefs = defaults().map((p, j) => ({ ...p, on: j < 2 }))
  const row = (...start) => names.map((_, j) => start[j] ?? j / 10)
  assert.deepEqual(
    setsApart([row(0.9, 0.5), row(0.7, 0.75), row(0.8, 0.6)], prefs),
    [{ weaker: 1 }, { stronger: 1 }, {}],
  )
})
