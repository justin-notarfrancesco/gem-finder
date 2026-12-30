import { ChevronDown } from 'lucide-react'
import { Chips, Slider } from './controls'
import {
  fewestSpots,
  isStandard,
  mostResidents,
  spotKeys,
  spotKinds,
  townDefaults,
  type TownSettings,
} from './lively'
import { townMiles } from './score'

const options = spotKeys.map((key) => [key, spotKinds[key][0]] as const)

export default function TownFilter({
  settings,
  update,
}: {
  settings: TownSettings
  update: (next: TownSettings) => void
}) {
  const { people, miles, spots, kinds } = settings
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
        id="town-people"
        label="Most people within 7 mi of town"
        text={people.toLocaleString('en-US')}
        min={5000}
        max={mostResidents}
        step={5000}
        value={people}
        change={(value) => change({ people: value })}
      />
      <Slider
        id="town-miles"
        label="Farthest town"
        text={miles + ' mi'}
        min={1}
        max={townMiles}
        value={miles}
        change={(value) => change({ miles: value })}
      />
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
