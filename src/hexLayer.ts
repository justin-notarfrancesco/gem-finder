import type { CustomLayerInterface } from 'maplibre-gl'
import type { Grid } from './data'
import { ramp } from './score'

// Each instance is a convex H3 cell. Extra slots repeat the last vertex for
// cells with fewer than eight corners. A filter only uploads one RGBA per cell.
const vertex = `#version 300 es
layout(location=0) in vec4 a;
layout(location=1) in vec4 b;
layout(location=2) in vec4 c;
layout(location=3) in vec4 d;
layout(location=5) in float corner;
layout(location=4) in vec4 color;
uniform mat4 matrix;
uniform float opacity;
out vec4 fill;
void main() {
  vec4 pair = corner < 2. ? a : corner < 4. ? b : corner < 6. ? c : d;
  vec2 point = (gl_VertexID % 2 == 0) ? pair.xy : pair.zw;
  gl_Position = matrix * vec4(point, 0., 1.);
  float alpha = color.a * opacity;
  fill = vec4(color.rgb * alpha, alpha);
}`
const fragment = `#version 300 es
precision mediump float;
in vec4 fill;
out vec4 result;
void main() { result = fill; }`

function compile(gl: WebGL2RenderingContext, type: number, source: string) {
  const shader = gl.createShader(type)!
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
    throw Error(gl.getShaderInfoLog(shader)!)
  return shader
}

export function hexLayer(g: Grid) {
  let gl: WebGL2RenderingContext,
    program: WebGLProgram,
    geometry: WebGLBuffer,
    colors: WebGLBuffer,
    order: WebGLBuffer,
    vao: WebGLVertexArrayObject
  const rgba = new Uint8Array(g.n * 4)
  let previous: Float32Array | undefined,
    opacity = 0
  // Local mercator origin keeps small neighborhood offsets precise at street zoom.
  const ox = 0.25,
    oy = 0.375
  const layer: CustomLayerInterface = {
    id: 'gem-hexes',
    type: 'custom',
    renderingMode: '2d',
    onAdd(_, context) {
      gl = context as WebGL2RenderingContext
      program = gl.createProgram()!
      for (const shader of [
        compile(gl, gl.VERTEX_SHADER, vertex),
        compile(gl, gl.FRAGMENT_SHADER, fragment),
      ]) {
        gl.attachShader(program, shader)
        gl.deleteShader(shader)
      }
      gl.linkProgram(program)
      if (!gl.getProgramParameter(program, gl.LINK_STATUS))
        throw Error(gl.getProgramInfoLog(program)!)
      const mesh = new Float32Array(16 * g.n)
      for (let i = 0; i < g.n; i++) {
        const start = g.starts[i],
          end = g.starts[i + 1]
        if (end - start > 8) throw Error('Unexpected H3 corner count')
        for (let j = 0; j < 8; j++) {
          const v = Math.min(start + j, end - 1),
            index = 16 * i + 2 * j
          const lon = g.xy[i * 2] + g.offsets[v] / g.scale
          const lat = g.xy[i * 2 + 1] + g.offsets[v + g.starts[g.n]] / g.scale
          mesh[index] = 0.5 + lon / 360 - ox
          mesh[index + 1] =
            0.5 -
            Math.asinh(Math.tan((lat * Math.PI) / 180)) / (2 * Math.PI) -
            oy
        }
      }
      vao = gl.createVertexArray()!
      gl.bindVertexArray(vao)
      geometry = gl.createBuffer()!
      gl.bindBuffer(gl.ARRAY_BUFFER, geometry)
      gl.bufferData(gl.ARRAY_BUFFER, mesh, gl.STATIC_DRAW)
      for (let j = 0; j < 4; j++) {
        gl.enableVertexAttribArray(j)
        gl.vertexAttribPointer(j, 4, gl.FLOAT, false, 64, j * 16)
        gl.vertexAttribDivisor(j, 1)
      }
      order = gl.createBuffer()!
      gl.bindBuffer(gl.ARRAY_BUFFER, order)
      gl.bufferData(
        gl.ARRAY_BUFFER,
        Uint8Array.of(0, 1, 2, 3, 4, 5, 6, 7),
        gl.STATIC_DRAW,
      )
      gl.enableVertexAttribArray(5)
      gl.vertexAttribPointer(5, 1, gl.UNSIGNED_BYTE, false, 0, 0)
      colors = gl.createBuffer()!
      gl.bindBuffer(gl.ARRAY_BUFFER, colors)
      gl.bufferData(gl.ARRAY_BUFFER, rgba, gl.DYNAMIC_DRAW)
      gl.enableVertexAttribArray(4)
      gl.vertexAttribPointer(4, 4, gl.UNSIGNED_BYTE, true, 0, 0)
      gl.vertexAttribDivisor(4, 1)
      gl.bindVertexArray(null)
    },
    render(_, options) {
      const m = options.defaultProjectionData.mainMatrix
      const matrix = new Float32Array(m)
      for (let j = 0; j < 4; j++)
        matrix[12 + j] = m[12 + j] + ox * m[j] + oy * m[4 + j]
      gl.useProgram(program)
      gl.uniformMatrix4fv(
        gl.getUniformLocation(program, 'matrix'),
        false,
        matrix,
      )
      gl.uniform1f(gl.getUniformLocation(program, 'opacity'), opacity)
      gl.bindVertexArray(vao)
      gl.disable(gl.CULL_FACE)
      gl.disable(gl.DEPTH_TEST)
      gl.drawArraysInstanced(gl.TRIANGLE_FAN, 0, 8, g.n)
      gl.bindVertexArray(null)
    },
    onRemove() {
      gl.deleteVertexArray(vao)
      gl.deleteBuffer(geometry)
      gl.deleteBuffer(colors)
      gl.deleteBuffer(order)
      gl.deleteProgram(program)
    },
  }
  return {
    layer,
    update(scores: Float32Array, alpha: number) {
      opacity = alpha
      if (previous === scores) return
      previous = scores
      for (let i = 0; i < g.n; i++) {
        const value = scores[i]
        if (value < 0) rgba.fill(0, i * 4, i * 4 + 4)
        else rgba.set(ramp[Math.round(value * 10)], i * 4)
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, colors)
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, rgba)
    },
  }
}
