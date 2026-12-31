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
  'Distance to a Trader Joe’s, ALDI or Lidl.',
  'Distance to a Target.',
  'Distance to a Life Time, Equinox or similar gym.',
  'Distance to a library.',
  'Distance to the nearest five cafés or coffee shops, chains included.',
  'How much the ground rises and falls. Only the hilliest quarter of the map scores.',
  'The EPA’s walkability index.',
  'Distance to a downtown full of independent shops and arts.',
  'Trails and public land within 10 miles.',
]
const levels = [
  ['off', 'Off'],
  ['want', 'Want'],
  ['need', 'Must have'],
] as const

function needText(j: number, cutoff: number) {
  if (j === livelyLayer)
    return `Within ${cutoff} mi`
  if (j === hikingLayer) return 'Above average'
  if (j === terrainLayer) return 'In the hilliest quarter'
  const [one, many] =
    j === 3 ? ['library', 'libraries'] : ['café', 'cafés']
  return `${cutoff > 1 ? `${cutoff}+ ${many}` : `A ${one}`} within 5 mi`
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
          Count double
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
