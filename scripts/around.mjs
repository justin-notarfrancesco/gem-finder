// Averages measurements over the hexes around each one, because a single hex says
// little about its surroundings. A town often sits on flat ground below its hills,
// and an airfield can look quiet in the middle of a city.
import { aroundMiles, earthMiles } from '../src/score.ts'

// Each column holds one value per hex, with NaN for missing ones, which are
// skipped. A hex with nothing to average gets NaN.
export function averagesAround(xy, columns) {
  const n = xy.length / 2
  const radians = Math.PI / 180
  const points = new Float64Array(3 * n)
  // Hexes sorted into squares wider than aroundMiles anywhere on the map, so nine
  // cover its reach. An empty square on every side means neighbors always exist.
  const across = new Int32Array(n)
  const up = new Int32Array(n)
  for (let i = 0; i < n; i++) {
    const lng = xy[2 * i] * radians,
      lat = xy[2 * i + 1] * radians
    points[3 * i] = Math.cos(lat) * Math.cos(lng)
    points[3 * i + 1] = Math.cos(lat) * Math.sin(lng)
    points[3 * i + 2] = Math.sin(lat)
    across[i] = Math.floor((xy[2 * i] + 180) * 10)
    up[i] = Math.floor((xy[2 * i + 1] + 90) * 20)
  }
  const least = (list) => list.reduce((a, b) => Math.min(a, b)) - 1
  const most = (list) => list.reduce((a, b) => Math.max(a, b)) + 1
  const west = least(across),
    south = least(up)
  const wide = most(across) - west + 1
  const square = (i) => (up[i] - south) * wide + across[i] - west
  const starts = new Int32Array(wide * (most(up) - south + 1) + 1)
  for (let i = 0; i < n; i++) starts[square(i) + 1]++
  for (let k = 1; k < starts.length; k++) starts[k] += starts[k - 1]
  const next = starts.slice()
  const hexes = new Int32Array(n)
  for (let i = 0; i < n; i++) hexes[next[square(i)]++] = i

  // The squared straight line between two points that far apart on the globe.
  const reach = (2 * Math.sin(aroundMiles / earthMiles / 2)) ** 2
  const averages = columns.map(() => new Float64Array(n))
  const sums = new Float64Array(columns.length)
  const counts = new Int32Array(columns.length)
  for (let i = 0; i < n; i++) {
    sums.fill(0)
    counts.fill(0)
    const [x, y, z] = [points[3 * i], points[3 * i + 1], points[3 * i + 2]]
    for (let step = -1; step <= 1; step++) {
      const middle = square(i) + step * wide
      for (let k = starts[middle - 1]; k < starts[middle + 2]; k++) {
        const j = hexes[k]
        const away =
          (points[3 * j] - x) ** 2 +
          (points[3 * j + 1] - y) ** 2 +
          (points[3 * j + 2] - z) ** 2
        if (away > reach) continue
        for (let c = 0; c < columns.length; c++) {
          const value = columns[c][j]
          if (Number.isNaN(value)) continue
          sums[c] += value
          counts[c]++
        }
      }
    }
    for (let c = 0; c < columns.length; c++) averages[c][i] = sums[c] / counts[c]
  }
  return averages
}
