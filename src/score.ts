export type Preference = {
  on: boolean
  weight: number
  required: boolean
  walkMinimum?: number
  // The farthest a distance layer may be when it is a must-have.
  miles?: number
}
export const names = [
  'Value grocers',
  'Target',
  'Athletic clubs',
  'Libraries',
  'Coffee shops',
  'Hilly terrain',
  'Walkability',
  'Lively small town',
  'Hiking access',
]
export const layerCount = names.length
// The first layers measure distance to the nearest location, so lower is better.
export const distanceLayers = 3
// The next two look for venues nearby. These many libraries and coffee shops earn
// full credit, so a town with enough isn't outscored by a city with dozens. Each
// counts fully up to the first distance in venueFade, then fades to nothing at the
// second. Keep both in step with scripts/metrics.py.
export const enoughVenues = [1, 5]
export const venueFade = [2, 10]
export const countsVenues = (j: number) =>
  j >= distanceLayers && j < distanceLayers + enoughVenues.length
// How much of a layer's credit a hex earns, from 0 to 1. A value below zero marks
// venues that are all over five miles away. They earn credit but don't meet a
// must-have.
export const credit = (value: number) => Math.abs(value)
// The farthest a must-have allows for each distance layer, in miles, until
// someone picks their own limit.
export const needMiles = [10, 10, 25]
export const farthestNeed = 50
export const needWithin = (p: Preference, j: number) => p.miles ?? needMiles[j]
export const baseWeight = 3
// A preference that matters most counts double.
export const topWeight = 2 * baseWeight
export const terrainLayer = 5
export const walkabilityLayer = 6
export const livelyLayer = 7
export const hikingLayer = 8
// Layers the starting preferences leave off, because they suit a different search.
export const startsOff = [livelyLayer, hikingLayer]
// The lively score fades to zero this many miles from a town.
export const townMiles = 15
// The panel lists layers in these groups. The data keeps its own order.
export const layerGroups = [
  { title: 'Neighborhood', layers: [7, 8, 5, 6, 4, 3] },
  { title: 'Shopping and fitness', layers: [1, 0, 2] },
]
export const displayOrder = layerGroups.flatMap((group) => group.layers)
export const epaMinimum = 10.51
const defaultWalkThreshold = Math.fround((epaMinimum - 1) / 19)
// Match the one-decimal score shown when walkability is the only weighted layer.
export function walkPoints(value: number) {
  return Math.round(Math.fround(value * 100) * 10) / 10
}
export function walkCutoff(p: Preference) {
  return p.required ? (p.walkMinimum ?? walkPoints(defaultWalkThreshold)) : 0
}
// Closer always scores higher, so each distance limit has a matching score.
// Checking that score means a Need works without downloading any distances.
export function needFloors(raw: Float32Array, values: Float32Array) {
  return needMiles.map((_, j) => {
    // Entry m is the lowest score of any hex within m miles.
    const floor = Array<number>(farthestNeed + 1).fill(Infinity)
    for (let k = j; k < raw.length; k += layerCount) {
      // A negative distance means nothing was found within 100 miles.
      if (raw[k] < 0 || raw[k] > farthestNeed) continue
      const m = Math.ceil(raw[k])
      if (values[k] < floor[m]) floor[m] = values[k]
    }
    for (let m = 1; m <= farthestNeed; m++)
      floor[m] = Math.min(floor[m], floor[m - 1])
    // Nothing is exactly 0 miles away in practice, and JSON can't hold Infinity.
    floor[0] = Math.min(floor[0], 1)
    return floor
  })
}
export function belowMinimum(
  value: number,
  floors: number[][],
  j: number,
  p: Preference,
) {
  if (!p.on || !p.required) return false
  if (j < distanceLayers) return value < floors[j][needWithin(p, j)]
  if (j === livelyLayer || countsVenues(j)) return value <= 0
  if (j !== walkabilityLayer) return value < 0.5
  // Choosing Need alone preserves the original exact EPA preset.
  return p.walkMinimum === undefined
    ? value < defaultWalkThreshold
    : walkPoints(value) < p.walkMinimum
}
// The raw value where each Need cutoff falls: the fixed distance limit,
// or the smallest qualifying count or measurement.
export function needCutoffs(raw: Float32Array, values: Float32Array) {
  return names.map((_, j) => {
    if (j < distanceLayers) return needMiles[j]
    if (j === livelyLayer) return townMiles
    if (countsVenues(j)) return 1
    let cutoff = Infinity
    for (let k = j; k < raw.length; k += layerCount) {
      if (values[k] < 0.5) continue
      if (raw[k] < cutoff) cutoff = raw[k]
    }
    return cutoff
  })
}
// Preferences count equally until one is marked as mattering most.
export const defaults = (): Preference[] =>
  names.map((_, j) => ({
    on: !startsOff.includes(j),
    weight: baseWeight,
    required: false,
  }))
export type Result = {
  scores: Float32Array
  top: number[]
  count: number
  total: number
}
export function stateMask(
  county: ArrayLike<number>,
  counties: [string, string][],
  excluded: Set<string>,
) {
  if (!excluded.size) return undefined
  const skip = Uint8Array.from(counties, ([, code]) =>
    Number(excluded.has(code)),
  )
  return Uint8Array.from(county, (i) => skip[i])
}
export const airportDefaults = () => ({ enabled: false, miles: 50 })

export function airportMask(
  tenths: ArrayLike<number>,
  radius: ReturnType<typeof airportDefaults>,
  excluded?: Uint8Array,
) {
  if (!radius.enabled) return excluded
  const mask = excluded?.slice() ?? new Uint8Array(tenths.length)
  const limit = radius.miles * 10
  for (let i = 0; i < tenths.length; i++) {
    if (tenths[i] > limit) mask[i] = 1
  }
  return mask
}

export function calculate(
  floors: number[][],
  values: Float32Array,
  prefs: Preference[],
  excluded?: Uint8Array,
): Result {
  const n = values.length / layerCount,
    scores = new Float32Array(n)
  const weights = prefs.map((p) => (p.on ? p.weight : 0))
  const total = weights.reduce((a, b) => a + b, 0)
  scores.fill(-1)
  if (total)
    outer: for (let i = 0; i < n; i++) {
      if (excluded?.[i]) continue
      let sum = 0
      for (let j = 0; j < layerCount; j++) {
        const k = layerCount * i + j
        const value = values[k]
        if (belowMinimum(value, floors, j, prefs[j])) continue outer
        sum += weights[j] * credit(value)
      }
      scores[i] = (100 * sum) / total
    }
  return rank(scores, total)
}
// The scores with excluded hexes hidden, for when no preference changed.
export function hide(
  scores: Float32Array,
  total: number,
  excluded?: Uint8Array,
) {
  return rank(
    excluded ? scores.map((v, i) => (excluded[i] ? -1 : v)) : scores,
    total,
  )
}
function rank(scores: Float32Array, total: number): Result {
  const top: number[] = []
  let count = 0
  for (let i = 0; i < scores.length; i++) {
    if (scores[i] < 0) continue
    count++
    if (top.length === 25 && scores[i] <= scores[top[24]]) continue
    let rank = top.length
    while (rank > 0 && scores[i] > scores[top[rank - 1]]) rank--
    top.splice(rank, 0, i)
    if (top.length > 25) top.pop()
  }
  return { scores, top, count, total }
}
// A lively downtown: its Census place, longitude and latitude.
export type Downtown = [number, number, number]
// The best hex in a group of neighboring towns, the lively downtown they share
// if there is one, and the best hex in each other town. Hexes near a town count
// with it.
export type Place = { i: number; downtown?: number; nearby: number[] }
export type Locations = {
  city: ArrayLike<number>
  county: ArrayLike<number>
  xy: ArrayLike<number>
  downtowns: Downtown[]
}
export const placeKey = (city: number, county: number) =>
  city === 0xffff ? 0x10000 + county : city & 0x7fff
// Towns whose best hexes are this close to a lively downtown, or to each other,
// share one entry, so one popular area can't fill the list under several names.
export const groupMiles = 5
// Flat-earth distance, which is accurate at the few miles that matter here.
export function milesApart(
  lng: number,
  lat: number,
  otherLng: number,
  otherLat: number,
) {
  const radians = Math.PI / 180
  const x = (lng - otherLng) * Math.cos(((lat + otherLat) / 2) * radians)
  return Math.hypot(x, lat - otherLat) * radians * 3958.8
}
// The closest item in reach, if any.
function closest<T>(
  items: Iterable<T>,
  point: (item: T) => [number, number],
  [lng, lat]: [number, number],
) {
  let found: T | undefined,
    reach = groupMiles
  for (const item of items) {
    const [x, y] = point(item)
    const away = milesApart(x, y, lng, lat)
    if (away <= reach) {
      found = item
      reach = away
    }
  }
  return found
}
export function topPlaces(
  scores: Float32Array,
  { city, county, xy, downtowns }: Locations,
  limit = 25,
): Place[] {
  const best = new Map<number, number>()
  for (let i = 0; i < scores.length; i++) {
    if (scores[i] < 0) continue
    const key = placeKey(city[i], county[i])
    const top = best.get(key)
    if (top === undefined || scores[i] > scores[top]) best.set(key, i)
  }
  const point = (i: number): [number, number] => [xy[2 * i], xy[2 * i + 1]]
  const own = new Set(downtowns.map(([place]) => place))
  // Downtowns by tenth of a degree north, about seven miles, so each town only
  // checks the few that could be in reach.
  const band = (lat: number) => Math.floor(lat * 10)
  const bands = new Map<number, Downtown[]>()
  for (const d of downtowns) {
    const list = bands.get(band(d[2]))
    if (list) list.push(d)
    else bands.set(band(d[2]), [d])
  }
  const around = (lat: number) =>
    [-1, 0, 1].flatMap((step) => bands.get(band(lat) + step) ?? [])
  const groups: Place[] = []
  const byDowntown = new Map<number, Place>()
  const towns = [...best].sort(
    ([, a], [, b]) => scores[b] - scores[a] || a - b,
  )
  for (const [key, i] of towns) {
    // A town with its own lively downtown stays with it.
    const downtown = own.has(key)
      ? key
      : closest(around(xy[2 * i + 1]), ([, lng, lat]) => [lng, lat], point(i))?.[0]
    const group =
      downtown === undefined
        ? closest(groups, (g) => point(g.i), point(i))
        : byDowntown.get(downtown)
    if (group) {
      if (key !== downtown) group.nearby.push(i)
    } else if (groups.length < limit) {
      const added: Place =
        downtown === undefined
          ? { i, nearby: [] }
          : { i, downtown, nearby: key === downtown ? [] : [i] }
      groups.push(added)
      if (downtown !== undefined) byDowntown.set(downtown, added)
    }
  }
  return groups
}
// Pale pink to deep tourmaline. Lightness falls at every step. The lowest step
// is close to the gray of ruled-out land, a trade for more contrast overall.
export const palette = [
  '#f1e3de',
  '#efd2cf',
  '#ecbbbf',
  '#e59bab',
  '#d97394',
  '#c34c7c',
  '#a02b64',
  '#75164b',
  '#470a31',
]
export const rampAlpha = 235 / 255
// The Gem score as a letter. It grades the rounded score the breakdown shows, so
// the two always agree. S and F stand alone. The rest split into three.
export function grade(score: number) {
  const tenths = Math.round(Number(score.toFixed(1)) * 10)
  if (tenths >= 900) return 'S'
  if (tenths < 500) return 'F'
  const within = tenths % 100
  return (
    'DCBA'[Math.floor(tenths / 100) - 5] +
    (within < 30 ? '−' : within >= 70 ? '+' : '')
  )
}
// The layer where a listed place most beats the list's average, and the one
// where it falls furthest behind. Gaps under this many points are too close to
// mention.
export const clearGap = 5
export type Apart = { stronger?: number; weaker?: number }
export function setsApart(
  // Each listed place's score for each layer.
  rows: ArrayLike<number>[],
  prefs: Preference[],
): Apart[] {
  const on = prefs.flatMap((p, j) => (p.on ? [j] : []))
  const average = on.map(
    (j) => rows.reduce((sum, row) => sum + credit(row[j]), 0) / rows.length,
  )
  return rows.map((row) => {
    const apart: Apart = {}
    let most = clearGap,
      least = -clearGap
    on.forEach((j, k) => {
      const gap = 100 * (credit(row[j]) - average[k])
      if (gap >= most) {
        apart.stronger = j
        most = gap
      }
      if (gap <= least) {
        apart.weaker = j
        least = gap
      }
    })
    return apart
  })
}
export type RGBA = [number, number, number, number]
export const ramp: RGBA[] = Array.from({ length: 1001 }, (_, i) => {
  const p = (i * (palette.length - 1)) / 1000,
    k = Math.min(Math.floor(p), palette.length - 2)
  return [
    ...[1, 3, 5].map((j) => {
      const a = parseInt(palette[k].slice(j, j + 2), 16),
        b = parseInt(palette[k + 1].slice(j, j + 2), 16)
      return Math.round(a + (b - a) * (p - k))
    }),
    255 * rampAlpha,
  ] as RGBA
})
export function rawText(value: number, j: number) {
  if (value < 0) return j < distanceLayers ? '>100 mi' : 'No data'
  if (j < distanceLayers) return value.toFixed(1) + ' mi'
  if (j === terrainLayer) return value.toFixed(1) + ' m'
  if (j === livelyLayer || j === hikingLayer)
    return value > 0 ? value.toFixed(1) + '/100' : 'None'
  if (j === walkabilityLayer) {
    if (value < epaMinimum && Number(value.toFixed(2)) >= epaMinimum)
      return '<' + epaMinimum + '/20'
    return value.toFixed(2) + '/20'
  }
  return String(value)
}

// Distribute tenths left by rounding so the visible point values sum to the visible total.
export function contributions(
  values: Float32Array,
  i: number,
  prefs: Preference[],
  total: number,
  score: number,
) {
  const exact = prefs.map((p, j) =>
    p.on && total
      ? (1000 * p.weight * credit(values[i * layerCount + j])) / total
      : 0,
  )
  const points = exact.map(Math.floor)
  const target =
    score >= 0
      ? Math.round(score * 10)
      : Math.round(exact.reduce((a, b) => a + b, 0))
  const order = exact
    .map((v, k) => ({ k, part: v - points[k] }))
    .sort((a, b) => b.part - a.part)
  const remaining = target - points.reduce((a, b) => a + b, 0)
  for (let k = 0; k < remaining; k++) points[order[k].k]++
  return points.map((v) => v / 10)
}
