/**
 * Built-in strategy registry: 1–3 named strategies per decision point,
 * selected per scenario with `config.decisions.points.<dp>.strategy`.
 *
 * Built-in strategies are synchronous and pure (request + query → reply), so
 * they resolve within the same event step and both async modes give
 * identical runs. A strategy that needs randomness must take it from the
 * request, never from Math.random.
 */
import { DEFAULT_PREDISPATCH_MARGIN_S } from '../../scenario/types'
import { minFutureRehandles, nearestValidRehandle } from './rehandleStrategies'
import { balancedAscDispatch, preRetrievalDispatch, watersideFirstDispatch } from './ascStrategies'
import { groupedSlot, nearestWtpSlot, randomSlot, YARD_COST_DEFAULTS, type YardCostParams } from './yardStrategies'
import { isoTypeBestPositionEmpties, nearestWtpEmpties, oldestFirstEmpties } from './emptyStrategies'
import { LAND_WAIT_M_PER_S, TRAIN_M, type LandJobParams, leastLoadedBlockStall, leastUsedLane, longestWaitLandJob, lowestFreeLane, nearestLandJob, nearestToBoxStall, smoothTrainLandJob, SPREAD_FILL_M, SPREAD_TRUCK_M, spreadDropsStall } from './landsideStrategies'
import { bookingOrder, fewestDigs } from './trainStrategies'
import { justInTimeRelease, keepKAheadRelease } from './workPackageStrategies'
import { asTodayPlan, bestFitBerth, equalBaysPlan, firstFitBerth } from './quayStrategies'
import { HATCH_CLEAR_DEFAULTS, hatchClearPlan } from './hatchClearPlan'
import type { DecisionHandler, DecisionPointId, HandlerSet, ShcDispatchJob, ShcDispatchPad, WtpPadSelectionRequest } from './types'

/** `paired-dual-cycle` takes the paired job only when it is at most this far (route length, m) from the SHC; beyond that the nearest job wins. [assumed] */
export const PAIRING_RADIUS_M = 150

const isFree = (p: ShcDispatchPad) => p.occupiedBy === null && p.claimedBy === null

/** First free pad in list order. */
function firstFreePad(req: WtpPadSelectionRequest): string | null {
  return req.wtpPads.find(isFree)?.id ?? null
}

/** Free pad closest (plan distance) to a point; ties by list order. */
function nearestFreePad(req: WtpPadSelectionRequest, x: number, z: number): string | null {
  let best: ShcDispatchPad | null = null
  let bestD = Infinity
  for (const p of req.wtpPads) {
    if (!isFree(p)) continue
    const d = Math.abs(p.x - x) + Math.abs(p.z - z)
    if (d < bestD - 1e-9) {
      best = p
      bestD = d
    }
  }
  return best?.id ?? null
}

/** `balanced` pad selection (#207): metres of walking one unit of block fill is worth (a block 10 points fuller costs 600 m). [assumed] */
export const BALANCED_FILL_M = 6000
/** `balanced`: metres one queued ASC job of the block is worth. [assumed] */
export const BALANCED_QUEUED_M = 60

/**
 * Free pad with the lowest cost: plan distance from the box, plus the fill and the queued ASC work of its block (#207).
 * Spreads a vessel's discharge over the blocks (the nearest pad sent every box to the blocks by the cranes); ties by list order.
 */
export function balancedPad(
  req: WtpPadSelectionRequest,
  w: { BALANCED_FILL_M: number; BALANCED_QUEUED_M: number } = { BALANCED_FILL_M, BALANCED_QUEUED_M },
): string | null {
  let best: ShcDispatchPad | null = null
  let bestCost = Infinity
  for (const p of req.wtpPads) {
    if (!isFree(p)) continue
    const load = req.blockLoad?.[p.blockId]
    const cost = Math.abs(p.x - req.x) + Math.abs(p.z - req.z) + (load ? w.BALANCED_FILL_M * load.fill + w.BALANCED_QUEUED_M * load.queued : 0)
    if (cost < bestCost - 1e-9) {
      best = p
      bestCost = cost
    }
  }
  return best?.id ?? null
}

/**
 * The block `balanced` picks, but in it the free pad nearest the stacks (highest Z), so that the row behind fills before the one an
 * SHC drives over to reach it. In a row, a pad comes last where the SHC drives over a box to reach it, or where its box would stand in front
 * of a pad still empty (another SHC is on its way there); then the nearest across; ties by list order.
 */
export function balancedStackFirstPad(req: WtpPadSelectionRequest, w?: Parameters<typeof balancedPad>[1]): string | null {
  const picked = balancedPad(req, w)
  const blockId = req.wtpPads.find((p) => p.id === picked)?.blockId
  const inBlock = req.wtpPads.filter((p) => p.blockId === blockId)
  const inTheWay = (p: ShcDispatchPad) => inBlock.some((o) => o.x === p.x && ((o.z < p.z && !isFree(o)) || (o.z > p.z && o.occupiedBy === null)))
  const [best] = inBlock
    .filter(isFree)
    .sort((a, b) => b.z - a.z || Number(inTheWay(a)) - Number(inTheWay(b)) || Math.abs(a.x - req.x) - Math.abs(b.x - req.x))
  return best?.id ?? null
}

/** A tunable constant of a built-in strategy (#312), set with `config.decisions.points.<dp>.params.<name>`. */
export interface StrategyParamSpec {
  /** Today's constant: a run that leaves the param unset behaves exactly as before. */
  default: number
  unit: string
  description: string
  /** Valid range, inclusive. */
  min: number
  max: number
}

/** Resolved params of a strategy: every declared name, set or default. */
export type StrategyParams = Readonly<Record<string, number>>

export interface StrategyDefinition<K extends DecisionPointId> {
  description: string
  /** Tunable constants, by name; omitted when the strategy has none. */
  params?: Record<string, StrategyParamSpec>
  /** The strategy at its default params. */
  handler: DecisionHandler<K>
  /** The strategy bound to resolved params (every declared name); absent when its params act engine side only. */
  withParams?: (params: StrategyParams) => DecisionHandler<K>
}

/** A strategy with tunable params: `handler` is `make` at the defaults, so a run without params is unchanged. */
function tunable<K extends DecisionPointId>(
  description: string,
  params: Record<string, StrategyParamSpec>,
  make: (params: StrategyParams) => DecisionHandler<K>,
): StrategyDefinition<K> {
  const defaults = Object.fromEntries(Object.entries(params).map(([k, spec]) => [k, spec.default]))
  return { description, params, handler: make(defaults), withParams: make }
}

const metres = (d: number, description: string, max = 100_000): StrategyParamSpec => ({ default: d, unit: 'm', description, min: 0, max })

/** Params shared by `balanced` and `balanced-stack-first` pad selection. */
const balancedPadParams: Record<string, StrategyParamSpec> = {
  BALANCED_FILL_M: metres(BALANCED_FILL_M, 'Metres of plan distance one unit of block fill is worth (a block 10 points fuller costs 600 m at 6,000).', 1_000_000),
  BALANCED_QUEUED_M: metres(BALANCED_QUEUED_M, 'Metres of plan distance one queued ASC job of the block is worth.'),
}
const balancedPadWeights = (params: StrategyParams) => ({ BALANCED_FILL_M: params.BALANCED_FILL_M, BALANCED_QUEUED_M: params.BALANCED_QUEUED_M })

/** Yard cost params shared by `nearest-wtp` and `grouped` (defaults: `YARD_COST_DEFAULTS`). */
const yardBaseParams: Record<string, StrategyParamSpec> = {
  TIER_COST_M: metres(YARD_COST_DEFAULTS.TIER_COST_M, 'Cost per tier above the ground (m of plan distance): higher spreads boxes over more, lower stacks.'),
  MISALIGNED_40_COST_M: metres(YARD_COST_DEFAULTS.MISALIGNED_40_COST_M, 'Cost of a 40 ft box anchored on an even bay (off its bay pair).'),
  BREAK_EMPTY_PAIR_COST_M: metres(YARD_COST_DEFAULTS.BREAK_EMPTY_PAIR_COST_M, 'Cost of a 20 ft box opening a stack in a bay pair whose two stacks are both empty.'),
  POWERED_ROW_COST_M: metres(YARD_COST_DEFAULTS.POWERED_ROW_COST_M, 'Cost of a plain (non-reefer) box taking a slot in a powered row.'),
}
const yardGroupedParams: Record<string, StrategyParamSpec> = {
  ...yardBaseParams,
  MIXED_STACK_COST_M: metres(YARD_COST_DEFAULTS.MIXED_STACK_COST_M, 'Cost of standing on a box of another group (mixed stack).'),
  ORDER_BROKEN_COST_M: metres(YARD_COST_DEFAULTS.ORDER_BROKEN_COST_M, 'Cost of standing on a box of the same group in the wrong order (departure or weight).'),
  FOREIGN_BAY_COST_M: metres(YARD_COST_DEFAULTS.FOREIGN_BAY_COST_M, 'Cost of opening a stack in a bay that holds only other groups.'),
  OWN_BAY_BONUS_M: metres(YARD_COST_DEFAULTS.OWN_BAY_BONUS_M, 'Bonus (subtracted) for opening a stack in a bay that already holds this group.'),
}
const yardParams = (p: StrategyParams): YardCostParams => ({ ...YARD_COST_DEFAULTS, ...p })

/**
 * Name of `predispatch`'s margin param (s), read engine side (`engine/subsystems/shc.ts#maybePredispatch`). When the
 * scenario does not set it, `queueAreas.predispatchMarginS` applies, else `DEFAULT_PREDISPATCH_MARGIN_S`.
 */
export const PREDISPATCH_MARGIN_PARAM = 'PREDISPATCH_MARGIN_S'

export interface DecisionPointStrategies<K extends DecisionPointId> {
  /** Used when the scenario names no strategy, and as the default fallback. */
  default: string
  strategies: Record<string, StrategyDefinition<K>>
}

export type StrategyRegistry = { [K in DecisionPointId]: DecisionPointStrategies<K> }

/** Params shared by `nearest-job` and `smooth-train-priority` of the land-side carriers. */
const LAND_JOB_PARAMS: Record<keyof LandJobParams, StrategyParamSpec> = {
  WAIT_M_PER_S: { default: LAND_WAIT_M_PER_S, unit: 'm/s', description: "Metres of empty driving one second of a truck's waiting is worth.", min: 0, max: 1000 },
  SPREAD_FILL_M: metres(SPREAD_FILL_M, 'Metres of road one unit of block fill is worth for a drop.', 1_000_000),
  SPREAD_TRUCK_M: metres(SPREAD_TRUCK_M, 'Metres of road one busy landside pad of the block is worth.'),
  TRAIN_M: metres(TRAIN_M, "Metres of empty driving a truck's box goes before a train's, and a late train's box before a truck's."),
}
const landJobParams = (p: StrategyParams): LandJobParams => ({ WAIT_M_PER_S: p.WAIT_M_PER_S, SPREAD_FILL_M: p.SPREAD_FILL_M, SPREAD_TRUCK_M: p.SPREAD_TRUCK_M, TRAIN_M: p.TRAIN_M })

export const strategies: StrategyRegistry = {
  stsGroundPosition: {
    default: 'lowest-free-lane',
    strategies: {
      'lowest-free-lane': {
        description: 'Free ground position nearest the quay (lowest lane).',
        handler: (msg) => ({
          groundPositionId: msg.payload.groundPositions.find((gp) => gp.occupiedBy === null)?.id ?? null,
        }),
      },
      'highest-free-lane': {
        description: 'Free ground position farthest from the quay (highest lane).',
        handler: (msg) => ({
          groundPositionId:
            [...msg.payload.groundPositions].reverse().find((gp) => gp.occupiedBy === null)?.id ?? null,
        }),
      },
    },
  },
  shcDispatch: {
    default: 'oldest-job',
    strategies: {
      'oldest-job': {
        description: 'Oldest open job first (FIFO by grounding time).',
        handler: (msg) => {
          const job = [...msg.payload.jobs].sort((a, b) => a.readyAt - b.readyAt || (a.jobId < b.jobId ? -1 : 1))[0]
          return { jobId: job?.jobId ?? null }
        },
      },
      'nearest-job': {
        description: 'Nearest open job by route length.',
        handler: (msg) => {
          const job = [...msg.payload.jobs].sort(
            (a, b) => a.distanceM - b.distanceM || a.readyAt - b.readyAt || (a.jobId < b.jobId ? -1 : 1),
          )[0]
          return { jobId: job?.jobId ?? null }
        },
      },
      'chained-nearest': {
        description:
          'Nearest open job by route length, and (engine side, TT-R12) after a delivery the SHC asks again at once and, with no job, waits at the nearest queue area while there is work, parking only when there is none.',
        handler: (msg) => {
          const job = [...msg.payload.jobs].sort(
            (a, b) => a.distanceM - b.distanceM || a.readyAt - b.readyAt || (a.jobId < b.jobId ? -1 : 1),
          )[0]
          return { jobId: job?.jobId ?? null }
        },
      },
      'paired-dual-cycle': tunable(
        'chained-nearest with pairing (TT-R14): after delivering a discharge box to a WTP pad the SHC prefers an open load pickup, and after delivering a load box at the quay it prefers an open discharge pickup, when that job is within PAIRING_RADIUS_M of it (else the nearest job). SHCs drive loaded more often; they are reassigned freely between STS cranes and blocks. Needs queueAreas for the waiting behaviour of chained-nearest.',
        {
          PAIRING_RADIUS_M: metres(PAIRING_RADIUS_M, 'Route length within which the paired job (load after discharge, discharge after load) beats the nearest job.', 10_000),
        },
        (params) => (msg) => {
          const byNearest = (a: ShcDispatchJob, b: ShcDispatchJob) =>
            a.distanceM - b.distanceM || a.readyAt - b.readyAt || (a.jobId < b.jobId ? -1 : 1)
          const { lastJobKind, jobs } = msg.payload
          const wantLoad = lastJobKind === 'discharge'
          const paired = lastJobKind ? jobs.filter((j) => (j.kind === 'load') === wantLoad).sort(byNearest)[0] : undefined
          const job = paired && paired.distanceM <= params.PAIRING_RADIUS_M ? paired : [...jobs].sort(byNearest)[0]
          return { jobId: job?.jobId ?? null }
        },
      ),
      predispatch: {
        description:
          'chained-nearest plus pre-dispatch (TT-R13, engine side): idle SHCs are sent to the queue area of a box predicted ready within their travel time plus queueAreas.predispatchMarginS (default 15 s). The SHC claims a queue spot, never a job, so nothing is collected before the box exists. Needs queueAreas.',
        params: {
          [PREDISPATCH_MARGIN_PARAM]: {
            default: DEFAULT_PREDISPATCH_MARGIN_S,
            unit: 's',
            description: 'Slack added to an idle SHC travel time when picking a box predicted ready (engine side); unset: queueAreas.predispatchMarginS, else 15 s.',
            min: 0,
            max: 3600,
          },
        },
        handler: (msg) => {
          const job = [...msg.payload.jobs].sort(
            (a, b) => a.distanceM - b.distanceM || a.readyAt - b.readyAt || (a.jobId < b.jobId ? -1 : 1),
          )[0]
          return { jobId: job?.jobId ?? null }
        },
      },
    },
  },
  wtpPadSelection: {
    default: 'first-free',
    strategies: {
      'first-free': {
        description: 'The first free WTP pad in list order.',
        handler: (msg) => ({ wtpPadId: firstFreePad(msg.payload) }),
      },
      'nearest-box': {
        description: 'The free WTP pad nearest (plan distance) to where the box stands.',
        handler: (msg) => ({ wtpPadId: nearestFreePad(msg.payload, msg.payload.x, msg.payload.z) }),
      },
      balanced: tunable(
        'The free WTP pad with the lowest cost: plan distance from the box plus 6,000 m per unit of its block fill and 60 m per queued ASC job of the block (#207). Spreads discharge over the yard blocks; the TTI presets use it.',
        balancedPadParams,
        (params) => (msg) => ({
          wtpPadId: balancedPad(msg.payload, balancedPadWeights(params)),
        }),
      ),
      'balanced-stack-first': tunable(
        'The block `balanced` picks, and in it the free WTP pad nearest the stacks; the row nearest the quay fills last. London Gateway uses it.',
        balancedPadParams,
        (params) => (msg) => ({ wtpPadId: balancedStackFirstPad(msg.payload, balancedPadWeights(params)) }),
      ),
      'last-free': {
        description: 'The last free WTP pad in list order (fills the yard from the far end).',
        handler: (msg) => ({ wtpPadId: [...msg.payload.wtpPads].reverse().find(isFree)?.id ?? null }),
      },
    },
  },
  yardAllocation: {
    default: 'grouped',
    strategies: {
      random: {
        description: 'A random legal slot (from the seeded RNG).',
        handler: (msg) => randomSlot(msg.payload),
      },
      'nearest-wtp': tunable(
        'The legal slot nearest the WTP pad, spreading over low tiers before stacking high.',
        yardBaseParams,
        (params) => (msg) => nearestWtpSlot(msg.payload, yardParams(params)),
      ),
      grouped: tunable(
        'Groups boxes: imports by line (earlier departure higher), exports by outbound vessel and POD (heavy at the bottom), transshipment by onward vessel and POD, storage empties by line, size and type. A mismatch costs score, never a slot.',
        yardGroupedParams,
        (params) => (msg) => groupedSlot(msg.payload, yardParams(params)),
      ),
    },
  },
  ascDispatch: {
    default: 'waterside-first',
    strategies: {
      'waterside-first': {
        description:
          'WTP work goes to the waterside ASC, transfer-stall work to the landside ASC; the other crane helps when the separation permits (no step-aside needed).',
        handler: (msg) => watersideFirstDispatch(msg.payload),
      },
      'pre-retrieval': {
        description:
          'As waterside-first, and the ASC fetches an import box to the transfer stall before its truck arrives, once the stall is reserved and the truck is close (idle ASC only, never ahead of stacking, rehandle or pad work).',
        handler: (msg) => preRetrievalDispatch(msg.payload),
      },
      balanced: {
        description: 'The serviceable idle ASC with the fewest jobs so far (ties: nearest the pad), stepping the other aside if needed.',
        handler: (msg) => balancedAscDispatch(msg.payload),
      },
    },
  },
  workPackageRelease: {
    default: 'keep-k-ahead',
    strategies: {
      'keep-k-ahead': {
        description: 'Keeps k packages released ahead of the one the crane is working (default k = 2).',
        handler: (msg) => keepKAheadRelease(msg.payload),
      },
      'just-in-time': {
        description: 'Releases the next package only when the crane has no released package left (no look-ahead for the yard).',
        handler: (msg) => justInTimeRelease(msg.payload),
      },
    },
  },
  emptyAllocation: {
    default: 'iso-type-best-position',
    strategies: {
      'nearest-wtp': {
        description: 'The matching empties nearest the WTP pads (shortest trips), lowest tier first.',
        handler: (msg) => nearestWtpEmpties(msg.payload),
      },
      'oldest-first': {
        description: 'The matching empties that have stood in the yard longest.',
        handler: (msg) => oldestFirstEmpties(msg.payload),
      },
      'iso-type-best-position': {
        description:
          'Default (spec #106). Matches the requested ISO type (any line; `emptyAllocation.matchLine` restricts to the requesting line) and picks the best yard position: fewest boxes on top, then nearest the WTP of the block serving the vessel, then next to other allocated empties.',
        handler: (msg) => isoTypeBestPositionEmpties(msg.payload),
      },
    },
  },
  rehandleTarget: {
    default: 'nearest-valid',
    strategies: {
      'nearest-valid': {
        description: "The legal slot nearest the blocking box's stack (shortest ASC move), low tiers first.",
        handler: (msg) => nearestValidRehandle(msg.payload),
      },
      'min-future-rehandles': {
        description: 'A slot that buries no export box retrieved before it (else the box needed latest), so later retrievals need fewer rehandles.',
        handler: (msg) => minFutureRehandles(msg.payload),
      },
    },
  },
  gateLaneAssignment: {
    default: 'lowest-free-lane',
    strategies: {
      'lowest-free-lane': {
        description: 'The free inbound lane with the lowest index (west first).',
        handler: (msg) => lowestFreeLane(msg.payload),
      },
      'least-used-lane': {
        description: 'The free inbound lane that has processed the fewest trucks, spreading the work.',
        handler: (msg) => leastUsedLane(msg.payload),
      },
    },
  },
  transferStallSelection: {
    default: 'nearest-to-box',
    strategies: {
      'nearest-to-box': {
        description: 'A free stall in the block that holds the box to pick (drops: nearest the gate), nearest the gate within the block.',
        handler: (msg) => nearestToBoxStall(msg.payload),
      },
      'spread-drops': tunable(
        'A truck that picks goes to the stalls of its box block; a truck that only drops takes the free stall of lowest cost: road distance from the gate plus 6,000 m per unit of its block fill and 60 m per truck of the block (#188). Spreads truck-delivered boxes over the yard blocks; the TTI presets use it.',
        {
          SPREAD_FILL_M: metres(SPREAD_FILL_M, 'Metres of road one unit of block fill is worth for a drop-only truck.', 1_000_000),
          SPREAD_TRUCK_M: metres(SPREAD_TRUCK_M, 'Metres of road one truck holding or waiting for a stall of the block is worth.'),
        },
        (params) => (msg) => spreadDropsStall(msg.payload, { SPREAD_FILL_M: params.SPREAD_FILL_M, SPREAD_TRUCK_M: params.SPREAD_TRUCK_M }),
      ),
      'least-loaded-block': {
        description: 'A free stall in the block with the fewest trucks holding or waiting for a stall, whatever the box.',
        handler: (msg) => leastLoadedBlockStall(msg.payload),
      },
    },
  },
  landCarrierDispatch: {
    default: 'nearest-job',
    strategies: {
      'nearest-job': tunable(
        "The idle carrier and box with the least empty driving, less 1 m per second the truck has stood; a drop goes to the landside pad of lowest cost, as `spread-drops`. A train's box waits for the trucks' until its train runs short of time.",
        LAND_JOB_PARAMS,
        (params) => (msg) => nearestLandJob(msg.payload, landJobParams(params)),
      ),
      'smooth-train-priority': tunable(
        "`nearest-job`, but the priority of a train's box changes gradually, from `TRAIN_M` behind a truck's at 40 minutes of estimated time to spare to `TRAIN_M` before it at 20 minutes. Experimental: the curve is assumed, not measured. Without trains on these carriers it is `nearest-job`.",
        LAND_JOB_PARAMS,
        (params) => (msg) => smoothTrainLandJob(msg.payload, landJobParams(params)),
      ),
      'longest-wait': {
        description: 'The box of the truck that has stood longest, by the idle carrier nearest to it.',
        handler: (msg) => longestWaitLandJob(msg.payload),
      },
    },
  },
  trainLoadPlan: {
    default: 'fewest-digs',
    strategies: {
      'fewest-digs': {
        description: 'The boxes with the fewest boxes above them first, spread evenly over the reach stackers.',
        handler: (msg) => fewestDigs(msg.payload),
      },
      'booking-order': {
        description: 'The boxes in the order they were booked, however deep they stand.',
        handler: (msg) => bookingOrder(msg.payload),
      },
    },
  },
  berthAllocation: {
    default: 'first-fit',
    strategies: {
      'first-fit': {
        description: 'Lowest stern position along the quay where the vessel fits.',
        handler: (msg) => firstFitBerth(msg.payload),
      },
      'best-fit': {
        description: 'The free quay gap that leaves the least unused length.',
        handler: (msg) => bestFitBerth(msg.payload),
      },
    },
  },
  cranePlan: {
    default: 'as-today',
    strategies: {
      'as-today': {
        description: 'Up to max STS free cranes nearest the vessel, contiguous bay ranges with near-equal moves; each crane works its packages in creation order (the plan before #355).',
        handler: (msg) => asTodayPlan(msg.payload),
      },
      'balanced-moves': {
        description: 'Old name of as-today: up to max STS free cranes nearest the vessel; contiguous bay ranges with near-equal moves, packages in creation order.',
        handler: (msg) => asTodayPlan(msg.payload),
      },
      'equal-bays': {
        description: 'Up to max STS free cranes nearest the vessel; contiguous bay ranges with equal numbers of bays, packages in creation order.',
        handler: (msg) => equalBaysPlan(msg.payload),
      },
      'hatch-clear': tunable(
        'Aimed at the hatch-replace waits (63.3 % of the peak-day rail wait, #417). The as-today split; each crane works its bays one by one, ascending or descending (each bay in today\'s order), choosing the directions with the least predicted hatch cover waits (a simulated quay laydown) plus time two neighbours work closer than the minimum spacing, under even and uneven crane pace; keeps the as-today order unless a direction set beats it by MIN_GAIN_S and MIN_GAIN_SHARE (#419).',
        {
          MIN_GAIN_S: { default: HATCH_CLEAR_DEFAULTS.MIN_GAIN_S, unit: 's', description: 'Predicted seconds a direction set must save over the as-today order.', min: 0, max: 86_400 },
          MIN_GAIN_SHARE: { default: HATCH_CLEAR_DEFAULTS.MIN_GAIN_SHARE, unit: 'share', description: 'Share of the as-today predicted cost a direction set must save.', min: 0, max: 1 },
          PACE_SLOW_FACTOR: { default: HATCH_CLEAR_DEFAULTS.PACE_SLOW_FACTOR, unit: 'factor', description: 'Factor on the predicted times of the even, then the odd, cranes in the two uneven pace cases.', min: 1, max: 10 },
        },
        (params) => (msg) =>
          hatchClearPlan(msg.payload, { MIN_GAIN_S: params.MIN_GAIN_S, MIN_GAIN_SHARE: params.MIN_GAIN_SHARE, PACE_SLOW_FACTOR: params.PACE_SLOW_FACTOR }),
      ),
    },
  },
}

function definitionOf<K extends DecisionPointId>(dp: K, name: string): StrategyDefinition<K> {
  const entry = strategies[dp] as DecisionPointStrategies<K>
  const s = entry.strategies[name]
  if (!s) throw new Error(`Unknown ${dp} strategy "${name}" (available: ${Object.keys(entry.strategies).join(', ')})`)
  return s
}

/**
 * Every declared param of a strategy, set (from `params`) or default. Throws on an unknown name (listing the declared
 * ones) or a value that is not a finite number inside the declared range (#312).
 */
export function resolveStrategyParams(dp: DecisionPointId, name: string, params?: Readonly<Record<string, number>>): StrategyParams {
  const declared = definitionOf(dp, name).params ?? {}
  const out: Record<string, number> = {}
  for (const [k, spec] of Object.entries(declared)) out[k] = spec.default
  for (const [k, v] of Object.entries(params ?? {})) {
    const spec = declared[k]
    if (!spec) {
      const names = Object.keys(declared)
      throw new Error(`${dp} strategy "${name}" has no param "${k}" (${names.length ? `params: ${names.join(', ')}` : 'it takes no params'})`)
    }
    if (typeof v !== 'number' || !Number.isFinite(v) || v < spec.min || v > spec.max)
      throw new Error(`${dp} strategy "${name}": ${k} = ${String(v)} is out of range [${spec.min}, ${spec.max}] ${spec.unit}`)
    out[k] = v
  }
  return out
}

/**
 * Look up a built-in strategy, bound to its params (defaults for any not given); throws with the available names if
 * the strategy is unknown, and on a bad param (`resolveStrategyParams`).
 */
export function getStrategy<K extends DecisionPointId>(dp: K, name: string, params?: Readonly<Record<string, number>>): DecisionHandler<K> {
  const s = definitionOf(dp, name)
  const resolved = resolveStrategyParams(dp, name, params)
  return s.withParams && params ? s.withParams(resolved) : s.handler
}

/** Each decision point's default strategy. */
export const defaultHandlers: HandlerSet = {
  stsGroundPosition: getStrategy('stsGroundPosition', strategies.stsGroundPosition.default),
  shcDispatch: getStrategy('shcDispatch', strategies.shcDispatch.default),
  wtpPadSelection: getStrategy('wtpPadSelection', strategies.wtpPadSelection.default),
  yardAllocation: getStrategy('yardAllocation', strategies.yardAllocation.default),
  ascDispatch: getStrategy('ascDispatch', strategies.ascDispatch.default),
  berthAllocation: getStrategy('berthAllocation', strategies.berthAllocation.default),
  cranePlan: getStrategy('cranePlan', strategies.cranePlan.default),
  workPackageRelease: getStrategy('workPackageRelease', strategies.workPackageRelease.default),
  emptyAllocation: getStrategy('emptyAllocation', strategies.emptyAllocation.default),
  rehandleTarget: getStrategy('rehandleTarget', strategies.rehandleTarget.default),
  gateLaneAssignment: getStrategy('gateLaneAssignment', strategies.gateLaneAssignment.default),
  transferStallSelection: getStrategy('transferStallSelection', strategies.transferStallSelection.default),
  landCarrierDispatch: getStrategy('landCarrierDispatch', strategies.landCarrierDispatch.default),
  trainLoadPlan: getStrategy('trainLoadPlan', strategies.trainLoadPlan.default),
}
