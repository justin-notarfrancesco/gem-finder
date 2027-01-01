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
import {
  activePreset,
  citiesFor,
  presets,
  startingPrefs,
  waterFor,
} from '../src/presets.ts'
import { urbanDefaults } from '../src/urban.ts'
import { waterDefaults } from '../src/water.ts'
import {
  calculate,
  defaults,
  livelyLayer,
  terrainLayer,
  topPlaces,
  baseWeight,
  topWeight,
  townScores,
  walkabilityLayer,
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
  c.town = { spots: 25, kinds: ['books', 'music'] }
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
    prefs: startingPrefs().map((p, j) =>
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
test('Lake town brings its own water, which leaves with it', () => {
  const settings = (key) => presets.find((p) => p.key === key).settings()
  const lake = settings('lake')
  const own = { enabled: true, miles: 20, acres: 5000, types: ['ocean'] }
  assert.deepEqual(waterFor(lake, own), lake.water)
  assert.equal(activePreset(lake).key, 'lake')
  for (const water of [
    own,
    waterDefaults(),
    { ...lake.water, miles: 5 },
    { ...lake.water, acres: 5000 },
  ])
    assert.equal(activePreset({ ...lake, water }), undefined)
  assert.deepEqual(waterFor(settings('town'), lake.water), waterDefaults())
  assert.equal(waterFor(settings('town'), own), own)
  // Both presets keep the same cities away, so that filter carries over.
  assert.equal(citiesFor(settings('town'), lake.urban), lake.urban)
})
test('town limits end a preset only while the lively layer is on', () => {
  const town = { ...startingChoices().town, spots: 20 }
  const mountain = presets.find((p) => p.key === 'town').settings()
  assert.equal(activePreset({ ...mountain, town }), undefined)
  assert.equal(activePreset({ ...startingChoices(), town }).key, 'city')
})
test('custom starts with nothing on and no filters, and survives a link', () => {
  const c = trip(blankChoices())
  assert.ok(c.prefs.every((p) => !p.on && !p.required))
  // Walkability counts double only in the preset that asks for it.
  assert.ok(blankChoices().prefs.every((p) => p.weight === baseWeight))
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
// Ranks towns along the equator, where 0.06 degrees is about 4.1 miles. Each town
// lists the hexes it can be scored at, its center first.
function rankTowns(scores, { lngs, on = [0], limit, towns, ...rest }) {
  const prefs = defaults().map((p, j) => ({ ...p, on: on.includes(j) }))
  const hexes = towns.flat()
  const starts = [0]
  for (const list of towns) starts.push(starts.at(-1) + list.length)
  const zeros = hexes.map(() => 0)
  const g = {
    xy: lngs.flatMap((lng) => [lng, 0]),
    downtowns: [],
    spots: { starts, hexes, hills: zeros, walks: zeros, ...rest.spots },
    ...(rest.downtowns && { downtowns: rest.downtowns }),
  }
  const byTown = townScores(Float32Array.from(scores), prefs, g)
  return topPlaces(byTown, prefs, g, limit)
}
test('each town is scored at its best hex, and left out if all are ruled out', () => {
  assert.deepEqual(
    rankTowns([50, -1, 99, 70, 60, -1], {
      lngs: [0, 2, 2.02, 4, 4.02, 6],
      // The center of town 1 is ruled out, but the hex beside it isn't.
      towns: [[0], [1, 2], [4, 3], [5], []],
    }),
    [
      { town: 1, i: 2, score: 99, nearby: [] },
      { town: 2, i: 3, score: 70, nearby: [] },
      { town: 0, i: 0, score: 50, nearby: [] },
    ],
  )
})
test('a busy hex in a quiet town loses to steady walkability', () => {
  const towns = {
    lngs: [0, 0.02, 1],
    towns: [[0, 1], [2]],
    spots: { walks: [0, -0.3, 0] },
  }
  // Averaged with its neighbors, the 90 is worth 60.
  assert.deepEqual(
    rankTowns([65, 90, 80], { ...towns, on: [walkabilityLayer] }),
    [
      { town: 1, i: 2, score: 80, nearby: [] },
      { town: 0, i: 0, score: 65, nearby: [] },
    ],
  )
  assert.equal(rankTowns([65, 90, 80], towns)[0].score, 90)
})
test('averages cover the hexes around each one and skip missing data', () => {
  // The third hex is over three miles from the first, but not the second.
  const xy = [0, 0.03, 0.06, 1, 2].flatMap((lng) => [lng, 0])
  const [some, all] = averagesAround(xy, [
    [2, 4, 90, NaN, 7],
    [1, 1, 1, 1, 1],
  ])
  assert.deepEqual([...some], [3, 32, 47, NaN, 7])
  assert.deepEqual([...all], [1, 1, 1, 1, 1])
})
test('a town gets the hills around it, only while they count', () => {
  const towns = {
    lngs: [0, 1],
    towns: [[0], [1]],
    spots: { hills: [0.3, 0] },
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
    towns: [[0], [1], [2], [3], [4]],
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
    towns: [[0], [1], [2]],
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
