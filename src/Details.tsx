import { useMemo, useState } from 'react'
import {
  Bookmark,
  ChevronDown,
  CloudLightning,
  Footprints,
  Link,
  MapPin,
  Plane,
  Signpost,
  Store,
  Trees,
  TriangleAlert,
  Waves,
  X,
} from 'lucide-react'
import { Grade, gradeColors } from './controls'
import { missesClimate, riskKeys, riskLevel, risks } from './climate'
import {
  county,
  label,
  townOf,
  townName,
  useDetails,
  type Details,
  type Grid,
} from './data'
import { cellHex } from './geometry'
import { detailsWith, spotCounts, spotKinds, type Lively } from './lively'
import type { Settings } from './plan'
import { descriptions } from './Preferences'
import { reasons } from './reasons'
import {
  belowMinimum,
  credit,
  contributions,
  displayOrder,
  grade,
  distanceLayers,
  hikingLayer,
  layerCount,
  livelyLayer,
  venueFade,
  names,
  aroundMiles,
  rawText,
  terrainLayer,
  townMiles,
  walkabilityLayer,
  walkPoints,
  type Preference,
  type Result,
} from './score'
import { stateNames } from './StateFilter'
import { densityAt, townNear } from './towns'
import { closestShore } from './water'

// How long settings take to reach the address bar.
export const urlDelay = 400

type HexProps = {
  excludedState: boolean
  excludedUrban: boolean
  // The settings the map is showing.
  settings: Settings
  // Scores under someone's own town limits, if any.
  lively?: Lively
  g: Grid
  i: number
  result: Result
}
export default function Detail({
  place,
  town,
  townSpot,
  townScore,
  saved,
  save,
  close,
  ...hex
}: HexProps & {
  place: number
  // The town these details stand for, or -1, the hex it is
  // scored at, and its score under these settings.
  town: number
  townSpot: number
  townScore: number
  saved: boolean
  save: () => void
  close: () => void
}) {
  const { g, i } = hex
  const centered = town >= 0 && (g.centers[town] === i || townSpot === i)
  // A town shows the score that ranks it, which averages some layers over the
  // areas around this hex. A ruled-out town is explained by the hex itself.
  const scored = townSpot === i && townScore >= 0
  const { prefs } = hex.settings
  const averages = scored
    ? [
        ...(prefs[walkabilityLayer].on
          ? ['walkability with the areas touching this one']
          : []),
        ...(prefs[terrainLayer].on ? [`hills within ${aroundMiles} miles`] : []),
      ].join(' and ')
    : ''
  const { details: loaded, failed, retry } = useDetails(g, i)
  const { lively } = hex
  const details = useMemo(() => {
    const d = loaded && detailsWith(loaded, i - (i % g.chunk), lively)
    return d && scored ? around(d, g, town, i) : d
  }, [loaded, i, g, lively, scored, town])
  const shared = place >= 0 && place !== g.city[i]
  const own = hex.result.scores[i]
  const score = scored ? townScore : own
  const title = shared
    ? g.cities[place].join(', ')
    : centered
      ? townName(g, town)
      : label(g, i)
  // A town's center can share a hex that is mostly in the next town.
  const elsewhere =
    !shared && centered && town !== townOf(g, i)
  return (
    <aside className="details floating" aria-label="Place details">
      <div className="row detail-top">
        <div>
          <h2>{title}</h2>
          <p>
            <MapPin size={14} />
            {elsewhere ? `Center is in ${label(g, i)}` : county(g, i)}
          </p>
        </div>
        <button className="icon" aria-label="Close details" onClick={close}>
          <X size={20} />
        </button>
      </div>
      {shared && (
        <p className="shared-hex">
          {g.city[i] & 0x8000
            ? 'Shared hex with its center outside the town. Scores cover the whole hex.'
            : `Shared hex centered in ${label(g, i)}. Scores cover the whole hex.`}
        </p>
      )}
      <div className="actions">
        {g.centers[town] >= 0 && (
          <button
            aria-pressed={saved}
            aria-label={`Save ${townName(g, town)}`}
            onClick={save}
          >
            <Bookmark size={15} />
            {saved ? 'Town saved' : 'Save town'}
          </button>
        )}
        <CopyLink />
      </div>
      <div className="scoreline">
        <div>
          <strong>Gem score</strong>
          {averages && own >= 0 && grade(own) !== grade(score) && (
            <p>
              Averages {averages}. On its own, this area gets {grade(own)}, its
              color on the map.
            </p>
          )}
        </div>
        <div>
          {score >= 0 ? (
            <Grade score={score} />
          ) : (
            <strong>
              {hex.result.total ? 'Ruled out' : 'Not scored'}
            </strong>
          )}
        </div>
      </div>
      {details ? (
        <Facts {...hex} d={details} score={score} averages={averages} />
      ) : (
        <p className="pending" role="status">
          {failed ? (
            <>
              Couldn’t load the details.{' '}
              <button className="link" onClick={retry}>
                Try again
              </button>
            </>
          ) : (
            'Loading details…'
          )}
        </p>
      )}
    </aside>
  )
}
// The details with a town's averaged layers in place of its hex's own.
function around(d: Details, g: Grid, town: number, i: number): Details {
  const { starts, hexes, hills, walks } = g.spots
  let k = starts[town]
  while (hexes[k] !== i) k++
  const at = (i % g.chunk) * layerCount
  const values = d.values.slice(),
    raw = d.raw.slice()
  values[at + terrainLayer] += hills[k]
  if (raw[at + walkabilityLayer] >= 0) {
    values[at + walkabilityLayer] += walks[k]
    raw[at + walkabilityLayer] = 1 + 19 * values[at + walkabilityLayer]
  }
  return { ...d, values, raw }
}
function CopyLink() {
  const [state, setState] = useState('')
  return (
    <button
      onClick={() =>
        // The address already holds this place and every setting, but it
        // updates a moment after a change.
        setTimeout(
          () =>
            navigator.clipboard.writeText(location.href).then(
              () => setState('Copied'),
              () => setState('Copy the address bar'),
            ),
          urlDelay,
        )
      }
    >
      <Link size={15} />
      <span role="status">{state || 'Copy link'}</span>
    </button>
  )
}
// How a preference turned out for one hex, in words.
export function phrase(d: Details, row: number, j: number) {
  const value = d.values[row * layerCount + j],
    raw = d.raw[row * layerCount + j]
  const better = Math.floor(value * 100)
  if (raw < 0) return j < distanceLayers ? 'none within 100 mi' : 'no data'
  if (j < distanceLayers) return `${raw.toFixed(1)} mi away`
  if (j === walkabilityLayer) return `${walkPoints(value).toFixed(0)} out of 100`
  if (j === terrainLayer) return `${Math.round(100 * value)} out of 100`
  if (j === hikingLayer) return `better than ${better}% of areas`
  if (j === livelyLayer) {
    const town = townNear(d.smallTowns, row)
    return town ? `${town.name}, ${town.miles.toFixed(1)} mi` : 'none nearby'
  }
  if (!raw && value) return `none within 5 mi, but some within ${venueFade[1]}`
  return `${raw || 'none'} within 5 mi`
}
// What lifts the score most, and what costs it the most.
function highlights(d: Details, row: number, prefs: Preference[]) {
  const on = displayOrder
    .filter((j) => prefs[j].on)
    .map((j) => ({
      j,
      value: credit(d.values[row * layerCount + j]),
      weight: prefs[j].weight,
    }))
  const helps = on
    .filter((v) => v.value >= 0.6)
    .sort((a, b) => b.value * b.weight - a.value * a.weight)
    .slice(0, 3)
  const hurts = on
    .filter((v) => v.value < 0.6)
    .sort((a, b) => (1 - b.value) * b.weight - (1 - a.value) * a.weight)
    .slice(0, 2)
  return { helps, hurts }
}
function Why({
  d,
  row,
  helps,
  hurts,
}: { d: Details; row: number } & ReturnType<typeof highlights>) {
  const list = (title: string, items: typeof helps) =>
    items.length > 0 && (
      <>
        <h3>{title}</h3>
        <ul>
          {items.map(({ j }) => (
            <li key={j}>
              <span>{names[j]}</span>
              <strong>{phrase(d, row, j)}</strong>
            </li>
          ))}
        </ul>
      </>
    )
  return (
    <div className="why">
      {list('Lifts the score', helps)}
      {list('Holds it back', hurts)}
    </div>
  )
}
// Everything about a hex that comes from its details file.
function Facts({
  excludedState,
  excludedUrban,
  settings,
  g,
  i,
  result,
  d,
  score,
  averages,
}: HexProps & { d: Details; score: number; averages: string }) {
  const {
    prefs,
    urban,
    airport: airportRadius,
    water,
    quiet,
    climate,
  } = settings
  const row = i % g.chunk
  const airport = d.airports[d.nearestAirport[row]]
  const airportMiles = d.airportTenths[row] / 10
  const missesAirport =
    airportRadius.enabled && airportMiles > airportRadius.miles
  const shore = closestShore(d.water, water, row)
  const missesWater = water.enabled && shore.miles > water.miles
  const town = townNear(d.smallTowns, row)
  const missesTown =
    prefs[livelyLayer].on && prefs[livelyLayer].required && !town
  const climateMisses = missesClimate(d.climate, climate, row)
  const density = densityAt(d.smallTowns, row)
  const missesQuiet =
    quiet.enabled && (density === undefined || density > quiet.people)
  const pts = contributions(d.values, row, prefs, result.total, score)
  const k = row * layerCount + walkabilityLayer
  // Limits apply to the hex itself, so a place with a score meets them all.
  const falls = (j: number) =>
    score < 0 &&
    belowMinimum(d.values[row * layerCount + j], g.floors, j, prefs[j])
  const missesWalk = falls(walkabilityLayer)
  const why =
    score < 0
      ? reasons(
          d,
          {
            prefs,
            cutoffs: g.cutoffs,
            floors: g.floors,
            hiddenState: excludedState
              ? stateNames[g.counties[g.county[i]][1]]
              : undefined,
            nearAvoidedCity: excludedUrban,
            urban,
            airport: airportRadius,
            water,
            quiet,
            climate,
            town: settings.town,
          },
          row,
        )
      : []
  const top = highlights(d, row, prefs)
  // The summary already covers these, so the facts below skip them.
  const covered = (j: number) =>
    score >= 0 && [...top.helps, ...top.hurts].some((v) => v.j === j)
  const high = riskKeys.filter(
    (key) => riskLevel(d.climate, key, row) === 'High',
  )
  return (
    <>
      {high.length > 0 && (
        <p className="alert">
          <TriangleAlert size={16} />
          <span>
            High risk: {high.map((k) => risks[k].title.toLowerCase()).join(', ')}
          </span>
        </p>
      )}
      {score >= 0 && <Why d={d} row={row} {...top} />}
      {score < 0 && (
        <div className="excluded">
          <strong>
            {why.length ? 'Why it didn’t make the cut' : 'Not scored'}
          </strong>
          {why.length ? (
            <ul>
              {why.map(({ title, text }) => (
                <li key={title + text}>
                  <b>{title}</b>
                  {text}
                </li>
              ))}
            </ul>
          ) : (
            <p>All of your preferences are off.</p>
          )}
        </div>
      )}
      {!covered(walkabilityLayer) && (
      <div className={'row walk-score' + (missesWalk ? ' miss' : '')}>
        <span>
          <Footprints size={16} />
          Walkability
        </span>
        <strong>
          {d.raw[k] < 0
            ? 'No data'
            : `${walkPoints(d.values[k]).toFixed(1)} / 100`}
        </strong>
      </div>
      )}
      <div
        className={
          'walk-score proximity-detail' + (missesAirport ? ' miss' : '')
        }
      >
        <div className="row">
          <span>
            <Plane size={16} />
            Nearest major airport
          </span>
          <strong>{airportMiles.toFixed(1)} mi</strong>
        </div>
        <p>
          {airport.name} ({airport.code})
        </p>
      </div>
      <div
        className={'walk-score proximity-detail' + (missesWater ? ' miss' : '')}
      >
        <div className="row">
          <span>
            <Waves size={16} />
            {water.enabled ? 'Nearest selected shore' : 'Nearest shoreline'}
          </span>
          <strong>{shore.miles.toFixed(1)} mi</strong>
        </div>
        <p>{shore.name}</p>
      </div>
      <div
        className={'walk-score proximity-detail' + (missesTown ? ' miss' : '')}
      >
        <div className="row">
          <span>
            <Store size={16} />
            {names[livelyLayer]}
          </span>
          <strong>
            {town ? `${town.miles.toFixed(1)} mi` : `None in ${townMiles} mi`}
          </strong>
        </div>
        {town && (
          <>
            <p>
              {town.name}, {town.venues} independent spots
            </p>
            <ul className="spots">
              {spotCounts(d.smallTowns.file.kinds, town.counts)
                .filter(({ spots }) => spots)
                .sort((a, b) => b.spots - a.spots)
                .map(({ key, spots }) => (
                  <li key={key}>
                    {spotKinds[key][0]} <b>{spots}</b>
                  </li>
                ))}
            </ul>
          </>
        )}
      </div>
      <div className="walk-score proximity-detail">
        <div className="row">
          <span>
            <Signpost size={16} />
            Trails within 10 miles
          </span>
          <strong>{d.trailMiles[row].toLocaleString('en-US')} mi</strong>
        </div>
        <p>{d.publicLand[row]}% of the land around is open public land</p>
      </div>
      <div
        className={'walk-score proximity-detail' + (missesQuiet ? ' miss' : '')}
      >
        <div className="row">
          <span>
            <Trees size={16} />
            People per square mile
          </span>
          <strong>
            {density === undefined
              ? 'No data'
              : density.toLocaleString('en-US')}
          </strong>
        </div>
        <p>Average within {aroundMiles} miles</p>
      </div>
      <div className="walk-score proximity-detail climate-detail">
        <div className="row">
          <span>
            <CloudLightning size={16} />
            Climate risks
          </span>
        </div>
        {riskKeys.map((key) => (
          <div key={key}>
            <div className={climateMisses.includes(key) ? 'row miss' : 'row'}>
              <span>{risks[key].title}</span>
              <strong>{riskLevel(d.climate, key, row)}</strong>
            </div>
            <p>{risks[key].text(d.climate[key][row])}</p>
          </div>
        ))}
      </div>
      <details className="numbers">
        <summary>
          Full score breakdown
          <ChevronDown size={16} />
        </summary>
        <div className="breakdown">
        <div className="head">
          <span>Layer</span>
          <span>Measured</span>
          <span>Score</span>
          <span>Points</span>
        </div>
        {displayOrder.map((j) => (
          <div
            className={!prefs[j].on ? 'disabled' : ''}
            key={j}
            title={descriptions[j]}
          >
            <span>{names[j]}</span>
            <span>{rawText(d.raw[row * layerCount + j], j)}</span>
            <span
              className={
                falls(j) ? 'miss' : ''
              }
            >
              {(100 * credit(d.values[row * layerCount + j])).toFixed(1)}
            </span>
            <b>{!prefs[j].on ? 'Off' : pts[j].toFixed(1)}</b>
          </div>
        ))}
        {score >= 0 && (
          <div className="total">
            <span>Gem score</span>
            <span>
              Grade{' '}
              <span style={{ color: gradeColors[grade(score)] }}>
                {grade(score)}
              </span>
            </span>
            <span />
            <b>{score.toFixed(1)}</b>
          </div>
        )}
        </div>
        {averages && (
          <p className="muted">
            Averages {averages}.
            {prefs[terrainLayer].on && ' The meters are for this area alone.'}
          </p>
        )}
        <p className="detail-id">Map cell {cellHex(g.cells[i])}</p>
      </details>
    </>
  )
}
