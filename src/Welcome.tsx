import { useState } from 'react'
import Dialog from './Dialog'
import { presets, type PresetKey } from './presets'
import { StatePicker } from './StateFilter'

export default function Welcome({
  states,
  start,
  close,
}: {
  states: string[]
  start: (preset: PresetKey, states: string[]) => void
  close: () => void
}) {
  const [preset, setPreset] = useState<PresetKey>(presets[0].key)
  const [chosen, setChosen] = useState<string[]>([])
  return (
    <Dialog
      title="What kind of place are you looking for?"
      className="welcome"
      close={close}
    >
      <p>
        Pick a starting point. Gem Finder ranks every area for it, and you can
        change anything afterward.
      </p>
      <div className="kinds" role="group" aria-label="Kind of place">
        {presets.map((p) => (
          <button
            key={p.key}
            aria-pressed={preset === p.key}
            onClick={() => setPreset(p.key)}
          >
            <strong>{p.title}</strong>
            <span>{p.note}</span>
          </button>
        ))}
      </div>
      <details>
        <summary>
          {chosen.length
            ? `Only in ${chosen.length === 1 ? '1 state' : chosen.length + ' states'}`
            : 'Only look in certain states (optional)'}
        </summary>
        <div className="state-picker">
          <StatePicker states={states} chosen={chosen} update={setChosen} />
        </div>
      </details>
      <div className="actions">
        <button className="primary" onClick={() => start(preset, chosen)}>
          Show places
        </button>
        <button className="link" onClick={close}>
          Skip
        </button>
      </div>
    </Dialog>
  )
}
