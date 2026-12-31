import { useEffect, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { viewed } from './analytics'
import { riskKeys, riskLevel, risks } from './climate'
import { county, loadDetails, townName, type Details, type Grid } from './data'
import { phrase } from './Details'
import { Grade } from './controls'
import Dialog from './Dialog'
import { detailsWith, type Lively } from './lively'
import {
  aroundMiles,
  displayOrder,
  names,
  layerCount,
  terrainLayer,
  walkabilityLayer,
  walkPoints,
  type Preference,
  type Result,
  type TownScores,
} from './score'
import { densityAt } from './towns'
import { closestShore, waterDefaults } from './water'

const most = 4
const scoreMark = ({ byTown: { scores }, result }: Props, town: number) =>
  scores[town] >= 0 ? (
    <Grade score={scores[town]} />
  ) : (
    <b>{result.total ? 'Ruled out' : '–'}</b>
  )

type Props = {
  g: Grid
  result: Result
  // Every town's score under the current settings.
  byTown: TownScores
  prefs: Preference[]
  // Scores under someone's own town limits, if any.
  lively?: Lively
  // All of these are towns.
  saved: number[]
  selected: number
  choose: (town: number) => void
  remove: (town: number) => void
}
export default function Saved(props: Props) {
  const { g, saved, selected, choose, remove } = props
  const [skipped, setSkipped] = useState<number[]>([])
  const [comparing, setComparing] = useState(false)
  const picked = saved.filter((i) => !skipped.includes(i)).slice(0, most)
  if (!saved.length)
    return (
      <p className="empty">
        Nothing saved yet. Open a place and choose Save town to keep it here
        and compare it with others. Saved towns stay in this browser.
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
                aria-label={'Compare ' + townName(g, i)}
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
                  <strong>{townName(g, i)}</strong>
                  <small>{county(g, g.centers[i])}</small>
                </span>
                {scoreMark(props, i)}
              </button>
              <button
                className="icon"
                aria-label={'Remove ' + townName(g, i)}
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
          : `Compare ${picked.length} towns`}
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
  picked,
  close,
  ...props
}: Props & { picked: number[]; close: () => void }) {
  const { g, prefs, lively, byTown } = props
  const { hexes, hills, walks } = g.spots
  const centers = picked.map((town) => hexes[byTown.spots[town]])
  // A town's own score for a layer that averages its surroundings.
  const around = (d: Details, row: number, j: number, extra: number) =>
    d.values[row * layerCount + j] + extra
  const [details, setDetails] = useState<Details[]>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    viewed('/compare')
    let current = true
    Promise.all(centers.map((i) => loadDetails(Math.floor(i / g.chunk)))).then(
      (list) =>
        current &&
        setDetails(
          list.map((d, k) =>
            detailsWith(d, centers[k] - (centers[k] % g.chunk), lively),
          ),
        ),
      () => current && setFailed(true),
    )
    return () => {
      current = false
    }
  }, [])
  const rows: [string, (d: Details, row: number, town: number) => ReactNode][] = [
    ['Town score', (_d, _row, town) => scoreMark(props, town)],
    ...displayOrder.map((j): (typeof rows)[number] => [
      names[j] + (prefs[j].on ? '' : ' (off)'),
      (d, row, town) =>
        j === terrainLayer
          ? `hillier than ${Math.floor(100 * around(d, row, j, hills[byTown.spots[town]]))}% of areas`
          : j === walkabilityLayer && d.raw[row * layerCount + j] >= 0
            ? `${walkPoints(around(d, row, j, walks[byTown.spots[town]])).toFixed(0)} out of 100`
            : phrase(d, row, j),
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
    <Dialog title="Compare towns" className="compare" close={close}>
      {details ? (
        <div className="table" tabIndex={0} role="region" aria-label="Comparison">
          <table>
            <thead>
              <tr>
                <td />
                {picked.map((i) => (
                  <th key={i} scope="col">
                    {townName(g, i)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(([title, text]) => (
                <tr key={title}>
                  <th scope="row">{title}</th>
                  {picked.map((i, k) => {
                    const value = text(details[k], centers[k] % g.chunk, i)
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
          <p className="muted">
            Hilly terrain and people per square mile are averages within{' '}
            {aroundMiles} miles. Walkability averages each town’s best area with
            the ones touching it.
          </p>
        </div>
      ) : (
        <p role="status">
          {failed
            ? 'Couldn’t load these towns. Close this and try again.'
            : 'Loading towns…'}
        </p>
      )}
    </Dialog>
  )
}
