/**
 * Vessel status (spec #116, #126): what the vessel popup and the floating label say about one vessel.
 * `buildVesselStatus(input, now)` is pure: it turns the view fields (ETA, berth allocation and berth times, mooring
 * time, move counts) and the sim time into a phase, an estimated operations start with its countdown, and moves done
 * and remaining overall and per STS. The input is plain data, built either from the engine's query (`collectVesselStatusInput`,
 * served by the worker query kind `vesselStatus`) or from the scene model's status timeline (`vesselStatusInputFromModel`, for
 * the labels, which run every frame). Both are read-only: the event log and the goldens do not change.
 */
import type { SimQuery, VesselStatus } from '../engine'
import type { ScenarioConfig } from '../scenario/types'
import type { SceneModel } from './sceneModel'

export type VesselPhase = 'approaching' | 'waiting' | 'mooring' | 'berthed' | 'working' | 'unmooring' | 'departed'

export interface VesselStatusInput {
  status: VesselStatus
  /** Scheduled arrival (s), null when unknown. */
  etaS: number | null
  /** When the berth was allocated (mooring began), once known. */
  berthAllocatedS: number | null
  /** When mooring ended and operations could start, once known. */
  berthedS: number | null
  departedS: number | null
  /** The first move of any STS working this vessel, null until it happens (view field, #141). */
  firstMoveS: number | null
  /** The mooring time (s): berth allocation plus this is the estimated operations start. */
  mooringS: number
  /** Boxes to move for this vessel and how many are done. */
  moves: MovesCount
  perSts: (MovesCount & { id: string })[]
}

/** Moves done of total: a vessel's or a crane's (the label, the worker's vessel entry, the Bay Viewer's overall bar). */
export interface MovesCount {
  total: number
  done: number
}

/** Moves done of total and how many are left (the inspector). */
export interface MovesLeft extends MovesCount {
  remaining: number
}

/**
 * The label over a vessel: its phase and the countdown (null = no estimate) before work starts; from the first move
 * until it departs (#427), its moves done of total instead (`moves`, absent before work).
 */
export interface VesselLabel {
  phase: VesselPhase
  countdownS: number | null
  moves?: MovesCount
}

export interface VesselStatusView {
  phase: VesselPhase
  etaS: number | null
  /** Seconds to the ETA while the vessel is still approaching (never below 0), else null. */
  etaCountdownS: number | null
  /** Operations start: the actual berth time once berthed, an estimate while mooring, else null (unknown). */
  opsStartS: number | null
  opsStartEstimated: boolean
  /** Seconds to the estimated operations start (never below 0), null when unknown or already working. */
  countdownS: number | null
  moves: MovesLeft
  perSts: (MovesLeft & { id: string })[]
  /** Before work: phase and countdown. Working and unmooring: phase and moves (#427). Departed: null (no label). */
  label: VesselLabel | null
}

const PHASE: Record<VesselStatus, VesselPhase> = {
  scheduled: 'approaching',
  'at-anchorage': 'waiting',
  mooring: 'mooring',
  berthed: 'working',
  unmooring: 'unmooring',
  departed: 'departed',
}

const counts = (c: MovesCount): MovesLeft => {
  const done = Math.max(0, Math.min(c.done, c.total))
  return { total: c.total, done, remaining: c.total - done }
}

export function buildVesselStatus(input: VesselStatusInput, now: number): VesselStatusView {
  let phase = PHASE[input.status]
  // berthed but no move yet: still explains itself (#141)
  const idle = phase === 'working' && (input.firstMoveS === null || input.firstMoveS > now)
  if (idle) phase = 'berthed'
  const beforeWork = phase === 'approaching' || phase === 'waiting' || phase === 'mooring' || phase === 'berthed'
  let opsStartS: number | null = null
  let opsStartEstimated = false
  if (input.berthedS !== null) opsStartS = input.berthedS
  else if (input.berthAllocatedS !== null) {
    opsStartS = input.berthAllocatedS + input.mooringS
    opsStartEstimated = true
  }
  const countdownS = beforeWork && phase !== 'berthed' && opsStartS !== null ? Math.max(0, opsStartS - now) : null
  const etaCountdownS = phase === 'approaching' && input.etaS !== null ? Math.max(0, input.etaS - now) : null
  const moves = counts(input.moves)
  let label: VesselLabel | null = null
  if (beforeWork) label = { phase, countdownS: phase === 'approaching' ? etaCountdownS : countdownS }
  else if (phase !== 'departed') label = { phase, countdownS: null, moves: { done: moves.done, total: moves.total } }
  return {
    phase,
    etaS: input.etaS,
    etaCountdownS,
    opsStartS,
    opsStartEstimated,
    countdownS,
    moves,
    perSts: input.perSts.map((s) => ({ id: s.id, ...counts(s) })),
    label,
  }
}

/** Boxes a vessel's call plans to move (discharge, load and transshipment), 0 for an unknown vessel. */
export function vesselCallSize(cfg: Pick<ScenarioConfig['vessels'][number], 'discharge' | 'load' | 'transshipment'> | undefined): number {
  return cfg ? cfg.discharge + cfg.load + cfg.transshipment : 0
}

/** A vessel's moves before the crane split, when it has no work packages yet: the call's planned size, none done. */
export const plannedMoves = (cfg: Parameters<typeof vesselCallSize>[0]): MovesCount => ({ total: vesselCallSize(cfg), done: 0 })

/** The engine's view of one vessel: its times, and the boxes of its work packages (done = complete packages + progress of the one being worked). */
export function collectVesselStatusInput(
  q: Pick<SimQuery, 'vessel' | 'workPackages' | 'sts' | 'vesselFirstMoveS'>,
  config: Pick<ScenarioConfig, 'vessels' | 'quay'>,
  vesselId: string,
): VesselStatusInput {
  const v = q.vessel(vesselId)
  const cfg = config.vessels.find((c) => c.id === vesselId)
  const perSts = new Map<string, MovesCount>()
  for (const p of q.workPackages()) {
    if (p.vesselId !== vesselId || p.kind === 'hatch-remove' || p.kind === 'hatch-replace') continue
    const total = p.containerIds.length || p.emptyReq?.count || 0
    let done = 0
    if (p.status === 'complete') done = total
    else if (p.status === 'active') {
      const sts = q.sts(p.stsId)
      if (sts.activePackageId === p.id) done = Math.max(0, p.containerIds.length - sts.workQueue.length)
    }
    const entry = perSts.get(p.stsId) ?? { total: 0, done: 0 }
    entry.total += total
    entry.done += done
    perSts.set(p.stsId, entry)
  }
  const list = [...perSts].map(([id, c]) => ({ id, ...c })).sort((a, b) => a.id.localeCompare(b.id))
  // before the crane split there are no packages yet: the plan's size from the scenario, nothing done
  const moves = list.length > 0 ? { total: list.reduce((n, s) => n + s.total, 0), done: list.reduce((n, s) => n + s.done, 0) } : plannedMoves(cfg)
  return {
    status: v.status,
    etaS: cfg?.arrivalS ?? null,
    berthAllocatedS: v.berthAllocatedAt,
    berthedS: v.berthedAt,
    departedS: v.departedAt,
    firstMoveS: q.vesselFirstMoveS(vesselId),
    mooringS: config.quay.mooringS,
    moves,
    perSts: list,
  }
}

/** A countdown as `mm:ss` (`h:mm:ss` from an hour), fixed width so a ticking label does not jump. */
export function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds))
  const h = Math.floor(s / 3600)
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0')
  const ss = String(s % 60).padStart(2, '0')
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}

/** The engine's counts as last reported by `t` (planned before the crane split, `collectVesselStatusInput`); the same planned size before any report. */
function movesFromModel(model: SceneModel, id: string, t: number): MovesCount {
  return model.vesselMoves(id, t) ?? plannedMoves(model.vesselConfig(id))
}

/**
 * The same from the scene model at `t`, for the labels: the status timeline's times and the moves the worker reported
 * with them (#427; no per-STS split).
 */
export function vesselStatusInputFromModel(model: SceneModel, id: string, t: number): VesselStatusInput {
  const times = model.vesselStatusTimes(id, t)
  return {
    status: times.status as VesselStatus,
    etaS: model.vesselConfig(id)?.arrivalS ?? null,
    berthAllocatedS: times.mooringS,
    berthedS: times.berthedS,
    departedS: times.departedS,
    firstMoveS: times.firstMoveS,
    mooringS: model.config.quay.mooringS,
    moves: movesFromModel(model, id, t),
    perSts: [],
  }
}
