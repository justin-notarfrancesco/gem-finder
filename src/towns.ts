// The small town behind each hex's lively score, and how many people live around the hex.
export type SmallTowns = {
  // Name, state and independent venues within three quarters of a mile of the center.
  names: [string, string, number][]
  index: Uint16Array
  tenths: Uint16Array
  density: Uint16Array
}
const none = 0xffff

export function decodeTowns(
  buffer: ArrayBuffer,
  names: SmallTowns['names'],
  n: number,
): SmallTowns {
  if (buffer.byteLength !== 6 * n || !names.length)
    throw Error('Small town data mismatch')
  return {
    names,
    index: new Uint16Array(buffer, 0, n),
    tenths: new Uint16Array(buffer, 2 * n, n),
    density: new Uint16Array(buffer, 4 * n, n),
  }
}

export function townNear(towns: SmallTowns, i: number) {
  if (towns.index[i] === none) return undefined
  const [name, state, venues] = towns.names[towns.index[i]]
  return { name: `${name}, ${state}`, venues, miles: towns.tenths[i] / 10 }
}

// Residents per square mile, or undefined where the Census data has a gap.
export function densityAt(towns: SmallTowns, i: number) {
  return towns.density[i] === none ? undefined : towns.density[i]
}

export const quietDefaults = () => ({ enabled: false, people: 250 })
export type QuietSettings = ReturnType<typeof quietDefaults>

// Hexes without population data can't be shown to be quiet, so the filter hides them.
export function quietMask(
  density: ArrayLike<number>,
  quiet: QuietSettings,
  excluded?: Uint8Array,
) {
  if (!quiet.enabled) return excluded
  const mask = excluded?.slice() ?? new Uint8Array(density.length)
  for (let i = 0; i < density.length; i++) {
    if (density[i] > quiet.people) mask[i] = 1
  }
  return mask
}
