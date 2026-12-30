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

export type PresetKey = 'metroburb' | 'town' | 'city' | 'trails' | 'suburb'
export type PresetSettings = {
  prefs: Preference[]
  airport: ReturnType<typeof airportDefaults>
  quiet: QuietSettings
}

// Presets set what matters, the airport radius and the surroundings. States,
// cities to avoid and water are personal, so they stay as they are.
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
    note: 'Walkable streets close to shops, clubs, coffee and libraries, with some hills.',
    settings: () => ({
      prefs: defaults(),
      airport: airportDefaults(),
      quiet: quietDefaults(),
    }),
  },
  {
    key: 'town',
    title: 'Mountain town',
    note: 'Hilly places near trails, coffee and libraries, in or a short drive from a lively, independent downtown.',
    settings: () => ({
      prefs: defaults().map((p, j) => ({
        ...p,
        on: [3, 4, livelyLayer, terrainLayer, hikingLayer].includes(j),
        required: j === livelyLayer,
      })),
      airport: { enabled: true, miles: 120 },
      // A density limit here would hide the towns themselves.
      quiet: quietDefaults(),
    }),
  },
  {
    key: 'city',
    title: 'Walkable city',
    note: 'Walkability counts double, with coffee, libraries and groceries close by.',
    settings: () => ({
      prefs: only([walkabilityLayer, 4, 3, 0], walkabilityLayer),
      airport: airportDefaults(),
      quiet: quietDefaults(),
    }),
  },
  {
    key: 'trails',
    title: 'Trail country',
    note: 'Hiking access counts double, in hilly places with few neighbors.',
    settings: () => ({
      prefs: only([hikingLayer, terrainLayer], hikingLayer),
      airport: airportDefaults(),
      quiet: { enabled: true, people: 250 },
    }),
  },
  {
    key: 'suburb',
    title: 'Quiet and handy',
    note: 'Lower-density places with groceries, Target, a gym and a library nearby.',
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
  note: 'Start with everything off and no filters, then choose what matters to you.',
} as const
export type StartKey = PresetKey | typeof custom.key
export const starts = [...presets, custom]

export function activePreset({
  prefs,
  airport,
  quiet,
  town,
}: PresetSettings & { town?: TownSettings }) {
  // Presets that use the lively layer use it as it comes.
  if (town && prefs[livelyLayer].on && !isStandard(town)) return undefined
  return presets.find(({ settings }) => {
    const s = settings()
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
