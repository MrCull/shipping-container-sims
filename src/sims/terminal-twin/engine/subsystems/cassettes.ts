/**
 * Terminal tractors that run a train's boxes on cassettes (#602, `rail.carriers` cassettes). A cassette is a steel platform on feet: a
 * tractor drives its low trailer under it, lifts it, takes it along and leaves it. So a box waits for its crane on its own, at the
 * blocks as well as beside the track, and the tractor does something else meanwhile.
 *
 * A cassette makes the round of the tractors of #600 (`TruckState.tractor`: `sendTractor` and `planTrackTrip` in `landside.ts`), but asks
 * for a tractor before each way: CassetteTractorAssigned → (the tractor drives to it) → CassetteLifted → its trip as any truck →
 * CassetteLeft. It asks only once a truck place is kept for it: a tractor never waits under a cassette for a place, which another cassette
 * that needs that very tractor might stand on. A tractor that has left its cassette stays there until it gets the next one.
 */
import type { EngineContext, ReactorMap } from '../context'
import { cassetteId, landsideGraphOf } from '../landsideGraph'
import { earliestStart, reserve } from '../reservations'
import type { CassetteTractorState, CassetteTrip, RailTractorState, SimState, TruckState } from '../state'
import { moveCassetteOn, reverseIntoStall, roadDistance, startTrip, driveSpeed } from './landside'

/** [A] A tractor needs this long to line up under a cassette and lift it, and to set it down and drive clear (s). */
export const LIFT_CASSETTE_S = 45
export const LEAVE_CASSETTE_S = 30
/** [A] A tractor's speed on average, of its top speed: bends, and backing in. */
const AVERAGE_SHARE = 0.6

type Cassette = NonNullable<RailTractorState['cassette']>
export const cassetteOf = (truck: TruckState): Cassette | undefined => truck.tractor?.cassette
const tractorsOf = (state: SimState): Record<string, CassetteTractorState> => state.rail?.tractors ?? {}
/** The stand or truck place it is at. */
const placeOf = (truck: TruckState): string => (truck.atStallAt === null ? (truck.tractor as RailTractorState).bayId : (truck.stallId as string))

/** The cassette has to go somewhere: at once when a tractor is under it, else as soon as one has come. */
export function requestTractor(ctx: EngineContext, truck: TruckState, trip: CassetteTrip): void {
  const cassette = cassetteOf(truck) as Cassette
  cassette.waitsFor = trip
  cassette.since = ctx.state.now
  if (cassette.tractorId === null) pumpTractors(ctx)
  else if (tractorsOf(ctx.state)[cassette.tractorId].status === 'towing') setOff(ctx, truck)
}

function setOff(ctx: EngineContext, truck: TruckState): void {
  const cassette = cassetteOf(truck) as Cassette
  const trip = cassette.waitsFor
  cassette.waitsFor = null
  // the block had room again before the tractor came: the cassette may stay
  if (trip === null || !moveCassetteOn(ctx, truck, trip)) leaveCassette(ctx, truck)
}

/** The cassette is where it had to go: the tractor sets it down and is free. */
export function leaveCassette(ctx: EngineContext, truck: TruckState): void {
  const cassette = cassetteOf(truck)
  if (!cassette?.tractorId) return
  const { tractorId } = cassette
  cassette.since = ctx.state.now
  ctx.schedule('CassetteLeft', ctx.state.now, { equipment: [tractorId, truck.id] }, { tractorId, cassetteId: truck.id, placeId: placeOf(truck) })
}

/** Free tractors to the cassettes that wait for one: the shortest way first, and the longer a cassette has waited the sooner. */
function pumpTractors(ctx: EngineContext): void {
  const { state } = ctx
  const graph = landsideGraphOf(ctx.config)
  const free = Object.values(tractorsOf(state)).filter((t) => t.status === 'free')
  if (free.length === 0) return
  const waiting: TruckState[] = []
  for (let i = 0; ; i++) {
    const truck = state.trucks[cassetteId(i)]
    if (!truck) break
    const cassette = cassetteOf(truck)
    if (cassette && cassette.waitsFor !== null && cassette.tractorId === null) waiting.push(truck)
  }
  const speed = driveSpeed(ctx) * AVERAGE_SHARE
  while (free.length > 0 && waiting.length > 0) {
    let best: { t: number; w: number; cost: number } | null = null
    free.forEach((tractor, t) =>
      waiting.forEach((truck, w) => {
        const wayM = tractor.nodeId === truck.nodeId ? 0 : roadDistance(graph, tractor.nodeId, graph.stallJunction[placeOf(truck)])
        const cost = wayM / speed - (state.now - (cassetteOf(truck) as Cassette).since)
        if (best === null || cost < best.cost - 1e-9) best = { t, w, cost }
      }),
    )
    const { t, w } = best as unknown as { t: number; w: number }
    sendForCassette(ctx, free.splice(t, 1)[0], waiting.splice(w, 1)[0])
  }
}

function sendForCassette(ctx: EngineContext, tractor: CassetteTractorState, truck: TruckState): void {
  const { state } = ctx
  const placeId = placeOf(truck)
  const trip = startTrip(ctx, tractor.id, tractor.nodeId)
  if (tractor.nodeId !== truck.nodeId) reverseIntoStall(ctx, trip, tractor.nodeId, placeId, false)
  trip.dwell(LIFT_CASSETTE_S)
  const windows = trip.windows()
  const start = earliestStart(state, windows, state.now)
  const reservations = reserve(state, tractor.id, windows, start)
  tractor.status = 'coming'
  tractor.cassetteId = truck.id
  tractor.nodeId = truck.nodeId
  tractor.motion = trip.segments.map((s) => ({ ...s, t0: s.t0 + start, t1: s.t1 + start }))
  ;(cassetteOf(truck) as Cassette).tractorId = tractor.id
  const subjects = { equipment: [tractor.id, truck.id] }
  const base = { tractorId: tractor.id, cassetteId: truck.id, placeId }
  ctx.schedule('CassetteTractorAssigned', state.now, subjects, { ...base, departAt: start, segments: tractor.motion, reservations })
  ctx.schedule('CassetteLifted', start + trip.t, subjects, base)
}

export const cassetteReactors: ReactorMap = {
  CassetteLifted: (e, ctx) => {
    const tractor = tractorsOf(ctx.state)[e.payload.tractorId]
    tractor.status = 'towing'
    tractor.motion = []
    setOff(ctx, ctx.state.trucks[e.payload.cassetteId])
  },

  CassetteLeft: (e, ctx) => {
    const { state } = ctx
    const tractor = tractorsOf(state)[e.payload.tractorId]
    const truck = state.trucks[e.payload.cassetteId]
    ;(cassetteOf(truck) as Cassette).tractorId = null
    Object.assign(tractor, { status: 'free', nodeId: truck.nodeId, cassetteId: null, trips: tractor.trips + 1 } satisfies Partial<CassetteTractorState>)
    pumpTractors(ctx)
  },
}
