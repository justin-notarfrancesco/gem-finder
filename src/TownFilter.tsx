import { ChevronDown } from 'lucide-react'
import { Chips, Slider } from './controls'
import {
  fewestSpots,
  isStandard,
  spotKeys,
  spotKinds,
  townDefaults,
  type TownSettings,
} from './lively'

const options = spotKeys.map((key) => [key, spotKinds[key][0]] as const)

export default function TownFilter({
  settings,
  update,
}: {
  settings: TownSettings
  update: (next: TownSettings) => void
}) {
  const { spots, kinds } = settings
  const change = (v: Partial<TownSettings>) => update({ ...settings, ...v })
  const standard = isStandard(settings)
  return (
    <details className="town-parts">
      <summary>
        <span>What counts as lively</span>
        <small>{standard ? 'Standard' : 'Customized'}</small>
        <ChevronDown size={14} />
      </summary>
      <p>
        A town scores on how many independent spots cluster downtown, in all and
        for its population. Closer towns count more. Narrow which towns count:
      </p>
      <Slider
        id="town-spots"
        label="Fewest independent spots"
        text={String(spots)}
        min={fewestSpots}
        max={100}
        step={5}
        value={spots}
        change={(value) => change({ spots: value })}
      />
      <h4>Must include</h4>
      <Chips
        label="Kinds of spot the town must include"
        options={options}
        selected={(key) => kinds.includes(key)}
        toggle={(key) =>
          change({
            kinds: spotKeys.filter((k) => kinds.includes(k) !== (k === key)),
          })
        }
      />
      {!standard && (
        <button className="link" onClick={() => update(townDefaults())}>
          Back to standard
        </button>
      )}
    </details>
  )
}
