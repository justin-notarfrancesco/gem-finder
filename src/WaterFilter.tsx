import { Waves } from 'lucide-react'
import type { Impact } from './impact'
import { Chips, FilterCard, Segments, Slider } from './controls'
import {
  lakeSizes,
  waterTypes,
  type WaterSettings,
  type WaterType,
} from './water'

const typeOptions = Object.entries(waterTypes) as [WaterType, string][]
const sizeOptions = lakeSizes.map(
  (size) => [size, size.toLocaleString('en-US') + '+'] as const,
)

export default function WaterFilter({
  settings,
  impact,
  update,
}: {
  settings: WaterSettings
  impact?: Impact[keyof Impact]
  update: (next: WaterSettings) => void
}) {
  const { enabled, miles, acres, types } = settings
  return (
    <FilterCard
      icon={Waves}
      title="Near water"
      summary={enabled ? `Within ${miles} mi` : 'Any'}
      impact={impact}
      active={enabled}
    >
      <Chips
        label="Kinds of water"
        options={typeOptions}
        selected={(key) => types.includes(key)}
        toggle={(key) => {
          const next = types.includes(key)
            ? types.filter((t) => t !== key)
            : [...types, key]
          update({ ...settings, types: next, enabled: next.length > 0 })
        }}
      />
      {enabled && (
        <Slider
          id="shore-radius"
          label="Maximum distance"
          text={miles + ' mi'}
          min={1}
          max={50}
          value={miles}
          change={(value) => update({ ...settings, miles: value })}
        />
      )}
      {enabled && types.includes('inland') && (
        <>
          <h3>Smallest lake, in acres</h3>
          <Segments
            label="Smallest lake, in acres"
            options={sizeOptions}
            value={acres}
            change={(size) => update({ ...settings, acres: size })}
          />
        </>
      )}
      <p>
        {enabled
          ? 'Straight-line distance to the closest shore you picked. Some shores are private.'
          : 'Pick one or more to show only places nearby.'}
      </p>
    </FilterCard>
  )
}
