/**
 * Built-in gateLaneAssignment and transferStallSelection strategies (TT-13).
 * Pure: request in, reply out; no randomness.
 */
import type {
  LandCarrierDispatchReply,
  LandCarrierDispatchRequest,
  GateLaneAssignmentReply,
  GateLaneAssignmentRequest,
  TransferStallOption,
  TransferStallSelectionReply,
  TransferStallSelectionRequest,
} from './types'

/** The free inbound lane with the lowest index (west first). */
export function lowestFreeLane(req: GateLaneAssignmentRequest): GateLaneAssignmentReply {
  return { laneId: req.lanes.find((l) => l.free)?.laneId ?? null }
}

/** The free inbound lane that has processed the fewest trucks (ties: lowest index): spreads the work over the lanes. */
export function leastUsedLane(req: GateLaneAssignmentRequest): GateLaneAssignmentReply {
  const free = req.lanes.filter((l) => l.free)
  free.sort((a, b) => a.processed - b.processed || a.index - b.index)
  return { laneId: free[0]?.laneId ?? null }
}

const isFree = (s: TransferStallOption) => s.occupiedBy === null

/**
 * Stalls of the block that holds the box to pick (so the ASC does not carry it across the yard); a truck that only
 * drops goes to the free stall nearest the gate. Within a block: the stall nearest the gate, then the lowest id.
 */
export function nearestToBoxStall(req: TransferStallSelectionRequest): TransferStallSelectionReply {
  const free = req.stalls.filter(isFree)
  const pickBlocks = new Set(req.legs.flatMap((l) => (l.kind === 'pick' && l.blockId ? [l.blockId] : [])))
  const preferred = free.filter((s) => pickBlocks.has(s.blockId))
  const pool = preferred.length > 0 ? preferred : free
  pool.sort((a, b) => a.distanceM - b.distanceM || (a.stallId < b.stallId ? -1 : 1))
  return { stallId: pool[0]?.stallId ?? null }
}

/**
 * Spread the trucks over the blocks: a free stall in the block with the fewest trucks holding or waiting for a stall
 * (ties: nearest the gate), whatever the box and the transaction.
 */
export function leastLoadedBlockStall(req: TransferStallSelectionRequest): TransferStallSelectionReply {
  const free = req.stalls.filter(isFree)
  free.sort(
    (a, b) =>
      (req.blockLoad[a.blockId] ?? 0) - (req.blockLoad[b.blockId] ?? 0) ||
      a.distanceM - b.distanceM ||
      (a.stallId < b.stallId ? -1 : 1),
  )
  return { stallId: free[0]?.stallId ?? null }
}

/** `spread-drops` (#188): metres of road one unit of block fill is worth (a block 10 points fuller costs 600 m). [assumed] */
export const SPREAD_FILL_M = 6000
/** `spread-drops`: metres one truck holding or waiting for a stall of the block is worth. [assumed] */
export const SPREAD_TRUCK_M = 60

/**
 * A truck that picks goes where its box is (as `nearest-to-box`). A truck that only drops takes the free stall of lowest
 * cost: road distance from the gate plus the fill and the trucks queued of its block, so truck-delivered exports spread over
 * the yard instead of filling the blocks nearest the gate (#188: B01 to B04 reached 90 % while the far blocks stood at 77 %).
 */
export function spreadDropsStall(
  req: TransferStallSelectionRequest,
  p: { SPREAD_FILL_M: number; SPREAD_TRUCK_M: number } = { SPREAD_FILL_M, SPREAD_TRUCK_M },
): TransferStallSelectionReply {
  if (req.legs.some((l) => l.kind === 'pick')) return nearestToBoxStall(req)
  const free = req.stalls.filter(isFree)
  const cost = (s: TransferStallOption) => s.distanceM + p.SPREAD_FILL_M * (req.blockFill?.[s.blockId] ?? 0) + p.SPREAD_TRUCK_M * (req.blockLoad[s.blockId] ?? 0)
  free.sort((a, b) => cost(a) - cost(b) || (a.stallId < b.stallId ? -1 : 1))
  return { stallId: free[0]?.stallId ?? null }
}

/** `nearest-job` (#577): metres of empty driving one second of a truck's waiting is worth, so no truck is passed over for long. [assumed] */
export const LAND_WAIT_M_PER_S = 1

/**
 * `nearest-job` (#564): metres of empty driving a truck's box goes before a train's. A train has hours, a truck's driver waits.
 * Once the train has less than `TRAIN_SHORT_S` to spare its boxes go before the trucks' by as much. [assumed]
 */
export const TRAIN_M = 400
export const TRAIN_SHORT_S = 1800

/** The pad of lowest cost for a job: driving distance plus the block's fill and its busy landside pads (as `spread-drops`). */
function cheapestPad(req: LandCarrierDispatchRequest, job: LandCarrierDispatchRequest['jobs'][number], p: { SPREAD_FILL_M: number; SPREAD_TRUCK_M: number }): string {
  const cost = (o: (typeof job.pads)[number]) => o.distanceM + p.SPREAD_FILL_M * (o.fill ?? req.blockFill[o.blockId] ?? 0) + p.SPREAD_TRUCK_M * (req.padsInUse[o.blockId] ?? 0)
  return [...job.pads].sort((a, b) => cost(a) - cost(b) || (a.padId < b.padId ? -1 : 1))[0].padId
}

/**
 * `smooth-train-priority` (#655): the same swing without the jump, in a straight line from `TRAIN_M` behind the trucks at 40 min
 * to spare to `TRAIN_M` before them at 20 min. An experiment, not a measured rule. [assumed]
 */
export const TRAIN_SWING_S = 600

/** Metres a train's box counts more (or less) than a truck's at the same distance, by the time its train has to spare. */
type TrainAdjustment = (spareS: number, trainM: number) => number
const stepAdjustment: TrainAdjustment = (spareS, trainM) => (spareS < TRAIN_SHORT_S ? -trainM : trainM)
const smoothAdjustment: TrainAdjustment = (spareS, trainM) => trainM * Math.max(-1, Math.min(1, (spareS - TRAIN_SHORT_S) / TRAIN_SWING_S))

export interface LandJobParams { WAIT_M_PER_S: number; SPREAD_FILL_M: number; SPREAD_TRUCK_M: number; TRAIN_M: number }
export const LAND_JOB_DEFAULTS: LandJobParams = { WAIT_M_PER_S: LAND_WAIT_M_PER_S, SPREAD_FILL_M, SPREAD_TRUCK_M, TRAIN_M }

/**
 * The idle carrier and box with the least empty driving, less what the truck's waiting is worth. The box of a drop goes to
 * the pad of lowest cost, as `spread-drops` chooses a stall.
 */
export function nearestLandJob(req: LandCarrierDispatchRequest, p: LandJobParams = LAND_JOB_DEFAULTS, adjustment: TrainAdjustment = stepAdjustment): LandCarrierDispatchReply {
  let best: { cost: number; carrierId: string; job: LandCarrierDispatchRequest['jobs'][number] } | null = null
  for (const job of req.jobs)
    for (const carrierId of req.carriers) {
      const train = job.train === undefined ? 0 : adjustment(job.train.spareS, p.TRAIN_M)
      const cost = job.emptyM[carrierId] + train - p.WAIT_M_PER_S * job.waitedS
      if (best === null || cost < best.cost - 1e-9) best = { cost, carrierId, job }
    }
  return { assignment: best && { carrierId: best.carrierId, jobId: best.job.jobId, padId: cheapestPad(req, best.job, p) } }
}

/** `nearest-job` with the gradual swing of a train's priority. */
export const smoothTrainLandJob = (req: LandCarrierDispatchRequest, p: LandJobParams = LAND_JOB_DEFAULTS): LandCarrierDispatchReply => nearestLandJob(req, p, smoothAdjustment)

/** The box of the truck that has stood longest, by the idle carrier nearest to it. */
export function longestWaitLandJob(req: LandCarrierDispatchRequest): LandCarrierDispatchReply {
  return nearestLandJob(req, { ...LAND_JOB_DEFAULTS, WAIT_M_PER_S: 1e6 })
}
