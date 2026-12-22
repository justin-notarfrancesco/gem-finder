import { Plane } from 'lucide-react'
import { FilterCard, Slider } from './controls'
import type { airportDefaults } from './score'

const farthest = 100
type Radius = ReturnType<typeof airportDefaults>

export default function AirportFilter({
  radius,
  update,
}: {
  radius: Radius
  update: (next: Radius) => void
}) {
  const { enabled, miles } = radius
  return (
    <FilterCard
      icon={Plane}
      title="Near a major airport"
      summary={enabled ? `Within ${miles} mi` : 'Any'}
      active={enabled}
    >
      <Slider
        id="airport-radius"
        label="Maximum distance"
        text={enabled ? miles + ' mi' : 'Any distance'}
        min={5}
        max={farthest + 1}
        value={enabled ? miles : farthest + 1}
        ends={['5 mi', 'Any']}
        change={(value) =>
          update(
            value > farthest
              ? { ...radius, enabled: false }
              : { enabled: true, miles: value },
          )
        }
      />
      <p>
        Straight-line miles to the nearest FAA passenger hub. Driving times
        vary.
      </p>
    </FilterCard>
  )
}
