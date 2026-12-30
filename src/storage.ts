import { useState } from 'react'
import { cellHex } from './geometry'
import { locateCell, townName, townOf, type Grid } from './data'

// Browsers can block storage. The site still works, it just won't remember.
export function read(key: string) {
  try {
    return localStorage.getItem('gem-finder:' + key)
  } catch {
    return null
  }
}
export function write(key: string, value: string) {
  try {
    localStorage.setItem('gem-finder:' + key, value)
  } catch {}
}

// Each saved town is its name and the H3 ID of its center. Rebuilding the data can
// move the center, so the name decides, and the center settles which town is meant
// when a state has two of the same name.
function readTowns(g: Grid) {
  const list: unknown = JSON.parse(read('saved-towns') ?? 'null')
  if (!Array.isArray(list)) return undefined
  return list.flatMap((entry) => {
    const [name, hex] = String(entry).split('|')
    const matches = g.cities.flatMap((c, t) =>
      c.join(', ') === name && g.centers[t] >= 0 ? [t] : [],
    )
    const exact = matches.find((t) => cellHex(g.cells[g.centers[t]]) === hex)
    return (exact ?? matches[0]) === undefined ? [] : [exact ?? matches[0]]
  })
}
// Saves used to be single hexes. Each becomes the town it was listed under. The
// old list stays in storage.
function readHexes(g: Grid) {
  const list: unknown = JSON.parse(read('saved') ?? '[]')
  if (!Array.isArray(list)) return []
  return list
    .filter((hex) => /^87[0-9a-f]{13}$/.test(hex))
    .map((hex: string) => locateCell(g, hex))
    .filter((i) => i >= 0)
    .map((i) => townOf(g, i))
    .filter((town) => town >= 0 && g.centers[town] >= 0)
}
export function useSaved(g: Grid) {
  const [saved, setSaved] = useState<number[]>(() => {
    try {
      return [...new Set(readTowns(g) ?? readHexes(g))]
    } catch {
      return []
    }
  })
  function toggle(town: number) {
    const next = saved.includes(town)
      ? saved.filter((v) => v !== town)
      : [...saved, town]
    setSaved(next)
    write(
      'saved-towns',
      JSON.stringify(
        next.map((t) => `${townName(g, t)}|${cellHex(g.cells[g.centers[t]])}`),
      ),
    )
  }
  return { saved, toggle }
}
