// Averages a measurement over the hexes around each town, because one hex says
// little about a town's surroundings. A town often sits on flat ground below its
// hills, and an airfield can look quiet in the middle of a city.
import { aroundMiles, milesApart } from '../src/score.ts'

// Squares wider than aroundMiles anywhere on the map, so nine cover its reach.
const column = (lng) => Math.floor((lng + 180) * 10)
const row = (lat) => Math.floor((lat + 90) * 20)
const square = (x, y) => y * 10000 + x

// Hexes with an undefined value are skipped. A town with no others gets undefined.
export function averagesAround(xy, centers, values) {
  const squares = new Map()
  for (let i = 0; 2 * i < xy.length; i++) {
    const key = square(column(xy[2 * i]), row(xy[2 * i + 1]))
    const list = squares.get(key)
    if (list) list.push(i)
    else squares.set(key, [i])
  }
  return Array.from(centers, (i) => {
    if (i < 0) return values.map(() => undefined)
    const [lng, lat] = [xy[2 * i], xy[2 * i + 1]]
    const near = []
    for (let y = row(lat) - 1; y <= row(lat) + 1; y++)
      for (let x = column(lng) - 1; x <= column(lng) + 1; x++)
        for (const j of squares.get(square(x, y)) ?? [])
          if (milesApart(xy[2 * j], xy[2 * j + 1], lng, lat) <= aroundMiles)
            near.push(j)
    return values.map((value) => {
      const known = near.map(value).filter((v) => v !== undefined)
      return known.length
        ? known.reduce((a, b) => a + b, 0) / known.length
        : undefined
    })
  })
}
