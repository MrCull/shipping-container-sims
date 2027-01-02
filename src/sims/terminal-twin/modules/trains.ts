/**
 * The figures of the trains pages (#564): each train's boxes and where they are, the lifts done and to come, the row beside the
 * track and the reach stackers or rail gantries. Pure: `collectTrains` runs in the worker and shows everything as it stood at `nowS`, the time of
 * the 3D view (the engine runs ahead of it): a box is where its custody history had it then.
 */
import { blockersOf, isRailTractorId, isRowPlaceId, parsePlaceId, parseWagonPlaceId, parseYardSlotId, railDefaults, railLayoutOf, slotsOf, wagonSection, type ContainerState, type SimQuery, type TrainState, type TrainStatus, type YardSlotState } from '../engine'
import type { ContainerSize, RailConfig, ScenarioConfig } from '../scenario/types'
import { lastHours, lastWhere, PERIOD_S } from './infoPeriod'

/** Where a box of a train is: on it, beside the track (on the ground, or on a trailer of the terminal's own tractors or a cassette), on a machine or a ground place on its way, or in the stacks. */
export const TRAIN_BOX_PLACES = ['train', 'beside', 'moving', 'yard'] as const
export type TrainBoxPlace = (typeof TRAIN_BOX_PLACES)[number]

export interface TrainBoxView {
  id: string
  /** `in`: it came with the train; `out`: the train takes it away. */
  way: 'in' | 'out'
  size: ContainerSize
  grossT: number
  /** Its place on the train (0 based, `deck` 1 = on top); null until the loading is planned. */
  wagon: number | null
  deck: number
  slot: number
  slots: number
  place: TrainBoxPlace
  /** The yard block it stands in, and the boxes on top of it there. */
  blockId: string | null
  onTop: number
  /** When it came off, or went on. */
  doneS: number | null
}

export interface TrainView {
  id: string
  /** Its number in the run, from 1. */
  number: number
  status: TrainStatus
  arriveS: number
  departS: number
  listClosesS: number
  /** It must be ready by then. */
  deadlineS: number
  arrivedS: number | null
  workFromS: number | null
  readyS: number | null
  departedS: number | null
  /** When it will be ready at the pace of its lifts so far (before it has any: at the planned pace). */
  expectedReadyS: number
  boxes: TrainBoxView[]
  /** Boxes booked on it that missed it. */
  missed: number
}

export interface StackerView {
  id: string
  /** The box it holds, and what it is lifting for, if anything. */
  carrying: string | null
  lifts: number
  liftsHour: number
}

/** What a train's boxes wait on beside the track. */
export type WaitsOn = 'ground' | 'trailers' | 'cassettes'
export const waitsOn = (rail: Pick<RailConfig, 'carriers'>): WaitsOn => (rail.carriers?.kind === 'cassettes' ? 'cassettes' : rail.carriers?.kind === 'tractors' ? 'trailers' : 'ground')

export interface RowPlaceView {
  id: string
  containerId: string | null
  size: ContainerSize | null
  way: 'in' | 'out' | null
}

export interface TrainsData {
  nowS: number
  periodS: number
  trains: TrainView[]
  row: RowPlaceView[]
  stackers: StackerView[]
  /** What `row` is: places on the ground, trailers of terminal tractors (#600) or cassettes (#602). */
  waitsOn: WaitsOn
  /** Boxes the shuttle carriers or the tractors ran to and from the track in the last hour. */
  carriedHour: number
  /** Boxes in and out since the start, by train and by truck. */
  land: { train: { in: number; out: number }; truck: { in: number; out: number } }
  /** Boxes on and off trains in each of the last whole hours. */
  hourly: number[]
}

type Ownership = ContainerState['custodyHistory'][number]
const onTractor = (o: Ownership['owner']): boolean => o.kind === 'truck' && isRailTractorId(o.id)
const isRow = (o: Ownership['owner']): boolean => (o.kind === 'wtpPad' && isRowPlaceId(o.id)) || onTractor(o)

function placeOf(at: Ownership['owner'], way: 'in' | 'out'): TrainBoxPlace {
  if (at.kind === 'wagon') return 'train'
  if (isRow(at)) return 'beside'
  if (at.kind === 'yardSlot') return 'yard'
  // a box that came by train and is past the yard has left with its ship
  return way === 'in' && ['groundPosition', 'sts', 'vesselSlot', 'external'].includes(at.kind) ? 'yard' : 'moving'
}

const statusAt = (t: TrainState, nowS: number): TrainStatus => {
  const by = (s: number | null): boolean => s !== null && s <= nowS
  if (by(t.departedAt)) return 'departed'
  if (by(t.readyAt)) return 'ready'
  if (by(t.workDoneAt)) return 'checking'
  if (by(t.workStartedAt)) return 'working'
  if (by(t.arrivedAt)) return 'arrived'
  return t.listClosesS <= nowS ? 'list-closed' : 'planned'
}

/** Lifts at least this many before a train's own pace says more than the planned one. */
const PACE_LIFTS = 8

export function collectTrains(q: SimQuery, config: ScenarioConfig, nowS: number): TrainsData {
  const rail = config.rail as RailConfig
  const layout = railLayoutOf(config)!
  const d = railDefaults(rail)
  const yardSlots = Object.fromEntries(q.yardSlots().map((s) => [s.id, s])) as Record<string, YardSlotState>
  const by = (s: number | null): number | null => (s !== null && s <= nowS ? s : null)
  const wayOf = new Map<string, 'in' | 'out'>()

  const trains = q.trains().map((t, i): TrainView => {
    const boxes = Object.values(t.boxes).map((b): TrainBoxView => {
      const box = q.container(b.containerId)
      const history = box.custodyHistory.filter((r) => r.t <= nowS)
      const at = (history[history.length - 1] ?? box.custodyHistory[0]).owner
      const lifted = b.way === 'in' ? history.find((r) => isRow(r.owner)) : lastWhere(history, (r) => r.owner.kind === 'wagon')
      const spot = b.placeId ? parseWagonPlaceId(b.placeId) : null
      const slot = at.kind === 'yardSlot' ? yardSlots[at.id] : undefined
      wayOf.set(b.containerId, b.way)
      return {
        id: b.containerId,
        way: b.way,
        size: box.size,
        grossT: (box.props.tareKg + box.props.cargoKg) / 1000,
        wagon: spot?.wagon ?? null,
        deck: spot?.deck ?? 0,
        slot: spot?.slot ?? 0,
        slots: slotsOf(box.size),
        place: placeOf(at, b.way),
        blockId: at.kind === 'yardSlot' ? parseYardSlotId(at.id).blockId : null,
        onTop: b.way === 'out' && slot?.containerId === box.id ? blockersOf({ yardSlots }, slot).length : 0,
        doneS: lifted?.t ?? null,
      }
    })
    const status = statusAt(t, nowS)
    const readyS = by(t.readyAt)
    const workFromS = by(t.workStartedAt)
    // the stacker with most left to do sets the pace
    const left = new Array<number>(rail.stackers).fill(0)
    for (const b of boxes) if (b.doneS === null) left[b.wagon === null ? 0 : wagonSection(layout, b.wagon)]++
    const done = boxes.filter((b) => b.doneS !== null).length
    const pace = workFromS !== null && done >= PACE_LIFTS ? done / rail.stackers / Math.max(1, nowS - workFromS) : d.liftsPerHour / 3600
    // before the loading is planned nobody knows the split: evenly
    const most = boxes.some((b) => b.wagon === null) ? Math.ceil(left.reduce((a, b) => a + b, 0) / rail.stackers) : Math.max(...left)
    const from = workFromS === null ? Math.max(nowS, (by(t.arrivedAt) ?? t.arriveS) + d.placingS) : nowS
    return {
      id: t.id,
      number: i + 1,
      status,
      arriveS: t.arriveS,
      departS: t.departS,
      listClosesS: t.listClosesS,
      deadlineS: t.deadlineS,
      arrivedS: by(t.arrivedAt),
      workFromS,
      readyS,
      departedS: by(t.departedAt),
      expectedReadyS: readyS ?? (status === 'checking' ? t.workDoneAt! + d.checksS : from + most / pace + d.checksS),
      boxes,
      missed: t.missed.length,
    }
  })

  const onRow = new Map<string, string>()
  const heldBy = new Map<string, string>()
  const lifts = new Map<string, number[]>()
  const land: TrainsData['land'] = { train: { in: 0, out: 0 }, truck: { in: 0, out: 0 } }
  let carriedHour = 0
  for (const box of q.containers()) {
    const h = box.custodyHistory
    if (h.length < 2 && h[0].owner.kind === 'yardSlot') continue // still where it stood at the start
    const history = h.filter((r) => r.t <= nowS)
    if (history.length === 0) continue
    const [first, last] = [history[0].owner, history[history.length - 1].owner]
    if (isRow(last)) onRow.set(onTractor(last) ? last.id : parsePlaceId(last.id).placeId, box.id)
    if (last.kind === 'stacker') heldBy.set(last.id, box.id)
    if (first.kind === 'truck' && first !== last) land.truck.in++
    if (history.some((r, i) => i > 0 && r.owner.kind === 'truck' && !onTractor(r.owner))) land.truck.out++ // it may have left the terminal since
    history.forEach((r, i) => {
      if (onTractor(r.owner) && r.t > nowS - 3600) carriedHour++
      if (r.owner.kind === 'stacker') lifts.set(r.owner.id, [...(lifts.get(r.owner.id) ?? []), r.t])
      if (r.owner.kind === 'shc' && r.t > nowS - 3600 && (isRow(history[i - 1]?.owner ?? r.owner) || (history[i + 1] && isRow(history[i + 1].owner)))) carriedHour++
    })
  }
  const done = trains.flatMap((t) => t.boxes.filter((b) => b.doneS !== null))
  land.train = { in: done.filter((b) => b.way === 'in').length, out: done.filter((b) => b.way === 'out').length }
  return {
    nowS,
    periodS: Math.min(PERIOD_S, nowS),
    trains,
    waitsOn: waitsOn(rail),
    row: (layout.rowIsVehicles ? q.trucks().flatMap((x) => (x.tractor ? [x.id] : [])) : layout.rowOf.flat().map((p) => p.id)).map((id) => {
      const containerId = onRow.get(id) ?? null
      return { id, containerId, size: containerId === null ? null : q.container(containerId).size, way: containerId === null ? null : (wayOf.get(containerId) ?? 'in') }
    }),
    stackers: q.stackers().map((s) => {
      const times = lifts.get(s.id) ?? []
      return { id: s.id, carrying: heldBy.get(s.id) ?? null, lifts: times.length, liftsHour: times.filter((x) => x > nowS - 3600).length }
    }),
    carriedHour,
    land,
    hourly: lastHours(nowS).map(({ fromS, toS }) => done.filter((b) => b.doneS! > fromS && b.doneS! <= toS).length),
  }
}

// ---- Reading a train ----

export const isHere = (t: Pick<TrainView, 'status'>): boolean => t.status === 'arrived' || t.status === 'working' || t.status === 'checking' || t.status === 'ready'
/** The train at its place, else the next one to come. */
export const currentTrain = (data: Pick<TrainsData, 'trains'>): TrainView | undefined => data.trains.find(isHere) ?? data.trains.find((t) => t.status !== 'departed')
export const boxesOfWay = (t: Pick<TrainView, 'boxes'>, way: 'in' | 'out'): TrainBoxView[] => t.boxes.filter((b) => b.way === way)
export const liftsDone = (t: Pick<TrainView, 'boxes'>): number => t.boxes.filter((b) => b.doneS !== null).length

/** Boxes in the yard with others on top, and how many those are. */
export function buried(t: Pick<TrainView, 'boxes'>): { boxes: number; onTop: number } {
  const under = t.boxes.filter((b) => b.onTop > 0)
  return { boxes: under.length, onTop: under.reduce((n, b) => n + b.onTop, 0) }
}

export interface WagonView {
  /** From 1. */
  number: number
  boxes: TrainBoxView[]
  /** Of its boxes, whether they stand on it yet or not. */
  grossT: number
}

/** The wagons with what they brought, or with what they take away. */
export function wagonsOf(t: Pick<TrainView, 'boxes'>, way: 'in' | 'out', wagons: number): WagonView[] {
  return Array.from({ length: wagons }, (_, i) => {
    const boxes = t.boxes.filter((b) => b.way === way && b.wagon === i)
    return { number: i + 1, boxes, grossT: boxes.reduce((n, b) => n + b.grossT, 0) }
  })
}

/** Lifts done after each lift, for the line of a chart: from the start of work on. */
export const liftTimes = (t: Pick<TrainView, 'boxes'>): number[] => t.boxes.flatMap((b) => (b.doneS === null ? [] : [b.doneS])).sort((a, b) => a - b)
