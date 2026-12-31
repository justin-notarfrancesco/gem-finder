import {
  airportDefaults,
  defaults,
  distanceLayers,
  hikingLayer,
  livelyLayer,
  needWithin,
  terrainLayer,
  topWeight,
  walkabilityLayer,
  type Preference,
} from './score.ts'
import { isStandard, type TownSettings } from './lively.ts'
import { quietDefaults, type QuietSettings } from './towns.ts'
import { avoidsCities, urbanDefaults, type UrbanSettings } from './urban.ts'

export type PresetKey = 'metroburb' | 'town' | 'city' | 'trails' | 'suburb'
export type PresetSettings = {
  prefs: Preference[]
  airport: ReturnType<typeof airportDefaults>
  quiet: QuietSettings
  // Only for a preset that needs cities kept away.
  urban?: UrbanSettings
}

// Presets set what matters, the airport radius and the surroundings. States and
// water are personal, so they stay as they are. So are cities to avoid, unless a
// preset needs some and none are chosen.
const only = (layers: number[], most?: number) =>
  defaults().map((p, j) => ({
    ...p,
    on: layers.includes(j),
    weight: j === most ? topWeight : p.weight,
  }))

export const presets: {
  key: PresetKey
  title: string
  note: string
  settings: () => PresetSettings
}[] = [
  {
    key: 'metroburb',
    title: 'Metroburb',
    note: 'Walkable, with shops, coffee and libraries nearby.',
    settings: () => ({
      prefs: defaults(),
      airport: airportDefaults(),
      quiet: quietDefaults(),
    }),
  },
  {
    key: 'town',
    title: 'Mountain town',
    note: 'Hilly places near trails and an indie downtown, away from cities.',
    settings: () => ({
      prefs: defaults().map((p, j) => ({
        ...p,
        on: [3, 4, livelyLayer, terrainLayer, hikingLayer].includes(j),
        required: j === livelyLayer,
      })),
      airport: { enabled: true, miles: 120 },
      // A density limit here would hide the towns themselves.
      quiet: quietDefaults(),
      urban: {
        ...urbanDefaults(),
        mode: 'population',
        threshold: 100000,
        distance: 5,
      },
    }),
  },
  {
    key: 'city',
    title: 'Walkable city',
    note: 'Walkability first, with coffee, libraries and groceries.',
    settings: () => ({
      prefs: only([walkabilityLayer, 4, 3, 0], walkabilityLayer),
      airport: airportDefaults(),
      quiet: quietDefaults(),
    }),
  },
  {
    key: 'trails',
    title: 'Trail country',
    note: 'Trails first, in hilly places with few neighbors.',
    settings: () => ({
      prefs: only([hikingLayer, terrainLayer], hikingLayer),
      airport: airportDefaults(),
      quiet: { enabled: true, people: 250 },
    }),
  },
  {
    key: 'suburb',
    title: 'Quiet and handy',
    note: 'Fewer people, with everyday stops nearby.',
    settings: () => ({
      prefs: only([0, 1, 2, 3]),
      airport: { enabled: true, miles: 50 },
      quiet: { enabled: true, people: 1000 },
    }),
  },
]

// Offered beside the presets, but it has no ready-made results to show.
export const custom = {
  key: 'custom',
  title: 'Custom',
  note: 'Pick what matters to you.',
} as const
export type StartKey = PresetKey | typeof custom.key
export const starts = [...presets, custom]

// Whether two city filters hide the same places.
export const sameCities = (a: UrbanSettings, b?: UrbanSettings) =>
  !!b &&
  a.mode === 'population' &&
  b.mode === 'population' &&
  a.threshold === b.threshold &&
  a.distance === b.distance

// The city filter after picking a preset. Someone's own choice stays, and one that
// came with another preset leaves with it.
export function citiesFor(next: PresetSettings, current: UrbanSettings) {
  const { cities } = current
  if (next.urban)
    return avoidsCities(current) ? current : { ...next.urban, cities }
  return presets.some(({ settings }) => sameCities(current, settings().urban))
    ? { ...urbanDefaults(), cities }
    : current
}

export function activePreset({
  prefs,
  airport,
  quiet,
  urban,
  town,
}: PresetSettings & { town?: TownSettings }) {
  // Presets that use the lively layer use it as it comes.
  if (town && prefs[livelyLayer].on && !isStandard(town)) return undefined
  return presets.find(({ settings }) => {
    const s = settings()
    if (s.urban && !(urban && avoidsCities(urban))) return false
    return (
      prefs.every(
        (p, j) =>
          p.on === s.prefs[j].on &&
          p.required === s.prefs[j].required &&
          (!p.on || p.weight === s.prefs[j].weight) &&
          (!p.required ||
            j >= distanceLayers ||
            needWithin(p, j) === needWithin(s.prefs[j], j)),
      ) &&
      airport.enabled === s.airport.enabled &&
      (!airport.enabled || airport.miles === s.airport.miles) &&
      quiet.enabled === s.quiet.enabled &&
      (!quiet.enabled || quiet.people === s.quiet.people)
    )
  })
}
