import {
  Apple,
  BookOpen,
  Coffee,
  Dumbbell,
  Footprints,
  Mountain,
  Signpost,
  Store,
  Target as Bullseye,
} from 'lucide-react'
import { Segments, Slider } from './controls'
import {
  distanceLayers,
  hikingLayer,
  livelyLayer,
  names,
  terrainLayer,
  walkabilityLayer,
  walkCutoff,
  type Preference,
} from './score'

const icons = [
  Apple,
  Bullseye,
  Dumbbell,
  BookOpen,
  Coffee,
  Mountain,
  Footprints,
  Store,
  Signpost,
]
export const descriptions = [
  'Miles to the nearest Trader Joe’s, ALDI or Lidl',
  'Miles to the nearest Target',
  'Miles to the nearest Life Time, Equinox or similar full-service club',
  'Libraries within 5 miles',
  'Coffee shops within 5 miles',
  'Elevation standard deviation in meters',
  'EPA National Walkability Index. A rating of 1 scores 0 and 20 scores 100.',
  'Independent shops, arts venues and cafés in a small town within 15 miles, both in all and for its population. Closer scores higher.',
  'Miles of trail and open public land within 5 and 10 miles',
]
const levels = [
  ['off', 'Off'],
  ['want', 'Want'],
  ['need', 'Need'],
] as const

const places = ['a Trader Joe’s, ALDI or Lidl', 'a Target', 'a club']

function needText(j: number, cutoff: number) {
  if (j < distanceLayers) return `Only within ${cutoff} mi of ${places[j]}`
  if (j === livelyLayer)
    return `Only within ${cutoff} mi of a lively small town`
  if (j === hikingLayer) return 'Only places with above-average hiking access'
  if (j === terrainLayer) return 'Only the hillier half of the region'
  const [one, many] =
    j === 3 ? ['library', 'libraries'] : ['coffee shop', 'coffee shops']
  return `Only places with ${cutoff > 1 ? `${cutoff}+ ${many}` : `a ${one}`} within 5 mi`
}

export default function PreferenceRow({
  j,
  p,
  cutoff,
  change,
}: {
  j: number
  p: Preference
  cutoff: number
  change: (v: Partial<Preference>) => void
}) {
  const Icon = icons[j]
  const level = !p.on ? 'off' : p.required ? 'need' : 'want'
  return (
    <div className={'preference' + (p.on ? '' : ' off')}>
      <div className="row">
        <div className="layer-title" title={descriptions[j]}>
          <span className="layer-icon">
            <Icon size={18} strokeWidth={2} />
          </span>
          <strong>{names[j]}</strong>
        </div>
        <Segments
          label={names[j]}
          options={levels}
          value={level}
          change={(next) =>
            change({ on: next !== 'off', required: next === 'need' })
          }
        />
      </div>
      {level === 'need' &&
        (j === walkabilityLayer ? (
          <Slider
            id="walk-minimum"
            label="Minimum walkability"
            text={walkCutoff(p) + ' / 100'}
            min={0.1}
            max={100}
            step={0.1}
            value={walkCutoff(p)}
            change={(value) => change({ walkMinimum: value })}
          />
        ) : (
          <p>{needText(j, cutoff)}</p>
        ))}
    </div>
  )
}
