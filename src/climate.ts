export type RiskKey = 'seas' | 'flash' | 'heat'
export const riskKeys: RiskKey[] = ['seas', 'flash', 'heat']
export type Climate = Record<RiskKey, ArrayLike<number>>
const none = 0xff

export type Risk = {
  title: string
  short: string
  // The smallest values rated elevated and high.
  elevated: number
  high: number
  text: (value: number) => string
}
export const risks: Record<RiskKey, Risk> = {
  seas: {
    title: 'Rising seas',
    short: 'Seas',
    elevated: 1,
    high: 5,
    text: (v) =>
      v
        ? `${v}% of nearby land could flood by 2100`
        : 'Little or no land at risk by 2100',
  },
  flash: {
    title: 'Flash floods and landslides',
    short: 'Flash floods',
    elevated: 90,
    high: 95,
    text: (v) => `Steeper and rainier than ${v}% of the region`,
  },
  heat: {
    title: 'Extreme heat',
    short: 'Heat',
    elevated: 30,
    high: 60,
    text: (v) =>
      `${v} ${v === 1 ? 'day' : 'days'} a year above 95°F by mid-century`,
  },
}

export function decodeClimate(buffer: ArrayBuffer, n: number): Climate {
  if (buffer.byteLength !== 3 * n) throw Error('Climate data mismatch')
  return {
    seas: new Uint8Array(buffer, 0, n),
    flash: new Uint8Array(buffer, n, n),
    heat: new Uint8Array(buffer, 2 * n, n),
  }
}

export type Level = 'Lower' | 'Elevated' | 'High' | 'No data'
export function riskLevel(climate: Climate, key: RiskKey, i: number): Level {
  const value = climate[key][i]
  if (value === none) return 'No data'
  if (value >= risks[key].high) return 'High'
  return value >= risks[key].elevated ? 'Elevated' : 'Lower'
}

export type ClimateSettings = { avoid: RiskKey[]; from: 'high' | 'elevated' }
export const climateDefaults = (): ClimateSettings => ({
  avoid: [],
  from: 'high',
})

export function missesClimate(
  climate: Climate,
  settings: ClimateSettings,
  i: number,
) {
  return settings.avoid.filter(
    (key) => climate[key][i] >= risks[key][settings.from],
  )
}

// Missing values are the largest, so a hex without data is hidden, not called safe.
export function climateMask(
  climate: Climate,
  { avoid, from }: ClimateSettings,
  excluded?: Uint8Array,
) {
  if (!avoid.length) return excluded
  const mask = excluded?.slice() ?? new Uint8Array(climate[avoid[0]].length)
  for (const key of avoid) {
    const values = climate[key]
    const limit = risks[key][from]
    for (let i = 0; i < values.length; i++) if (values[i] >= limit) mask[i] = 1
  }
  return mask
}
