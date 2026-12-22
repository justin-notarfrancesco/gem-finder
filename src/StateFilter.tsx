import { MapPin } from 'lucide-react'
import { Chips, FilterCard } from './controls'

export const stateNames: Record<string, string> = {
  AL: 'Alabama',
  AR: 'Arkansas',
  CO: 'Colorado',
  CT: 'Connecticut',
  DC: 'District of Columbia',
  DE: 'Delaware',
  FL: 'Florida',
  GA: 'Georgia',
  IA: 'Iowa',
  IL: 'Illinois',
  IN: 'Indiana',
  KS: 'Kansas',
  KY: 'Kentucky',
  LA: 'Louisiana',
  MA: 'Massachusetts',
  MD: 'Maryland',
  ME: 'Maine',
  MI: 'Michigan',
  MN: 'Minnesota',
  MO: 'Missouri',
  MS: 'Mississippi',
  MT: 'Montana',
  NC: 'North Carolina',
  ND: 'North Dakota',
  NE: 'Nebraska',
  NH: 'New Hampshire',
  NJ: 'New Jersey',
  NM: 'New Mexico',
  NY: 'New York',
  OH: 'Ohio',
  OK: 'Oklahoma',
  PA: 'Pennsylvania',
  RI: 'Rhode Island',
  SC: 'South Carolina',
  SD: 'South Dakota',
  TN: 'Tennessee',
  TX: 'Texas',
  VA: 'Virginia',
  VT: 'Vermont',
  WI: 'Wisconsin',
  WV: 'West Virginia',
  WY: 'Wyoming',
}

function summarize(states: string[], excluded: Set<string>) {
  if (!excluded.size) return 'All'
  const shown = states.filter((code) => !excluded.has(code))
  if (!shown.length) return 'None'
  if (shown.length === 1) return stateNames[shown[0]]
  if (shown.length <= 3) return shown.join(', ')
  if (excluded.size <= 3) return 'All but ' + [...excluded].sort().join(', ')
  return `${shown.length} of ${states.length}`
}

export default function StateFilter({
  states,
  excluded,
  update,
}: {
  states: string[]
  excluded: Set<string>
  update: (next: Set<string>) => void
}) {
  return (
    <FilterCard
      icon={MapPin}
      title="States"
      summary={summarize(states, excluded)}
      active={excluded.size > 0}
    >
      <div className="row">
        <button className="link" onClick={() => update(new Set())}>
          Select all
        </button>
        <button className="link" onClick={() => update(new Set(states))}>
          Clear all
        </button>
      </div>
      <Chips
        label="States to show"
        options={states.map((code) => [code, stateNames[code]] as const)}
        selected={(code) => !excluded.has(code)}
        toggle={(code) => {
          const next = new Set(excluded)
          if (!next.delete(code)) next.add(code)
          update(next)
        }}
      />
    </FilterCard>
  )
}
