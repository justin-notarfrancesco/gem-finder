import { averagesAround } from '../scripts/around.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  activeFilters,
  blankChoices,
  decode,
  encode,
  startingChoices,
  toSettings,
} from '../src/choices.ts'
import { countImpact } from '../src/impact.ts'
import { activePreset, citiesFor, presets } from '../src/presets.ts'
import { urbanDefaults } from '../src/urban.ts'
import {
  calculate,
  defaults,
  livelyLayer,
  terrainLayer,
  topPlaces,
  topWeight,
  townScores,
} from '../src/score.ts'

const { cities } = JSON.parse(
  readFileSync(new URL('../data/labels.json', import.meta.url)),
)
const states = ['NC', 'NH', 'OH', 'VT']
const names = { NC: 'North Carolina', NH: 'New Hampshire', VT: 'Vermont' }
const trip = (c) =>
  decode(new URLSearchParams(encode(c, cities).toString()), cities, states)
const city = (name) => cities.findIndex((c) => c.join(', ') === name)

function busy() {
  const c = startingChoices()
  c.prefs[0].required = true
  c.prefs[0].miles = 4
  c.prefs[3].on = false
  c.prefs[6].required = true
  c.prefs[6].walkMinimum = 62.5
  c.prefs[8] = { ...c.prefs[8], on: true, weight: topWeight }
  c.states = ['NH', 'VT']
  c.urban = {
    ...c.urban,
    mode: 'cities',
    cities: [city('Cincinnati, OH'), city('St. Louis, MO')],
    distance: 'whole',
  }
  c.airport = { enabled: true, miles: 80 }
  c.water = { enabled: true, miles: 3, acres: 1000, types: ['great', 'inland'] }
  c.quiet = { enabled: true, people: 400 }
  c.climate = { avoid: ['seas', 'heat'], from: 'elevated' }
  c.prefs[7].on = true
  c.town = { spots: 25, kinds: ['books', 'cafes'] }
  return c
}

test('a link restores every setting, and the starting setup needs none', () => {
  assert.equal(encode(startingChoices(), cities).toString(), '')
  const c = busy()
  assert.equal(encode(trip(c), cities).toString(), encode(c, cities).toString())
  const back = trip(c)
  assert.equal(back.prefs[0].miles, 4)
  assert.equal(back.prefs[6].walkMinimum, 62.5)
  assert.equal(back.prefs[8].weight, topWeight)
  for (const key of ['states', 'urban', 'airport', 'water', 'quiet', 'climate', 'town'])
    assert.deepEqual(back[key], c[key], key)
  for (const { key, settings } of presets)
    assert.equal(
      activePreset(trip({ ...startingChoices(), ...settings() })).key,
      key,
    )
})
test('a broken link falls back to safe settings', () => {
  const q = new URLSearchParams(
    'rank=zzz&within=0.999.x&walk=-4&states=ZZ.VT&avoid=Nowhere, XX&airport=9999&water=lava&people=NaN&risks=dragons&spots=9&has=lava',
  )
  assert.deepEqual(decode(q, cities, states), {
    ...startingChoices(),
    prefs: defaults().map((p, j) =>
      j === 6 ? { ...p, walkMinimum: undefined } : p,
    ),
    states: ['VT'],
  })
})
test('Mountain town keeps cities away without replacing a city choice', () => {
  const settings = (key) => presets.find((p) => p.key === key).settings()
  const town = settings('town'),
    off = { ...urbanDefaults(), cities: [3] }
  const set = citiesFor(town, off)
  assert.deepEqual(set, { ...town.urban, cities: [3] })
  assert.equal(activePreset({ ...town, urban: set }).key, 'town')
  assert.equal(activePreset({ ...town, urban: off }), undefined)
  // The next preset turns it off again, but leaves a personal choice alone.
  assert.equal(citiesFor(settings('city'), set).mode, 'off')
  const own = { ...urbanDefaults(), mode: 'population', threshold: 1000000 }
  assert.equal(citiesFor(town, own), own)
  assert.equal(citiesFor(settings('city'), own), own)
})
test('town limits end a preset only while the lively layer is on', () => {
  const town = { ...startingChoices().town, spots: 20 }
  const mountain = presets.find((p) => p.key === 'town').settings()
  assert.equal(activePreset({ ...mountain, town }), undefined)
  assert.equal(activePreset({ ...startingChoices(), town }).key, 'metroburb')
})
test('custom starts with nothing on and no filters, and survives a link', () => {
  const c = trip(blankChoices())
  assert.ok(c.prefs.every((p) => !p.on && !p.required))
  assert.deepEqual(activeFilters(c, cities, names), [])
  assert.equal(activePreset(c), undefined)
})
test('no states means anywhere, and picking some hides the rest', () => {
  const c = startingChoices()
  assert.equal(toSettings(c, states).excluded.size, 0)
  c.states = ['VT']
  assert.deepEqual(
    [...toSettings(c, states).excluded],
    ['NC', 'NH', 'OH'],
  )
})
test('every active filter is listed and can be removed', () => {
  let c = busy()
  const list = activeFilters(c, cities, names)
  assert.deepEqual(
    list.map((f) => f.key),
    [
      'need-0',
      'need-6',
      'states',
      'urban',
      'airport',
      'water',
      'quiet',
      'climate',
    ],
  )
  for (const f of list) c = f.remove(c)
  assert.deepEqual(activeFilters(c, cities, names), [])
  assert.ok(c.prefs[0].on, 'a removed must-have is still a want')
  assert.deepEqual(activeFilters(startingChoices(), cities, names), [])
})
test('impact counts what each filter hides and what only it hides', () => {
  assert.deepEqual(
    countImpact([
      ['states', Uint8Array.of(1, 1, 0, 0)],
      ['quiet', Uint8Array.of(0, 2, 1, 0)],
      ['water', undefined],
    ]),
    { states: { hides: 2, alone: 1 }, quiet: { hides: 2, alone: 1 } },
  )
})
// Ranks towns along the equator, where 0.06 degrees is about 4.1 miles.
function rankTowns(scores, { lngs, on = [0], most, limit, ...towns }) {
  const prefs = defaults().map((p, j) => ({ ...p, on: on.includes(j) }))
  const zeros = towns.centers.map(() => 0)
  const g = {
    xy: lngs.flatMap((lng) => [lng, 0]),
    downtowns: [],
    hills: zeros,
    centerHills: zeros,
    people: zeros,
    ...towns,
  }
  const byTown = townScores(Float32Array.from(scores), prefs, g, most)
  return topPlaces(byTown, prefs, g, limit)
}
test('each town is scored at its center, and left out if that is ruled out', () => {
  assert.deepEqual(
    // Town 1 has a better hex next to its center.
    rankTowns([50, -1, 99, 70], { lngs: [0, 2, 2.02, 4], centers: [0, 1, 3, -1] }),
    [
      { town: 2, i: 3, score: 70, nearby: [] },
      { town: 0, i: 0, score: 50, nearby: [] },
    ],
  )
})
test('a density limit holds towns to the average around them', () => {
  const towns = { lngs: [0, 2, 4], centers: [0, 1, 2], people: [500, 501, 0xffff] }
  assert.deepEqual(rankTowns([50, 90, 80], { ...towns, most: 500 }), [
    { town: 0, i: 0, score: 50, nearby: [] },
  ])
  assert.equal(rankTowns([50, 90, 80], towns).length, 3)
})
test('averages cover the hexes around a town and skip missing data', () => {
  const values = [2, 4, 90, undefined, undefined]
  const xy = [0, 0.03, 0.06, 1, 2].flatMap((lng) => [lng, 0])
  // The third hex is over three miles from the first.
  assert.deepEqual(
    averagesAround(xy, [0, 3, -1], [(i) => values[i], () => 1]),
    [
      [3, 1],
      [undefined, 1],
      [undefined, undefined],
    ],
  )
})
test('a town gets the hills around it, only while they count', () => {
  const towns = {
    lngs: [0, 1],
    centers: [0, 1],
    hills: [0.5, 0.4],
    centerHills: [0.2, 0.4],
  }
  // Half the weight, so 30 points more terrain adds 15.
  const [hilly, flat] = rankTowns([60, 70], { ...towns, on: [0, terrainLayer] })
  assert.equal(hilly.town, 0)
  assert.ok(Math.abs(hilly.score - 75) < 1e-4)
  assert.equal(flat.score, 70)
  assert.deepEqual(
    rankTowns([60, 70], towns).map((p) => p.score),
    [70, 60],
  )
})
test('towns within five miles share an entry, even once the list is full', () => {
  const towns = {
    lngs: [0, 0.06, 0.08, 0.13, 1],
    centers: [0, 1, 2, 3, 4],
  }
  const scores = [90, 80, 70, 60, 50]
  // The third is out of the first's reach, though the second is close to both.
  // The fourth joins the third.
  assert.deepEqual(rankTowns(scores, towns), [
    { town: 0, i: 0, score: 90, nearby: [1] },
    { town: 2, i: 2, score: 70, nearby: [3] },
    { town: 4, i: 4, score: 50, nearby: [] },
  ])
  assert.deepEqual(rankTowns(scores, { ...towns, limit: 1 }), [
    { town: 0, i: 0, score: 90, nearby: [1] },
  ])
})
test('a downtown lists its neighbors at its own score while indie towns count', () => {
  const towns = {
    lngs: [0, 0.04, 0.3],
    centers: [0, 1, 2],
    downtowns: [1],
  }
  assert.deepEqual(rankTowns([90, 70, 80], { ...towns, on: [livelyLayer] }), [
    { town: 2, i: 2, score: 80, nearby: [] },
    { town: 1, i: 1, score: 70, nearby: [0] },
  ])
  assert.deepEqual(rankTowns([90, 70, 80], towns), [
    { town: 0, i: 0, score: 90, nearby: [1] },
    { town: 2, i: 2, score: 80, nearby: [] },
  ])
  // A downtown that is ruled out can't stand for its neighbors.
  assert.deepEqual(rankTowns([90, -1, 80], { ...towns, on: [livelyLayer] }), [
    { town: 0, i: 0, score: 90, nearby: [] },
    { town: 2, i: 2, score: 80, nearby: [] },
  ])
})
test('a preference that matters most counts double', () => {
  const prefs = defaults().map((p, j) => ({ ...p, on: j < 2 }))
  prefs[1].weight = topWeight
  const values = Float32Array.of(1, 0.25, 0, 0, 0, 0, 0, 0, 0)
  assert.equal(calculate([], values, prefs).scores[0], 50)
})
