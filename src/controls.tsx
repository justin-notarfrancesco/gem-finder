import type { CSSProperties, ReactNode } from 'react'
import { Check, ChevronDown, type LucideIcon } from 'lucide-react'
import type { Impact } from './impact'
import { grade } from './score'

// The panel uses one control per kind of question: Segments pick one option,
// Chips pick any number, and Slider sets an amount.
export function Segments<T extends string | number>({
  label,
  options,
  value,
  change,
}: {
  label: string
  options: readonly (readonly [T, string])[]
  // Undefined leaves every option unpressed.
  value: T | undefined
  change: (next: T) => void
}) {
  return (
    <div className="segments" role="group" aria-label={label}>
      {options.map(([key, text]) => (
        <button
          key={key}
          aria-pressed={key === value}
          onClick={() => change(key)}
        >
          {text}
        </button>
      ))}
    </div>
  )
}

export function Chips<T extends string>({
  label,
  options,
  selected,
  toggle,
}: {
  label: string
  options: readonly (readonly [T, string])[]
  selected: (key: T) => boolean
  toggle: (key: T) => void
}) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {options.map(([key, text]) => (
        <button
          key={key}
          aria-pressed={selected(key)}
          onClick={() => toggle(key)}
        >
          {selected(key) && <Check size={13} strokeWidth={3} />}
          {text}
        </button>
      ))}
    </div>
  )
}

export function Slider({
  id,
  label,
  text,
  min,
  max,
  step = 1,
  value,
  ends,
  change,
}: {
  id: string
  label: string
  text: string
  min: number
  max: number
  step?: number
  value: number
  ends?: [string, string]
  change: (next: number) => void
}) {
  const fill = ((value - min) / (max - min)) * 100 + '%'
  return (
    <div className="slider">
      <div className="row">
        <label htmlFor={id}>{label}</label>
        <output htmlFor={id}>{text}</output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={text}
        style={{ '--pct': fill } as CSSProperties}
        onChange={(e) => change(e.target.valueAsNumber)}
      />
      {ends && (
        <div className="row ends" aria-hidden="true">
          <span>{ends[0]}</span>
          <span>{ends[1]}</span>
        </div>
      )}
    </div>
  )
}

export const count = (n: number) => n.toLocaleString('en-US')
type OneImpact = Impact[keyof Impact]
// What a filter costs, so people can tell which one to loosen.
export function ImpactNote({ impact }: { impact?: OneImpact }) {
  if (!impact) return null
  const { hides } = impact
  return (
    <p className="impact">
      Hides {count(hides)} {hides === 1 ? 'area' : 'areas'}
    </p>
  )
}

// Every place filter is a row that states its current setting.
export function FilterCard({
  icon: Icon,
  title,
  summary,
  active,
  impact,
  onClose,
  children,
}: {
  icon: LucideIcon
  title: string
  summary: string
  active: boolean
  impact?: OneImpact
  onClose?: () => void
  children: ReactNode
}) {
  return (
    <details
      className={'card' + (active ? ' active' : '')}
      onToggle={(e) => {
        if (!e.currentTarget.open) onClose?.()
      }}
    >
      <summary>
        <Icon size={16} />
        <span>{title}</span>
        <small>{summary}</small>
        <ChevronDown size={16} />
      </summary>
      <div className="card-body">
        {children}
        {active && <ImpactNote impact={impact} />}
      </div>
    </details>
  )
}

// Each letter has its own hue: darkest for a plus, lightest for a minus. All
// stay readable on white. S is in gold instead, from the stylesheet.
export const gradeColors: Record<string, string> = {
  'A+': '#0a4a22',
  A: '#14702f',
  'A−': '#2a8743',
  'B+': '#123f7a',
  B: '#1f5fae',
  'B−': '#3a78cc',
  'C+': '#5c4300',
  C: '#7d5c00',
  'C−': '#966f00',
  'D+': '#7f3300',
  D: '#a84400',
  'D−': '#c95400',
  F: '#b3161b',
}

// A Gem score's letter, centered in a box of one size so grades line up.
export function Grade({ score }: { score: number }) {
  const letter = grade(score)
  return (
    <b
      className={letter === 'S' ? 'grade gold' : 'grade'}
      style={{ color: gradeColors[letter] }}
    >
      {letter}
    </b>
  )
}
