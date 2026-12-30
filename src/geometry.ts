import { cellToBoundary, cellToLatLng, cellToParent, getPentagons } from 'h3-js'

// Resolution 7 cells are stored as base cell * 7^7 + the seven child digits.
const digits = 7
const familySize = 49
// A family is the 49 cells sharing a resolution 5 parent. Families this close
// to an edge of the icosahedron can cross it, so H3 places their cells itself.
const margin = 0.004

export function cellNumber(hex: string) {
  const id = BigInt('0x' + hex)
  let cell = Number((id >> 45n) & 127n)
  for (let r = 1; r <= digits; r++)
    cell = cell * 7 + Number((id >> BigInt(45 - 3 * r)) & 7n)
  return cell
}
export function cellHex(cell: number) {
  let id = 0n
  for (let r = digits; r >= 1; r--) {
    id |= BigInt(cell % 7) << BigInt(45 - 3 * r)
    cell = Math.floor(cell / 7)
  }
  // Mode 1, resolution 7, with every unused digit set to 7.
  id |= (BigInt(cell) << 45n) | (0x87n << 52n) | 0xffffffn
  return id.toString(16)
}

type Point = [number, number, number]
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
function sphere([lat, lng]: number[]): Point {
  const a = (lat * Math.PI) / 180,
    b = (lng * Math.PI) / 180
  return [Math.cos(a) * Math.cos(b), Math.cos(a) * Math.sin(b), Math.sin(a)]
}
// The 12 pentagons sit on the corners of H3's icosahedron, and each trio of
// neighboring corners surrounds a face.
function faceCenters() {
  const corners = getPentagons(0).map((h) => sphere(cellToLatLng(h)))
  const near = (a: Point, b: Point) => dot(a, b) > 0.4
  const faces: Point[] = []
  corners.forEach((a, i) =>
    corners.forEach((b, j) =>
      corners.forEach((c, k) => {
        if (i >= j || j >= k || !near(a, b) || !near(b, c) || !near(a, c))
          return
        const sum = [0, 1, 2].map((d) => a[d] + b[d] + c[d]) as Point
        const length = Math.hypot(...sum)
        faces.push(sum.map((v) => v / length) as Point)
      }),
    ),
  )
  return faces
}

// Mercator coordinates are relative to this origin, which keeps small offsets
// between neighboring hexes precise at street zoom.
export const origin = [0.25, 0.375]

// Work out every center and corner from the cell numbers. H3 is a regular
// lattice on the plane of each icosahedron face, so cells in the same position
// of different families share the same offsets. Only one family per face and
// base cell has to be measured.
export function buildGeometry(cells: Uint32Array) {
  const n = cells.length
  const xy = new Float32Array(2 * n)
  // Eight mercator corners per cell. Cells with fewer repeat the last one.
  const mesh = new Float32Array(16 * n)
  const faces = faceCenters()
  const templates = new Map<number, Float64Array>()

  function corner(slot: number, x: number, y: number, z: number) {
    mesh[slot] = 0.5 + Math.atan2(y, x) / (2 * Math.PI) - origin[0]
    mesh[slot + 1] =
      0.5 -
      Math.atanh(z / Math.sqrt(x * x + y * y + z * z)) / (2 * Math.PI) -
      origin[1]
  }
  function measure(i: number) {
    const hex = cellHex(cells[i])
    const [lat, lng] = cellToLatLng(hex)
    xy[2 * i] = lng
    xy[2 * i + 1] = lat
    const ring = cellToBoundary(hex)
    if (ring.length > 8) throw Error('Unexpected H3 corner count')
    for (let j = 0; j < 8; j++)
      corner(16 * i + 2 * j, ...sphere(ring[Math.min(j, ring.length - 1)]))
  }
  // Offsets on the face plane from the family's center to each child's center
  // and six corners.
  function template(family: number, center: Point, face: Point) {
    const offsets = new Float64Array(familySize * 21)
    for (let child = 0; child < familySize; child++) {
      const hex = cellHex(family * familySize + child)
      const points = [cellToLatLng(hex), ...cellToBoundary(hex)]
      points.forEach((point, j) => {
        const p = sphere(point),
          scale = dot(p, face)
        for (let d = 0; d < 3; d++)
          offsets[child * 21 + j * 3 + d] = p[d] / scale - center[d]
      })
    }
    return offsets
  }

  for (let start = 0; start < n;) {
    const family = Math.floor(cells[start] / familySize)
    let end = start + 1
    while (end < n && Math.floor(cells[end] / familySize) === family) end++
    const parent = cellToParent(cellHex(family * familySize), 5)
    const p = sphere(cellToLatLng(parent))
    let face = 0,
      best = -1,
      second = -1
    for (let f = 0; f < faces.length; f++) {
      const d = dot(p, faces[f])
      if (d > best) {
        second = best
        best = d
        face = f
      } else if (d > second) second = d
    }
    if (best - second < margin) for (let i = start; i < end; i++) measure(i)
    else {
      const center = p.map((v) => v / best) as Point
      const key = Math.floor(family / 7 ** 5) * faces.length + face
      let offsets = templates.get(key)
      if (!offsets)
        templates.set(key, (offsets = template(family, center, faces[face])))
      for (let i = start; i < end; i++) {
        const at = (cells[i] % familySize) * 21
        const x = center[0] + offsets[at],
          y = center[1] + offsets[at + 1],
          z = center[2] + offsets[at + 2]
        xy[2 * i] = (Math.atan2(y, x) * 180) / Math.PI
        xy[2 * i + 1] =
          (Math.atan2(z, Math.sqrt(x * x + y * y)) * 180) / Math.PI
        for (let j = 0; j < 8; j++) {
          const k = at + 3 * Math.min(j + 1, 6)
          corner(
            16 * i + 2 * j,
            center[0] + offsets[k],
            center[1] + offsets[k + 1],
            center[2] + offsets[k + 2],
          )
        }
      }
    }
    start = end
  }
  return { xy, mesh }
}
