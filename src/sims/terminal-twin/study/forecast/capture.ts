/** Takes the forecasts of one simulated shift while it runs (#665). Only reads: the run is the same with or without it. */
import { ENGINE_VERSION, type CranePlanView, type Simulation } from '../../engine'
import type { ForecastOutcome, ForecastRow, SkippedForecast } from './types'

/** The second look comes this long after the ship got its cranes (s), whatever is planned anew in between. */
export const REFRESH_AFTER_S = 3600

export interface CapturedShift {
  forecasts: ForecastRow[]
  skipped: SkippedForecast[]
  outcomes: ForecastOutcome[]
}

const isHatch = (kind: string): boolean => kind === 'hatch-remove' || kind === 'hatch-replace'

/** Box moves left on the ship, and when its last open package ends by the plan as it is read now; null without open work. A package is done once its last box is handled, which is shortly before its end is logged. */
export function openWork(sim: Simulation, vesselId: string): { remainingMoves: number; finishS: number; view: CranePlanView } | null {
  const view = sim.cranePlan(vesselId)
  const open = view?.cranes.flatMap((c) => c.packages).filter((p) => p.status !== 'complete') ?? []
  if (!view || open.length === 0) return null
  const remainingMoves = open.reduce((n, p) => {
    if (isHatch(p.kind)) return n
    const sts = sim.query.sts(p.stsId)
    return n + (sts.activePackageId === p.id ? sts.workQueue.length : p.moves)
  }, 0)
  return { remainingMoves, finishS: Math.max(...open.map((p) => p.predictedEndS)), view }
}

/**
 * Runs the shift to `horizonS` (or its end) and takes both forecasts of every ship. The run stops early once every ship's
 * work is done: nothing later changes a row.
 */
export function captureShift(sim: Simulation, shift: string, horizonS?: number, tick: () => void = () => {}): CapturedShift {
  const out: CapturedShift = { forecasts: [], skipped: [], outcomes: [] }
  const calls = sim.config.vessels.map((v) => v.id)
  const committedAt = new Set<string>()
  const predictors = new Map<string, string>()
  const due: { call: string; atS: number }[] = []
  const take = (call: string, checkpoint: ForecastRow['checkpoint']): boolean => {
    const work = openWork(sim, call)
    if (!work) return false
    const { remainingMoves, view } = work
    // the first forecast is the one the plan itself keeps
    const finishS = checkpoint === 'initial' ? Math.max(...view.cranes.flatMap((c) => c.packages.map((p) => p.plannedEndS))) : work.finishS
    out.forecasts.push({ shift, call, checkpoint, atS: sim.now, finishS, cranes: view.cranes.length, remainingMoves, revision: view.revision, predictor: predictors.get(call) as string, events: sim.eventLog().length })
    return true
  }
  const allDone = (): boolean => {
    const plans = sim.planAccuracy()
    return plans.length === calls.length && plans.every((p) => p.actualFinishS !== null)
  }
  for (;;) {
    let planned: string | null = null
    let finished = false
    const next = Math.min(due[0]?.atS ?? Infinity, horizonS ?? Infinity)
    const { reason } = sim.runUntil({
      ...(next < Infinity ? { time: next } : {}),
      predicate: (ev) => {
        tick()
        // the plan stands once the reply was taken; a ship that gets no cranes yet is asked for again later
        if (ev.type === 'DecisionResolved' && ev.payload.decisionPoint === 'cranePlan') {
          const { request, reply } = ev.payload
          if (reply.cranes.length > 0 && !committedAt.has(request.vesselId)) {
            planned = request.vesselId
            predictors.set(planned, `crane-plan ${ENGINE_VERSION} ${request.estimator.pace ? 'calibrated' : 'nominal'}`)
          }
        }
        if (ev.type === 'WorkPackageCompleted') finished = true
        return planned !== null || (finished && due.length === 0 && allDone())
      },
    })
    if (planned !== null) {
      if (!take(planned, 'initial')) continue
      committedAt.add(planned)
      due.push({ call: planned, atS: sim.now + REFRESH_AFTER_S })
      continue
    }
    // every event up to and on the second of the checkpoint has been handled
    if (reason === 'condition' && sim.status === 'ready' && due.length > 0 && sim.now >= due[0].atS) {
      const { call } = due.shift() as { call: string }
      if (!take(call, 'refresh')) out.skipped.push({ shift, call, checkpoint: 'refresh', reason: 'completed-before' })
      continue
    }
    break
  }
  const finish = new Map(sim.planAccuracy().map((a) => [a.vesselId, a.actualFinishS]))
  for (const { call } of due) out.skipped.push({ shift, call, checkpoint: 'refresh', reason: (finish.get(call) ?? null) === null ? 'stopped-before' : 'completed-before' })
  for (const call of calls) {
    if (!committedAt.has(call)) for (const checkpoint of ['initial', 'refresh'] as const) out.skipped.push({ shift, call, checkpoint, reason: 'no-plan' })
    out.outcomes.push({ shift, call, finishS: finish.get(call) ?? null })
  }
  return out
}
