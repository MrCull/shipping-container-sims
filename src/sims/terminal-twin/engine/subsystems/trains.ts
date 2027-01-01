/**
 * Container trains (#564, `config.rail`). A train stands beside a row of ground places; reach stackers lift between the wagons
 * and the row, and the land-side shuttle carriers (`landCarriers.ts`) run the boxes between the row and the blocks. The row
 * takes the time pressure off both sides: a carrier never waits for a stacker, nor a stacker for a carrier.
 *
 * A train's day: TrainListClosed (`trainLoadPlan` gives its booked boxes a wagon place; from now on they come to the row) →
 *   TrainApproaching → TrainArrived (the wagons are checked) → TrainWorkStarted → … lifts … → TrainWorkDone (checks) →
 *   TrainReady → TrainLeaving → TrainDeparted. Until TrainLoadingClosed boxes are still called from the yard; a booked box
 *   that was not called by then takes the next train (TrainBoxMoved), or a truck when there is none.
 * A box off the train: StackerAssigned → StackerPicked (custody wagon → stacker) → StackerSetDown (→ row) → a carrier's drop to
 *   a landside pad → an ordinary stacking job.
 * A box for the train: a place in the row is kept for it → an ASC's retrieval to a landside pad (dug out like an export) → a
 *   carrier's pick, into the row → StackerAssigned → StackerPicked → StackerSetDown (→ wagon).
 *
 * With terminal tractors (`rail.carriers`, #600) there is no row on the ground: every place of it is the bay of one tractor, and
 * "in the row" is on its trailer. The stacker sets a box straight onto an empty trailer, and the tractor takes it to a block end
 * (`sendTractor` in `landside.ts`); a booked box is fetched from the block by a tractor of its section once the train is there and
 * its wagon place is clear, and waits on the trailer in the bay until the stacker takes it. While boxes are still to come off, some tractors of a section are kept from fetching any, or
 * full trailers would wait for wagon places that no empty trailer can clear.
 *
 * With cassettes (#602, `cassettes.ts`) boxes for the train are called from when its list closes, as they are into a row on the ground: they
 * may wait beside the track. With rail gantries (`rail.gantries`) a gantry is a "stacker" in state and events: it does the same work.
 *
 * One train stands on the track at a time, or with rail gantries one on each track; the next one comes once a track is free. Each stacker has its own section of the row and
 * of the train, so they only meet at the border of their sections, which one of them has at a time.
 */
import type { EngineContext, ReactorMap } from '../context'
import { planSegment, positionAt, type Axis, type MotionSegment } from '../kinematics'
import { cassettesOf, STAND_AT_M, STAND_TURN_DEG } from '../cassetteYard'
import { isRowPlaceId } from '../landCarrierGraph'
import { cassetteId, landsideGraphOf, railTractorId } from '../landsideGraph'
import { CONTAINER_HEIGHT_M } from '../../scenario/vesselClasses'
import { CROSSING_CLEAR_M, GANTRY_PITCH_M, gantryRest, LEG_CLEAR_M, GANTRY_TRAVEL_M, LOCOMOTIVE_M, parseWagonPlaceId, railCrossingOf, railDefaults, railLayoutOf, slotsOf, RAIL_TOP_M, REACH_OUT_M, STACKER_TRAVEL_M as TRAVEL_LIFT_M, wagonBaseY, wagonPlaceId, wagonPlaceX, wagonSection, workedTracks, type RailLayout } from '../railLayout'
import { earliestStart, reserve, type WindowSpec } from '../reservations'
import { yardGroupingOn } from '../decisions/yardGrouping'
import { nextRandom } from '../rng'
import type { AscJob, ContainerState, RailState, RailTractorState, SimState, StackerState, TrainBox, TrainState, TruckState } from '../state'
import { placeOnTrain, trainBoxToPlace, trainPlanProblems, trainWagons, type TrainBoxToPlace } from '../trainPlan'
import { isPlaceFree } from '../twinPositions'
import { POOL_VESSEL_ID, pickWeighted } from '../../scenario/bayPlan'
import { makeContainerState } from '../../scenario/containerFactory'
import { drawContainerProps } from '../../scenario/containerProps'
import { makeIso6346Id } from '../../scenario/iso6346'
import { LINE_OWNER_PREFIX } from '../../scenario/lines'
import type { ContainerSize, RailConfig, ScenarioConfig } from '../../scenario/types'
import { vesselClass } from '../../scenario/vesselClasses'
import { maybeDispatchAsc } from './asc'
import { leaveCassette } from './cassettes'
import { stackIndex, TRUCK_DECK_M } from '../yardLayout'
import { addTrainJob, pumpLandCarriers } from './landCarriers'
import { advance, sendTractor } from './landside'

/** Serial numbers of the boxes that come by train start here, clear of the other creators'. */
const FIRST_SERIAL = 700_000
/** [A] A train rolls in and out at walking pace over this distance beyond its own length (m). */
const APPROACH_M = 400
const TRAIN_DRIVE = { vMax: 5.5, accel: 0.1, decel: 0.1 }
/** [A] A reach stacker along its lane (m/s, m/s2). */
const STACKER_DRIVE = { vMax: 4, accel: 0.5, decel: 0.5 }
/** [A] Of one lift, the usual driving (s): the rest of `liftsPerHour` is handling. */
const USUAL_DRIVE_S = 45
/** Share of the handling: turn and reach, take the box, draw it in and turn along the lane and (after driving) out again, set it down, turn back. */
const PHASES = { reach: 0.18, lock: 0.12, turn: 0.34, setDown: 0.2, back: 0.16 }
/**
 * [A] A rail gantry along its rails, its trolley, its hoist (loaded and empty) and its slewing trolley (degrees). Close to the ship-to-rail
 * gantries of the makers' catalogues; none is published for London Gateway's.
 */
const GANTRY_DRIVE = { vMax: 2.5, accel: 0.3, decel: 0.3 }
const TROLLEY_DRIVE = { vMax: 2, accel: 0.4, decel: 0.4 }
const HOIST_LOADED = { vMax: 0.5, accel: 0.3, decel: 0.3 }
const HOIST_EMPTY = { vMax: 1, accel: 0.4, decel: 0.4 }
const SLEW = { vMax: 6, accel: 3, decel: 3 }
/** [A] Of one lift of a rail gantry, the usual moves (s): the rest of `liftsPerHour` is lining up and the twist locks. */
const USUAL_GANTRY_MOVES_S = 110
/** The one lead to the tracks: one train at a time runs over it. */
const THROAT = 'rail:throat'
/** [A] Around the border of two sections only one stacker works (m either side). */
const BORDER_M = 9
/** Of the places of a section, booked boxes take at most this share while boxes are still to come off a train. */
const OUT_SHARE = 0.65
/** [A] Boxes are called from the yard until this long before the checks have to start (s). */
const LAST_CALL_S = 1800

/** Which way the machine faces (degrees): it drives along its lane, forwards or in reverse, and turns to a side to lift. */
const TOWARDS_ROW = 0
const ALONG_LANE = 90
const TOWARDS_TRACK = 180

const railOf = (state: SimState): RailState => state.rail as RailState
const configOf = (ctx: EngineContext): RailConfig => ctx.config.rail as RailConfig
const layoutOf = (ctx: EngineContext): RailLayout => railLayoutOf(ctx.config) as RailLayout
const timesOf = (ctx: EngineContext) => railDefaults(configOf(ctx))
const boxesOf = (train: TrainState): TrainBox[] => Object.values(train.boxes)
/** The trains at their places whose boxes the stackers work, in order of arrival. */
const workedTrains = (state: SimState): TrainState[] => Object.values(railOf(state).trains).filter((t) => t.status === 'working')
const toUnload = (b: TrainBox): boolean => b.way === 'in' && (b.stage === 'aboard' || b.stage === 'lifting')
const isDone = (b: TrainBox): boolean => (b.way === 'in' ? !toUnload(b) : b.stage === 'aboard')

function random(state: SimState): number {
  const rail = railOf(state)
  const [v, next] = nextRandom(rail.rngState)
  rail.rngState = next
  return v
}

/** Seconds the train has to spare: until its checks must start, less the lifts the busiest stacker still has to make. */
export function trainSpareS(ctx: EngineContext, trainId: string): number {
  const { state } = ctx
  const t = timesOf(ctx)
  const train = railOf(state).trains[trainId]
  const left = new Array<number>(configOf(ctx).stackers).fill(0)
  for (const b of boxesOf(train)) if (!isDone(b)) left[b.section]++
  const from = Math.max(state.now, train.workStartedAt ?? train.arriveS + t.placingS)
  return train.deadlineS - t.checksS - from - (Math.max(...left) * 3600) / t.liftsPerHour
}

// ── booking ─────────────────────────────────────────────────────────────────

/** The boxes each train brings, on their wagon places. They exist from the start: the terminal knows them from the train's list. */
function createIncoming(ctx: EngineContext): void {
  const { state, config } = ctx
  const layout = layoutOf(ctx)
  const rail = configOf(ctx)
  let serial = FIRST_SERIAL
  for (const train of Object.values(railOf(state).trains)) {
    const drawn = Array.from({ length: rail.boxesIn }, () => {
      const size = pickWeighted<ContainerSize>(config.cargo.sizeMix, () => random(state))
      const line = pickWeighted<string>(config.cargo.lines, () => random(state))
      let id = makeIso6346Id(LINE_OWNER_PREFIX[line], serial++)
      while (state.containers[id]) id = makeIso6346Id(LINE_OWNER_PREFIX[line], serial++)
      const props = drawContainerProps(config, state.propsSeed, { id, size, full: true, line, reefer: false, direction: 'EXPORT', inbound: { kind: 'rail', id: train.id }, arrivalS: train.arriveS })
      return makeContainerState({ id, size, full: true, line, vesselId: POOL_VESSEL_ID, owner: { kind: 'wagon', id: '' }, t: state.now, eventId: ctx.current.id, props })
    })
    const byId = new Map(drawn.map((b) => [b.id, b]))
    for (const p of placeOnTrain(trainWagons(layout, rail.wagons), drawn.map(trainBoxToPlace))) {
      const box = byId.get(p.containerId)!
      const placeId = wagonPlaceId(train.id, p)
      box.custody = { kind: 'wagon', id: placeId }
      box.custodyHistory[0].owner = { kind: 'wagon', id: placeId }
      state.containers[box.id] = box
      train.wagonBoxes[placeId] = box.id
      train.boxes[box.id] = { containerId: box.id, way: 'in', stage: 'aboard', placeId, section: wagonSection(layout, p.wagon), rowPlaceId: null }
    }
  }
}

/** [A] Of the boxes a train takes, the share booked while they are still on a ship, as far as ships bring them in time. */
const BOOKED_AT_SEA = 0.5
/** [A] A ship that arrives this long before a train's list closes has its imports in the yard by then (s). */
const SHIP_LEAD_S = 20 * 3600

/** When the imports of every ship are in the yard, as far as known at the start: a ship that finds no berth beside those before it takes twice as long. */
function importsAshoreS({ vessels, quay }: ScenarioConfig): Map<string, number> {
  const before: { arrivalS: number; m: number }[] = []
  return new Map(
    [...vessels].sort((a, b) => a.arrivalS - b.arrivalS).map((v) => {
      const m = vesselClass(v.sizeClass).loaM + quay.berthGapM
      const taken = before.filter((o) => o.arrivalS + SHIP_LEAD_S > v.arrivalS).reduce((sum, o) => sum + o.m, 0)
      before.push({ arrivalS: v.arrivalS, m })
      return [v.id, v.arrivalS + (taken + m - quay.berthGapM <= quay.lengthM ? 1 : 2) * SHIP_LEAD_S]
    }),
  )
}

/**
 * Imports are booked on the trains at the start, as many as each takes: some on ships that come in time, the rest in the yard.
 * With grouped decking the boxes of a train stand together there, as they would have been put; else any import may be booked.
 */
function bookOutgoing(ctx: EngineContext): void {
  const { state, config } = ctx
  const bookable = Object.values(state.containers).filter((c) => c.full && c.props.direction === 'IMPORT' && c.props.outbound.kind === 'truck' && c.truckClaim === undefined && c.allocatedTo === undefined && !c.reefer)
  const draw = <T>(from: T[]): T => from.splice(Math.min(from.length - 1, Math.floor(random(state) * from.length)), 1)[0]
  const ashoreS = importsAshoreS(config)
  const atSea = bookable.filter((c) => c.custody.kind === 'vesselSlot')
  const inYard = bookable.filter((c) => c.custody.kind === 'yardSlot')
  const wagons = trainWagons(layoutOf(ctx), configOf(ctx).wagons)
  const together = yardGroupingOn(config) ? importStacks(state, inYard) : inYard.map((c) => [c.id])
  for (const train of Object.values(railOf(state).trains)) {
    const want = configOf(ctx).boxesOut
    const inTime = atSea.filter((c) => (ashoreS.get(c.vesselId) ?? Infinity) <= train.listClosesS && c.props.outbound.kind === 'truck')
    // a train is booked no fuller than it can be loaded
    const booked: TrainBoxToPlace[] = []
    const accept = (id: string): boolean => {
      const next = [...booked, trainBoxToPlace(state.containers[id])]
      if (placeOnTrain(wagons, next).length < next.length) return false
      booked.push(next[next.length - 1])
      return true
    }
    while (booked.length < Math.floor(want * BOOKED_AT_SEA) && inTime.length > 0) accept(draw(inTime).id)
    while (booked.length < want && together.length > 0) for (const id of draw(together)) if (booked.length === want || !accept(id)) break
    for (const b of booked) bookOn(state, train, b.containerId)
  }
}

/** Of every stack the bookable boxes at the top, highest first: those a train can take without moving any other. */
function importStacks(state: SimState, boxes: readonly ContainerState[]): string[][] {
  const bookable = new Set(boxes.map((c) => c.id))
  const stacks = new Map<string, { id: string; tier: number }[]>()
  for (const slot of Object.values(state.yardSlots)) {
    if (slot.containerId === null) continue
    const key = `${slot.blockId}:${slot.bay}:${slot.row}`
    stacks.set(key, [...(stacks.get(key) ?? []), { id: slot.containerId, tier: slot.tier }])
  }
  return [...stacks.values()].flatMap((stack) => {
    stack.sort((a, b) => b.tier - a.tier)
    const n = stack.findIndex((b) => !bookable.has(b.id))
    const top = (n < 0 ? stack : stack.slice(0, n)).map((b) => b.id)
    return top.length > 0 && blockersAbove(state, top[0]) === 0 ? [top] : []
  })
}

function bookOn(state: SimState, train: TrainState, containerId: string): void {
  const { props } = state.containers[containerId]
  props.outbound = { kind: 'rail', id: train.id }
  props.plannedDepartureS = Math.round(train.departS)
  train.boxes[containerId] = { containerId, way: 'out', stage: 'booked', placeId: null, section: 0, rowPlaceId: null }
}

/** The box does not go on this train: the next one whose list is still open takes it, else a truck will. */
function moveToNextTrain(ctx: EngineContext, train: TrainState, containerId: string): void {
  const { state } = ctx
  delete train.boxes[containerId]
  train.missed.push(containerId)
  const next = Object.values(railOf(state).trains).find((t) => t.status === 'planned' && t.arriveS > train.arriveS)
  if (next) bookOn(state, next, containerId)
  else state.containers[containerId].props.outbound = { kind: 'truck' }
  ctx.schedule('TrainBoxMoved', state.now, { containers: [containerId], equipment: [train.id] }, { trainId: train.id, containerId, toTrainId: next?.id ?? null })
}

// ── the row, or the tractors in their bays ──────────────────────────────────

/** The tractor or the cassette whose place this is. */
const tractorIn = (state: SimState, bayId: string): TruckState => {
  const index = Number(bayId.slice(2)) - 1
  return state.trucks[railTractorId(index)] ?? state.trucks[cassetteId(index)]
}
const tractorOf = (truck: TruckState): RailTractorState => truck.tractor as RailTractorState

/** Can a box be brought to this place of the row: is it empty and kept for none; with tractors, does an empty trailer stand there? */
function placeFree(ctx: EngineContext, placeId: string): boolean {
  if (!layoutOf(ctx).rowIsVehicles) return isPlaceFree(ctx.state.wtpPads, placeId)
  const truck = tractorIn(ctx.state, placeId)
  return truck.status === 'at-track' && tractorOf(truck).box === null
}

// ── boxes for the train: from the stacks to the row ─────────────────────────

/** Boxes above it in its stack. */
function blockersAbove(state: SimState, containerId: string): number {
  const box = state.containers[containerId]
  const slot = box.custody.kind === 'yardSlot' ? state.yardSlots[box.custody.id] : undefined
  if (!slot) return 0
  const yard = state.yardBlocks[slot.blockId]
  return Math.max(...Array.from({ length: slot.span }, (_, k) => yard.heights[stackIndex(yard, slot.bay + k, slot.row)])) - slot.tier
}

const blockHolding = (state: SimState, containerId: string): string | null => {
  const { kind, id } = state.containers[containerId].custody
  return kind === 'yardSlot' ? (state.yardSlots[id]?.blockId ?? null) : kind === 'asc' ? state.ascs[id].blockId : null
}

/** Keep places in the row for the next booked boxes and tell their yard cranes, in loading order per section. */
function callBoxes(ctx: EngineContext): void {
  const { state } = ctx
  const layout = layoutOf(ctx)
  const trains = Object.values(railOf(state).trains).filter((t) => t.status !== 'planned' && t.status !== 'departed')
  const blocks = new Set<string>()
  layout.rowOf.forEach((row, section) => {
    const outs = trains.flatMap((t) => boxesOf(t).filter((b) => b.way === 'out' && b.section === section && b.rowPlaceId !== null)).length
    const incoming = trains.some((t) => boxesOf(t).some((b) => b.section === section && toUnload(b)))
    let room = (incoming ? Math.max(1, Math.floor(row.length * OUT_SHARE)) : row.length) - outs
    // the first train's boxes before the next one's
    const train = trains.find((t) => !t.loadingClosed && boxesOf(t).some((b) => b.stage === 'booked' && b.placeId !== null && b.section === section))
    if (!train) return
    for (const b of boxesOf(train)) {
      if (b.stage !== 'booked' || b.placeId === null || b.section !== section) continue
      const free = row.filter((p) => placeFree(ctx, p.id))
      // a trailer does not wait hours for the train, nor for a wagon place that is still taken
      if (layout.rowIsVehicles && !cassettesOf(ctx.config) && !(train.arrivedAt !== null && wagonReady(ctx, train, b))) continue
      const { custody } = state.containers[b.containerId]
      if (room <= 0 || free.length === 0 || custody.kind !== 'yardSlot') return
      const x = placeX(ctx, b)
      const place = free.reduce((a, p) => (Math.abs(p.x - x) < Math.abs(a.x - x) ? p : a))
      b.rowPlaceId = place.id
      b.stage = 'called'
      room--
      if (layout.rowIsVehicles) {
        sendTractor(ctx, tractorIn(state, place.id), train.id, b.containerId, 'out')
        continue
      }
      state.wtpPads[place.id].claimedBy = train.id
      const blockId = state.yardSlots[custody.id].blockId
      const job: AscJob = {
        id: `A${++state.nextAscJob}`,
        blockId,
        containerId: b.containerId,
        wtpPadId: '',
        vesselId: state.containers[b.containerId].vesselId,
        allocation: 'claimed',
        yardSlotId: custody.id,
        claimSeq: null,
        cleared: true,
        ascId: null,
        kind: 'retrieve',
        landPad: true,
        trainId: train.id,
      }
      state.ascJobs[job.id] = job
      blocks.add(blockId)
    }
  })
  for (const b of blocks) maybeDispatchAsc(ctx, b)
}

// ── the reach stackers ──────────────────────────────────────────────────────

const placeX = (ctx: EngineContext, b: TrainBox): number => wagonPlaceX(layoutOf(ctx), parseWagonPlaceId(b.placeId as string), ctx.state.containers[b.containerId].size)

/** Boxes that stand on the wagon now, with their place. */
const onWagon = (ctx: EngineContext, train: TrainState, wagon: number) =>
  Object.entries(train.wagonBoxes)
    .map(([id, containerId]) => ({ ...parseWagonPlaceId(id), containerId, slots: slotsOf(ctx.state.containers[containerId].size) }))
    .filter((p) => p.wagon === wagon)

/** May the box be lifted now: off its wagon, nothing on top; onto it, its place empty and, on the upper deck, everything under it in place? */
function liftable(ctx: EngineContext, train: TrainState, b: TrainBox): boolean {
  const place = parseWagonPlaceId(b.placeId as string)
  if (b.way === 'in') return b.stage === 'aboard' && !onWagon(ctx, train, place.wagon).some((p) => p.deck > place.deck)
  return b.stage === 'row' && wagonReady(ctx, train, b)
}

/** Can a box for the train go onto its place: is that empty, the wagon light enough and, on the upper deck, everything under it in place? */
function wagonReady(ctx: EngineContext, train: TrainState, b: TrainBox): boolean {
  const place = parseWagonPlaceId(b.placeId as string)
  const there = onWagon(ctx, train, place.wagon)
  const mine = boxesOf(train).filter((o) => o.way === 'out' && o.placeId !== null && parseWagonPlaceId(o.placeId).wagon === place.wagon)
  if (place.deck > 0) return !boxesOf(train).some((o) => toUnload(o) && parseWagonPlaceId(o.placeId as string).wagon === place.wagon) && mine.every((o) => parseWagonPlaceId(o.placeId as string).deck >= place.deck || o.stage === 'aboard')
  const span = slotsOf(ctx.state.containers[b.containerId].size)
  // the wagon keeps its weight and an upper box its support while old and new boxes are mixed: on a well wagon all old ones first
  if (layoutOf(ctx).spec.deckSlots.length > 1 && there.some((p) => train.boxes[p.containerId].way === 'in')) return false
  const kg = [...there.map((p) => p.containerId), b.containerId].reduce((n, id) => n + trainBoxToPlace(ctx.state.containers[id]).grossKg, 0)
  return kg <= layoutOf(ctx).spec.maxKg && !there.some((p) => p.slot < place.slot + span && place.slot < p.slot + p.slots)
}

/** Give every idle stacker its next lift: the box nearest to it, a box for the train first when the row is filling up. */
function pumpStackers(ctx: EngineContext): void {
  const { state } = ctx
  const trains = workedTrains(state)
  if (trains.length === 0) return
  const layout = layoutOf(ctx)
  for (const stacker of Object.values(railOf(state).stackers)) {
    if (stacker.status !== 'idle') continue
    const row = layout.rowOf[stacker.section]
    const free = row.filter((p) => placeFree(ctx, p.id))
    const open = trains.flatMap((t) => boxesOf(t).filter((b) => b.section === stacker.section && (b.way === 'out' || free.length > 0) && b.placeId !== null && liftable(ctx, t, b)))
    if (open.length === 0) continue
    const rowX = (id: string) => row.find((p) => p.id === id)!.x
    const full = free.length < row.length * (1 - OUT_SHARE)
    const cost = (b: TrainBox) => Math.abs((b.way === 'in' ? placeX(ctx, b) : rowX(b.rowPlaceId as string)) - stacker.x) + (full && b.way === 'in' ? 1e4 : 0)
    const next = open.reduce((a, b) => (cost(b) < cost(a) ? b : a))
    const train = trains.find((t) => t.boxes[next.containerId]) as TrainState
    const wagonX = placeX(ctx, next)
    if (next.way === 'in') {
      const place = free.reduce((a, p) => (Math.abs(p.x - wagonX) < Math.abs(a.x - wagonX) ? p : a))
      if (layout.rowIsVehicles) tractorOf(tractorIn(state, place.id)).box = { trainId: train.id, containerId: next.containerId }
      else state.wtpPads[place.id].claimedBy = stacker.id
      next.rowPlaceId = place.id
      startLift(ctx, train, stacker, next, { id: next.placeId as string, x: wagonX }, { id: place.id, x: place.x })
    } else startLift(ctx, train, stacker, next, { id: next.rowPlaceId as string, x: rowX(next.rowPlaceId as string) }, { id: next.placeId as string, x: wagonX })
  }
}

interface LiftEnd {
  id: string
  x: number
}

/** One lift, in seconds from its start. */
interface Lift {
  segments: MotionSegment[]
  pickedAt: number
  setDownAt: number
  readyAt: number
  /** Where the machine ends (x). */
  endX: number
  /** What it needs to itself: its place in the row and, for a gantry, the tractors' ways its legs pass or stand in. */
  atRow: WindowSpec[]
}

/** When a move has come to `to`, a place on its way (s). */
function timeAt(segment: MotionSegment, to: number): number {
  let [a, b] = [segment.t0, segment.t1]
  for (let i = 0; i < 40; i++) {
    const t = (a + b) / 2
    if ((positionAt(segment, t) - to) * (segment.to - segment.from) < 0) a = t
    else b = t
  }
  return b
}

/** From when to when a gantry with these drives along the track has its legs in each of the tractors' ways (#626). */
function legWindows({ legCrossings }: RailLayout, fromX: number, drives: readonly MotionSegment[], endS: number): WindowSpec[] {
  return legCrossings.flatMap(({ zone, x }) => {
    const windows: WindowSpec[] = []
    let since = Math.abs(fromX - x) < LEG_CLEAR_M - 1e-6 ? 0 : null
    for (const drive of drives) {
      const on = drive.to > drive.from ? 1 : -1
      const [enters, leaves] = [x - on * LEG_CLEAR_M, x + on * LEG_CLEAR_M]
      // it often starts from a resting place at the very edge
      if (since === null && (enters - drive.from) * on > -1e-6 && (drive.to - enters) * on > 1e-6) since = timeAt(drive, enters)
      if (since !== null && (drive.to - leaves) * on > -1e-6) {
        windows.push({ zone, from: since, to: timeAt(drive, leaves) })
        since = null
      }
    }
    return since === null ? windows : [...windows, { zone, from: since, to: endS }]
  })
}

/** A reach stacker: drive, take the box, drive, set it down, arm in. */
function stackerLift(ctx: EngineContext, train: TrainState, stacker: StackerState, box: TrainBox, from: LiftEnd, to: LiftEnd): Lift {
  const { state } = ctx
  const layout = layoutOf(ctx)
  const t = timesOf(ctx)
  const instant = state.subsystems.landside === 'instant'
  const handlingS = instant ? 0 : Math.max(60, 3600 / t.liftsPerHour - USUAL_DRIVE_S)
  const topS = instant || parseWagonPlaceId(box.placeId as string).deck === 0 ? 0 : t.connectorS
  const segments: MotionSegment[] = []
  let now = 0
  const eased = (axis: Axis, a: number, b: number, at: number, dur: number) => {
    if (a === b) return
    // a quarter of the time to get going, a quarter to stop
    const vPeak = dur > 0 ? Math.abs(b - a) / (0.75 * dur) : 0
    const accel = dur > 0 ? vPeak / (dur / 4) : 1
    segments.push({ entityId: stacker.id, axis, from: a, to: b, t0: at, t1: at + dur, vPeak, accel, decel: accel })
  }
  const drive = (a: number, b: number) => {
    if (a === b) return
    const seg = planSegment(stacker.id, 'x', a, b, now, STACKER_DRIVE)
    if (instant) seg.t1 = seg.t0
    segments.push(seg)
    now = seg.t1
  }
  const side = (end: LiftEnd) => (isRowPlaceId(end.id) ? TOWARDS_ROW : TOWARDS_TRACK)
  const rowM = layout.rowIsVehicles ? TRUCK_DECK_M : 0
  const height = (end: LiftEnd) => (isRowPlaceId(end.id) ? rowM : wagonBaseY(layout, train.wagonBoxes, end.id, (id) => state.containers[id].size))
  // clear of whatever stands in the row, or on the wagons beside it
  const travelM = (end: LiftEnd) => (isRowPlaceId(end.id) ? (layout.rowIsVehicles ? rowM + CONTAINER_HEIGHT_M['40HC'] + 0.5 : TRAVEL_LIFT_M) : RAIL_TOP_M + layout.spec.floorM + layout.spec.deckSlots.length * 2.9 + 0.5)
  const atRow: WindowSpec[] = []

  drive(stacker.x, from.x)
  const reachAt = now
  const reachS = PHASES.reach * handlingS
  eased('turn', ALONG_LANE, side(from), now, reachS / 2)
  eased('lift', TRAVEL_LIFT_M, travelM(from), now, reachS / 2)
  eased('reach', 0, REACH_OUT_M, now + reachS / 2, reachS / 2)
  now += reachS
  const lockS = PHASES.lock * handlingS + (isRowPlaceId(from.id) ? 0 : topS)
  eased('lift', travelM(from), height(from), now, lockS / 2)
  now += lockS
  const pickedAt = now
  const turnS = (PHASES.turn * handlingS) / 2
  eased('lift', height(from), travelM(from), now, turnS / 2)
  eased('reach', REACH_OUT_M, 0, now + turnS / 3, turnS / 3)
  eased('turn', side(from), ALONG_LANE, now + turnS / 2, turnS / 2)
  now += turnS
  if (isRowPlaceId(from.id)) atRow.push({ zone: from.id, from: reachAt, to: now })
  drive(from.x, to.x)
  const downAt = now
  eased('lift', travelM(from), travelM(to), now, turnS / 2)
  eased('turn', ALONG_LANE, side(to), now + turnS / 3, turnS / 2)
  now += turnS
  const setS = PHASES.setDown * handlingS + (isRowPlaceId(to.id) ? 0 : topS)
  eased('reach', 0, REACH_OUT_M, now, setS / 2)
  eased('lift', travelM(to), height(to), now + setS / 2, setS / 2)
  now += setS
  const setDownAt = now
  const backS = PHASES.back * handlingS
  eased('lift', height(to), travelM(to), now, backS / 3)
  eased('reach', REACH_OUT_M, 0, now + backS / 3, backS / 3)
  eased('turn', side(to), ALONG_LANE, now + backS / 2, backS / 2)
  eased('lift', travelM(to), TRAVEL_LIFT_M, now + (2 * backS) / 3, backS / 3)
  now += backS
  if (isRowPlaceId(to.id)) atRow.push({ zone: to.id, from: downAt, to: now })
  return { segments, pickedAt, setDownAt, readyAt: now, endX: to.x, atRow }
}

/**
 * A rail gantry (#602): over the box with the whole crane, its trolley and its turning spreader at once, down, up, over the other place,
 * down and up; at last to a place clear of the borders of its section, so that its neighbour may come up to them, and of the tractors' ways.
 */
function gantryLift(ctx: EngineContext, train: TrainState, gantry: StackerState, from: LiftEnd, to: LiftEnd): Lift {
  const { state } = ctx
  const layout = layoutOf(ctx)
  const instant = state.subsystems.landside === 'instant'
  const lineUpS = instant ? 0 : Math.max(10, (3600 / timesOf(ctx).liftsPerHour - USUAL_GANTRY_MOVES_S) / 2)
  const segments: MotionSegment[] = []
  const at = { x: gantry.x, trolley: gantry.trolley as number, turn: 0, lift: GANTRY_TRAVEL_M }
  let now = 0
  /** All these axes at once. */
  const move = (goal: Partial<typeof at>, hoist = HOIST_EMPTY) => {
    const profiles = { x: GANTRY_DRIVE, trolley: TROLLEY_DRIVE, turn: SLEW, lift: hoist }
    let end = now
    for (const [axis, to] of Object.entries(goal) as [keyof typeof at, number][]) {
      if (at[axis] === to) continue
      const seg = planSegment(gantry.id, axis, at[axis], to, now, profiles[axis])
      if (instant) seg.t1 = seg.t0
      segments.push(seg)
      at[axis] = to
      end = Math.max(end, seg.t1)
    }
    now = end
  }
  const over = (end: LiftEnd) => (isRowPlaceId(end.id) ? { x: end.x, trolley: STAND_AT_M, turn: STAND_TURN_DEG } : { x: end.x, trolley: layout.tracksZ[train.track ?? 0] - layout.trackZ, turn: 0 })
  const height = (end: LiftEnd) => (isRowPlaceId(end.id) ? TRUCK_DECK_M : wagonBaseY(layout, train.wagonBoxes, end.id, (id) => state.containers[id].size))
  const atRow: WindowSpec[] = []

  move(over(from))
  const downAt = now
  move({ lift: height(from) })
  now += lineUpS
  const pickedAt = now
  move({ lift: GANTRY_TRAVEL_M }, HOIST_LOADED)
  if (isRowPlaceId(from.id)) atRow.push({ zone: from.id, from: downAt, to: now })
  move(over(to))
  const overAt = now
  move({ lift: height(to) }, HOIST_LOADED)
  now += lineUpS
  const setDownAt = now
  move({ lift: GANTRY_TRAVEL_M })
  if (isRowPlaceId(to.id)) atRow.push({ zone: to.id, from: overAt, to: now })
  move({ turn: 0, x: gantryRest(layout, gantry.section, at.x) ?? at.x })
  gantry.trolley = at.trolley
  if (!instant) atRow.push(...legWindows(layout, gantry.x, segments.filter((seg) => seg.axis === 'x'), now))
  return { segments, pickedAt, setDownAt, readyAt: now, endX: at.x, atRow }
}

/** Plan one lift whole. The place in the row, the tractors' ways a gantry's legs pass (#626) and, near it, the section border are reserved. */
function startLift(ctx: EngineContext, train: TrainState, stacker: StackerState, box: TrainBox, from: LiftEnd, to: LiftEnd): void {
  const { state } = ctx
  const layout = layoutOf(ctx)
  const { segments, pickedAt, setDownAt, readyAt, endX, atRow } = layout.gantries ? gantryLift(ctx, train, stacker, from, to) : stackerLift(ctx, train, stacker, box, from, to)
  const nearM = layout.gantries ? GANTRY_PITCH_M : BORDER_M
  const x0 = Math.min(stacker.x, from.x, to.x)
  const x1 = Math.max(stacker.x, from.x, to.x)
  const atBorder = layout.borders.flatMap((b, i) => (b > x0 - nearM && b < x1 + nearM ? [{ zone: `rs:B${i + 1}`, from: 0, to: readyAt }] : []))
  const windows = [...atRow, ...atBorder]
  const start = earliestStart(state, windows, state.now)
  const reservations = reserve(state, stacker.id, windows, start)
  stacker.motion = segments.map((s) => ({ ...s, t0: s.t0 + start, t1: s.t1 + start }))
  stacker.status = 'fetching'
  stacker.x = endX
  stacker.lift = { trainId: train.id, containerId: box.containerId, from: from.id, to: to.id }
  stacker.busyS += readyAt
  box.stage = 'lifting'
  const subjects = { equipment: [stacker.id, train.id], containers: [box.containerId] }
  const base = { stackerId: stacker.id, trainId: train.id, containerId: box.containerId }
  ctx.schedule('StackerAssigned', state.now, subjects, { ...base, from: from.id, to: to.id, departAt: start, segments: stacker.motion, reservations })
  ctx.schedule('StackerPicked', start + pickedAt, subjects, { ...base, from: from.id })
  ctx.schedule('StackerSetDown', start + setDownAt, subjects, { ...base, to: to.id })
  ctx.schedule('StackerReady', start + readyAt, { equipment: [stacker.id] }, { stackerId: stacker.id })
}

// ── the train's day ─────────────────────────────────────────────────────────

/** Anything in the row may have changed: call boxes, give the stackers work, and see if the train is done. */
export function pumpRail(ctx: EngineContext): void {
  if (!ctx.state.rail) return
  pumpStackers(ctx)
  callBoxes(ctx)
  finishWork(ctx)
}

/** The last box is off and the last one is on: the checks begin. */
function finishWork(ctx: EngineContext): void {
  const { state } = ctx
  for (const train of workedTrains(state)) {
    if (!boxesOf(train).every(isDone)) continue
    train.status = 'checking'
    train.workDoneAt = state.now
    train.loadingClosed = true
    ctx.schedule('TrainWorkDone', state.now, { equipment: [train.id] }, { trainId: train.id, lifts: train.lifts })
    ctx.schedule('TrainReady', state.now + timesOf(ctx).checksS, { equipment: [train.id] }, { trainId: train.id, lateS: Math.max(0, Math.round(state.now + timesOf(ctx).checksS - train.deadlineS)) })
  }
}

/** How a train rolls between its place and the line outside, and, where the trucks' way out crosses the track (#600), when it has the crossing: seconds from its start. */
function trainRun(ctx: EngineContext, trainId: string, fromM: number, toM: number): { segment: MotionSegment; windows: WindowSpec[] } {
  const layout = layoutOf(ctx)
  const segment = planSegment(trainId, 'x', fromM, toM, 0, TRAIN_DRIVE)
  if (layout.gantries) return { segment, windows: [{ zone: THROAT, from: 0, to: segment.t1 }] }
  const crossing = railCrossingOf(layout, landsideGraphOf(ctx.config))
  if (!crossing) return { segment, windows: [] }
  // how far out the train stands when its first wagon, and when its locomotive, is just clear of the crossing
  const wagonsClear = crossing.x1 + CROSSING_CLEAR_M - layout.trainX0
  const locomotiveClear = crossing.x0 - CROSSING_CLEAR_M - layout.trainX0 - layout.trainM - LOCOMOTIVE_M
  const [a, b] = [timeAt(segment, wagonsClear), timeAt(segment, locomotiveClear)]
  return { segment, windows: crossing.zones.map((zone) => ({ zone, from: Math.min(a, b), to: Math.max(a, b) })) }
}

/** The run starts at `at`, or when the crossing is clear of trucks, and has it to itself from then on. */
function startRun(ctx: EngineContext, trainId: string, run: ReturnType<typeof trainRun>, at: number): { start: number; segments: MotionSegment[] } {
  const start = earliestStart(ctx.state, run.windows, at)
  if (run.windows.length > 0) reserve(ctx.state, trainId, run.windows, start)
  return { start, segments: [planSegment(trainId, 'x', run.segment.from, run.segment.to, start, TRAIN_DRIVE)] }
}

/** How far out a train appears and vanishes: past the trucks' way out too, however wide the yard is. */
function wayInM(ctx: EngineContext): number {
  const layout = layoutOf(ctx)
  const crossing = railCrossingOf(layout, landsideGraphOf(ctx.config))
  return Math.max(layout.trainM + APPROACH_M, crossing ? crossing.x1 + CROSSING_CLEAR_M - layout.trainX0 : 0)
}

/** The next train rolls in at its time, or as soon as a track is free. */
function scheduleApproach(ctx: EngineContext): void {
  const { state } = ctx
  const layout = layoutOf(ctx)
  const coming = Object.values(railOf(state).trains).filter((t) => (t.status === 'planned' || t.status === 'list-closed') && t.track == null)
  if (!layout.gantries) return void (coming[0] && approach(ctx, coming[0]))
  const taken = new Set(Object.values(railOf(state).trains).flatMap((t) => (t.status !== 'departed' && t.track != null ? [t.track] : [])))
  for (let track = 0; track < workedTracks(layout) && coming.length > 0; track++) {
    if (taken.has(track)) continue
    const next = coming.shift() as TrainState
    next.track = track
    approach(ctx, next)
  }
}

function approach(ctx: EngineContext, next: TrainState): void {
  const { state } = ctx
  const run = trainRun(ctx, next.id, wayInM(ctx), 0)
  const { start, segments } = startRun(ctx, next.id, run, Math.max(state.now, next.arriveS - run.segment.t1))
  ctx.schedule('TrainApproaching', start, { equipment: [next.id], containers: Object.values(next.wagonBoxes) }, { trainId: next.id, segments })
}

export const trainReactors: ReactorMap = {
  ScenarioStarted: (_e, ctx) => {
    const { state } = ctx
    if (!state.rail) return
    createIncoming(ctx)
    bookOutgoing(ctx)
    for (const t of Object.values(railOf(state).trains)) ctx.schedule('TrainListClosed', Math.max(state.now, t.listClosesS), { equipment: [t.id] }, { trainId: t.id, boxes: boxesOf(t).filter((b) => b.way === 'out').length })
    scheduleApproach(ctx)
  },

  TrainListClosed: (e, ctx) => {
    const { state } = ctx
    const layout = layoutOf(ctx)
    const train = railOf(state).trains[e.payload.trainId]
    if (train.status === 'planned') train.status = 'list-closed'
    const booked = boxesOf(train).filter((b) => b.way === 'out')
    for (const b of booked) if (blockHolding(state, b.containerId) === null) moveToNextTrain(ctx, train, b.containerId)
    ctx.requestDecision(
      'trainLoadPlan',
      {
        trainId: train.id,
        wagonType: configOf(ctx).wagonType,
        sections: Array.from({ length: configOf(ctx).wagons }, (_, w) => wagonSection(layout, w)),
        boxes: boxesOf(train)
          .filter((b) => b.way === 'out')
          .map((b) => ({ ...trainBoxToPlace(state.containers[b.containerId]), blockId: blockHolding(state, b.containerId) as string, blockers: blockersAbove(state, b.containerId) })),
      },
      { equipment: [train.id] },
    )
  },

  DecisionResolved: (e, ctx) => {
    if (e.payload.decisionPoint !== 'trainLoadPlan') return
    const { state } = ctx
    const { request, reply } = e.payload
    const layout = layoutOf(ctx)
    const train = railOf(state).trains[request.trainId]
    const problems = trainPlanProblems(trainWagons(layout, configOf(ctx).wagons), new Map(request.boxes.map((b) => [b.containerId, b])), reply.places)
    if (problems.length > 0) throw new Error(`trainLoadPlan handler returned a plan that breaks the rules for ${train.id}: ${problems.join('; ')}`)
    const planned: TrainState['boxes'] = {}
    for (const p of reply.places) planned[p.containerId] = { ...train.boxes[p.containerId], placeId: wagonPlaceId(train.id, p), section: wagonSection(layout, p.wagon) }
    for (const b of boxesOf(train)) if (b.way === 'out' && !planned[b.containerId]) moveToNextTrain(ctx, train, b.containerId)
    // the boxes in the order they are to be fetched
    train.boxes = { ...Object.fromEntries(boxesOf(train).filter((b) => b.way === 'in').map((b) => [b.containerId, b])), ...planned }
    pumpRail(ctx)
  },

  TrainApproaching: (e, ctx) => {
    const train = railOf(ctx.state).trains[e.payload.trainId]
    train.motion = e.payload.segments
    const at = Math.max(ctx.state.now, ...train.motion.map((s) => s.t1))
    ctx.schedule('TrainArrived', at, { equipment: [train.id] }, { trainId: train.id, lateS: Math.max(0, Math.round(at - train.arriveS)) })
  },

  TrainArrived: (e, ctx) => {
    const { state } = ctx
    const train = railOf(state).trains[e.payload.trainId]
    train.status = 'arrived'
    train.arrivedAt = state.now
    // a train that had to wait for the track keeps its working time
    const late = Math.max(0, state.now - train.arriveS)
    train.deadlineS += late
    train.departS += late
    ctx.schedule('TrainWorkStarted', state.now + timesOf(ctx).placingS, { equipment: [train.id] }, { trainId: train.id })
  },

  TrainWorkStarted: (e, ctx) => {
    const { state } = ctx
    const train = railOf(state).trains[e.payload.trainId]
    train.status = 'working'
    train.workStartedAt = state.now
    ctx.schedule('TrainLoadingClosed', Math.max(state.now, train.deadlineS - timesOf(ctx).checksS - LAST_CALL_S), { equipment: [train.id] }, { trainId: train.id })
    pumpRail(ctx)
  },

  TrainLoadingClosed: (e, ctx) => {
    const train = railOf(ctx.state).trains[e.payload.trainId]
    if (train.loadingClosed) return
    train.loadingClosed = true
    const late = boxesOf(train).filter((b) => b.stage === 'booked')
    for (const b of late) moveToNextTrain(ctx, train, b.containerId)
    pumpRail(ctx)
  },

  TrainReady: (e, ctx) => {
    const { state } = ctx
    const train = railOf(state).trains[e.payload.trainId]
    train.status = 'ready'
    train.readyAt = state.now
    const { start, segments } = startRun(ctx, train.id, trainRun(ctx, train.id, 0, wayInM(ctx)), Math.max(state.now, train.departS))
    ctx.schedule('TrainLeaving', start, { equipment: [train.id] }, { trainId: train.id, segments })
  },

  TrainLeaving: (e, ctx) => {
    const { state } = ctx
    const train = railOf(state).trains[e.payload.trainId]
    train.motion = e.payload.segments
    ctx.schedule('TrainDeparted', e.payload.segments[0].t1, { equipment: [train.id], containers: Object.values(train.wagonBoxes) }, { trainId: train.id, boxes: Object.keys(train.wagonBoxes).length })
  },

  TrainDeparted: (e, ctx) => {
    const { state } = ctx
    const train = railOf(state).trains[e.payload.trainId]
    train.status = 'departed'
    train.departedAt = state.now
    const boxes = Object.values(train.wagonBoxes)
    train.wagonBoxes = {}
    for (const id of boxes) ctx.transferCustody(id, { kind: 'external', id: train.id })
    scheduleApproach(ctx)
    pumpRail(ctx)
  },

  StackerPicked: (e, ctx) => {
    const { state } = ctx
    const { stackerId, trainId, containerId, from } = e.payload
    const { trains, stackers } = railOf(state)
    const train = trains[trainId]
    const truck = isRowPlaceId(from) && layoutOf(ctx).rowIsVehicles ? tractorIn(state, from) : null
    const found = truck ? truck.carrying : isRowPlaceId(from) ? state.wtpPads[from].containerId : train.wagonBoxes[from]
    if (found !== containerId) throw new Error(`${stackerId}: box ${containerId} is not at ${from} (found ${found ?? 'nothing'})`)
    if (truck) {
      truck.carrying = null
      truck.legs = []
      tractorOf(truck).box = null
      delete state.containers[containerId].truckClaim
      train.boxes[containerId].rowPlaceId = null
    } else if (isRowPlaceId(from)) {
      state.wtpPads[from].containerId = null
      train.boxes[containerId].rowPlaceId = null
    } else delete train.wagonBoxes[from]
    stackers[stackerId].carrying = containerId
    stackers[stackerId].status = 'carrying'
    ctx.transferCustody(containerId, { kind: 'stacker', id: stackerId })
    pumpRail(ctx)
  },

  StackerSetDown: (e, ctx) => {
    const { state } = ctx
    const { stackerId, trainId, containerId, to } = e.payload
    const { trains, stackers } = railOf(state)
    const train = trains[trainId]
    const box = train.boxes[containerId]
    const stacker = stackers[stackerId]
    stacker.carrying = null
    stacker.lifts++
    train.lifts++
    if (isRowPlaceId(to) && layoutOf(ctx).rowIsVehicles) {
      const truck = tractorIn(state, to)
      truck.carrying = containerId
      box.stage = 'moving'
      box.rowPlaceId = null
      ctx.transferCustody(containerId, { kind: 'truck', id: truck.id })
      sendTractor(ctx, truck, trainId, containerId, 'in')
    } else if (isRowPlaceId(to)) {
      state.wtpPads[to].containerId = containerId
      state.wtpPads[to].claimedBy = null
      box.stage = 'row'
      ctx.transferCustody(containerId, { kind: 'wtpPad', id: to })
      addTrainJob(ctx, { kind: 'drop', trainId, containerId, padId: null, placeId: to })
      pumpLandCarriers(ctx)
    } else {
      train.wagonBoxes[to] = containerId
      box.stage = 'aboard'
      ctx.transferCustody(containerId, { kind: 'wagon', id: to })
    }
    pumpRail(ctx)
  },

  StackerReady: (e, ctx) => {
    const stacker = railOf(ctx.state).stackers[e.payload.stackerId]
    stacker.status = 'idle'
    stacker.lift = null
    pumpRail(ctx)
  },

  /** The yard crane has set a booked box on a tractor's trailer. */
  AscDroppedAtStall: (e, ctx) => {
    const box = ctx.state.trucks[e.payload.truckId].tractor?.box
    if (box) railOf(ctx.state).trains[box.trainId].boxes[box.containerId].stage = 'moving'
  },

  /** A tractor's trailer stands in its bay: the box on it can go on the train, or an empty one can take the next box off it. */
  TruckAtTrack: (e, ctx) => {
    const { state } = ctx
    const truck = advance(ctx, e)
    const tractor = tractorOf(truck)
    if (truck.carrying !== null && tractor.box) railOf(state).trains[tractor.box.trainId].boxes[tractor.box.containerId].stage = 'row'
    else {
      truck.legs = []
      tractor.box = null
    }
    leaveCassette(ctx, truck)
    pumpRail(ctx)
  },

  /** A box off the train stands in its block; or a booked box was dug aside and stands still again. */
  AscStacked: (e, ctx) => {
    const { state } = ctx
    if (!state.rail) return
    const { inbound, outbound } = state.containers[e.payload.containerId].props
    if (!e.payload.rehandle && inbound.kind === 'rail') {
      const box = state.rail.trains[inbound.id as string]?.boxes[e.payload.containerId]
      if (box) box.stage = 'yard'
    }
    if (e.payload.rehandle && outbound.kind === 'rail') pumpRail(ctx)
  },
}
