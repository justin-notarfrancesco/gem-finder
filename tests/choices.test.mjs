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
import { calculate, defaults, topPlaces, topWeight } from '../src/score.ts'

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
test('each town is listed once, with its best hex', () => {
  const near = 0x8000
  assert.deepEqual(
    topPlaces(
      Float32Array.of(50, 90, -1, 70, 95, 60),
      {
        city: [1, 1 | near, 1, 2, 0xffff, 0xffff],
        county: [0, 0, 0, 0, 1, 2],
        xy: [0, 1, 2, 3, 4, 5].flatMap((lng) => [lng, 0]),
        downtowns: [],
      },
    ),
    [
      { i: 4, nearby: [] },
      { i: 1, nearby: [] },
      { i: 3, nearby: [] },
      { i: 5, nearby: [] },
    ],
  )
})
test('towns within five miles share an entry, even once the list is full', () => {
  // At the equator, 0.06 degrees is about 4.1 miles and 0.08 about 5.5.
  const places = (limit) =>
    topPlaces(
      Float32Array.of(90, 80, 70, 60, 50, 50),
      {
        city: [0, 1, 2, 3, 4, 4],
        county: [0, 0, 0, 0, 0, 0],
        xy: [0, 0.06, 0.08, 0.13, 1, 1].flatMap((lng) => [lng, 0]),
        downtowns: [],
      },
      limit,
    )
  // The third is out of the first's reach, though the second is close to both.
  // The fourth joins the third.
  assert.deepEqual(places(), [
    { i: 0, nearby: [1] },
    { i: 2, nearby: [3] },
    { i: 4, nearby: [] },
  ])
  assert.deepEqual(places(1), [{ i: 0, nearby: [1] }])
})
test('towns near a lively downtown share an entry under its name', () => {
  // The downtown is town 2. Town 3 is 6.9 miles away from it, and town 4 has
  // its own downtown even though its best hex is close to town 2.
  assert.deepEqual(
    topPlaces(Float32Array.of(90, 80, 70, 60, 50), {
      city: [0, 1, 2, 3, 4],
      county: [0, 0, 0, 0, 0],
      xy: [0, 0.08, 0.04, 0.14, 0.05].flatMap((lng) => [lng, 0]),
      downtowns: [
        [2, 0.04, 0],
        [4, 1, 0],
      ],
    }),
    [
      { i: 0, downtown: 2, nearby: [0, 1] },
      { i: 3, nearby: [] },
      { i: 4, downtown: 4, nearby: [] },
    ],
  )
})
test('a preference that matters most counts double', () => {
  const prefs = defaults().map((p, j) => ({ ...p, on: j < 2 }))
  prefs[1].weight = topWeight
  const values = Float32Array.of(1, 0.25, 0, 0, 0, 0, 0, 0, 0)
  assert.equal(calculate([], values, prefs).scores[0], 50)
})
