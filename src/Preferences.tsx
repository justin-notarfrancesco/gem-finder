import {
  Apple,
  BookOpen,
  Coffee,
  Footprints,
  Mountain,
  Target as Bullseye,
} from 'lucide-react'
import { Segments, Slider } from './controls'
import { names, walkabilityLayer, walkCutoff, type Preference } from './score'

const icons = [Apple, Bullseye, BookOpen, Coffee, Mountain, Footprints]
export const descriptions = [
  'Miles to the nearest Trader Joe’s',
  'Miles to the nearest Target',
  'Libraries within 5 miles',
  'Coffee shops within 5 miles',
  'Elevation standard deviation in meters',
  'EPA National Walkability Index. A rating of 1 scores 0 and 20 scores 100.',
]
const levels = [
  ['off', 'Off'],
  ['want', 'Want'],
  ['need', 'Need'],
] as const

function needText(j: number, cutoff: number) {
  if (j < 2) return `Only within ${cutoff.toFixed(1)} mi of a store`
  if (j === 4) return 'Only the hillier half of the region'
  const [one, many] =
    j === 2 ? ['library', 'libraries'] : ['coffee shop', 'coffee shops']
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
          <span className={'layer-icon tone-' + j}>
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
