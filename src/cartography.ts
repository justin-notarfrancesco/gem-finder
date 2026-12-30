import type {
  Map as MLMap,
  StyleSpecification,
  LayerSpecification,
} from 'maplibre-gl'
import { loadLocations, type Grid } from './data'
export const extent: [[number, number], [number, number]] = [
  [-105.1, 24.4],
  [-66.85, 49.5],
]
const land = '#eceeeb',
  water = '#d5dfe3'
function feature(
  kind: string,
  color: string,
  width?: number,
  minzoom = 0,
): LayerSpecification {
  const common = {
    id: kind,
    source: kind === 'roads' ? 'roads' : 'atlas',
    minzoom,
    filter: ['==', 'kind', kind] as ['==', string, string],
  }
  if (width === undefined)
    return { ...common, type: 'fill', paint: { 'fill-color': color } }
  return {
    ...common,
    type: 'line',
    paint: {
      'line-color': color,
      'line-width': [
        'interpolate',
        ['linear'],
        ['zoom'],
        3,
        width * 0.65,
        7,
        width,
        11,
        width * 1.8,
      ],
      ...(kind === 'states' ? { 'line-dasharray': [4, 2] } : {}),
    },
  }
}
// Both start empty. The map fills in the atlas once it opens, and the roads
// once it is close enough to show them.
const empty = {
  type: 'geojson' as const,
  data: { type: 'FeatureCollection' as const, features: [] },
  tolerance: 0.35,
}
export const roadsZoom = 5
export const roadsUrl = location.origin + '/data/roads.geojson'
export const style: StyleSpecification = {
  version: 8,
  sources: {
    atlas: empty,
    roads: empty,
    osm: {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      minzoom: 8,
      maxzoom: 16,
      attribution: '© OpenStreetMap contributors',
    },
  },
  layers: [
    {
      id: 'background',
      type: 'background',
      paint: { 'background-color': water },
    },
    feature('land', land),
    feature('lakes', water),
    feature('rivers', '#c0ced4', 1, 4.3),
    feature('roads', '#d9dcd8', 1, roadsZoom),
    {
      id: 'streets',
      type: 'raster',
      source: 'osm',
      minzoom: 8,
      paint: { 'raster-saturation': -0.85, 'raster-opacity': 0.92 },
    },
    feature('states', 'rgba(48,66,60,0.5)', 1.1),
    feature('borders', '#7d8d87', 1.6),
  ],
}
const states: [string, number, number][] = [
  ['MONTANA', -110, 47],
  ['NORTH DAKOTA', -100.25, 47.6],
  ['SOUTH DAKOTA', -100.5, 44.6],
  ['NEBRASKA', -99.65, 41.65],
  ['KANSAS', -98.6, 38.5],
  ['TEXAS', -99.8, 31.6],
  ['OKLAHOMA', -97.15, 35.9],
  ['MINNESOTA', -94.2, 46.4],
  ['IOWA', -93.35, 42.35],
  ['MISSOURI', -92.4, 38.35],
  ['ARKANSAS', -92.2, 34.95],
  ['LOUISIANA', -92.6, 31.35],
  ['WISCONSIN', -89.9, 44.65],
  ['ILLINOIS', -89.1, 40],
  ['MICHIGAN', -84.8, 43.6],
  ['INDIANA', -86.25, 40.65],
  ['OHIO', -82.55, 40.45],
  ['KENTUCKY', -84.9, 37.65],
  ['TENNESSEE', -86.1, 35.6],
  ['MISSISSIPPI', -89.65, 32.95],
  ['ALABAMA', -86.7, 32.85],
  ['GEORGIA', -83.3, 32.7],
  ['FLORIDA', -81.9, 27.45],
  ['SOUTH CAROLINA', -80.8, 33.85],
  ['NORTH CAROLINA', -79.35, 35.45],
  ['VIRGINIA', -78.55, 37.65],
  ['WEST VIRGINIA', -80.5, 38.7],
  ['PENNSYLVANIA', -77.6, 41.1],
  ['NEW YORK', -75.6, 43.1],
  ['MAINE', -69.2, 45.65],
  ['COLORADO', -105.5, 39],
  ['NEW MEXICO', -106.3, 34.4],
  ['WYOMING', -107.55, 43.1],
  ['ONTARIO', -85.5, 49.9],
  ['QUÉBEC', -71.8, 48.2],
  ['CANADA', -90, 53],
  ['MEXICO', -102.5, 24.9],
]
const priority = [
  'New York',
  'Chicago',
  'Boston',
  'Washington, D.C.',
  'Washington',
  'Miami',
  'Minneapolis',
  'Atlanta',
  'Dallas',
  'Houston',
  'Detroit',
  'St. Louis',
  'New Orleans',
  'Nashville',
  'Denver',
  'Toronto',
  'Philadelphia',
  'Montreal',
  'Charlotte',
  'Kansas City',
  'Memphis',
  'Tampa',
  'Cleveland',
  'Indianapolis',
  'Pittsburgh',
  'Oklahoma City',
  'Austin',
  'San Antonio',
  'Milwaukee',
  'Raleigh',
  'Jacksonville',
  'Orlando',
  'Cincinnati',
  'Buffalo',
  'Omaha',
  'Des Moines',
  'Birmingham',
  'Fargo',
  'Little Rock',
  'Portland',
  'Louisville',
  'Asheville',
  'Richmond',
  'Madison',
  'Jackson',
  'Savannah',
  'Knoxville',
  'Charleston',
  'Sioux Falls',
  'Tulsa',
  'Bismarck',
  'Wichita',
  'Columbus',
  'Columbia',
  'Green Bay',
  'Bangor',
]
export function textOverlay(map: MLMap, canvas: HTMLCanvasElement, g: Grid) {
  const ctx = canvas.getContext('2d')!
  const tier = (name: string) => {
    const i = priority.indexOf(name)
    return i < 0 ? 10000 : i
  }
  const towns = g.towns
    .map((t) => {
      const v: typeof t = [...t]
      v[1] = v[1].replace(/ +/g, ' ')
      return v
    })
    .sort((a, b) => tier(a[1]) - tier(b[1]) || b[0] - a[0])
  const draw = () => {
    const z = map.getZoom(),
      w = canvas.clientWidth,
      h = canvas.clientHeight,
      d = Math.min(devicePixelRatio, 2)
    if (
      canvas.width !== Math.round(w * d) ||
      canvas.height !== Math.round(h * d)
    ) {
      canvas.width = Math.round(w * d)
      canvas.height = Math.round(h * d)
    }
    ctx.setTransform(d, 0, 0, d, 0, 0)
    ctx.clearRect(0, 0, w, h)
    if (z >= 11) return
    const boxes: number[][] = []
    const placed = new Set<string>()
    const place = (
      name: string,
      lng: number,
      lat: number,
      kind: 'city' | 'state' | 'sea',
      size: number,
      weight: number,
    ) => {
      const { x, y } = map.project([lng, lat])
      if (x < 0 || x > w || y < 0 || y > h || placed.has(name)) return
      const city = kind === 'city',
        sea = kind === 'sea'
      ctx.font =
        (sea ? 'italic ' : '') +
        weight +
        ' ' +
        size +
        'px ' +
        (sea ? 'Georgia' : '"Overpass Variable", sans-serif')
      ctx.letterSpacing = city ? '0px' : sea ? '2.8px' : '1.5px'
      const width = ctx.measureText(name).width
      for (const off of city ? [8, -width - 8] : [-width / 2]) {
        const a = x + off - 4,
          b = y - size / 2 - 4,
          c = a + width + 8,
          e = y + size / 2 + 4
        if (
          a < 1 ||
          c > w - 1 ||
          boxes.some(([l, t, r, u]) => l < c && r > a && t < e && u > b)
        )
          continue
        placed.add(name)
        boxes.push([
          Math.min(x - 4, a) - 3,
          b - 2,
          Math.max(c, x + 4) + 3,
          e + 2,
        ])
        ctx.textBaseline = 'middle'
        ctx.lineJoin = 'round'
        ctx.strokeStyle = city
          ? 'rgba(255,255,255,.94)'
          : 'rgba(255,255,255,.48)'
        ctx.lineWidth = city ? 3.5 : 2.6
        ctx.fillStyle = city ? '#14231f' : sea ? '#6b858f' : 'rgba(32,48,43,.8)'
        if (!sea) ctx.strokeText(name, x + off, y)
        ctx.fillText(name, x + off, y)
        if (city) {
          ctx.beginPath()
          ctx.arc(x, y, size > 14 ? 3 : 2.4, 0, 2 * Math.PI)
          ctx.lineWidth = 2.2
          ctx.stroke()
          ctx.fill()
        }
        return
      }
    }
    if (z < 6) {
      place('Atlantic Ocean', -68.3, 33.5, 'sea', 16, 400)
      place('Gulf of Mexico', -89.1, 25, 'sea', 15, 400)
    }
    for (const [pop, name, x, y] of towns) {
      const rank = tier(name)
      if (rank >= (z < 3.6 ? 15 : z < 4.3 ? 28 : z < 4.8 ? 44 : 60)) continue
      if (pop < 60000 && rank < 17) continue
      place(
        name === 'Washington, D.C.' ? 'Washington' : name,
        x,
        y,
        'city',
        rank < 12 ? 15 : 13,
        rank < 12 ? 720 : 640,
      )
    }
    if (z < 6.8)
      for (const [name, x, y] of states)
        place(name, x, y, 'state', z > 4.5 ? 11 : 10, 700)
    if (z >= 4.6)
      for (const [pop, name, x, y] of towns) {
        if (tier(name) < 60 || pop < Math.pow(2, 7 - z) * 30000) continue
        place(name, x, y, 'city', 12, 550)
      }
    if (z > 6.5 && z < 9.7 && !g.locations)
      loadLocations(g).then(
        () => map.triggerRepaint(),
        () => {},
      )
    if (z > 6.5 && z < 9.7 && g.locations) {
      const b = map.getBounds()
      for (let i = 0; i < g.cities.length; i++) {
        const x = g.locations[2 * i],
          y = g.locations[2 * i + 1]
        if (b.contains([x, y]) && z > 7.25)
          place(g.cities[i][0], x, y, 'city', 12, 550)
      }
    }
  }
  map.on('render', draw)
  draw()
  document.fonts.ready.then(() => map.triggerRepaint())
  return () => map.off('render', draw)
}
