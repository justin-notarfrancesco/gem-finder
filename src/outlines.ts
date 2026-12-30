import { MapboxOverlay } from '@deck.gl/mapbox'
import { PathLayer, PolygonLayer } from '@deck.gl/layers'
import type { Map as MLMap } from 'maplibre-gl'
import { ring, type Grid } from './data'
import type { RGBA } from './score'

const invisible: RGBA = [0, 0, 0, 0]

// Hex edges at close zoom, and the selected hex. This loads deck.gl, so the map
// imports it separately, after the files it opens with.
export function outlines(map: MLMap, g: Grid) {
  const overlay = new MapboxOverlay({ interleaved: true, layers: [] })
  map.addControl(overlay)
  return (
    scores: Float32Array,
    selection: number,
    visible: number[],
    street: boolean,
  ) => {
    const focus =
      selection >= 0
        ? [4, 2].map(
            (width) =>
              new PolygonLayer<Float64Array>({
                id: 'chosen-' + width,
                data: [ring(g, selection)],
                getPolygon: (p) => p,
                positionFormat: 'XY',
                getLineColor: width === 4 ? [255, 255, 255] : [20, 35, 31],
                filled: false,
                lineWidthUnits: 'pixels',
                getLineWidth: width,
              }),
          )
        : []
    const boundaries = visible.length
      ? new PathLayer<number>({
          id: 'hex-edges',
          data: visible,
          positionFormat: 'XY',
          getPath: (i) => ring(g, i),
          getWidth: street ? 1.1 : 0.55,
          widthUnits: 'pixels',
          getColor: (i) =>
            scores[i] >= 0 ? [255, 255, 255, street ? 125 : 70] : invisible,
          updateTriggers: { getColor: [scores, street] },
          parameters: { depthCompare: 'always', depthWriteEnabled: false },
        })
      : null
    overlay.setProps({ layers: [boundaries, ...focus] })
  }
}
