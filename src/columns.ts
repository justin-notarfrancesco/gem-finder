// Integer columns, stored so that gzip finds the pattern in them. Hexes are
// sorted by location, so most values are close to the one before. A column
// keeps those differences, with the bytes of each size grouped together.
// Columns of codes, where close numbers mean nothing, are stored as they are.
// Layout: column count, then length, byte width and kind per column, then data.
type Column = ArrayLike<number>

export function encodeColumns(columns: Column[], codes: number[] = []) {
  const header = [columns.length]
  const parts = columns.map((column, c) => {
    const n = column.length,
      plain = codes.includes(c),
      steps = new Uint32Array(n)
    let previous = 0,
      largest = 0
    for (let i = 0; i < n; i++) {
      const step = (column[i] - previous) | 0
      // Fold negatives in between positives so small steps stay small.
      steps[i] = plain ? column[i] : (step << 1) ^ (step >> 31)
      previous = column[i]
      if (steps[i] > largest) largest = steps[i]
    }
    const width =
      largest < 2 ** 8 ? 1 : largest < 2 ** 16 ? 2 : largest < 2 ** 24 ? 3 : 4
    const bytes = new Uint8Array(width * n)
    for (let b = 0; b < width; b++)
      for (let i = 0; i < n; i++)
        bytes[plain ? i * width + b : b * n + i] = steps[i] >>> (8 * b)
    header.push(n, width, Number(plain))
    return bytes
  })
  const out = new Uint8Array(
    4 * header.length + parts.reduce((sum, p) => sum + p.length, 0),
  )
  out.set(new Uint8Array(Uint32Array.from(header).buffer))
  let at = 4 * header.length
  for (const bytes of parts) {
    out.set(bytes, at)
    at += bytes.length
  }
  return out
}

export function decodeColumns(buffer: ArrayBuffer) {
  const [count] = new Uint32Array(buffer, 0, 1)
  const header = new Uint32Array(buffer, 4, 3 * count)
  let at = 4 + header.byteLength
  const columns: Uint32Array[] = []
  for (let c = 0; c < count; c++) {
    const [n, width, plain] = header.subarray(3 * c)
    const bytes = new Uint8Array(buffer, at, width * n)
    const out = new Uint32Array(n)
    for (let b = 0; b < width; b++)
      for (let i = 0; i < n; i++)
        out[i] |= bytes[plain ? i * width + b : b * n + i] << (8 * b)
    if (!plain) {
      let previous = 0
      for (let i = 0; i < n; i++) {
        const step = out[i]
        previous = (previous + ((step >>> 1) ^ -(step & 1))) | 0
        out[i] = previous
      }
    }
    columns.push(out)
    at += bytes.length
  }
  if (at !== buffer.byteLength) throw Error('Column data mismatch')
  return columns
}
