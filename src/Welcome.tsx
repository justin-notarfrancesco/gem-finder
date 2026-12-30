import { useState } from 'react'
import Dialog from './Dialog'
import { custom, starts, type StartKey } from './presets'
import { StatePicker } from './StateFilter'

export default function Welcome({
  states,
  start,
  close,
}: {
  states: string[]
  start: (preset: StartKey, states: string[]) => void
  close: () => void
}) {
  const [preset, setPreset] = useState<StartKey>(starts[0].key)
  const [chosen, setChosen] = useState<string[]>([])
  return (
    <Dialog
      title="What kind of place are you looking for?"
      lead={
        <div className="intro">
          <img src="/gem.svg" alt="" width={34} height={34} />
          <div>
            <strong>Gem Finder</strong>
            <span>Places to live, scored your way</span>
          </div>
        </div>
      }
      className="welcome"
      close={close}
    >
      <p>
        Pick a starting point and Gem Finder ranks every area for it. You can
        change anything afterward, or choose Custom to build your own mix.
      </p>
      <div className="kinds" role="group" aria-label="Kind of place">
        {starts.map((p) => (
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
          {preset === custom.key ? 'Choose what matters' : 'Show places'}
        </button>
        <button className="link" onClick={close}>
          Skip
        </button>
      </div>
    </Dialog>
  )
}
