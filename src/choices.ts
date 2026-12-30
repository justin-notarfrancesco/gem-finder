import {
  climateDefaults,
  riskKeys,
  risks,
  type ClimateSettings,
} from './climate.ts'
import type { FilterKey } from './impact.ts'
import {
  fewestSpots,
  mostResidents,
  spotKeys,
  townDefaults,
  type TownSettings,
} from './lively.ts'
import { narrowsTowns, type Settings } from './plan.ts'
import {
  airportDefaults,
  baseWeight,
  defaults,
  distanceLayers,
  farthestNeed,
  livelyLayer,
  names,
  needMiles,
  needWithin,
  topWeight,
  townMiles,
  walkabilityLayer,
  walkCutoff,
  type Preference,
} from './score.ts'
import { quietDefaults, type QuietSettings } from './towns.ts'
import { urbanDefaults, type UrbanSettings } from './urban.ts'
import {
  lakeSizes,
  waterDefaults,
  waterTypes,
  type WaterSettings,
  type WaterType,
} from './water.ts'

// Everything a person can set. No states chosen means anywhere.
export type Choices = {
  prefs: Preference[]
  states: string[]
  urban: UrbanSettings
  airport: ReturnType<typeof airportDefaults>
  water: WaterSettings
  quiet: QuietSettings
  climate: ClimateSettings
  town: TownSettings
}
export const startingChoices = (): Choices => ({
  prefs: defaults(),
  states: [],
  urban: urbanDefaults(),
  airport: airportDefaults(),
  water: waterDefaults(),
  quiet: quietDefaults(),
  climate: climateDefaults(),
  town: townDefaults(),
})

export const blankChoices = (): Choices => ({
  ...startingChoices(),
  prefs: defaults().map((p) => ({ ...p, on: false })),
})

export function toSettings({ states, ...rest }: Choices, all: string[]): Settings {
  return {
    ...rest,
    excluded: new Set(
      states.length ? all.filter((code) => !states.includes(code)) : [],
    ),
  }
}

export type ActiveFilter = {
  key: FilterKey
  label: string
  remove: (c: Choices) => Choices
}
type City = [string, string]
const size = (v: number) => (v === 1000000 ? '1M+' : v / 1000 + 'k+')

// One entry for everything that hides places, in the order the panel lists them.
export function activeFilters(
  c: Choices,
  cities: City[],
  stateNames: Record<string, string>,
): ActiveFilter[] {
  const list: ActiveFilter[] = []
  c.prefs.forEach((p, j) => {
    if (!p.on || !p.required) return
    const limit =
      j < distanceLayers
        ? ` within ${needWithin(p, j)} mi`
        : j === walkabilityLayer
          ? ` ${walkCutoff(p)}+`
          : j === livelyLayer && narrowsTowns(c)
            ? ' within your limits'
            : ''
    list.push({
      key: `need-${j}`,
      label: `Must have: ${names[j].toLowerCase().replace('target', 'Target')}${limit}`,
      remove: (v) => ({
        ...v,
        prefs: v.prefs.map((q, k) => (k === j ? { ...q, required: false } : q)),
      }),
    })
  })
  if (c.states.length)
    list.push({
      key: 'states',
      label:
        c.states.length > 2
          ? `${c.states.length} states`
          : c.states.map((code) => stateNames[code]).join(', '),
      remove: (v) => ({ ...v, states: [] }),
    })
  const { mode, cities: avoided, threshold } = c.urban
  if (mode === 'population' || (mode === 'cities' && avoided.length))
    list.push({
      key: 'urban',
      label:
        mode === 'population'
          ? `Away from cities of ${size(threshold)}`
          : avoided.length === 1
            ? `Away from ${cities[avoided[0]].join(', ')}`
            : `Away from ${avoided.length} cities`,
      remove: (v) => ({ ...v, urban: { ...v.urban, mode: 'off' } }),
    })
  if (c.airport.enabled)
    list.push({
      key: 'airport',
      label: `Airport within ${c.airport.miles} mi`,
      remove: (v) => ({ ...v, airport: { ...v.airport, enabled: false } }),
    })
  if (c.water.enabled)
    list.push({
      key: 'water',
      label: `Water within ${c.water.miles} mi`,
      remove: (v) => ({
        ...v,
        water: { ...v.water, enabled: false, types: [] },
      }),
    })
  if (c.quiet.enabled)
    list.push({
      key: 'quiet',
      label: `Up to ${c.quiet.people.toLocaleString('en-US')} people per sq mi`,
      remove: (v) => ({ ...v, quiet: { ...v.quiet, enabled: false } }),
    })
  if (c.climate.avoid.length)
    list.push({
      key: 'climate',
      label:
        'Avoid ' +
        c.climate.avoid.map((k) => risks[k].title.toLowerCase()).join(', '),
      remove: (v) => ({ ...v, climate: { ...v.climate, avoid: [] } }),
    })
  return list
}

// The link holds only what differs from the starting setup. Preferences are one
// letter each: off, want or must have, in capitals when they count double.
const letter = (p: Preference) => {
  if (!p.on) return 'o'
  const l = p.required ? 'm' : 'w'
  return p.weight === topWeight ? l.toUpperCase() : l
}
const letters = (prefs: Preference[]) => prefs.map(letter).join('')

export function encode(c: Choices, cities: City[]) {
  const q = new URLSearchParams()
  const prefs = letters(c.prefs)
  if (prefs !== letters(defaults())) q.set('rank', prefs)
  const near = c.prefs.slice(0, distanceLayers)
  if (near.some((p, j) => p.required && needWithin(p, j) !== needMiles[j]))
    q.set('within', near.map(needWithin).join('.'))
  const walk = c.prefs[walkabilityLayer]
  if (walk.on && walk.required && walk.walkMinimum !== undefined)
    q.set('walk', String(walk.walkMinimum))
  if (narrowsTowns(c)) {
    const { people, miles, spots, kinds } = c.town
    q.set('town', [people, miles, spots].join('.'))
    if (kinds.length) q.set('has', kinds.join('.'))
  }
  if (c.states.length) q.set('states', c.states.join('.'))
  const { mode, threshold, distance } = c.urban
  if (mode === 'population') q.set('avoid', String(threshold))
  if (mode === 'cities' && c.urban.cities.length)
    q.set('avoid', c.urban.cities.map((j) => cities[j].join(', ')).join('|'))
  if (q.has('avoid')) q.set('by', String(distance))
  if (c.airport.enabled) q.set('airport', String(c.airport.miles))
  if (c.water.enabled) {
    q.set('water', c.water.types.join('.'))
    q.set('shore', String(c.water.miles))
    if (c.water.types.includes('inland')) q.set('acres', String(c.water.acres))
  }
  if (c.quiet.enabled) q.set('people', String(c.quiet.people))
  if (c.climate.avoid.length) {
    q.set('risks', c.climate.avoid.join('.'))
    if (c.climate.from !== 'high') q.set('from', c.climate.from)
  }
  return q
}

// Links can be edited or out of date, so anything unknown is ignored.
export function decode(q: URLSearchParams, cities: City[], all: string[]) {
  const c = startingChoices()
  const number = (key: string, min: number, max: number) => {
    const v = Number(q.get(key) || NaN)
    return v >= min && v <= max ? v : undefined
  }
  const list = (key: string) => (q.get(key) ?? '').split('.')
  const prefs = q.get('rank') ?? ''
  if (prefs.length === names.length && /^[owmWM]+$/.test(prefs))
    c.prefs = c.prefs.map((p, j) => ({
      ...p,
      on: prefs[j] !== 'o',
      required: /m/i.test(prefs[j]),
      weight: /[WM]/.test(prefs[j]) ? topWeight : baseWeight,
    }))
  list('within').forEach((text, j) => {
    const miles = Number(text)
    if (
      j < distanceLayers &&
      Number.isInteger(miles) &&
      miles >= 1 &&
      miles <= farthestNeed
    )
      c.prefs[j].miles = miles
  })
  c.prefs[walkabilityLayer].walkMinimum = number('walk', 0.1, 100)
  const [size, miles, spots] = list('town').map(Number)
  const within = (v: number, min: number, max: number, fallback: number) =>
    Number.isInteger(v) && v >= min && v <= max ? v : fallback
  c.town = {
    people: within(size || NaN, 5000, mostResidents, mostResidents),
    miles: within(miles, 1, townMiles, townMiles),
    spots: within(spots, fewestSpots, 100, fewestSpots),
    kinds: spotKeys.filter((key) => list('has').includes(key)),
  }
  c.states = all.filter((code) => list('states').includes(code))
  const avoid = q.get('avoid')
  if (avoid) {
    const by = q.get('by')
    c.urban.distance =
      by === 'whole' ? by : ([3, 5, 10] as const).find((v) => v === +by!) ?? 10
    const people = [100000, 250000, 500000, 1000000].find((v) => v === +avoid)
    if (people) Object.assign(c.urban, { mode: 'population', threshold: people })
    else {
      const wanted = avoid.split('|')
      const found = wanted
        .map((name) => cities.findIndex((city) => city.join(', ') === name))
        .filter((j) => j >= 0)
      if (found.length) Object.assign(c.urban, { mode: 'cities', cities: found })
    }
  }
  const airport = number('airport', 5, 150)
  if (airport) c.airport = { enabled: true, miles: airport }
  const types = (Object.keys(waterTypes) as WaterType[]).filter((t) =>
    list('water').includes(t),
  )
  if (types.length)
    c.water = {
      enabled: true,
      types,
      miles: number('shore', 1, 50) ?? c.water.miles,
      acres: lakeSizes.find((v) => v === +q.get('acres')!) ?? c.water.acres,
    }
  const people = number('people', 50, 1000)
  if (people) c.quiet = { enabled: true, people }
  c.climate = {
    avoid: riskKeys.filter((key) => list('risks').includes(key)),
    from: q.get('from') === 'elevated' ? 'elevated' : 'high',
  }
  return c
}
