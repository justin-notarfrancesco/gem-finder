import { activePreset, presets, type PresetKey } from './presets.ts'
import {
  baseWeight,
  layerCount,
  startsOff,
  type airportDefaults,
  type Preference,
} from './score.ts'
import { riskKeys, type ClimateSettings, type RiskKey } from './climate.ts'
import type { QuietSettings } from './towns.ts'
import type { UrbanSettings } from './urban.ts'
import type { LakeSize, WaterSettings } from './water.ts'

export type Settings = {
  prefs: Preference[]
  excluded: Set<string>
  urban: UrbanSettings
  airport: ReturnType<typeof airportDefaults>
  water: WaterSettings
  quiet: QuietSettings
  climate: ClimateSettings
}
export type ColumnFile =
  | 'scores'
  | `preset-${PresetKey}`
  | `layer-${number}`
  | 'urban'
  | 'airport'
  | 'density'
  | `shore-${'ocean' | 'great' | 'sound' | LakeSize}`
  | `climate-${RiskKey}`

export type Plan = {
  // An untouched preset is drawn from ready-made results.
  preset?: PresetKey
  // The starting preferences share one ready-made score, whatever is filtered.
  scored: boolean
  files: ColumnFile[]
}

// Which downloads the current settings need before the map can show them.
export function plan(s: Settings): Plan {
  const { prefs, urban, airport, water, quiet, climate } = s
  const files: ColumnFile[] = []
  if (
    urban.mode === 'population' ||
    (urban.mode === 'cities' && urban.cities.length)
  )
    files.push('urban')
  if (water.enabled)
    for (const type of water.types)
      files.push(`shore-${type === 'inland' ? water.acres : type}`)
  for (const key of riskKeys)
    if (climate.avoid.includes(key)) files.push(`climate-${key}`)
  const preset = activePreset({ prefs, airport, quiet })?.key
  const scored = prefs.every(
    (p, j) =>
      !p.required &&
      p.on === !startsOff.includes(j) &&
      (!p.on || p.weight === baseWeight),
  )
  if (preset && !files.length && !s.excluded.size)
    return {
      preset,
      scored,
      // The first preset opens with the map.
      files: preset === presets[0].key ? [] : [`preset-${preset}`],
    }
  if (airport.enabled) files.push('airport')
  if (quiet.enabled) files.push('density')
  if (scored) files.push('scores')
  else
    for (let j = 0; j < layerCount; j++)
      if (prefs[j].on) files.push(`layer-${j}`)
  return { scored, files }
}
