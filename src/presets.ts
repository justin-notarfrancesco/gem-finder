import {
  airportDefaults,
  defaults,
  hikingLayer,
  livelyLayer,
  terrainLayer,
  type Preference,
} from './score.ts'
import { quietDefaults, type QuietSettings } from './towns.ts'

export type PresetKey = 'metroburb' | 'town'
export type PresetSettings = {
  prefs: Preference[]
  airport: ReturnType<typeof airportDefaults>
  quiet: QuietSettings
}

// Presets set what matters, the airport radius and the surroundings. States,
// cities to avoid and water are personal, so they stay as they are.
export const presets: {
  key: PresetKey
  title: string
  note: string
  settings: () => PresetSettings
}[] = [
  {
    key: 'metroburb',
    title: 'Metroburb',
    note: 'Close to shops, clubs, coffee and libraries, with walkable streets.',
    settings: () => ({
      prefs: defaults(),
      airport: airportDefaults(),
      quiet: quietDefaults(),
    }),
  },
  {
    key: 'town',
    title: 'Small-town gem',
    note: 'Quiet, hilly places near trails, a short drive from a lively, independent downtown.',
    settings: () => ({
      prefs: defaults().map((p, j) => ({
        ...p,
        on: [livelyLayer, terrainLayer, hikingLayer].includes(j),
        required: j === livelyLayer,
      })),
      airport: { enabled: true, miles: 120 },
      quiet: { ...quietDefaults(), enabled: true },
    }),
  },
]

export function activePreset({ prefs, airport, quiet }: PresetSettings) {
  return presets.find(({ settings }) => {
    const s = settings()
    return (
      prefs.every(
        (p, j) => p.on === s.prefs[j].on && p.required === s.prefs[j].required,
      ) &&
      airport.enabled === s.airport.enabled &&
      (!airport.enabled || airport.miles === s.airport.miles) &&
      quiet.enabled === s.quiet.enabled &&
      (!quiet.enabled || quiet.people === s.quiet.people)
    )
  })
}
