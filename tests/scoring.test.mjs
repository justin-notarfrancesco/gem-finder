import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { latLngToCell, cellToBoundary } from 'h3-js'
import { calculate, defaults, contributions } from '../src/score.ts'
const data = (name) =>
  readFileSync(new URL('../public/data/' + name, import.meta.url))
const { count: n, resolution, vertices, scale } = JSON.parse(data('grid.json'))
const metrics = data('metrics.bin')
const values = new Float32Array(
  metrics.buffer,
  metrics.byteOffset + 20 * n,
  5 * n,
)
const raw = new Float32Array(metrics.buffer, metrics.byteOffset, 5 * n)
test('equal weights, disabled layers, zero weight and inclusive must-have threshold', () => {
  const sample = Float32Array.of(0, 0.5, 1, 0.5, 0.5, 1, 0.49, 1, 1, 1)
  const p = defaults()
  assert.equal(calculate(sample, p).scores[0], 50)
  p[1].required = true
  p[1].weight = 0
  const r = calculate(sample, p)
  assert.deepEqual(r.top, [0])
  assert.equal(r.scores[1], -1)
  p[1].on = false
  assert.equal(calculate(sample, p).count, 2)
  p.forEach((o) => (o.weight = 0))
  assert.equal(calculate(sample, p).count, 0)
})
test('each H3 center, polygon, and reported extent are consistent', () => {
  const b = data('grid.bin')
  const ids = new BigUint64Array(b.buffer, b.byteOffset, n)
  const xy = new Float32Array(b.buffer, b.byteOffset + 8 * n, 2 * n)
  const offsets = new Int16Array(b.buffer, b.byteOffset + 20 * n, 2 * vertices)
  const sizes = new Uint8Array(
    b.buffer,
    b.byteOffset + 20 * n + 4 * vertices,
    n,
  )
  let start = 0
  for (let i = 0; i < n; i++) {
    if (i) assert.ok(ids[i] > ids[i - 1])
    if (i % 197 === 0) {
      const id = ids[i].toString(16)
      assert.equal(latLngToCell(xy[2 * i + 1], xy[2 * i], resolution), id)
      const corners = cellToBoundary(id, true)
      assert.equal(corners.length - 1, sizes[i])
      for (let j = 0; j < 2 * sizes[i]; j++)
        assert.ok(
          Math.abs(
            corners[j >> 1][j % 2] -
              xy[i * 2 + (j % 2)] -
              offsets[start + j] / scale,
          ) < 0.000003,
        )
    }
    start += sizes[i] * 2
  }
  assert.equal(start, 2 * vertices)
  for (const [x, y] of [
    [-83.05, 42.33],
    [-86.16, 39.77],
    [-100.78, 46.8],
  ])
    assert.ok(ids.includes(BigInt('0x' + latLngToCell(y, x, resolution))))
  for (const [x, y] of [
    [-104.99, 39.74],
    [-79.38, 43.65],
    [-89, 26],
  ])
    assert.ok(!ids.includes(BigInt('0x' + latLngToCell(y, x, resolution))))
})
test('all metrics finite, missing rules and monotone regional ranks', () => {
  assert.equal(metrics.byteLength, 40 * n)
  for (let j = 0; j < 5; j++) {
    const ordered = Array.from({ length: n }, (_, i) => i * 5 + j)
      .filter((k) => raw[k] >= 0)
      .sort((a, b) => raw[a] - raw[b])
    for (let i = 0; i < ordered.length; i++) {
      const k = ordered[i],
        prev = ordered[i - 1]
      assert.ok(values[k] >= 0 && values[k] <= 1)
      if (i && raw[prev] !== raw[k])
        assert.ok(j < 2 ? values[prev] >= values[k] : values[prev] <= values[k])
      if ((j === 2 || j === 3) && raw[k] === 0) assert.equal(values[k], 0)
    }
    for (let k = j; k < raw.length; k += 5) {
      assert.ok(Number.isFinite(raw[k]))
      if (raw[k] < 0) assert.equal(values[k], 0)
    }
  }
})
test('Top 25 and rounded points agree with independent totals on real data', () => {
  const p = defaults()
  p[2].weight = 5
  p[4].required = true
  const r = calculate(values, p)
  const all = Array.from({ length: n }, (_, i) => i).filter(
    (i) => values[5 * i + 4] >= 0.5,
  )
  assert.equal(r.count, all.length)
  all.sort((a, b) => r.scores[b] - r.scores[a])
  assert.deepEqual(r.top, all.slice(0, 25))
  for (const i of all) {
    const pts = contributions(values, i, p, r.total, r.scores[i])
    assert.equal(
      Math.round(pts.reduce((a, b) => a + b, 0) * 10),
      Math.round(r.scores[i] * 10),
    )
  }
})
test('full-grid scoring and ranking under 500 ms', () => {
  const p = defaults(),
    samples = []
  for (let i = 0; i < 30; i++) {
    p[i % 5].weight = i % 6
    const a = performance.now()
    calculate(values, p)
    samples.push(performance.now() - a)
  }
  samples.sort((a, b) => a - b)
  console.info(
    'Scoring and ranking median',
    samples[15].toFixed(1),
    'ms, max',
    samples.at(-1).toFixed(1),
    'ms',
  )
  assert.ok(samples.at(-1) < 500)
})
