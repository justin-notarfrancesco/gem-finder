export const lakeSizes = [1000, 5000, 10000] as const
export type LakeSize = (typeof lakeSizes)[number]
export const waterTypes = {
  ocean: 'Atlantic or Gulf coast',
  great: 'Great Lakes',
  sound: 'Bays, sounds & wide rivers',
  inland: 'Lakes & reservoirs',
}
export type WaterType = keyof typeof waterTypes
export type WaterSettings = {
  enabled: boolean
  miles: number
  acres: LakeSize
  types: WaterType[]
}
export const waterDefaults = (): WaterSettings => ({
  enabled: false,
  miles: 10,
  acres: 5000,
  types: [],
})

// Details measure to any shoreline while the filter is off.
const anyShore: WaterSettings = {
  ...waterDefaults(),
  types: ['ocean', 'great', 'sound', 'inland'],
}

type Distances = { tenths: ArrayLike<number> }
type Shore = Distances & { ids: ArrayLike<number> }
type Shores<T> = {
  ocean: T
  great: T
  sound: T
  inland: Record<LakeSize, T>
}
export type WaterData = Shores<Shore> & { names: string[] }
// The filter only needs distances. Names come with a hex's details.
export type WaterDistances = Shores<Distances>

// Each pair of columns stores distance in tenths of a mile, then name index.
export function decodeWater(
  buffer: ArrayBuffer,
  names: string[],
  n: number,
): WaterData {
  if (buffer.byteLength !== n * 24 || !names.length)
    throw Error('Shoreline data mismatch')
  function shore(pair: number): Shore {
    return {
      tenths: new Uint16Array(buffer, 4 * pair * n, n),
      ids: new Uint16Array(buffer, (4 * pair + 2) * n, n),
    }
  }
  return {
    names,
    ocean: shore(0),
    great: shore(1),
    inland: { 1000: shore(2), 5000: shore(3), 10000: shore(4) },
    sound: shore(5),
  }
}

function selectedShores<T>(data: Shores<T>, settings: WaterSettings) {
  return settings.types.map((type) =>
    type === 'inland' ? data.inland[settings.acres] : data[type],
  )
}

export function closestShore(
  data: WaterData,
  settings: WaterSettings,
  i: number,
) {
  const shores = selectedShores(data, settings.enabled ? settings : anyShore)
  const best = shores.reduce((a, b) => (a.tenths[i] <= b.tenths[i] ? a : b))
  return { name: data.names[best.ids[i]], miles: best.tenths[i] / 10 }
}

export function waterMask(
  data: WaterDistances,
  settings: WaterSettings,
  excluded?: Uint8Array,
) {
  if (!settings.enabled) return excluded
  const limit = settings.miles * 10
  const shores = selectedShores(data, settings)
  const mask =
    excluded?.slice() ?? new Uint8Array((shores[0] ?? data.ocean).tenths.length)
  outer: for (let i = 0; i < mask.length; i++) {
    for (let j = 0; j < shores.length; j++) {
      if (shores[j].tenths[i] <= limit) continue outer
    }
    mask[i] = 1
  }
  return mask
}
