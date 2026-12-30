import { useState } from 'react'
import { MapPin } from 'lucide-react'
import { Chips, FilterCard } from './controls'
import type { Impact } from './impact'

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

// Whole states outside the map, so search can say so.
export const uncovered = [
  'Alaska',
  'Arizona',
  'California',
  'Colorado',
  'Hawaii',
  'Idaho',
  'Montana',
  'Nevada',
  'Oregon',
  'Utah',
  'Washington',
  'Wyoming',
]

function summarize(chosen: string[]) {
  if (!chosen.length) return 'Anywhere'
  if (chosen.length === 1) return stateNames[chosen[0]]
  return chosen.length <= 4 ? chosen.join(', ') : `${chosen.length} states`
}

export function StatePicker({
  states,
  chosen,
  update,
}: {
  states: string[]
  chosen: string[]
  update: (next: string[]) => void
}) {
  const [query, setQuery] = useState('')
  const term = query.trim().toLowerCase()
  const matches = states.filter(
    (code) =>
      stateNames[code].toLowerCase().includes(term) ||
      code.toLowerCase() === term,
  )
  const toggle = (code: string) =>
    update(
      states.filter((s) => (s === code) !== chosen.includes(s)),
    )
  return (
    <>
      <input
        type="search"
        placeholder="Find a state"
        aria-label="Find a state"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && term && matches.length) {
            e.preventDefault()
            toggle(matches[0])
            setQuery('')
          }
          if (e.key === 'Escape' && query) {
            e.preventDefault()
            e.stopPropagation()
            setQuery('')
          }
        }}
      />
      <Chips
        label="States to show"
        options={matches.map((code) => [code, stateNames[code]] as const)}
        selected={(code) => chosen.includes(code)}
        toggle={toggle}
      />
      {!matches.length && <p>No covered state matches.</p>}
    </>
  )
}

export default function StateFilter({
  states,
  chosen,
  impact,
  update,
}: {
  states: string[]
  chosen: string[]
  impact?: Impact[keyof Impact]
  update: (next: string[]) => void
}) {
  return (
    <FilterCard
      icon={MapPin}
      title="States"
      summary={summarize(chosen)}
      impact={impact}
      active={chosen.length > 0}
    >
      <div className="row">
        <p>
          {chosen.length
            ? 'Showing only the states you picked.'
            : 'Showing every state. Pick some to narrow it down.'}
        </p>
        {chosen.length > 0 && (
          <button className="link" onClick={() => update([])}>
            Clear
          </button>
        )}
      </div>
      <StatePicker states={states} chosen={chosen} update={update} />
    </FilterCard>
  )
}
