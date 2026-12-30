import { useState, type ReactNode } from 'react'
import {
  Apple,
  BookOpen,
  ChevronDown,
  Coffee,
  Dumbbell,
  Footprints,
  Mountain,
  Signpost,
  Star,
  Store,
  Target as Bullseye,
} from 'lucide-react'
import { ImpactNote, Segments, Slider } from './controls'
import type { Impact } from './impact'
import {
  baseWeight,
  distanceLayers,
  farthestNeed,
  hikingLayer,
  livelyLayer,
  names,
  needWithin,
  terrainLayer,
  topWeight,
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
  'How close the nearest Trader Joe’s, ALDI or Lidl is.',
  'How close the nearest Target store is.',
  'How close the nearest Life Time, Equinox or similar full-service gym is.',
  'How close the nearest library is. Within 2 miles gets full marks, fading to none at 10.',
  'How close the nearest five coffee shops are. Each counts fully within 2 miles, fading to nothing at 10.',
  'How much the ground rises and falls. Hillier places score higher.',
  'How easy it is to get around on foot, from the EPA’s walkability index. It looks at street layout, mix of uses and transit.',
  'How close a small town with plenty of independent shops, cafés and arts venues is. The best one within 15 miles counts. Towns with over 100,000 people within 7 miles don’t.',
  'How many miles of trail and how much open public land are within 5 and 10 miles.',
]
const levels = [
  ['off', 'Off'],
  ['want', 'Want'],
  ['need', 'Must have'],
] as const

function needText(j: number, cutoff: number) {
  if (j === livelyLayer)
    return `Only within ${cutoff} mi of a small town that counts.`
  if (j === hikingLayer) return 'Only places with above-average hiking access.'
  if (j === terrainLayer) return 'Only the hillier half of the region.'
  const [one, many] =
    j === 3 ? ['library', 'libraries'] : ['coffee shop', 'coffee shops']
  return `Only places with ${cutoff > 1 ? `${cutoff}+ ${many}` : `a ${one}`} within 5 mi.`
}

export default function PreferenceRow({
  j,
  p,
  cutoff,
  impact,
  change,
  children,
}: {
  j: number
  p: Preference
  cutoff: number
  impact?: Impact[`need-${number}`]
  change: (v: Partial<Preference>) => void
  // More settings, shown while the layer is on.
  children?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const Icon = icons[j]
  const level = !p.on ? 'off' : p.required ? 'need' : 'want'
  const most = p.weight === topWeight
  const about = `about-layer-${j}`
  return (
    <div className={'preference' + (p.on ? '' : ' off')}>
      <div className="row">
        <button
          className="layer-title"
          aria-expanded={open}
          aria-controls={about}
          onClick={() => setOpen(!open)}
        >
          <span className="layer-icon">
            <Icon size={18} strokeWidth={2} />
          </span>
          <strong>
            {names[j]}
            {p.on && most && (
              <Star
                className="most"
                size={13}
                role="img"
                aria-label="Matters most"
              />
            )}
          </strong>
          <ChevronDown className="more" size={14} />
        </button>
        <Segments
          label={names[j]}
          options={levels}
          value={level}
          change={(next) =>
            change({ on: next !== 'off', required: next === 'need' })
          }
        />
      </div>
      <div className="layer-about" id={about} hidden={!open}>
        <p>{descriptions[j]}</p>
        <button
          className="check"
          aria-pressed={p.on && most}
          onClick={() =>
            change(
              p.on && most
                ? { weight: baseWeight }
                : { on: true, weight: topWeight },
            )
          }
        >
          <span>
            <Star size={11} />
          </span>
          Matters most (counts double)
        </button>
      </div>
      {level === 'need' && (
        <div className="need">
          {j === walkabilityLayer ? (
            <Slider
              id="walk-minimum"
              label="Lowest walkability"
              text={walkCutoff(p) + ' / 100'}
              min={0.1}
              max={100}
              step={0.1}
              value={walkCutoff(p)}
              change={(value) => change({ walkMinimum: value })}
            />
          ) : j < distanceLayers ? (
            <Slider
              id={`need-miles-${j}`}
              label="Farthest away"
              text={needWithin(p, j) + ' mi'}
              min={1}
              max={farthestNeed}
              value={needWithin(p, j)}
              change={(value) => change({ miles: value })}
            />
          ) : (
            <p>{needText(j, cutoff)}</p>
          )}
          <ImpactNote impact={impact} />
        </div>
      )}
      {p.on && children}
    </div>
  )
}
