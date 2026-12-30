// The parts of the lively small town score that people can change. Each one only
// narrows which towns count, so a hex never scores higher than it does by default.
import { layerCount, livelyLayer, milesApart, townMiles } from './score.ts'
import { none, type SmallTowns, type TownFile } from './towns.ts'

// What each choice covers, by the kinds scripts/towns.py counts.
export const spotKinds = {
  books: ['Bookstores', ['books']],
  music: ['Music', ['music', 'music venue']],
  art: ['Galleries and arts', ['gallery', 'arts center']],
  stage: ['Theater and film', ['theater', 'cinema']],
  museums: ['Museums', ['museum']],
  crafts: ['Crafts and antiques', ['crafts', 'antiques']],
  drinks: ['Breweries and wineries', ['maker']],
  markets: ['Markets and food shops', ['market', 'food shop']],
  cafes: ['Cafés', ['café']],
  gifts: ['Gift shops', ['gifts']],
} as const satisfies Record<string, readonly [string, readonly string[]]>
export type SpotKind = keyof typeof spotKinds
export const spotKeys = Object.keys(spotKinds) as SpotKind[]

// The loosest settings match the limits in scripts/towns.py.
export const mostResidents = 100000
export const fewestSpots = 10
export type TownSettings = {
  // The most residents within seven miles of the town's center.
  people: number
  miles: number
  // The fewest independent spots within three quarters of a mile of the center.
  spots: number
  // A town needs at least one of each.
  kinds: SpotKind[]
}
export const townDefaults = (): TownSettings => ({
  people: mostResidents,
  miles: townMiles,
  spots: fewestSpots,
  kinds: [],
})
export const isStandard = (s: TownSettings) =>
  s.people === mostResidents &&
  s.miles === townMiles &&
  s.spots === fewestSpots &&
  !s.kinds.length

// How many spots of each choice a town has.
export function spotCounts(kinds: string[], counts: number[]) {
  return spotKeys.map((key) => {
    const covered: readonly string[] = spotKinds[key][1]
    const spots = counts.reduce(
      (sum, v, k) => (covered.includes(kinds[k]) ? sum + v : sum),
      0,
    )
    return { key, spots }
  })
}

// Full credit within a mile, then the average of straight lines to zero at each
// distance. Keep in step with scripts/towns.py.
const fades = [10, townMiles]
function fade(miles: number) {
  const past = Math.max(0, miles - 1)
  return (
    fades.reduce((sum, end) => sum + Math.max(0, 1 - past / (end - 1)), 0) /
    fades.length
  )
}
// A strength faded by distance becomes a score by averaging in its percentile,
// which the curve holds at even steps.
function convert(curve: number[], value: number) {
  const at = value * (curve.length - 1)
  const k = Math.min(Math.floor(at), curve.length - 2)
  return curve[k] + (curve[k + 1] - curve[k]) * (at - k)
}

// The score, town and distance for every hex under someone's own settings.
export type Lively = {
  values: Float32Array
  index: Uint16Array
  tenths: Uint16Array
}
// Hex centers in quarter-degree squares, so each town only checks those nearby.
const perDegree = 4
export function rescore(
  // Every layer's score by hex, with the lively one as shipped.
  values: Float32Array,
  xy: ArrayLike<number>,
  best: { index: ArrayLike<number>; tenths: ArrayLike<number> },
  { towns, kinds, curve }: TownFile,
  s: TownSettings,
): Lively {
  const n = best.index.length
  const out = {
    values: new Float32Array(n),
    index: new Uint16Array(n).fill(none),
    tenths: new Uint16Array(n).fill(none),
  }
  const counts = Uint8Array.from(towns, ([, , spots, people, byKind]) =>
    Number(
      people <= s.people &&
        spots >= s.spots &&
        spotCounts(kinds, byKind).every(
          ({ key, spots }) => spots > 0 || !s.kinds.includes(key),
        ),
    ),
  )
  const squares = new Map<number, number[]>()
  const square = (x: number, y: number) => y * 10000 + x
  const cell = (degrees: number) => Math.floor((degrees + 180) * perDegree)
  for (let i = 0; i < n; i++) {
    const town = best.index[i]
    if (town === none) continue
    // Where the best town still counts, the shipped score stands exactly.
    if (counts[town] && best.tenths[i] <= 10 * s.miles) {
      out.values[i] = values[i * layerCount + livelyLayer]
      out.index[i] = town
      out.tenths[i] = best.tenths[i]
      continue
    }
    const key = square(cell(xy[2 * i]), cell(xy[2 * i + 1]))
    const list = squares.get(key)
    if (list) list.push(i)
    else squares.set(key, [i])
  }
  const found = new Float32Array(n)
  const reach = s.miles / 69 + 0.01
  towns.forEach(([, , , , , lng, lat, strength], k) => {
    if (!counts[k]) return
    const across = reach / Math.cos(((Math.abs(lat) + reach) * Math.PI) / 180)
    for (let y = cell(lat - reach); y <= cell(lat + reach); y++)
      for (let x = cell(lng - across); x <= cell(lng + across); x++)
        for (const i of squares.get(square(x, y)) ?? []) {
          const miles = milesApart(xy[2 * i], xy[2 * i + 1], lng, lat)
          const tenths = Math.round(10 * miles)
          if (tenths > 10 * s.miles) continue
          const value = strength * fade(miles)
          if (value <= found[i]) continue
          found[i] = value
          out.index[i] = k
          out.tenths[i] = tenths
        }
  })
  for (let i = 0; i < n; i++)
    if (found[i])
      out.values[i] = Math.min(
        convert(curve, found[i]),
        values[i * layerCount + livelyLayer],
      )
  return out
}

export function withLively(values: Float32Array, lively?: Lively) {
  if (!lively) return values
  const next = values.slice()
  lively.values.forEach((v, i) => (next[i * layerCount + livelyLayer] = v))
  return next
}

// A details file with the score and town that someone's own settings give.
export function detailsWith<
  D extends { raw: Float32Array; values: Float32Array; smallTowns: SmallTowns },
>(d: D, start: number, lively?: Lively): D {
  if (!lively) return d
  const end = start + d.smallTowns.index.length
  const part = lively.values.subarray(start, end)
  const at = { values: part, index: lively.index.slice(start, end) }
  return {
    ...d,
    values: withLively(d.values, { ...lively, ...at }),
    raw: withLively(d.raw, { ...lively, values: part.map((v) => 100 * v) }),
    smallTowns: {
      ...d.smallTowns,
      index: at.index,
      tenths: lively.tenths.slice(start, end),
    },
  }
}
