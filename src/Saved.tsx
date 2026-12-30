import { useEffect, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { viewed } from './analytics'
import { riskKeys, riskLevel, risks } from './climate'
import { county, label, loadDetails, type Details, type Grid } from './data'
import { phrase } from './Details'
import { Grade } from './controls'
import Dialog from './Dialog'
import { detailsWith, type Lively } from './lively'
import { displayOrder, names, type Preference, type Result } from './score'
import { densityAt } from './towns'
import { closestShore, waterDefaults } from './water'

const most = 4
const scoreMark = (r: Result, i: number) =>
  r.scores[i] >= 0 ? (
    <Grade score={r.scores[i]} />
  ) : (
    <b>{r.total ? 'Ruled out' : '–'}</b>
  )

type Props = {
  g: Grid
  result: Result
  prefs: Preference[]
  // Scores under someone's own town limits, if any.
  lively?: Lively
  saved: number[]
  selected: number
  choose: (i: number) => void
  remove: (i: number) => void
}
export default function Saved(props: Props) {
  const { g, result, saved, selected, choose, remove } = props
  const [skipped, setSkipped] = useState<number[]>([])
  const [comparing, setComparing] = useState(false)
  const picked = saved.filter((i) => !skipped.includes(i)).slice(0, most)
  if (!saved.length)
    return (
      <p className="empty">
        Nothing saved yet. Open a place and choose Save to keep it here and
        compare it with others. Saved places stay in this browser.
      </p>
    )
  return (
    <>
      <ul className="saved">
        {saved.map((i) => {
          const on = picked.includes(i)
          return (
            <li key={i}>
              <input
                type="checkbox"
                aria-label={'Compare ' + label(g, i)}
                checked={on}
                disabled={!on && picked.length === most}
                onChange={() =>
                  setSkipped(
                    on ? [...skipped, i] : skipped.filter((v) => v !== i),
                  )
                }
              />
              <button
                className={selected === i ? 'chosen' : ''}
                onClick={() => choose(i)}
              >
                <span className="place">
                  <strong>{label(g, i)}</strong>
                  <small>{county(g, i)}</small>
                </span>
                {scoreMark(result, i)}
              </button>
              <button
                className="icon"
                aria-label={'Remove ' + label(g, i)}
                onClick={() => remove(i)}
              >
                <X size={16} />
              </button>
            </li>
          )
        })}
      </ul>
      <button
        className="primary"
        disabled={picked.length < 2}
        onClick={() => setComparing(true)}
      >
        {picked.length < 2
          ? 'Pick two or more to compare'
          : `Compare ${picked.length} places`}
      </button>
      {saved.length > most && (
        <p className="muted">You can compare up to {most} at once.</p>
      )}
      {comparing && (
        <Compare
          {...props}
          picked={picked}
          close={() => setComparing(false)}
        />
      )}
    </>
  )
}

function Compare({
  g,
  result,
  prefs,
  lively,
  picked,
  close,
}: Props & { picked: number[]; close: () => void }) {
  const [details, setDetails] = useState<Details[]>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    viewed('/compare')
    let current = true
    Promise.all(picked.map((i) => loadDetails(Math.floor(i / g.chunk)))).then(
      (list) =>
        current &&
        setDetails(
          list.map((d, k) =>
            detailsWith(d, picked[k] - (picked[k] % g.chunk), lively),
          ),
        ),
      () => current && setFailed(true),
    )
    return () => {
      current = false
    }
  }, [])
  const rows: [string, (d: Details, row: number, i: number) => ReactNode][] = [
    ['Gem score', (_d, _row, i) => scoreMark(result, i)],
    ...displayOrder.map((j): (typeof rows)[number] => [
      names[j] + (prefs[j].on ? '' : ' (off)'),
      (d, row) => phrase(d, row, j),
    ]),
    [
      'Nearest major airport',
      (d, row) =>
        `${d.airports[d.nearestAirport[row]].code}, ${(d.airportTenths[row] / 10).toFixed(1)} mi`,
    ],
    [
      'Nearest shoreline',
      (d, row) => {
        const { name, miles } = closestShore(d.water, waterDefaults(), row)
        return `${name}, ${miles.toFixed(1)} mi`
      },
    ],
    [
      'People per sq mi',
      (d, row) =>
        densityAt(d.smallTowns, row)?.toLocaleString('en-US') ?? 'No data',
    ],
    ...riskKeys.map((key): (typeof rows)[number] => [
      risks[key].title,
      (d, row) => riskLevel(d.climate, key, row),
    ]),
  ]
  return (
    <Dialog title="Compare places" className="compare" close={close}>
      {details ? (
        <div className="table" tabIndex={0} role="region" aria-label="Comparison">
          <table>
            <thead>
              <tr>
                <td />
                {picked.map((i) => (
                  <th key={i} scope="col">
                    {label(g, i)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(([title, text]) => (
                <tr key={title}>
                  <th scope="row">{title}</th>
                  {picked.map((i, k) => {
                    const value = text(details[k], i % g.chunk, i)
                    return (
                      <td key={i} className={value === 'High' ? 'miss' : ''}>
                        {value}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p role="status">
          {failed
            ? 'Couldn’t load these places. Close this and try again.'
            : 'Loading places…'}
        </p>
      )}
    </Dialog>
  )
}
