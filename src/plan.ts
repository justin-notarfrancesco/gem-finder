import {
  activePreset,
  presets,
  sameCities,
  startingPrefs,
  type PresetKey,
} from './presets.ts'
import {
  layerCount,
  livelyLayer,
  type airportDefaults,
  type Preference,
} from './score.ts'
import { riskKeys, type ClimateSettings, type RiskKey } from './climate.ts'
import { isStandard, type TownSettings } from './lively.ts'
import type { QuietSettings } from './towns.ts'
import { avoidsCities, type UrbanSettings } from './urban.ts'
import type { LakeSize, WaterSettings } from './water.ts'

export type Settings = {
  prefs: Preference[]
  excluded: Set<string>
  urban: UrbanSettings
  airport: ReturnType<typeof airportDefaults>
  water: WaterSettings
  quiet: QuietSettings
  climate: ClimateSettings
  town: TownSettings
}
export type ColumnFile =
  | 'scores'
  | `preset-${PresetKey}`
  | `layer-${number}`
  | 'urban'
  | 'airport'
  | 'density'
  | 'towns'
  | `shore-${'ocean' | 'great' | 'sound' | LakeSize}`
  | `climate-${RiskKey}`

export type Plan = {
  // An untouched preset is drawn from ready-made results.
  preset?: PresetKey
  // The starting preferences share one ready-made score, whatever is filtered.
  scored: boolean
  files: ColumnFile[]
  // What the map can go without at first.
  later: ColumnFile[]
}

// Whether the lively layer is on with someone's own limits.
export const narrowsTowns = ({ prefs, town }: Pick<Settings, 'prefs' | 'town'>) =>
  prefs[livelyLayer].on && !isStandard(town)

// Which downloads the current settings need before the map can show them.
export function plan(s: Settings): Plan {
  const { prefs, urban, airport, water, quiet, climate } = s
  const files: ColumnFile[] = []
  for (const key of riskKeys)
    if (climate.avoid.includes(key)) files.push(`climate-${key}`)
  const preset = activePreset(s)
  const starting = startingPrefs()
  const scored = prefs.every(
    (p, j) =>
      !p.required &&
      p.on === starting[j].on &&
      (!p.on || p.weight === starting[j].weight),
  )
  const { urban: own, water: shore } = preset?.settings() ?? {}
  const usual = own ? sameCities(urban, own) : !avoidsCities(urban)
  // A preset about water is only active with its own water filter.
  const dry = !water.enabled || !!shore
  if (preset && usual && dry && !files.length && !s.excluded.size)
    return {
      preset: preset.key,
      scored,
      // The first preset opens with the map.
      files: preset === presets[0] ? [] : [`preset-${preset.key}`],
      // Details need this to say why a place is hidden.
      later: own ? ['urban'] : [],
    }
  if (water.enabled)
    files.unshift(
      ...water.types.map(
        (type) => `shore-${type === 'inland' ? water.acres : type}` as const,
      ),
    )
  if (avoidsCities(urban)) files.unshift('urban')
  if (airport.enabled) files.push('airport')
  if (quiet.enabled) files.push('density')
  if (scored) files.push('scores')
  else
    for (let j = 0; j < layerCount; j++)
      if (prefs[j].on) files.push(`layer-${j}`)
  if (narrowsTowns(s)) files.push('towns')
  return { scored, files, later: [] }
}
