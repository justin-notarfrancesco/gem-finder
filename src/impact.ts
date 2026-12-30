import { climateMask, type Climate } from './climate.ts'
import type { Settings } from './plan.ts'
import {
  airportMask,
  belowMinimum,
  layerCount,
  stateMask,
  type Preference,
} from './score.ts'
import { quietMask } from './towns.ts'
import { exclusions, type UrbanIndex } from './urban.ts'
import { waterMask, type WaterDistances } from './water.ts'

export type FilterKey =
  | 'states'
  | 'urban'
  | 'airport'
  | 'water'
  | 'quiet'
  | 'climate'
  | `need-${number}`
// How many hexes a filter hides, and how many only that filter hides, which is
// what removing it would bring back.
export type Impact = Partial<Record<FilterKey, { hides: number; alone: number }>>

type Data = {
  floors: number[][]
  values: Float32Array
  county: ArrayLike<number>
  counties: [string, string][]
  urban?: UrbanIndex
  airportTenths?: ArrayLike<number>
  density?: ArrayLike<number>
  water: WaterDistances
  climate: Climate
}

export function needMask(
  floors: number[][],
  values: Float32Array,
  j: number,
  p: Preference,
) {
  const mask = new Uint8Array(values.length / layerCount)
  for (let i = 0; i < mask.length; i++)
    if (belowMinimum(values[i * layerCount + j], floors, j, p)) mask[i] = 1
  return mask
}

export function countImpact(
  masks: [FilterKey, Uint8Array | undefined][],
): Impact {
  const active = masks.filter((m): m is [FilterKey, Uint8Array] => !!m[1])
  if (!active.length) return {}
  const n = active[0][1].length
  const misses = new Uint8Array(n)
  for (const [, mask] of active)
    for (let i = 0; i < n; i++) if (mask[i]) misses[i]++
  const impact: Impact = {}
  for (const [key, mask] of active) {
    let hides = 0,
      alone = 0
    for (let i = 0; i < n; i++)
      if (mask[i]) {
        hides++
        if (misses[i] === 1) alone++
      }
    impact[key] = { hides, alone }
  }
  return impact
}

export const needMasks = (
  floors: number[][],
  values: Float32Array,
  prefs: Preference[],
) =>
  prefs.flatMap((p, j): [FilterKey, Uint8Array][] =>
    p.on && p.required ? [[`need-${j}`, needMask(floors, values, j, p)]] : [],
  )

export function impactOf(d: Data, s: Settings): Impact {
  return countImpact([
    ['states', stateMask(d.county, d.counties, s.excluded)],
    ['urban', d.urban && exclusions(d.urban, s.urban)],
    ['airport', d.airportTenths && airportMask(d.airportTenths, s.airport)],
    ['water', waterMask(d.water, s.water)],
    ['quiet', d.density && quietMask(d.density, s.quiet)],
    ['climate', climateMask(d.climate, s.climate)],
    ...needMasks(d.floors, d.values, s.prefs),
  ])
}
