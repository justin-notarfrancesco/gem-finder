import { useMemo, useState } from 'react'
import { Building2, X } from 'lucide-react'
import type { Impact } from './impact'
import { FilterCard, Segments } from './controls'
import type { Grid } from './data'
import type { UrbanSettings } from './urban'

const populationLabel = (value: number) =>
  value === 1000000 ? '1M+' : value / 1000 + 'k+'
const populationOptions = [100000, 250000, 500000, 1000000].map(
  (value) => [value, populationLabel(value)] as const,
)
const modes = [
  ['off', 'Any'],
  ['population', 'By size'],
  ['cities', 'By name'],
] as const
const distances = [
  [3, '3 mi'],
  [5, '5 mi'],
  [10, '10 mi'],
  ['whole', 'All suburbs'],
] as const
function normalize(value: string) {
  return value
    .toLowerCase()
    .replace(/[.,]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^cincinatti\b/, 'cincinnati')
}

export default function UrbanFilter({
  g,
  settings,
  impact,
  update,
}: {
  g: Grid
  settings: UrbanSettings
  impact?: Impact[keyof Impact]
  update: (v: UrbanSettings) => void
}) {
  const [query, setQuery] = useState('')
  const { mode, cities, threshold, distance } = settings
  const change = (v: Partial<UrbanSettings>) => update({ ...settings, ...v })
  const results = useMemo(() => {
    const term = normalize(query)
    if (!term) return []
    const matches: number[] = []
    for (let j = 0; j < g.cities.length; j++) {
      if (g.search[j] < 0 || cities.includes(j)) continue
      if (normalize(g.cities[j].join(' ')).startsWith(term)) matches.push(j)
    }
    return matches
      .sort((a, b) => g.cities[a][0].length - g.cities[b][0].length)
      .slice(0, 8)
  }, [query, cities, g])
  function add(j: number) {
    change({ cities: [...cities, j] })
    setQuery('')
  }
  const summary =
    mode === 'population'
      ? populationLabel(threshold)
      : mode === 'off' || !cities.length
        ? 'Any'
        : cities.length === 1
          ? g.cities[cities[0]].join(', ')
          : cities.length + ' cities'
  const active = mode === 'population' || (mode === 'cities' && !!cities.length)
  const isRural =
    mode === 'cities' && cities.some((j) => g.urban?.places[j]?.[0] === -1)
  return (
    <FilterCard
      icon={Building2}
      title="City size and distance"
      summary={summary}
      impact={impact}
      active={active}
      onClose={() => setQuery('')}
    >
      <Segments
        label="Cities to avoid"
        options={modes}
        value={mode}
        change={(key) => change({ mode: key })}
      />
      {mode === 'cities' && (
        <>
          <input
            type="search"
            placeholder="Add a city or town"
            aria-label="Add a city or town to exclude"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && results.length) {
                e.preventDefault()
                add(results[0])
              }
              if (e.key === 'Escape') {
                e.stopPropagation()
                setQuery('')
              }
            }}
          />
          {query.trim() && (
            <div className="city-results">
              {results.map((j) => (
                <button key={j} onClick={() => add(j)}>
                  {g.cities[j].join(', ')}
                </button>
              ))}
              {!results.length && <p>No other matching places</p>}
            </div>
          )}
          {cities.length > 0 && (
            <div className="chips removable">
              {cities.map((j) => {
                const name = g.cities[j].join(', ')
                return (
                  <button
                    key={j}
                    aria-label={'Remove ' + name}
                    onClick={() =>
                      change({ cities: cities.filter((i) => i !== j) })
                    }
                  >
                    {name}
                    <X size={14} />
                  </button>
                )
              })}
              <button
                className="link"
                onClick={() => {
                  change({ cities: [] })
                  setQuery('')
                }}
              >
                Clear cities
              </button>
            </div>
          )}
        </>
      )}
      {mode === 'population' && (
        <>
          <h3>Urban areas with at least</h3>
          <Segments
            label="Minimum urban area population"
            options={populationOptions}
            value={threshold}
            change={(value) => change({ threshold: value })}
          />
        </>
      )}
      {active && (
        <>
          <h3>Stay this far from city limits</h3>
          <Segments
            label="Distance from city limits"
            options={distances}
            value={distance}
            change={(value) => change({ distance: value })}
          />
        </>
      )}
      <p>
        {!active
          ? mode === 'cities'
            ? 'Add the cities you want to stay away from.'
            : 'Hide cities above a size you pick, or by name, along with their suburbs.'
          : distance === 'whole'
            ? 'Hides each city and all of its suburbs, even across state lines.'
            : `Hides each city and its suburbs within ${distance} miles, even across state lines.`}
        {mode === 'population' &&
          g.urban &&
          ` ${g.urban.areas.filter((a) => a.population >= threshold).length} urban areas match (2020 Census).`}
      </p>
      {isRural && (
        <p>
          For a town outside any urban area, the distance applies in every
          direction. All suburbs covers just the town.
        </p>
      )}
    </FilterCard>
  )
}
