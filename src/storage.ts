import { useState } from 'react'
import { cellHex } from './geometry'
import { locateCell, type Grid } from './data'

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

// Saved as H3 IDs, which stay the same when the data is rebuilt.
export function useSaved(g: Grid) {
  const [saved, setSaved] = useState<number[]>(() => {
    try {
      const list: unknown = JSON.parse(read('saved') ?? '[]')
      if (!Array.isArray(list)) return []
      return list
        .filter((hex) => /^87[0-9a-f]{13}$/.test(hex))
        .map((hex: string) => locateCell(g, hex))
        .filter((i) => i >= 0)
    } catch {
      return []
    }
  })
  function toggle(i: number) {
    const next = saved.includes(i)
      ? saved.filter((v) => v !== i)
      : [...saved, i]
    setSaved(next)
    write('saved', JSON.stringify(next.map((v) => cellHex(g.cells[v]))))
  }
  return { saved, toggle }
}
