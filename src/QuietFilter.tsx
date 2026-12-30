import { Trees } from 'lucide-react'
import type { Impact } from './impact'
import { FilterCard, Slider } from './controls'
import { aroundMiles } from './score'
import type { QuietSettings } from './towns'

const most = 1000
const step = 50

export default function QuietFilter({
  quiet,
  impact,
  update,
}: {
  quiet: QuietSettings
  impact?: Impact[keyof Impact]
  update: (next: QuietSettings) => void
}) {
  const { enabled, people } = quiet
  const limit = people.toLocaleString('en-US')
  return (
    <FilterCard
      icon={Trees}
      title="Quiet surroundings"
      summary={enabled ? `Max ${limit}/sq mi` : 'Any'}
      impact={impact}
      active={enabled}
    >
      <Slider
        id="quiet-people"
        label="Most people per square mile"
        text={enabled ? limit : 'Any'}
        min={step}
        max={most + step}
        step={step}
        value={enabled ? people : most + step}
        ends={[String(step), 'Any']}
        change={(value) =>
          update(
            value > most
              ? { ...quiet, enabled: false }
              : { enabled: true, people: value },
          )
        }
      />
      <p>
        Averaged within {aroundMiles} miles. 250 still allows homes near a village.
      </p>
    </FilterCard>
  )
}
