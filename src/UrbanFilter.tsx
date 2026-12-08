import { useMemo, useState } from 'react'
import { Building2, ChevronDown, X } from 'lucide-react'
import type { Grid } from './data'
import type { UrbanSettings } from './urban'

const populationOptions = [100000, 250000, 500000, 1000000]
const populationLabel = (value: number) =>
  value === 1000000 ? '1M+' : value / 1000 + 'k+'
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
  update,
}: {
  g: Grid
  settings: UrbanSettings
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
      if (!g.urban.places[j] || cities.includes(j)) continue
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
        ? 'None'
        : cities.length === 1
          ? '1 city'
          : cities.length + ' cities'
  const isRural =
    mode === 'cities' && cities.some((j) => g.urban.places[j]?.[0] === -1)
  return (
    <details
      className="states urban"
      onToggle={(e) => {
        if (!e.currentTarget.open) setQuery('')
      }}
    >
      <summary>
        <Building2 size={16} />
        Exclude urban areas<small>{summary}</small>
        <ChevronDown size={16} />
      </summary>
      <div className="state-options">
        <div
          className="urban-switch"
          role="group"
          aria-label="Urban exclusion mode"
        >
          {(['cities', 'population', 'off'] as const).map((key) => (
            <button
              key={key}
              aria-pressed={mode === key}
              onClick={() => change({ mode: key })}
            >
              {key === 'cities'
                ? 'Cities'
                : key === 'population'
                  ? 'Population'
                  : 'Off'}
            </button>
          ))}
        </div>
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
              <div className="state-list urban-results">
                {results.map((j) => (
                  <button key={j} onClick={() => add(j)}>
                    {g.cities[j].join(', ')}
                  </button>
                ))}
                {!results.length && <p>No other matching places</p>}
              </div>
            )}
            {cities.length > 0 && (
              <div className="urban-chips">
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
            <label className="urban-threshold">
              Urban area population
              <select
                value={threshold}
                onChange={(e) => change({ threshold: +e.target.value })}
              >
                {populationOptions.map((p) => (
                  <option key={p} value={p}>
                    {p.toLocaleString('en-US')}+
                  </option>
                ))}
              </select>
            </label>
            <p>
              {g.urban.areas.filter((a) => a.population >= threshold).length}{' '}
              urban areas meet this 2020 Census threshold. Distances start at
              their named cities’ limits.
            </p>
          </>
        )}
        {mode !== 'off' && (
          <>
            <strong>Distance from city limits</strong>
            <div
              className="urban-distance"
              role="group"
              aria-label="Distance from city limits"
            >
              {([3, 5, 10, 'whole'] as const).map((d) => (
                <button
                  key={d}
                  aria-pressed={distance === d}
                  onClick={() => change({ distance: d })}
                >
                  {d === 'whole' ? 'Full area' : d + ' mi'}
                </button>
              ))}
            </div>
            <p>
              {distance === 'whole'
                ? 'Hide the city and every hex touching its Census urban area, including suburbs across state lines.'
                : 'Hide the city and nearby hexes in its Census urban area, even across state lines. Distance is measured to each hex center.'}
            </p>
            {isRural && (
              <p>
                Outside Census urban areas, distances apply in all directions.
                Full area covers the town itself.
              </p>
            )}
          </>
        )}
      </div>
    </details>
  )
}
