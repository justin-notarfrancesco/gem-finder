import {
  aroundMiles,
  belowMinimum,
  distanceLayers,
  layerCount,
  hikingLayer,
  livelyLayer,
  names,
  displayOrder,
  needWithin,
  rawText,
  terrainLayer,
  townMiles,
  walkabilityLayer,
  walkCutoff,
  walkPoints,
  type airportDefaults,
  type Preference,
} from './score.ts'
import {
  missesClimate,
  riskLevel,
  risks,
  type Climate,
  type ClimateSettings,
} from './climate.ts'
import { closestShore, type WaterData, type WaterSettings } from './water.ts'
import { densityAt, type QuietSettings, type SmallTowns } from './towns.ts'
import { isStandard, type TownSettings } from './lively.ts'
import type { UrbanSettings } from './urban.ts'

type Data = {
  raw: Float32Array
  values: Float32Array
  airportTenths: Uint16Array
  water: WaterData
  smallTowns: SmallTowns
  climate: Climate
}
export type Filters = {
  prefs: Preference[]
  // The raw value each Need requires, from needCutoffs.
  cutoffs: number[]
  // The score each distance Need requires, from needFloors.
  floors: number[][]
  // The name of the hex's state when the state filter hides it.
  hiddenState?: string
  nearAvoidedCity: boolean
  urban: UrbanSettings
  airport: ReturnType<typeof airportDefaults>
  water: WaterSettings
  quiet: QuietSettings
  climate: ClimateSettings
  town?: TownSettings
}
export type Reason = { title: string; text: string }

function needMiss(
  raw: number,
  value: number,
  j: number,
  p: Preference,
  cutoff: number,
  town?: TownSettings,
) {
  if (raw < 0 && j >= distanceLayers) return 'No data here, and you need it.'
  if (j < distanceLayers)
    return `The nearest is ${raw < 0 ? 'over 100 mi' : rawText(raw, j)} away. You need one within ${needWithin(p, j)} mi.`
  if (j === livelyLayer)
    return town && !isStandard(town)
      ? `None that fits your limits within ${townMiles} mi, and you need one.`
      : `None within ${townMiles} mi, and you need one.`
  if (j === walkabilityLayer)
    return `Scores ${walkPoints(value).toFixed(1)} out of 100. You need at least ${walkCutoff(p)}.`
  if (j === hikingLayer)
    return 'Fewer trails and less public land nearby than half of the region. You need the better half.'
  if (j === terrainLayer)
    return 'Not in the hilliest quarter of the region, and you need it to be.'
  return `${raw || 'None'} within 5 mi. You need at least ${cutoff}.`
}

// Every filter and Need that hides hex i, in the order the panel lists them.
// An empty list means the hex is on the map, or that every preference is off.
export function reasons(d: Data, f: Filters, i: number): Reason[] {
  const list: Reason[] = []
  const add = (title: string, text: string) => list.push({ title, text })
  if (f.hiddenState) add('States', `${f.hiddenState} isn’t one of the states you picked.`)
  if (f.nearAvoidedCity)
    add(
      'City size and distance',
      f.urban.distance === 'whole'
        ? 'In a city you avoid or its suburbs.'
        : `In a city you avoid or its suburbs within ${f.urban.distance} mi.`,
    )
  if (f.water.enabled) {
    const { miles } = closestShore(d.water, f.water, i)
    if (miles > f.water.miles)
      add(
        'Near water',
        `The closest shore you picked is ${miles.toFixed(1)} mi away. Your limit is ${f.water.miles} mi.`,
      )
  }
  const airportMiles = d.airportTenths[i] / 10
  if (f.airport.enabled && airportMiles > f.airport.miles)
    add(
      'Near a major airport',
      `The nearest is ${airportMiles.toFixed(1)} mi away. Your limit is ${f.airport.miles} mi.`,
    )
  const density = densityAt(d.smallTowns, i)
  if (f.quiet.enabled && (density === undefined || density > f.quiet.people))
    add(
      'Quiet surroundings',
      density === undefined
        ? 'No population data here, so it can’t be shown to be quiet.'
        : `${density.toLocaleString('en-US')} people per square mile within ${aroundMiles} miles. Your limit is ${f.quiet.people.toLocaleString('en-US')}.`,
    )
  for (const key of missesClimate(d.climate, f.climate, i)) {
    const level = riskLevel(d.climate, key, i)
    add(
      'Avoid climate risks',
      level === 'No data'
        ? `${risks[key].title}: no data here, so it can’t be called safe.`
        : `${risks[key].title}: ${level.toLowerCase()} risk.`,
    )
  }
  for (const j of displayOrder) {
    const k = i * layerCount + j
    if (belowMinimum(d.values[k], f.floors, j, f.prefs[j]))
      add(
        names[j],
        needMiss(d.raw[k], d.values[k], j, f.prefs[j], f.cutoffs[j], f.town),
      )
  }
  return list
}
