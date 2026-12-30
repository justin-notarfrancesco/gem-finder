import { CloudLightning } from 'lucide-react'
import type { Impact } from './impact'
import { Chips, FilterCard, Segments } from './controls'
import { riskKeys, risks, type ClimateSettings } from './climate'

const levels = [
  ['high', 'High only'],
  ['elevated', 'Elevated and high'],
] as const

export default function ClimateFilter({
  settings,
  impact,
  update,
}: {
  settings: ClimateSettings
  impact?: Impact[keyof Impact]
  update: (next: ClimateSettings) => void
}) {
  const { avoid, from } = settings
  return (
    <FilterCard
      icon={CloudLightning}
      title="Avoid climate risks"
      summary={
        avoid.length === riskKeys.length
          ? 'All three'
          : avoid.map((key) => risks[key].short).join(', ') || 'None'
      }
      impact={impact}
      active={avoid.length > 0}
    >
      <Chips
        label="Climate risks to avoid"
        options={riskKeys.map((key) => [key, risks[key].title] as const)}
        selected={(key) => avoid.includes(key)}
        toggle={(key) =>
          update({
            ...settings,
            avoid: riskKeys.filter((k) => avoid.includes(k) !== (k === key)),
          })
        }
      />
      <h3>Risk levels to hide</h3>
      <Segments
        label="Risk levels to hide"
        options={levels}
        value={from}
        change={(next) => update({ ...settings, from: next })}
      />
      <p>
        No place is climate-proof. This doesn’t cover river flooding on flatter
        land, wind or wildfire, so check a specific address before you move.
      </p>
    </FilterCard>
  )
}
