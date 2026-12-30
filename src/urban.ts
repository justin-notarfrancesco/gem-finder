export type UrbanArea = {
  name: string
  population: number
  anchors: number[]
  hexes: ArrayLike<number>
}
// The first list covers the place itself. Each additional list extends the
// previous distance without duplicating its hexes in the download.
type Place = [
  area: number,
  core: ArrayLike<number>,
  three: ArrayLike<number>,
  five: ArrayLike<number>,
  ten: ArrayLike<number>,
]
export type UrbanIndex = {
  count: number
  areas: UrbanArea[]
  places: (Place | null)[]
}
export type UrbanSettings = {
  mode: 'cities' | 'population' | 'off'
  cities: number[]
  threshold: number
  distance: 3 | 5 | 10 | 'whole'
}
export function urbanDefaults(): UrbanSettings {
  return {
    mode: 'off',
    cities: [],
    threshold: 250000,
    distance: 10,
  }
}

export const avoidsCities = ({ mode, cities }: UrbanSettings) =>
  mode === 'population' || (mode === 'cities' && cities.length > 0)

export function exclusions(
  index: UrbanIndex,
  settings: UrbanSettings,
  states?: Uint8Array,
) {
  if (!avoidsCities(settings)) return states
  const mask = states?.slice() ?? new Uint8Array(index.count)
  const { distance } = settings
  function mark(rows: ArrayLike<number>) {
    for (let k = 0; k < rows.length; k++) mask[rows[k]] |= 2
  }
  function applyCity(j: number) {
    const place = index.places[j]
    if (!place) return
    const [area, core, three, five, ten] = place
    mark(core)
    if (distance === 'whole') {
      if (area >= 0) mark(index.areas[area].hexes)
      return
    }
    mark(three)
    if (distance >= 5) mark(five)
    if (distance === 10) mark(ten)
  }
  if (settings.mode === 'cities') settings.cities.forEach(applyCity)
  else
    for (const area of index.areas) {
      if (area.population < settings.threshold) continue
      // Keep municipal land outside the Census footprint excluded at Full area.
      area.anchors.forEach(applyCity)
    }
  return mask
}
