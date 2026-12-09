import type { CSSProperties } from 'react'
import { Waves } from 'lucide-react'
import {
  lakeSizes,
  waterTypes,
  type WaterSettings,
  type WaterType,
} from './water'

export default function WaterFilter({
  settings,
  update,
}: {
  settings: WaterSettings
  update: (next: WaterSettings) => void
}) {
  const { enabled, miles, acres, types } = settings
  return (
    <div className="states optional-filter water">
      <button
        className="filter-toggle"
        role="switch"
        aria-checked={enabled}
        onClick={() => update({ ...settings, enabled: !enabled })}
      >
        <Waves size={16} />
        Near water
        <span className="switch" aria-hidden="true">
          <span />
        </span>
      </button>
      {enabled && (
        <div className="walk-minimum">
          <div className="row">
            <label htmlFor="shore-radius">Distance to shore</label>
            <output htmlFor="shore-radius">{miles} mi</output>
          </div>
          <input
            type="range"
            id="shore-radius"
            min={1}
            max={50}
            step={1}
            value={miles}
            aria-valuetext={miles === 1 ? '1 mile' : miles + ' miles'}
            style={{ '--pct': ((miles - 1) / 49) * 100 + '%' } as CSSProperties}
            onChange={(e) =>
              update({ ...settings, miles: e.target.valueAsNumber })
            }
          />
          <div className="walk-presets">
            {[1, 5, 10, 25, 50].map((value) => (
              <button
                key={value}
                aria-pressed={value === miles}
                onClick={() => update({ ...settings, miles: value })}
              >
                {value} mi
              </button>
            ))}
          </div>
          <fieldset>
            <legend>Match any selected shoreline</legend>
            {(Object.keys(waterTypes) as WaterType[]).map((key) => {
              const checked = types.includes(key)
              return (
                <label key={key}>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={checked && types.length === 1}
                    onChange={() =>
                      update({
                        ...settings,
                        types: checked
                          ? types.filter((t) => t !== key)
                          : [...types, key],
                      })
                    }
                  />
                  {waterTypes[key]}
                </label>
              )
            })}
          </fieldset>
          {types.includes('inland') && (
            <div
              className="water-sizes"
              role="group"
              aria-label="Minimum inland lake size"
            >
              Minimum inland lake size (acres)
              <div className="walk-presets">
                {lakeSizes.map((size) => (
                  <button
                    key={size}
                    aria-pressed={size === acres}
                    onClick={() => update({ ...settings, acres: size })}
                  >
                    {size.toLocaleString('en-US')}+
                  </button>
                ))}
              </div>
            </div>
          )}
          <p>
            Straight-line distance includes private shores. Public access may
            vary.
          </p>
        </div>
      )}
    </div>
  )
}
