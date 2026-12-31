/**
 * Trucks and trains side by side, for the gatehouse (#564): both are served by the same shuttle carriers. What those carriers
 * moved each hour and what is booked for the hours to come, how long trucks stay with and without a train at the track, and which
 * imports leave by train and so need no truck. `collectLandWork` runs beside the engine, the rest is cut at the display time. Pure.
 */
import { isRailTractorId, railDefaults, type ContainerState, type SimQuery } from '../engine'
import type { RailConfig, ScenarioConfig } from '../scenario/types'
import { leavesBy } from './carrierKind'
import type { GateBook } from './gateBookings'
import type { ForecastSlot } from './gateForecast'

/** One train's boxes for the carriers. */
export interface TrainForCarriers {
  id: string
  boxes: string[]
  arriveS: number
  arrivedS: number | null
  departedS: number | null
  /** Its lifts, as planned or as begun, up to the last one. */
  fromS: number
  toS: number
}

/** Imports that have not left: here, and still on a ship. */
export interface ImportsLeft {
  here: number
  onShips: number
}

export interface LandWorkData {
  trains: TrainForCarriers[]
  imports: Record<'truck' | 'train', ImportsLeft>
}

const GONE: ReadonlySet<ContainerState['custodyHistory'][number]['owner']['kind']> = new Set(['truck', 'wagon'])

export function collectLandWork(q: SimQuery, config: ScenarioConfig): LandWorkData {
  const rail = config.rail as RailConfig
  const d = railDefaults(rail)
  const imports: LandWorkData['imports'] = { truck: { here: 0, onShips: 0 }, train: { here: 0, onShips: 0 } }
  for (const box of q.containers()) {
    if (box.props.direction !== 'IMPORT') continue
    const at = box.custodyHistory[box.custodyHistory.length - 1].owner
    if (GONE.has(at.kind) && !isRailTractorId(at.id)) continue
    const by = leavesBy(box.props, box.full) === 'train' ? 'train' : 'truck'
    imports[by][at.kind === 'vesselSlot' || at.kind === 'external' ? 'onShips' : 'here']++
  }
  return {
    trains: q.trains().map((t) => {
      const boxes = Object.keys(t.boxes)
      const fromS = t.workStartedAt ?? (t.arrivedAt ?? t.arriveS) + d.placingS
      return { id: t.id, boxes, arriveS: t.arriveS, arrivedS: t.arrivedAt, departedS: t.departedAt, fromS, toS: t.workDoneAt ?? fromS + (boxes.length * 3600) / (d.liftsPerHour * rail.stackers) }
    }),
    imports,
  }
}

export interface LandHour {
  fromS: number
  done: { truck: number; train: number }
  /** Booked, or expected where trucks come without bookings. */
  due: { truck: number; train: number }
}

export interface LandWork {
  hours: LandHour[]
  /** The hour of the display time, as an index in `hours`. */
  now: number
  /** Most boxes moved in a whole hour so far (null before the first is over). */
  most: number | null
  /** Boxes the carriers still have to move for the train that is being worked or comes next, of all its boxes. */
  train: { id: string; left: number; of: number; /** When it comes, while it is not here. */ comesS: number | null } | null
  /** Boxes moved in the last hour, and those of them for trains. */
  lastHour: { all: number; train: number }
  imports: LandWorkData['imports']
}

const H = 3600
/** Hours shown before and after the present one. */
export const HOURS_BACK = 5
export const HOURS_AHEAD = 6

/** `slots`: the trucks still to come (`gateForecast`). */
export function landWork(book: GateBook, data: LandWorkData, slots: readonly ForecastSlot[]): LandWork {
  const { nowS } = book
  const nowHour = Math.floor(nowS / H)
  const all = Array.from({ length: nowHour + HOURS_AHEAD + 1 }, (_, h): LandHour => ({ fromS: h * H, done: { truck: 0, train: 0 }, due: { truck: 0, train: 0 } }))
  const moved = new Set<string>()
  const lastHour = { all: 0, train: 0 }
  for (const m of book.handover?.moves ?? []) {
    all[Math.floor(m.atS / H)].done[m.by]++
    if (m.by === 'train') moved.add(m.boxId)
    if (m.atS <= nowS - H) continue
    lastHour.all++
    if (m.by === 'train') lastHour.train++
  }
  /** Spreads boxes evenly over a stretch of time. */
  const spread = (by: 'truck' | 'train', boxes: number, fromS: number, toS: number): void => {
    for (let h = Math.floor(fromS / H); h < all.length && h * H < toS; h++) all[h].due[by] += (boxes * (Math.min(toS, (h + 1) * H) - Math.max(fromS, h * H))) / (toS - fromS)
  }
  for (const s of slots) if (s.toS > s.fromS) spread('truck', s.trucks + s.jobs.dual, s.fromS, s.toS)
  // trucks that are here still have their boxes to hand over or to fetch
  spread('truck', book.rows.filter((r) => r.stage === 'gate' || r.stage === 'inside').flatMap((r) => r.boxes).filter((b) => !book.handover?.moves.some((m) => m.boxId === b.containerId)).length, nowS, nowS + H / 4)
  let train: LandWork['train'] = null
  for (const t of data.trains) {
    const left = t.boxes.filter((id) => !moved.has(id)).length
    if (left === 0 || (t.departedS !== null && t.departedS <= nowS)) continue
    train ??= { id: t.id, left, of: t.boxes.length, comesS: t.arrivedS !== null && t.arrivedS <= nowS ? null : t.arriveS }
    const fromS = Math.max(nowS, t.fromS)
    // at the planned pace; what is left of a late one still takes its share of the time
    spread('train', left, fromS, Math.max(t.toS, fromS + ((t.toS - t.fromS) * left) / t.boxes.length, fromS + 60))
  }
  const whole = all.slice(0, nowHour).map((h) => h.done.truck + h.done.train)
  const first = Math.max(0, nowHour - HOURS_BACK)
  return { hours: all.slice(first), now: nowHour - first, most: whole.length > 0 ? Math.max(...whole) : null, train, lastHour, imports: data.imports }
}

/** Mean time trucks spent here, of those that left while a train stood at the track and of the others. Null where there were none. */
export function visitsWithTrain(book: Pick<GateBook, 'rows' | 'nowS'>, trains: readonly TrainForCarriers[]): { withTrain: number | null; without: number | null } {
  const mean = (list: readonly number[]): number | null => (list.length === 0 ? null : list.reduce((a, b) => a + b, 0) / list.length)
  const here = (s: number): boolean => trains.some((t) => t.arrivedS !== null && t.arrivedS <= s && (t.departedS === null || t.departedS > s))
  const gone = book.rows.filter((r) => r.outS !== null)
  return {
    withTrain: mean(gone.filter((r) => here(r.outS as number)).map((r) => r.totalS ?? 0)),
    without: mean(gone.filter((r) => !here(r.outS as number)).map((r) => r.totalS ?? 0)),
  }
}
